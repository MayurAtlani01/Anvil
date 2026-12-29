"""Sign-in with Google and GitHub (authorization code flow with PKCE).

The provider only proves who the person is. Its tokens are used for one lookup and never stored.
"""
import base64
from dataclasses import dataclass
import hashlib
import logging
from urllib.parse import urlencode

import httpx

from app.core.config import settings

logger = logging.getLogger("anvil.oauth")

PROVIDERS = {"google": "Google", "github": "GitHub"}
_AUTHORIZE_URL = {
    "google": "https://accounts.google.com/o/oauth2/v2/auth",
    "github": "https://github.com/login/oauth/authorize",
}
_TOKEN_URL = {
    "google": "https://oauth2.googleapis.com/token",
    "github": "https://github.com/login/oauth/access_token",
}
_SCOPE = {"google": "openid email profile", "github": "read:user user:email"}
_TIMEOUT = httpx.Timeout(10.0)


class OAuthError(Exception):
    """Sign-in could not be completed. The message is safe to show."""


@dataclass(frozen=True)
class OAuthIdentity:
    provider: str
    account_id: str
    email: str  # verified by the provider
    full_name: str


def _credentials(provider: str) -> tuple[str, str]:
    prefix = provider.upper()
    return (
        getattr(settings, f"{prefix}_CLIENT_ID").strip(),
        getattr(settings, f"{prefix}_CLIENT_SECRET").strip(),
    )


def is_configured(provider: str) -> bool:
    return all(_credentials(provider))


def redirect_uri(provider: str) -> str:
    return f"{settings.FRONTEND_URL.rstrip('/')}/oauth/{provider}/callback"


def authorization_url(provider: str, state: str, verifier: str) -> str:
    digest = hashlib.sha256(verifier.encode("ascii")).digest()
    query = {
        "client_id": _credentials(provider)[0],
        "redirect_uri": redirect_uri(provider),
        "response_type": "code",
        "scope": _SCOPE[provider],
        "state": state,
        "code_challenge": base64.urlsafe_b64encode(digest).rstrip(b"=").decode("ascii"),
        "code_challenge_method": "S256",
    }
    if provider == "google":
        # Let people with several Google accounts choose, instead of silently taking the first.
        query["prompt"] = "select_account"
    return f"{_AUTHORIZE_URL[provider]}?{urlencode(query)}"


def fetch_identity(provider: str, code: str, verifier: str) -> OAuthIdentity:
    name = PROVIDERS[provider]
    try:
        with httpx.Client(timeout=_TIMEOUT, headers={"Accept": "application/json"}) as http:
            token = _exchange_code(http, provider, code, verifier)
            http.headers["Authorization"] = f"Bearer {token}"
            return _google_identity(http) if provider == "google" else _github_identity(http)
    except OAuthError:
        raise
    except (httpx.HTTPError, ValueError, KeyError, TypeError, AttributeError) as exc:
        # Only the type: the text can contain the code or a token.
        logger.warning("%s sign-in failed (%s)", name, type(exc).__name__)
        raise OAuthError(f"{name} did not answer as expected. Please try again.") from None


def _exchange_code(http: httpx.Client, provider: str, code: str, verifier: str) -> str:
    client_id, client_secret = _credentials(provider)
    response = http.post(
        _TOKEN_URL[provider],
        data={
            "grant_type": "authorization_code",
            "client_id": client_id,
            "client_secret": client_secret,
            "code": code,
            "redirect_uri": redirect_uri(provider),
            "code_verifier": verifier,
        },
    )
    data = response.json()
    token = data.get("access_token")
    if response.status_code >= 400 or not token:  # GitHub reports errors with status 200
        logger.warning("%s refused the sign-in code (%s)", provider, str(data.get("error"))[:60])
        raise OAuthError(f"{PROVIDERS[provider]} sign-in has expired. Please try again.")
    return token


def _get(http: httpx.Client, url: str):
    response = http.get(url)
    response.raise_for_status()
    return response.json()


def _google_identity(http: httpx.Client) -> OAuthIdentity:
    info = _get(http, "https://openidconnect.googleapis.com/v1/userinfo")
    if info.get("email_verified") is not True or not info.get("email"):
        raise OAuthError("Your Google account has no confirmed email address.")
    return _identity("google", info["sub"], info["email"], info.get("name"))


def _github_identity(http: httpx.Client) -> OAuthIdentity:
    info = _get(http, "https://api.github.com/user")
    # The address on the public profile is not necessarily confirmed, so it is not used.
    emails = _get(http, "https://api.github.com/user/emails")
    email = next((e["email"] for e in emails if e.get("primary") and e.get("verified")), None)
    if not email:
        raise OAuthError("Your GitHub account has no confirmed main email address.")
    return _identity("github", info["id"], email, info.get("name") or info.get("login"))


def _identity(provider: str, account_id, email: str, full_name) -> OAuthIdentity:
    if not account_id:
        raise ValueError("missing account id")
    return OAuthIdentity(provider, str(account_id), email.strip().lower(), (full_name or "").strip()[:255])
