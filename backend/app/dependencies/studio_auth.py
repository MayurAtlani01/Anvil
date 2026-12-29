from dataclasses import dataclass
import hmac
from typing import Optional
from fastapi import Cookie, Depends, Header, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import (
    ACCESS_COOKIE_NAME,
    CSRF_COOKIE_NAME,
    decode_access_token,
)
from app.db.database import get_db
from app.db.models import StudioUser, StudioWorkspace, WorkspaceMember
from app.services.file_storage import validate_workspace_id


@dataclass
class StudioAuthContext:
    user: Optional[StudioUser]
    user_id: Optional[str]
    workspace_id: str
    role: str
    via_cookie: bool


def _extract_bearer_token(authorization: Optional[str]) -> Optional[str]:
    if not authorization:
        return None
    parts = authorization.strip().split(" ", 1)
    if len(parts) == 2 and parts[0].lower() == "bearer" and parts[1].strip():
        return parts[1].strip()
    return None


def get_optional_studio_user_id(
    authorization: Optional[str] = Header(None, alias="Authorization"),
    access_cookie: Optional[str] = Cookie(None, alias=ACCESS_COOKIE_NAME),
) -> Optional[str]:
    token = _extract_bearer_token(authorization) or access_cookie
    if not token:
        return None
    try:
        payload = decode_access_token(token)
        return str(payload.get("sub") or "") or None
    except HTTPException:
        return None


def require_studio_auth(
    request: Request,
    authorization: Optional[str] = Header(None, alias="Authorization"),
    x_anvil_workspace_id: Optional[str] = Header(None, alias="X-Anvil-Workspace-Id"),
    x_csrf_token: Optional[str] = Header(None, alias="X-CSRF-Token"),
    access_cookie: Optional[str] = Cookie(None, alias=ACCESS_COOKIE_NAME),
    csrf_cookie: Optional[str] = Cookie(None, alias=CSRF_COOKIE_NAME),
    db: Session = Depends(get_db),
) -> StudioAuthContext:
    """Authenticate Studio request and verify server-side workspace membership.

    Production always fails closed without valid credentials.
    An explicit dev-only header bypass may only operate when AUTH_DEV_ALLOW_HEADER_BYPASS=True
    in non-production environments.
    """
    bearer = _extract_bearer_token(authorization)
    token = bearer or access_cookie
    via_cookie = bool(access_cookie and not bearer)

    if token:
        if via_cookie and request.method.upper() in ("POST", "PUT", "PATCH", "DELETE"):
            if not x_csrf_token or not csrf_cookie or not hmac.compare_digest(x_csrf_token, csrf_cookie):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="CSRF verification failed for cookie-authenticated request.",
                )

        payload = decode_access_token(token)
        user_id = str(payload["sub"])
        user = (
            db.query(StudioUser)
            .filter(
                StudioUser.id == user_id,
                StudioUser.is_active.is_(True),
                StudioUser.account_status == "active",
            )
            .first()
        )
        if not user:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Authenticated user account not found or inactive.",
                headers={"WWW-Authenticate": "Bearer"},
            )

        if x_anvil_workspace_id and x_anvil_workspace_id.strip():
            req_ws = validate_workspace_id(x_anvil_workspace_id)
            membership = (
                db.query(WorkspaceMember)
                .filter(WorkspaceMember.workspace_id == req_ws, WorkspaceMember.user_id == user.id)
                .first()
            )
            if not membership:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Access denied: you are not a member of the requested workspace.",
                )
            workspace_id = req_ws
            ws_role = membership.role
        else:
            membership = (
                db.query(WorkspaceMember)
                .filter(WorkspaceMember.user_id == user.id)
                .order_by(WorkspaceMember.created_at.asc())
                .first()
            )
            if not membership:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="No workspace membership exists for this account.",
                )
            workspace_id = membership.workspace_id
            ws_role = membership.role

        effective_role = user.role if user.role in ("instructor", "admin") else ws_role
        return StudioAuthContext(
            user=user,
            user_id=user.id,
            workspace_id=workspace_id,
            role=effective_role,
            via_cookie=via_cookie,
        )

    # Explicit development-only bypass (strictly disabled in production & staging, and off by default)
    if (
        settings.AUTH_DEV_ALLOW_HEADER_BYPASS
        and not settings.is_production
        and x_anvil_workspace_id
        and x_anvil_workspace_id.strip()
    ):
        ws = validate_workspace_id(x_anvil_workspace_id)
        return StudioAuthContext(
            user=None,
            user_id=None,
            workspace_id=ws,
            role="owner",
            via_cookie=False,
        )

    raise HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Authentication required for AI Exam Studio.",
        headers={"WWW-Authenticate": "Bearer"},
    )
