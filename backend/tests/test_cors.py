import pytest

EXTENSION = "chrome-extension://" + "a" * 32


def _preflight(client, origin, headers="authorization,content-type", method="GET"):
    return client.options(
        "/api/annotations?url=https%3A%2F%2Fexample.com",
        headers={
            "Origin": origin,
            "Access-Control-Request-Method": method,
            "Access-Control-Request-Headers": headers,
        },
    )


@pytest.mark.parametrize("origin", ["http://localhost:3000", "https://anvil-nine-taupe.vercel.app", EXTENSION])
@pytest.mark.parametrize("method", ["GET", "POST", "DELETE"])
def test_preflight_from_trusted_origins(client, origin, method):
    res = _preflight(client, origin, method=method)
    assert res.status_code == 200
    assert res.headers["access-control-allow-origin"] == origin
    assert res.headers["access-control-allow-credentials"] == "true"
    assert "authorization" in res.headers["access-control-allow-headers"].lower()


@pytest.mark.parametrize(
    "origin",
    [
        "https://en.wikipedia.org",  # a page the content script runs in: the cause of the original 400s
        "https://anvil-nine-taupe.vercel.app.evil.example",
        "chrome-extension://not-an-extension-id",
        "null",
    ],
)
def test_preflight_from_other_origins_is_refused(client, origin):
    res = _preflight(client, origin)
    assert res.status_code == 400
    assert "access-control-allow-origin" not in res.headers


def test_errors_carry_cors_headers_so_clients_can_read_them(client):
    res = client.get("/api/annotations", headers={"Origin": EXTENSION})
    assert res.status_code == 401
    assert res.headers["access-control-allow-origin"] == EXTENSION
