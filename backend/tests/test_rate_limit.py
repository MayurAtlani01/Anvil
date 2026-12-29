from starlette.requests import Request

from app.core.config import settings
from app.services.rate_limiter import extract_client_ip


def test_login_attempts_are_limited(client):
    body = {"email": "nobody@anvil.test", "password": "WrongPassword1"}
    codes = [client.post("/api/auth/login", json=body).status_code for _ in range(16)]
    assert codes == [401] * 15 + [429]


def test_visitor_address_header_counts_only_on_vercel(monkeypatch):
    request = Request({"type": "http", "client": ("10.0.0.1", 1), "headers": [(b"x-real-ip", b"203.0.113.9")]})
    assert extract_client_ip(request) == "10.0.0.1"
    monkeypatch.setattr(settings, "VERCEL", "1")
    assert extract_client_ip(request) == "203.0.113.9"
