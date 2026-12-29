"""Shared helpers for the AI Exam Studio tests."""
import os

import pytest
from sqlalchemy.engine import make_url

from app.db.models import User
from tests.conftest import PASSWORD, TEST_DATABASE_URL, migrate, reset_postgres

PG_ENABLED = bool(os.environ.get("TEST_DATABASE_URL", "").strip())
needs_postgres = pytest.mark.skipif(not PG_ENABLED, reason="set TEST_DATABASE_URL to a local PostgreSQL")


def open_studio(client, email: str, name: str = "Student User") -> tuple[dict, dict]:
    """Create an ANVIL ID, sign in and open Studio. Returns (session details, request headers)."""
    created = client.post("/api/auth/register", json={"email": email, "password": PASSWORD, "full_name": name})
    assert created.status_code == 201, created.text
    return sign_in(client, email)


def sign_in(client, email: str) -> tuple[dict, dict]:
    login = client.post("/api/auth/login", json={"email": email, "password": PASSWORD, "platform": "extension"})
    assert login.status_code == 200, login.text
    tokens = login.json()
    me = client.get("/api/studio/auth/me", headers={"Authorization": f"Bearer {tokens['access_token']}"})
    assert me.status_code == 200, me.text
    data = {**me.json(), "accessToken": tokens["access_token"], "refreshToken": tokens["refresh_token"]}
    return data, {
        "Authorization": f"Bearer {tokens['access_token']}",
        "X-Anvil-Workspace-Id": data["workspaceId"],
    }


def make_user(**values) -> User:
    return User(**{"hashed_password": "x", "is_active": True, **values})


def fresh_postgres() -> str:
    """An empty, fully migrated database next to the main test database."""
    from sqlalchemy import create_engine, text

    from app.db.database import normalize_database_url

    admin = create_engine(normalize_database_url(TEST_DATABASE_URL), isolation_level="AUTOCOMMIT")
    with admin.connect() as conn:
        if not conn.execute(text("SELECT 1 FROM pg_database WHERE datname = 'anvil_studio_test'")).scalar():
            conn.execute(text("CREATE DATABASE anvil_studio_test"))
    admin.dispose()
    url = make_url(TEST_DATABASE_URL).set(database="anvil_studio_test").render_as_string(hide_password=False)
    reset_postgres(url)
    migrate(url)
    return normalize_database_url(url)
