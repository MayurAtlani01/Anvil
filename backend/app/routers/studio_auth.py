from datetime import datetime, timedelta, timezone
import re
from typing import List, Optional
from fastapi import APIRouter, Cookie, Depends, HTTPException, Response, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import (
    ACCESS_COOKIE_NAME,
    CSRF_COOKIE_NAME,
    REFRESH_COOKIE_NAME,
    create_access_token,
    generate_csrf_token,
    generate_refresh_token,
    hash_password,
    hash_token_sha256,
    verify_password,
)
from app.db.database import get_db
from app.db.models import (
    ApplicationAuditLog,
    StudioRefreshToken,
    StudioUser,
    StudioWorkspace,
    UserPreference,
    WorkspaceMember,
    generate_id,
)
from app.dependencies.studio_auth import StudioAuthContext, require_studio_auth
from app.services.rate_limiter import rate_limit

router = APIRouter(prefix="/api/studio/auth", tags=["Studio Authentication"])

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


class StudioRegisterRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: str = Field(..., min_length=5, max_length=255)
    fullName: str = Field(..., min_length=2, max_length=200)
    password: str = Field(..., min_length=8, max_length=128)


class StudioLoginRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: str = Field(..., min_length=5, max_length=255)
    password: str = Field(..., min_length=1, max_length=128)


class StudioRefreshRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    refreshToken: Optional[str] = None


class WorkspaceInfo(BaseModel):
    id: str
    name: str
    role: str


class StudioUserInfo(BaseModel):
    id: str
    anvilId: str
    email: str
    fullName: str
    role: str
    accountStatus: str = "active"


class StudioAuthResponse(BaseModel):
    accessToken: str
    refreshToken: str
    csrfToken: str
    tokenType: str = "bearer"
    expiresInSeconds: int
    user: StudioUserInfo
    workspaceId: str
    workspaces: List[WorkspaceInfo]


def _set_auth_cookies(response: Response, access_token: str, refresh_token: str, csrf_token: str) -> None:
    secure_flag = bool(settings.AUTH_COOKIE_SECURE or settings.is_production)
    samesite = settings.AUTH_COOKIE_SAMESITE.lower()
    if samesite not in ("lax", "strict", "none"):
        samesite = "lax"

    response.set_cookie(
        key=ACCESS_COOKIE_NAME,
        value=access_token,
        httponly=True,
        secure=secure_flag,
        samesite=samesite,  # type: ignore[arg-type]
        max_age=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        path="/api/studio",
    )
    response.set_cookie(
        key=REFRESH_COOKIE_NAME,
        value=refresh_token,
        httponly=True,
        secure=secure_flag,
        samesite=samesite,  # type: ignore[arg-type]
        max_age=settings.REFRESH_TOKEN_EXPIRE_DAYS * 86400,
        path="/api/studio/auth",
    )
    response.set_cookie(
        key=CSRF_COOKIE_NAME,
        value=csrf_token,
        httponly=False,
        secure=secure_flag,
        samesite=samesite,  # type: ignore[arg-type]
        max_age=settings.REFRESH_TOKEN_EXPIRE_DAYS * 86400,
        path="/api/studio",
    )


def _clear_auth_cookies(response: Response) -> None:
    response.delete_cookie(ACCESS_COOKIE_NAME, path="/api/studio")
    response.delete_cookie(REFRESH_COOKIE_NAME, path="/api/studio/auth")
    response.delete_cookie(CSRF_COOKIE_NAME, path="/api/studio")


def _issue_session(
    db: Session,
    response: Response,
    user: StudioUser,
    family_id: Optional[str] = None,
) -> StudioAuthResponse:
    access_token = create_access_token(user.id, user.email, user.role)
    raw_refresh = generate_refresh_token()
    csrf_token = generate_csrf_token()
    fam = family_id or generate_id("fam_")

    db.add(
        StudioRefreshToken(
            user_id=user.id,
            token_hash=hash_token_sha256(raw_refresh),
            family_id=fam,
            expires_at=datetime.now(timezone.utc) + timedelta(days=max(1, settings.REFRESH_TOKEN_EXPIRE_DAYS)),
        )
    )

    memberships = db.query(WorkspaceMember).filter(WorkspaceMember.user_id == user.id).all()
    ws_ids = [m.workspace_id for m in memberships]
    workspaces_map = (
        {w.id: w for w in db.query(StudioWorkspace).filter(StudioWorkspace.id.in_(ws_ids)).all()}
        if ws_ids
        else {}
    )
    ws_list = [
        WorkspaceInfo(
            id=m.workspace_id,
            name=workspaces_map[m.workspace_id].name if m.workspace_id in workspaces_map else "Workspace",
            role=m.role,
        )
        for m in memberships
    ]
    primary_ws = ws_list[0].id if ws_list else generate_id("ws_")

    db.commit()
    _set_auth_cookies(response, access_token, raw_refresh, csrf_token)

    return StudioAuthResponse(
        accessToken=access_token,
        refreshToken=raw_refresh,
        csrfToken=csrf_token,
        expiresInSeconds=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        user=StudioUserInfo(
            id=user.id,
            anvilId=user.anvil_id,
            email=user.email,
            fullName=user.full_name,
            role=user.role,
            accountStatus=getattr(user, "account_status", "active"),
        ),
        workspaceId=primary_ws,
        workspaces=ws_list,
    )


