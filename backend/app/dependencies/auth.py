from datetime import datetime, timezone
from typing import Optional
from urllib.parse import urlsplit

from fastapi import Depends, HTTPException, Request, status
from fastapi.security import OAuth2PasswordBearer
from sqlalchemy.orm import Session

from app.core.origins import is_allowed_origin
from app.core.security import decode_access_token
from app.db.database import get_db
from app.db.models import RefreshToken, User

ACCESS_COOKIE = "anvil_access_token"
REFRESH_COOKIE = "anvil_refresh_token"
_SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}

oauth2_scheme_optional = OAuth2PasswordBearer(tokenUrl="/api/auth/login", auto_error=False)


def _unauthorized() -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate credentials",
        headers={"WWW-Authenticate": "Bearer"},
    )


def reject_cross_site_cookie_use(request: Request) -> None:
    """CSRF guard: a cookie may only authorize a state change made from a trusted origin."""
    origin = request.headers.get("origin")
    if request.method in _SAFE_METHODS or not origin:
        return
    same_host = urlsplit(origin).netloc == request.headers.get("host")
    if not same_host and not is_allowed_origin(origin):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Origin not allowed.")


def _authenticate(request: Request, token: str, db: Session) -> Optional[User]:
    payload = decode_access_token(token)
    if not payload:
        return None

    # Tie the JWT to its session so logout and token-reuse detection take effect immediately.
    session_active = (
        db.query(RefreshToken.id)
        .filter(
            RefreshToken.family_id == payload["sid"],
            RefreshToken.user_id == payload["sub"],
            RefreshToken.revoked_at.is_(None),
            RefreshToken.expires_at > datetime.now(timezone.utc),
        )
        .first()
    )
    if not session_active:
        return None

    user = db.query(User).filter(User.id == payload["sub"]).first()
    if not user or not user.is_active:
        return None

    request.state.auth_payload = payload
    return user


def get_current_user(
    request: Request,
    bearer_token: Optional[str] = Depends(oauth2_scheme_optional),
    db: Session = Depends(get_db),
) -> User:
    """Require a valid access token (Bearer header, or the website's HttpOnly cookie)."""
    token = bearer_token
    if not token:
        token = request.cookies.get(ACCESS_COOKIE)
        if token:
            reject_cross_site_cookie_use(request)

    user = _authenticate(request, token, db) if token else None
    if not user:
        raise _unauthorized()
    return user


def get_optional_user(
    request: Request,
    bearer_token: Optional[str] = Depends(oauth2_scheme_optional),
    db: Session = Depends(get_db),
) -> Optional[User]:
    """For routes that also serve the public library. Anonymous callers get None.

    A Bearer token that was sent but is invalid is still a 401: the client believes it is signed
    in and must refresh, rather than silently receive the anonymous view.
    """
    if bearer_token:
        user = _authenticate(request, bearer_token, db)
        if not user:
            raise _unauthorized()
        return user

    cookie_token = request.cookies.get(ACCESS_COOKIE)
    if not cookie_token:
        return None
    reject_cross_site_cookie_use(request)
    return _authenticate(request, cookie_token, db)
