import os
import sys

# Ensure backend root is on sys.path
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker

# Set test environment variables before importing app
os.environ["DATABASE_URL"] = "sqlite:///./test_anvil.db"
os.environ["AI_API_KEY"] = ""  # explicitly unconfigured

from app.core.config import settings
settings.DATABASE_URL = "sqlite:///./test_anvil.db"
settings.AI_API_KEY = ""

from app.db.database import Base, get_db
from app.main import app

test_engine = create_engine("sqlite:///./test_anvil.db", connect_args={"check_same_thread": False})


@event.listens_for(test_engine, "connect")
def _enable_sqlite_foreign_keys(dbapi_connection, _):
    cursor = dbapi_connection.cursor()
    cursor.execute("PRAGMA foreign_keys=ON")
    cursor.close()


TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=test_engine)


@pytest.fixture(scope="session", autouse=True)
def setup_test_db():
    Base.metadata.drop_all(bind=test_engine)
    Base.metadata.create_all(bind=test_engine)
    yield
    Base.metadata.drop_all(bind=test_engine)
    if os.path.exists("./test_anvil.db"):
        try:
            os.remove("./test_anvil.db")
        except Exception:
            pass


@pytest.fixture
def db_session():
    db = TestingSessionLocal()
    try:
        yield db
    finally:
        db.close()


@pytest.fixture
def client(db_session):
    from app.services.ai_service import ai_service
    from app.services.cache_service import curated_library_cache
    from app.services.rate_limiter import _memory_limiter

    ai_service.reset_circuit_breaker()
    curated_library_cache.invalidate_all()
    _memory_limiter.clear()

    def override_get_db():
        try:
            yield db_session
        finally:
            pass

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()
