"""Authorization Code + PKCE handoff from the website to the Chrome extension."""
import base64
from datetime import datetime, timedelta, timezone
import hashlib

import pytest

from app.core.config import Settings, settings
from app.core.security import hash_token
from app.db.models import AuthorizationCode

EXT_ID = "abcdefghijklmnopabcdefghijklmnop"
OTHER_ID = "p" * 32
VERIFIER = "test-verifier-1234567890-abcdefghijklmnopqrstuvwxyz"
CHALLENGE = base64.urlsafe_b64encode(hashlib.sha256(VERIFIER.encode()).digest()).rstrip(b"=").decode()


def _redirect(ext_id=EXT_ID):
    return f"https://{ext_id}.chromiumapp.org/anvil-auth"


@pytest.fixture
def website(client, make_account):
    account = make_account()
    account.login(client, platform="website")
    client.cookies.clear()
    return account


def _authorize(client, account, **overrides):
    body = {
        "client_id": "anvil-chrome-extension",
        "redirect_uri": _redirect(),
        "code_challenge": CHALLENGE,
        "code_challenge_method": "S256",
        "state": "random-state",
        **overrides,
    }
    return client.post("/api/auth/authorize", headers=account.headers, json=body)


def _exchange(client, code, **overrides):
    body = {
        "code": code,
        "code_verifier": VERIFIER,
        "client_id": "anvil-chrome-extension",
        "redirect_uri": _redirect(),
        **overrides,
    }
    return client.post("/api/auth/token", json=body)


def test_handoff_creates_a_separate_session_for_the_same_user(client, db_session, website):
    granted = _authorize(client, website)
    assert granted.status_code == 200
    assert set(granted.json()) == {"code", "state", "redirect_uri"} and granted.json()["state"] == "random-state"
    code = granted.json()["code"]
    assert db_session.query(AuthorizationCode).filter_by(code_hash=hash_token(code)).count() == 1

    tokens = _exchange(client, code).json()
    assert tokens["user"]["anvilId"] == website.anvil_id
    ext = {"Authorization": f"Bearer {tokens['access_token']}"}

    # Ending the extension session leaves the website session alone.
    client.post("/api/auth/logout", json={"refresh_token": tokens["refresh_token"]})
    assert client.get("/api/auth/me", headers=ext).status_code == 401
    assert client.get("/api/auth/me", headers=website.headers).status_code == 200


def test_replayed_code_is_rejected_and_ends_the_session_it_created(client, website):
    code = _authorize(client, website).json()["code"]
    ext = {"Authorization": f"Bearer {_exchange(client, code).json()['access_token']}"}
    assert client.get("/api/auth/me", headers=ext).status_code == 200
    assert _exchange(client, code).status_code == 400
    assert client.get("/api/auth/me", headers=ext).status_code == 401


@pytest.mark.parametrize(
    "override",
    [
        {"code_verifier": "wrong-verifier"},
        {"code_verifier": "x" * 50},
        {"code_verifier": "é" * 50},
        {"client_id": "someone-else"},
        {"redirect_uri": _redirect(OTHER_ID)},
    ],
)
def test_exchange_requires_matching_pkce_client_and_redirect(client, website, override):
    code = _authorize(client, website).json()["code"]
    assert _exchange(client, code, **override).status_code == 400


def test_expired_code(client, db_session, website):
    code = _authorize(client, website).json()["code"]
    db_session.query(AuthorizationCode).filter_by(code_hash=hash_token(code)).update(
        {"expires_at": datetime.now(timezone.utc) - timedelta(seconds=1)}
    )
    db_session.commit()
    assert _exchange(client, code).status_code == 400


@pytest.mark.parametrize(
    "override",
    [
        {"redirect_uri": "https://evil.example/anvil-auth"},
        {"redirect_uri": _redirect() + ".evil.example"},
        {"redirect_uri": f"https://{EXT_ID}.chromiumapp.org/other"},
        {"redirect_uri": f"http://{EXT_ID}.chromiumapp.org/anvil-auth"},
        {"client_id": "someone-else"},
        {"code_challenge_method": "plain"},
        {"code_challenge": "short"},
    ],
)
def test_authorize_rejects_untrusted_requests(client, website, override):
    assert _authorize(client, website, **override).status_code == 400


def test_authorize_requires_a_website_session(client, website, make_account):
    extension_account = make_account()
    assert _authorize(client, extension_account).status_code == 403
    assert client.post("/api/auth/authorize", json={}).status_code in (401, 422)


def test_configured_extension_ids_are_enforced(client, website, monkeypatch):
    monkeypatch.setattr(settings, "EXTENSION_IDS", [EXT_ID])
    assert _authorize(client, website).status_code == 200
    assert _authorize(client, website, redirect_uri=_redirect(OTHER_ID)).status_code == 400


def test_production_trusts_no_extension_until_configured(client, website, monkeypatch):
    monkeypatch.setattr(settings, "ENVIRONMENT", "production")
    assert _authorize(client, website).status_code == 400


def test_production_settings_refuse_unsafe_values():
    strong = "s" * 40
    with pytest.raises(ValueError, match="SECRET_KEY"):
        Settings(_env_file=None, ENVIRONMENT="production", SECRET_KEY="", DATABASE_URL="postgresql://h/d")
    with pytest.raises(ValueError, match="PostgreSQL"):
        Settings(_env_file=None, ENVIRONMENT="production", SECRET_KEY=strong, DATABASE_URL="sqlite:///x.db")
    with pytest.raises(ValueError, match="wildcards"):
        Settings(_env_file=None, CORS_ORIGINS="*")
