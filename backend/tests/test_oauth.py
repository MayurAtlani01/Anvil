"""Sign-in with Google and GitHub. The providers are replaced by a fake server."""
from urllib.parse import parse_qs, urlsplit
import uuid

import httpx
import pytest

from app.core.config import settings
from app.core.security import verify_pkce_s256
from app.db.models import OAuthAccount, User
from app.services import oauth_service

PASSWORD = "SecurePassword123"


class FakeProvider:
    def __init__(self):
        self.email = f"oauth-{uuid.uuid4().hex[:8]}@anvil.test"
        self.account_id = uuid.uuid4().hex
        self.verified = True
        self.token_status = 200
        self.token_requests = []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        path = request.url.path
        if path.endswith("token"):
            self.token_requests.append(parse_qs(request.content.decode()))
            body = {"access_token": "t"} if self.token_status == 200 else {"error": "invalid_grant"}
            return httpx.Response(self.token_status, json=body)
        assert request.headers["authorization"] == "Bearer t"
        if path.endswith("userinfo"):
            return httpx.Response(200, json={
                "sub": self.account_id, "email": self.email.upper(), "email_verified": self.verified, "name": "Asha",
            })
        if path == "/user":
            return httpx.Response(200, json={
                "id": self.account_id, "login": "asha", "name": None, "email": "public@other.test",
            })
        assert path == "/user/emails"
        return httpx.Response(200, json=[
            {"email": "old@other.test", "primary": False, "verified": True},
            {"email": self.email, "primary": True, "verified": self.verified},
        ])


@pytest.fixture
def provider(monkeypatch):
    for name in ("GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GITHUB_CLIENT_ID", "GITHUB_CLIENT_SECRET"):
        monkeypatch.setattr(settings, name, f"test-{name.lower()}")
    fake, real = FakeProvider(), httpx.Client
    monkeypatch.setattr(
        oauth_service.httpx, "Client", lambda **kw: real(transport=httpx.MockTransport(fake), **kw)
    )
    return fake


def _start(client, name="google"):
    res = client.get(f"/api/auth/oauth/{name}/url")
    assert res.status_code == 200, res.text
    return {k: v[0] for k, v in parse_qs(urlsplit(res.json()["url"]).query).items()}


def _finish(client, state, name="google"):
    return client.post(f"/api/auth/oauth/{name}/callback", json={"code": "c", "state": state})


@pytest.mark.parametrize("name", ["google", "github"])
def test_first_sign_in_creates_a_verified_account_and_the_next_one_reuses_it(client, db_session, provider, name):
    query = _start(client, name)
    assert query["redirect_uri"] == f"http://localhost:3000/oauth/{name}/callback"
    first = _finish(client, query["state"], name)
    assert first.status_code == 200, first.text
    assert first.json()["refresh_token"] is None
    user = first.json()["user"]
    assert user["email"] == provider.email and user["emailVerified"] is True
    assert client.get("/api/auth/me").json()["id"] == user["id"]  # by cookie
    assert verify_pkce_s256(provider.token_requests[0]["code_verifier"][0], query["code_challenge"])

    # The provider's account id decides, also after the person changed their address there.
    provider.email = f"new-{uuid.uuid4().hex[:8]}@anvil.test"
    again = _finish(client, _start(client, name)["state"], name)
    assert again.json()["user"]["id"] == user["id"]
    assert db_session.query(OAuthAccount).filter_by(user_id=user["id"]).count() == 1


def test_both_providers_with_one_email_lead_to_one_account(client, provider):
    a = _finish(client, _start(client)["state"]).json()["user"]["id"]
    b = _finish(client, _start(client, "github")["state"], "github").json()["user"]["id"]
    assert a == b


def test_a_confirmed_password_account_is_linked_and_keeps_its_password(client, db_session, provider, make_account):
    account = make_account(email=provider.email)
    db_session.query(User).filter_by(id=account.id).update({"email_verified": True})
    db_session.commit()
    assert _finish(client, _start(client)["state"]).json()["user"]["id"] == account.id
    account.login(client)


def test_an_unconfirmed_password_account_is_not_taken_over(client, db_session, provider, make_account):
    account = make_account(email=provider.email)
    client.cookies.clear()
    res = _finish(client, _start(client)["state"])
    assert res.status_code == 409 and "not confirmed" in res.json()["detail"]
    assert db_session.query(OAuthAccount).filter_by(user_id=account.id).count() == 0
    assert client.get("/api/auth/me").status_code == 401


def test_an_account_without_a_password_refuses_password_login(client, provider):
    _finish(client, _start(client)["state"])
    res = client.post("/api/auth/login", json={"email": provider.email, "password": PASSWORD})
    assert res.status_code == 401


def test_sign_in_must_be_finished_in_the_browser_that_started_it(client, provider):
    state = _start(client)["state"]
    assert _finish(client, "other-state").status_code == 400
    assert _finish(client, "é").status_code == 400
    assert _finish(client, state, "github").status_code == 400
    client.cookies.clear()
    assert _finish(client, state).status_code == 400
    assert provider.token_requests == []


def test_a_finished_sign_in_cannot_be_replayed(client, provider):
    state = _start(client)["state"]
    assert _finish(client, state).status_code == 200
    assert _finish(client, state).status_code == 400


def test_another_website_cannot_finish_a_sign_in(client, provider):
    state = _start(client)["state"]
    res = client.post(
        "/api/auth/oauth/google/callback",
        json={"code": "c", "state": state},
        headers={"Origin": "https://evil.test"},
    )
    assert res.status_code == 403


@pytest.mark.parametrize("name", ["google", "github"])
def test_an_unconfirmed_provider_email_is_refused(client, provider, name):
    provider.verified = False
    assert _finish(client, _start(client, name)["state"], name).status_code == 400


def test_a_deactivated_user_and_a_refused_code(client, db_session, provider):
    user_id = _finish(client, _start(client)["state"]).json()["user"]["id"]
    db_session.query(User).filter_by(id=user_id).update({"is_active": False})
    db_session.commit()
    assert _finish(client, _start(client)["state"]).status_code == 403
    provider.token_status = 400
    assert _finish(client, _start(client)["state"]).status_code == 400


def test_without_keys_it_says_so(client):
    assert client.get("/api/auth/oauth/google/url").status_code == 503
    assert client.get("/api/auth/oauth/facebook/url").status_code == 404
