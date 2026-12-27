import base64
import hashlib
from app.core.security import hash_token
from app.db.models import EmailVerificationToken, PasswordResetToken, User


def _pkce_pair(verifier: str = "test-verifier-1234567890-abcdefghijklmnopqrstuvwxyz"):
    digest = hashlib.sha256(verifier.encode("ascii")).digest()
    challenge = base64.urlsafe_b64encode(digest).rstrip(b"=").decode("ascii")
    return verifier, challenge


def test_register_login_me_and_sessions_flow(client):
    # 1. Register
    reg = client.post(
        "/api/auth/register",
        json={
            "email": "learner@anvil.study",
            "password": "SecurePassword123",
            "full_name": "Anvil Scholar",
        },
    )
    assert reg.status_code == 201
    u = reg.json()
    assert u["anvilId"].startswith("ANV-")
    assert u["email"] == "learner@anvil.study"
    assert u["emailVerified"] is False
    assert "hashed_password" not in u

    # 2. Duplicate registration rejected
    dup = client.post(
        "/api/auth/register",
        json={"email": "learner@anvil.study", "password": "SecurePassword123"},
    )
    assert dup.status_code == 409

    # 3. Wrong password fails
    bad = client.post(
        "/api/auth/login",
        json={"email": "learner@anvil.study", "password": "WrongPassword1"},
    )
    assert bad.status_code == 401

    # 4. Login (extension platform returns refresh_token)
    login = client.post(
        "/api/auth/login",
        json={
            "email": "learner@anvil.study",
            "password": "SecurePassword123",
            "platform": "extension",
        },
    )
    assert login.status_code == 200
    data = login.json()
    access = data["access_token"]
    refresh = data["refresh_token"]
    assert refresh is not None
    assert data["user"]["anvilId"] == u["anvilId"]

    # 5. /api/auth/me
    me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {access}"})
    assert me.status_code == 200
    assert me.json()["anvilId"] == u["anvilId"]

    # 6. Refresh token rotation & reuse detection
    ref1 = client.post("/api/auth/refresh", json={"refresh_token": refresh, "platform": "extension"})
    assert ref1.status_code == 200
    new_refresh = ref1.json()["refresh_token"]
    assert new_refresh != refresh

    # Reusing old refresh token triggers reuse detection (401) and revokes family
    reused = client.post("/api/auth/refresh", json={"refresh_token": refresh, "platform": "extension"})
    assert reused.status_code == 401

    revoked_new = client.post("/api/auth/refresh", json={"refresh_token": new_refresh, "platform": "extension"})
    assert revoked_new.status_code == 401


def test_pkce_extension_authorization_code_flow(client):
    client.post(
        "/api/auth/register",
        json={"email": "ext@anvil.study", "password": "SecurePassword123", "full_name": "Ext User"},
    )
    login = client.post(
        "/api/auth/login",
        json={"email": "ext@anvil.study", "password": "SecurePassword123", "platform": "website"},
    )
    access = login.json()["access_token"]

    verifier, challenge = _pkce_pair()
    auth_res = client.post(
        "/api/auth/authorize",
        headers={"Authorization": f"Bearer {access}"},
        json={
            "client_id": "anvil-chrome-extension",
            "redirect_uri": "https://ext.chromiumapp.org/anvil-auth",
            "code_challenge": challenge,
            "code_challenge_method": "S256",
            "state": "random-state-123",
        },
    )
    assert auth_res.status_code == 200
    code = auth_res.json()["code"]

    # Wrong verifier rejected
    bad_ex = client.post(
        "/api/auth/token",
        json={
            "code": code,
            "code_verifier": "wrong-verifier",
            "client_id": "anvil-chrome-extension",
            "redirect_uri": "https://ext.chromiumapp.org/anvil-auth",
        },
    )
    assert bad_ex.status_code == 400

    # Valid PKCE exchange succeeds
    ok_ex = client.post(
        "/api/auth/token",
        json={
            "code": code,
            "code_verifier": verifier,
            "client_id": "anvil-chrome-extension",
            "redirect_uri": "https://ext.chromiumapp.org/anvil-auth",
        },
    )
    assert ok_ex.status_code == 200
    assert ok_ex.json()["refresh_token"] is not None

    # Single-use: reusing code fails
    reuse_ex = client.post(
        "/api/auth/token",
        json={
            "code": code,
            "code_verifier": verifier,
            "client_id": "anvil-chrome-extension",
            "redirect_uri": "https://ext.chromiumapp.org/anvil-auth",
        },
    )
    assert reuse_ex.status_code == 400


def test_user_data_isolation_and_initial_sync(client):
    # Create User A and User B
    client.post("/api/auth/register", json={"email": "a@anvil.study", "password": "SecurePassword123"})
    client.post("/api/auth/register", json={"email": "b@anvil.study", "password": "SecurePassword123"})

    tok_a = client.post("/api/auth/login", json={"email": "a@anvil.study", "password": "SecurePassword123"}).json()["access_token"]
    tok_b = client.post("/api/auth/login", json={"email": "b@anvil.study", "password": "SecurePassword123"}).json()["access_token"]

    # Unauthenticated access to private notes is blocked (clear cookies set by login)
    client.cookies.clear()
    assert client.get("/api/notes").status_code == 401

    # User A creates a note
    note_a = client.post(
        "/api/notes",
        headers={"Authorization": f"Bearer {tok_a}"},
        json={"url": "https://example.com", "content": "User A secret note"},
    )
    assert note_a.status_code == 201
    note_id = note_a.json()["id"]

    # User B cannot see or delete User A's note
    list_b = client.get("/api/notes", headers={"Authorization": f"Bearer {tok_b}"})
    assert list_b.status_code == 200
    assert all(n["id"] != note_id for n in list_b.json())
    assert client.delete(f"/api/notes/{note_id}", headers={"Authorization": f"Bearer {tok_b}"}).status_code == 404

    # Idempotent initial sync for User B
    sync_payload = {
        "notes": [{"id": "local-note-1", "url": "https://example.com/2", "content": "Synced note"}],
        "bookmarks": [],
        "annotations": [],
        "flashcards": [],
    }
    s1 = client.post("/api/sync/initial", headers={"Authorization": f"Bearer {tok_b}"}, json=sync_payload)
    assert s1.status_code == 200
    assert s1.json()["synced"]["notes"] == 1

    s2 = client.post("/api/sync/initial", headers={"Authorization": f"Bearer {tok_b}"}, json=sync_payload)
    assert s2.status_code == 200
    assert s2.json()["synced"]["notes"] == 0


def test_health_readiness_endpoint(client):
    res = client.get("/health/ready")
    assert res.status_code == 200
    assert res.json()["status"] == "ready"
