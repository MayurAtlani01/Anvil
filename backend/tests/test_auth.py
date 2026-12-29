from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
import re
import uuid

import bcrypt
from fastapi.testclient import TestClient
import jwt
import pytest

from app.core.config import settings
from app.core.security import create_access_token, hash_token
from app.db.models import EmailVerificationToken, RefreshToken, User
from app.main import app
from tests.conftest import IS_POSTGRES, PASSWORD


def _email() -> str:
    return f"{uuid.uuid4().hex[:10]}@anvil.test"


def _register(client, email, password=PASSWORD, **extra):
    return client.post("/api/auth/register", json={"email": email, "password": password, **extra})


def _token_from(mail) -> str:
    return re.search(r"#token=(\S+)", mail[2]).group(1)


# --- registration ---------------------------------------------------------------------


def test_registration_creates_an_argon2id_account_with_an_anvil_id(client, db_session, outbox):
    email = _email()
    res = _register(client, f"  {email.upper()} ", "AnvilTest@2026#123", full_name="ANVIL Test User")
    assert res.status_code == 201
    body = res.json()
    assert re.fullmatch(r"ANV-[A-Z0-9]{8}", body["anvilId"])
    assert body["email"] == email and body["emailVerified"] is False
    assert not {"hashed_password", "hashedPassword", "password"} & set(body)

    user = db_session.get(User, body["id"])
    assert user.hashed_password.startswith("$argon2id$")
    assert len(outbox) == 1 and outbox[0][0] == email


def test_duplicate_registration_is_case_insensitive(client):
    email = _email()
    assert _register(client, email).status_code == 201
    assert _register(client, email.upper()).status_code == 409


@pytest.mark.parametrize("email,password", [("not-an-email", PASSWORD), ("a@b.co", "short1"), ("a@b.co", "onlyletters")])
def test_registration_rejects_bad_input(client, email, password):
    assert _register(client, email, password).status_code == 400


def test_anvil_ids_are_unique(make_account):
    assert len({make_account().anvil_id for _ in range(5)}) == 5


@pytest.mark.skipif(not IS_POSTGRES, reason="needs real concurrent transactions")
def test_simultaneous_registration_creates_one_account(database):
    email = _email()

    def attempt(_):
        return _register(TestClient(app), email).status_code

    with ThreadPoolExecutor(4) as pool:
        codes = sorted(pool.map(attempt, range(4)))
    assert codes == [201, 409, 409, 409]


# --- login ----------------------------------------------------------------------------


def test_login_and_invalid_credentials(client, make_account):
    account = make_account()
    me = client.get("/api/auth/me", headers=account.headers)
    assert me.status_code == 200 and me.json()["anvilId"] == account.anvil_id

    wrong = client.post("/api/auth/login", json={"email": account.email, "password": "WrongPassword1"})
    unknown = client.post("/api/auth/login", json={"email": _email(), "password": PASSWORD})
    assert wrong.status_code == unknown.status_code == 401
    assert wrong.json() == unknown.json()  # does not reveal which emails exist


def test_legacy_bcrypt_password_still_works_and_is_upgraded(client, db_session, make_account):
    account = make_account()
    user = db_session.get(User, account.id)
    user.hashed_password = bcrypt.hashpw(PASSWORD.encode(), bcrypt.gensalt(4)).decode()
    db_session.commit()

    account.login(client)
    db_session.expire_all()
    assert db_session.get(User, account.id).hashed_password.startswith("$argon2id$")
    account.login(client)


def test_disabled_account_loses_access(client, db_session, make_account):
    account = make_account()
    db_session.get(User, account.id).is_active = False
    db_session.commit()
    assert client.get("/api/auth/me", headers=account.headers).status_code == 401
    login = client.post("/api/auth/login", json={"email": account.email, "password": PASSWORD})
    assert login.status_code == 403


# --- access tokens --------------------------------------------------------------------


def test_expired_forged_and_unbound_tokens_are_rejected(client, make_account):
    account = make_account()
    claims = jwt.decode(account.access, options={"verify_signature": False})
    assert claims["exp"] - claims["iat"] == 15 * 60

    expired = create_access_token(account.id, account.anvil_id, claims["sid"], expires_delta=timedelta(seconds=-1))
    forged = jwt.encode(claims, "x" * 40, algorithm="HS256")
    unbound = jwt.encode({k: v for k, v in claims.items() if k != "sid"}, settings.SECRET_KEY, algorithm="HS256")
    for token in (expired, forged, unbound, "garbage"):
        assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"}).status_code == 401


def test_invalid_bearer_on_hybrid_route_is_401_not_anonymous(client):
    assert client.get("/api/exam/pyqs").status_code == 200
    assert client.get("/api/exam/pyqs", headers={"Authorization": "Bearer stale"}).status_code == 401


# --- refresh rotation -----------------------------------------------------------------


def _refresh(client, token):
    return client.post("/api/auth/refresh", json={"refresh_token": token, "platform": "extension"})


def test_refresh_rotation_and_reuse_detection(client, db_session, make_account):
    account = make_account()
    stored = db_session.query(RefreshToken).filter_by(user_id=account.id).one()
    assert stored.token_hash == hash_token(account.refresh) and account.refresh not in stored.token_hash

    first = _refresh(client, account.refresh)
    assert first.status_code == 200
    rotated = first.json()
    assert rotated["refresh_token"] != account.refresh

    assert _refresh(client, account.refresh).status_code == 401  # reuse
    assert _refresh(client, rotated["refresh_token"]).status_code == 401  # whole session revoked
    stolen = {"Authorization": f"Bearer {rotated['access_token']}"}
    assert client.get("/api/auth/me", headers=stolen).status_code == 401  # including access tokens


