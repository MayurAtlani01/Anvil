"""Test configuration.

The suite never touches the database in backend/.env. By default it uses a temporary SQLite file.
Set TEST_DATABASE_URL to a local PostgreSQL server to run everything, including the migration and
concurrency tests, against the production dialect:

    TEST_DATABASE_URL=postgresql://user@127.0.0.1:5432/anvil_test
"""
import os
from pathlib import Path
import sys
import tempfile
import uuid

import pytest
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

_TMP = tempfile.mkdtemp(prefix="anvil-tests-")
TEST_DATABASE_URL = os.environ.get("TEST_DATABASE_URL", "").strip()
IS_POSTGRES = bool(TEST_DATABASE_URL)

if IS_POSTGRES:
    # Tests drop schemas, so refuse anything that is not on this machine.
    if make_url(TEST_DATABASE_URL).host not in ("localhost", "127.0.0.1", "::1"):
        raise RuntimeError("TEST_DATABASE_URL must point to a local PostgreSQL server.")
else:
    TEST_DATABASE_URL = "sqlite:///" + (Path(_TMP) / "test.db").as_posix()

# Real environment variables take precedence over backend/.env. Set them before importing the app.
os.environ.update(
    ENVIRONMENT="development",
    DATABASE_URL=TEST_DATABASE_URL,
    DIRECT_DATABASE_URL="",
    SECRET_KEY="test-secret-key-for-anvil-pytest-suite-12345",
    ACCESS_TOKEN_EXPIRE_MINUTES="15",
    CORS_ORIGINS="http://localhost:3000,https://anvil-nine-taupe.vercel.app",
    EXTENSION_IDS="",
    FRONTEND_URL="http://localhost:3000",
    SMTP_HOST="",
    GOOGLE_CLIENT_ID="",
    GOOGLE_CLIENT_SECRET="",
    GITHUB_CLIENT_ID="",
    GITHUB_CLIENT_SECRET="",
    AI_API_KEY="",
    AI_FALLBACK_MODELS="",
    CLOUDINARY_URL="",
    CLOUDINARY_CLOUD_NAME="",
    CLOUDINARY_API_KEY="",
    CLOUDINARY_API_SECRET="",
    STORAGE_BACKEND="local",
    REDIS_URL="",
    VERCEL="",
)

from alembic import command  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.db.database import SessionLocal, engine, normalize_database_url  # noqa: E402
from app.db.schema_state import alembic_config  # noqa: E402
from app.main import app  # noqa: E402
from app.services import email_service  # noqa: E402
from app.services.rate_limiter import _memory_limiter  # noqa: E402

PASSWORD = "SecurePassword123"


def migrate(url: str, revision: str = "head", action=command.upgrade) -> None:
    config = alembic_config()
    config.attributes["database_url"] = url
    action(config, revision)


def reset_postgres(url: str) -> None:
    eng = create_engine(normalize_database_url(url), isolation_level="AUTOCOMMIT")
    with eng.connect() as conn:
        conn.execute(text("DROP SCHEMA public CASCADE"))
        conn.execute(text("CREATE SCHEMA public"))
    eng.dispose()


@pytest.fixture(scope="session", autouse=True)
def database():
    """Build the schema the way production does: by running the migrations."""
    if IS_POSTGRES:
        reset_postgres(TEST_DATABASE_URL)
    migrate(TEST_DATABASE_URL)
    yield
    engine.dispose()


@pytest.fixture(autouse=True)
def _reset_rate_limits():
    _memory_limiter.clear()


@pytest.fixture(autouse=True)
def _no_dev_outbox(tmp_path, monkeypatch):
    monkeypatch.setattr(email_service, "DEV_OUTBOX", tmp_path / "outbox")


@pytest.fixture
def db_session():
    with SessionLocal() as db:
        yield db


@pytest.fixture
def anon_client():
    with TestClient(app, base_url="http://localhost:8000") as c:
        yield c


@pytest.fixture
def client(anon_client):
    return anon_client


@pytest.fixture
def outbox(monkeypatch):
    """Captured outgoing mail as (recipient, subject, body)."""
    sent = []
    monkeypatch.setattr(email_service, "send_email", lambda to, subject, body, html="": sent.append((to, subject, body)))
    return sent


class Account:
    """A registered user with an extension-style bearer session."""

    def __init__(self, client: TestClient, email: str | None = None):
        self.email = email or f"user-{uuid.uuid4().hex[:10]}@anvil.test"
        reg = client.post("/api/auth/register", json={"email": self.email, "password": PASSWORD, "full_name": "Test"})
        assert reg.status_code == 201, reg.text
        self.id, self.anvil_id = reg.json()["id"], reg.json()["anvilId"]
        self.login(client)

    def login(self, client: TestClient, platform: str = "extension") -> dict:
        res = client.post(
            "/api/auth/login", json={"email": self.email, "password": PASSWORD, "platform": platform}
        )
        assert res.status_code == 200, res.text
        data = res.json()
        self.access, self.refresh = data["access_token"], data["refresh_token"]
        self.headers = {"Authorization": f"Bearer {self.access}"}
        return data


@pytest.fixture
def make_account(anon_client):
    return lambda **kw: Account(anon_client, **kw)


@pytest.fixture
def auth_client(anon_client):
    account = Account(anon_client)
    anon_client.headers.update(account.headers)
    return anon_client