@router.post(
    "/register",
    response_model=StudioAuthResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(rate_limit("auth"))],
)
def register_studio_user(
    body: StudioRegisterRequest,
    response: Response,
    db: Session = Depends(get_db),
):
    email = body.email.strip().lower()
    if not EMAIL_RE.match(email):
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Invalid email address.")

    existing = db.query(StudioUser).filter(StudioUser.email == email).first()
    if existing:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="An account with this email already exists.")

    user = StudioUser(
        email=email,
        full_name=body.fullName.strip(),
        password_hash=hash_password(body.password),
        role="student",
        account_status="active",
        is_active=True,
    )
    db.add(user)
    db.flush()

    db.add(UserPreference(user_id=user.id))

    ws = StudioWorkspace(
        id=generate_id("ws_"),
        name=f"{body.fullName.strip().split()[0]}'s Exam Studio",
        owner_user_id=user.id,
    )
    db.add(ws)
    db.flush()

    db.add(
        WorkspaceMember(
            workspace_id=ws.id,
            user_id=user.id,
            role="owner",
        )
    )
    db.add(
        ApplicationAuditLog(
            actor_user_id=user.id,
            workspace_id=ws.id,
            event_type="user_registered",
            target_type="studio_user",
            target_id=user.id,
        )
    )
    db.flush()
    return _issue_session(db, response, user)


@router.post(
    "/login",
    response_model=StudioAuthResponse,
    dependencies=[Depends(rate_limit("auth"))],
)
def login_studio_user(
    body: StudioLoginRequest,
    response: Response,
    db: Session = Depends(get_db),
):
    email = body.email.strip().lower()
    user = db.query(StudioUser).filter(StudioUser.email == email).first()
    if (
        not user
        or not user.is_active
        or getattr(user, "account_status", "active") != "active"
        or not verify_password(body.password, user.password_hash)
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return _issue_session(db, response, user)


@router.post(
    "/refresh",
    response_model=StudioAuthResponse,
    dependencies=[Depends(rate_limit("auth"))],
)
def refresh_studio_session(
    response: Response,
    body: Optional[StudioRefreshRequest] = None,
    refresh_cookie: Optional[str] = Cookie(None, alias=REFRESH_COOKIE_NAME),
    db: Session = Depends(get_db),
):
    raw_token = (body.refreshToken if body and body.refreshToken else None) or refresh_cookie
    if not raw_token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing refresh token.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    token_hash = hash_token_sha256(raw_token.strip())
    record = db.query(StudioRefreshToken).filter(StudioRefreshToken.token_hash == token_hash).first()
    if not record:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid refresh token.",
        )

    now = datetime.now(timezone.utc)
    # Reuse detection: if an already-revoked refresh token is replayed, revoke the entire token family
    if record.revoked_at is not None:
        db.query(StudioRefreshToken).filter(
            StudioRefreshToken.family_id == record.family_id,
            StudioRefreshToken.revoked_at.is_(None),
        ).update({"revoked_at": now})
        db.commit()
        _clear_auth_cookies(response)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Refresh token reuse detected; session family revoked.",
        )

    expires_at = record.expires_at
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    if expires_at <= now:
        record.revoked_at = now
        db.commit()
        _clear_auth_cookies(response)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Refresh token expired.",
        )

    user = (
        db.query(StudioUser)
        .filter(
            StudioUser.id == record.user_id,
            StudioUser.is_active.is_(True),
            StudioUser.account_status == "active",
        )
        .first()
    )
    if not user:
        _clear_auth_cookies(response)
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Account inactive or suspended.")

    record.revoked_at = now
    db.flush()
    return _issue_session(db, response, user, family_id=record.family_id)


@router.post("/logout", status_code=status.HTTP_200_OK)
def logout_studio_user(
    response: Response,
    body: Optional[StudioRefreshRequest] = None,
    refresh_cookie: Optional[str] = Cookie(None, alias=REFRESH_COOKIE_NAME),
    db: Session = Depends(get_db),
):
    raw_token = (body.refreshToken if body and body.refreshToken else None) or refresh_cookie
    if raw_token:
        token_hash = hash_token_sha256(raw_token.strip())
        rec = db.query(StudioRefreshToken).filter(StudioRefreshToken.token_hash == token_hash).first()
        if rec:
            now = datetime.now(timezone.utc)
            db.query(StudioRefreshToken).filter(
                StudioRefreshToken.family_id == rec.family_id,
                StudioRefreshToken.revoked_at.is_(None),
            ).update({"revoked_at": now})
            db.commit()
    _clear_auth_cookies(response)
    return {"status": "logged_out"}


@router.get("/me")
def get_studio_me(
    auth: StudioAuthContext = Depends(require_studio_auth),
    db: Session = Depends(get_db),
):
    if not auth.user:
        if settings.is_production or not settings.AUTH_DEV_ALLOW_HEADER_BYPASS:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Authentication required for AI Exam Studio.",
                headers={"WWW-Authenticate": "Bearer"},
            )
        return {
            "user": None,
            "workspaceId": auth.workspace_id,
            "workspaces": [{"id": auth.workspace_id, "name": "Dev Workspace", "role": auth.role}],
        }
    memberships = db.query(WorkspaceMember).filter(WorkspaceMember.user_id == auth.user.id).all()
    ws_ids = [m.workspace_id for m in memberships]
    ws_map = {
        w.id: w for w in db.query(StudioWorkspace).filter(StudioWorkspace.id.in_(ws_ids)).all()
    } if ws_ids else {}
    return {
        "user": StudioUserInfo(
            id=auth.user.id,
            anvilId=auth.user.anvil_id,
            email=auth.user.email,
            fullName=auth.user.full_name,
            role=auth.user.role,
            accountStatus=getattr(auth.user, "account_status", "active"),
        ),
        "workspaceId": auth.workspace_id,
        "workspaces": [
            WorkspaceInfo(
                id=m.workspace_id,
                name=ws_map[m.workspace_id].name if m.workspace_id in ws_map else "Workspace",
                role=m.role,
            )
            for m in memberships
        ],
    }
