"""Studio tests start from an empty in-memory database each, with foreign keys enforced."""
from alembic.runtime.migration import MigrationContext
from alembic.script import ScriptDirectory
from fastapi.testclient import TestClient
import pytest
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.db.database import Base, get_db
from app.db.schema_state import alembic_config
from app.main import app


@pytest.fixture(autouse=True)
def _reset_services():
    from app.services.ai_service import ai_service
    from app.services.cache_service import curated_library_cache
    from app.services.rate_limiter import _memory_limiter

    ai_service.reset_circuit_breaker()
    curated_library_cache.invalidate_all()
    _memory_limiter.clear()


@pytest.fixture
def db_session():
    # The migrations are proven equal to these models in tests/test_migrations.py.
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)

    @event.listens_for(engine, "connect")
    def _enable_foreign_keys(connection, _):
        connection.execute("PRAGMA foreign_keys=ON")

    Base.metadata.create_all(engine)
    with engine.begin() as conn:
        MigrationContext.configure(conn).stamp(ScriptDirectory.from_config(alembic_config()), "head")
    db = sessionmaker(autocommit=False, autoflush=False, bind=engine)()
    yield db
    db.close()
    engine.dispose()


@pytest.fixture
def client(db_session):
    app.dependency_overrides[get_db] = lambda: db_session
    with TestClient(app, base_url="http://localhost:8000") as test_client:
        yield test_client
    app.dependency_overrides.clear()