def test_expired_refresh_token(client, db_session, make_account):
    account = make_account()
    db_session.query(RefreshToken).filter_by(user_id=account.id).update(
        {"expires_at": datetime.now(timezone.utc) - timedelta(seconds=1)}
    )
    db_session.commit()
    assert _refresh(client, account.refresh).status_code == 401


@pytest.mark.skipif(not IS_POSTGRES, reason="needs real concurrent transactions")
def test_simultaneous_refresh_rotates_once(make_account):
    account = make_account()
    with ThreadPoolExecutor(5) as pool:
        codes = list(pool.map(lambda _: _refresh(TestClient(app), account.refresh).status_code, range(5)))
    assert codes.count(200) == 1 and codes.count(401) == 4


# --- website cookies, logout, sessions ------------------------------------------------


def test_website_session_uses_httponly_cookies(client, make_account):
    account = make_account()
    res = client.post("/api/auth/login", json={"email": account.email, "password": PASSWORD})
    assert res.json()["refresh_token"] is None
    cookies = res.headers.get_list("set-cookie")
    assert len(cookies) == 2 and all("HttpOnly" in c for c in cookies)

    assert client.get("/api/auth/me").status_code == 200
    assert client.post("/api/auth/refresh", json={}).status_code == 200
    assert client.get("/api/auth/me").status_code == 200

    assert client.post("/api/auth/logout", json={}).status_code == 204
    assert client.get("/api/auth/me").status_code == 401


def test_cookies_cannot_be_used_from_an_untrusted_origin(client, make_account):
    account = make_account()
    account.login(client, platform="website")
    evil, trusted = {"Origin": "https://evil.example"}, {"Origin": "http://localhost:3000"}
    assert client.post("/api/progress/reset", headers=evil).status_code == 403
    assert client.post("/api/auth/refresh", json={}, headers=evil).status_code == 403
    assert client.post("/api/progress/reset", headers=trusted).status_code == 204


def test_logout_invalidates_access_and_refresh_tokens(client, make_account):
    account = make_account()
    assert client.post("/api/auth/logout", json={"refresh_token": account.refresh}).status_code == 204
    assert client.get("/api/auth/me", headers=account.headers).status_code == 401
    assert _refresh(client, account.refresh).status_code == 401


def test_sessions_and_logout_from_all_devices(client, make_account):
    account = make_account()
    first = dict(account.headers)
    account.login(client)

    sessions = client.get("/api/auth/sessions", headers=account.headers).json()
    assert len(sessions) == 2 and sum(s["is_current"] for s in sessions) == 1
    assert not any("hash" in key or "family" in key for key in sessions[0])

    assert client.post("/api/auth/logout-all", headers=account.headers).status_code == 204
    for headers in (first, account.headers):
        assert client.get("/api/auth/me", headers=headers).status_code == 401


# --- email verification and password reset --------------------------------------------


def test_email_verification_is_single_use(client, outbox, make_account):
    account = make_account()
    token = _token_from(outbox[-1])
    assert client.post("/api/auth/verify-email", json={"token": token}).status_code == 200
    assert client.get("/api/auth/me", headers=account.headers).json()["emailVerified"] is True
    assert client.post("/api/auth/verify-email", json={"token": token}).status_code == 400

    count = len(outbox)
    client.post("/api/auth/resend-verification", json={"email": account.email})
    assert len(outbox) == count  # already verified, nothing to send


def test_expired_verification_token(client, db_session, outbox, make_account):
    make_account()
    token = _token_from(outbox[-1])
    db_session.query(EmailVerificationToken).filter_by(token_hash=hash_token(token)).update(
        {"expires_at": datetime.now(timezone.utc) - timedelta(seconds=1)}
    )
    db_session.commit()
    assert client.post("/api/auth/verify-email", json={"token": token}).status_code == 400


def test_password_reset_ends_sessions_and_spends_all_links(client, outbox, make_account):
    account = make_account()
    known = client.post("/api/auth/forgot-password", json={"email": account.email})
    client.post("/api/auth/forgot-password", json={"email": account.email})
    older, newer = _token_from(outbox[-2]), _token_from(outbox[-1])
    count = len(outbox)
    unknown = client.post("/api/auth/forgot-password", json={"email": _email()})
    assert known.json() == unknown.json() and len(outbox) == count

    new = {"token": newer, "new_password": "BrandNewPassword9"}
    assert client.post("/api/auth/reset-password", json=new).status_code == 200
    for spent in (older, newer):
        res = client.post("/api/auth/reset-password", json={"token": spent, "new_password": "Another1234"})
        assert res.status_code == 400

    assert client.get("/api/auth/me", headers=account.headers).status_code == 401
    old_login = client.post("/api/auth/login", json={"email": account.email, "password": PASSWORD})
    new_login = client.post("/api/auth/login", json={"email": account.email, "password": "BrandNewPassword9"})
    assert (old_login.status_code, new_login.status_code) == (401, 200)


def test_health_reports_engine_and_schema(client):
    body = client.get("/health/ready").json()
    assert body["status"] == "ready" and body["checks"]["schema"] == "up_to_date"
    assert body["checks"]["engine"] == ("postgresql" if IS_POSTGRES else "sqlite")


def test_health_is_not_ready_when_migrations_are_missing(client, monkeypatch):
    from app.db.schema_state import SchemaState
    from app.routers import health

    monkeypatch.setattr(health, "get_schema_state", lambda conn: SchemaState(None, "head"))
    assert client.get("/health/ready").status_code == 503
