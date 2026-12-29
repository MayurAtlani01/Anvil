from datetime import datetime, timedelta, timezone
import re
import secrets
from typing import List, Optional
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, Response, status
from fastapi.responses import JSONResponse
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.origins import EXTENSION_CLIENT_ID, is_allowed_redirect_uri
from app.core.rate_limit import rate_limit
from app.core.security import (
    create_access_token,
    generate_opaque_token,
    hash_password,
    hash_token,
    is_valid_code_challenge,
    password_needs_rehash,
    validate_password_strength,
    verify_password,
    verify_pkce_s256,
)
from app.db.database import get_db
from app.db.models import (
    AuthorizationCode,
    EmailVerificationToken,
    PasswordResetToken,
    RefreshToken,
    User,
    UserProfile,
    generate_anvil_id,
)
from app.dependencies.auth import (
    ACCESS_COOKIE,
    REFRESH_COOKIE,
    get_current_user,
    reject_cross_site_cookie_use,
)
from app.schemas.auth import (
    AuthorizeRequest,
    AuthorizeResponse,
    ForgotPasswordRequest,
    LogoutRequest,
    RefreshRequest,
    ResendVerificationRequest,
    ResetPasswordRequest,
    SessionResponse,
    TokenExchangeRequest,
    TokenResponse,
    UserCreate,
    UserLogin,
    UserResponse,
    VerifyEmailRequest,
)
from app.services import email_service

router = APIRouter(prefix="/api/auth", tags=["Authentication"])

EMAIL_REGEX = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")


def _to_utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


def _cookie_policy() -> dict:
    # The production website and API are on different sites, which requires SameSite=None; Secure.
    prod = settings.is_production
    return {"httponly": True, "secure": prod, "samesite": "none" if prod else "lax"}


def _set_auth_cookies(response: Response, access_token: str, refresh_token: str) -> None:
    response.set_cookie(
        key=ACCESS_COOKIE,
        value=access_token,
        max_age=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        path="/",
        **_cookie_policy(),
    )
    response.set_cookie(
        key=REFRESH_COOKIE,
        value=refresh_token,
        max_age=settings.REFRESH_TOKEN_EXPIRE_DAYS * 86400,
        path="/api/auth",
        **_cookie_policy(),
    )


def _clear_auth_cookies(response: Response) -> None:
    # Attributes must match the originals or browsers ignore the deletion on cross-site responses.
    response.delete_cookie(ACCESS_COOKIE, path="/", **_cookie_policy())
    response.delete_cookie(REFRESH_COOKIE, path="/api/auth", **_cookie_policy())


def _refresh_denied(detail: str) -> JSONResponse:
    """401 that also clears cookies (headers set on `response` are lost when raising)."""
    denied = JSONResponse(status_code=status.HTTP_401_UNAUTHORIZED, content={"detail": detail})
    _clear_auth_cookies(denied)
    return denied


def _revoke_sessions(db: Session, **filters) -> None:
    """Revoke every live refresh token matching the filters (does not commit)."""
    db.query(RefreshToken).filter_by(**filters).filter(RefreshToken.revoked_at.is_(None)).update(
        {"revoked_at": datetime.now(timezone.utc)}, synchronize_session=False
    )


def _issue_session_tokens(
    db: Session,
    user: User,
    platform: str,
    device_info: Optional[str] = None,
    family_id: Optional[str] = None,
) -> tuple[str, str]:
    """Create an access token and refresh token. The token family is the session."""
    family_id = family_id or secrets.token_hex(16)
    access_token = create_access_token(
        subject=user.id,
        anvil_id=user.anvil_id,
        session_id=family_id,
        platform=platform,
    )
    raw_refresh = generate_opaque_token(48)
    db.add(
        RefreshToken(
            user_id=user.id,
            token_hash=hash_token(raw_refresh),
            family_id=family_id,
            platform=platform,
            device_info=(device_info or "")[:255] or None,
            expires_at=datetime.now(timezone.utc) + timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS),
        )
    )
    return access_token, raw_refresh


def _issue_verification_token(db: Session, user: User) -> str:
    raw = generate_opaque_token(32)
    db.add(
        EmailVerificationToken(
            user_id=user.id,
            token_hash=hash_token(raw),
            expires_at=datetime.now(timezone.utc) + timedelta(hours=24),
        )
    )
    return raw


@router.post(
    "/register",
    response_model=UserResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(rate_limit("register", max_requests=10, window_seconds=60))],
)
def register_user(
    user_in: UserCreate,
    background: BackgroundTasks,
    db: Session = Depends(get_db),
):
    """Register a new central ANVIL ID account."""
    normalized_email = user_in.email.lower().strip()
    if len(normalized_email) > 255 or not EMAIL_REGEX.match(normalized_email):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Please enter a valid email address.",
        )

    strength_err = validate_password_strength(user_in.password)
    if strength_err:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=strength_err)

    duplicate = HTTPException(
        status_code=status.HTTP_409_CONFLICT,
        detail="An account with this email already exists.",
    )
    if db.query(User.id).filter(User.email == normalized_email).first():
        raise duplicate

    anvil_id = generate_anvil_id()
    while db.query(User.id).filter(User.anvil_id == anvil_id).first():
        anvil_id = generate_anvil_id()

    full_name = (user_in.full_name or "").strip()[:255]
    user = User(
        anvil_id=anvil_id,
        email=normalized_email,
        hashed_password=hash_password(user_in.password),
        full_name=full_name,
        is_active=True,
        email_verified=False,
    )
    db.add(user)
    try:
        db.flush()
    except IntegrityError:
        # A simultaneous registration won the race; the unique index is the final arbiter.
        db.rollback()
        raise duplicate from None

    db.add(UserProfile(user_id=user.id, display_name=full_name or normalized_email.split("@")[0]))
    raw_verify = _issue_verification_token(db, user)
    db.commit()
    db.refresh(user)

    email_service.dispatch(background, email_service.send_verification_email, user.email, raw_verify)
    return user


@router.post(
    "/login",
    response_model=TokenResponse,
    dependencies=[Depends(rate_limit("login", max_requests=15, window_seconds=60))],
)
def login_user(
    credentials: UserLogin,
    response: Response,
    db: Session = Depends(get_db),
):
    """Authenticate user against central ANVIL ID and issue access + refresh tokens."""
    normalized_email = credentials.email.lower().strip()
    user = db.query(User).filter(User.email == normalized_email).first()
    if not verify_password(credentials.password, user.hashed_password if user else None):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect email or password.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="User account is deactivated.",
        )

    if password_needs_rehash(user.hashed_password):
        user.hashed_password = hash_password(credentials.password)

    platform = credentials.platform if credentials.platform in ("website", "extension") else "website"
    access_token, raw_refresh = _issue_session_tokens(
        db=db,
        user=user,
        platform=platform,
        device_info=credentials.device_info,
    )
    db.commit()

    if platform == "website":
        _set_auth_cookies(response, access_token, raw_refresh)

    return TokenResponse(
        access_token=access_token,
        refresh_token=raw_refresh if platform == "extension" else None,
        token_type="bearer",
        expires_in=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        user=UserResponse.model_validate(user),
    )


@router.post(
    "/refresh",
    response_model=TokenResponse,
    dependencies=[Depends(rate_limit("refresh", max_requests=30, window_seconds=60))],
)
def refresh_tokens(
    body: RefreshRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
):
    """Rotate refresh token; revoke entire token family on reuse detection."""
    raw_refresh = body.refresh_token
    if not raw_refresh:
        raw_refresh = request.cookies.get(REFRESH_COOKIE)
        if not raw_refresh:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Refresh token required.")
        reject_cross_site_cookie_use(request)

    rt = db.query(RefreshToken).filter(RefreshToken.token_hash == hash_token(raw_refresh)).first()
    if not rt:
        return _refresh_denied("Invalid refresh token.")

    now = datetime.now(timezone.utc)
    if rt.revoked_at is None and _to_utc(rt.expires_at) <= now:
        return _refresh_denied("Refresh token expired.")

    # Claim the token atomically: of two simultaneous requests, exactly one can rotate it.
    claimed = (
        db.query(RefreshToken)
        .filter(RefreshToken.id == rt.id, RefreshToken.revoked_at.is_(None))
        .update({"revoked_at": now}, synchronize_session=False)
    )
    if not claimed:
        # The token was already used or revoked: treat it as stolen and end the whole session.
        _revoke_sessions(db, family_id=rt.family_id)
        db.commit()
        return _refresh_denied("Refresh token reuse detected.")

    user = db.query(User).filter(User.id == rt.user_id).first()
    if not user or not user.is_active:
        db.commit()
        return _refresh_denied("User account inactive.")

    new_access, new_refresh = _issue_session_tokens(
        db=db,
        user=user,
        platform=rt.platform,
        device_info=rt.device_info,
        family_id=rt.family_id,
    )
    db.commit()

    if rt.platform == "website":
        _set_auth_cookies(response, new_access, new_refresh)

    return TokenResponse(
        access_token=new_access,
        refresh_token=new_refresh if rt.platform == "extension" else None,
        token_type="bearer",
        expires_in=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        user=UserResponse.model_validate(user),
    )


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout_current_session(
    request: Request,
    response: Response,
    body: Optional[LogoutRequest] = None,
    db: Session = Depends(get_db),
):
    """End the current session and clear cookies. Its access tokens stop working immediately."""
    raw_refresh = body.refresh_token if body else None
    if not raw_refresh:
        raw_refresh = request.cookies.get(REFRESH_COOKIE)
        if raw_refresh:
            reject_cross_site_cookie_use(request)
    if raw_refresh:
        rt = db.query(RefreshToken).filter(RefreshToken.token_hash == hash_token(raw_refresh)).first()
        if rt:
            _revoke_sessions(db, family_id=rt.family_id)
            db.commit()

    _clear_auth_cookies(response)


@router.post("/logout-all", status_code=status.HTTP_204_NO_CONTENT)
def logout_all_sessions(
    response: Response,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """End every website and extension session for the current user."""
    _revoke_sessions(db, user_id=current_user.id)
    db.commit()
    _clear_auth_cookies(response)


@router.get("/me", response_model=UserResponse)
def get_current_user_profile(current_user: User = Depends(get_current_user)):
    """Retrieve current authenticated user's ANVIL ID and profile."""
    return current_user


@router.get("/sessions", response_model=List[SessionResponse])
def list_active_sessions(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """List active refresh-token sessions for the current user."""
    now = datetime.now(timezone.utc)
    current_sid = request.state.auth_payload["sid"]
    sessions = (
        db.query(RefreshToken)
        .filter(
            RefreshToken.user_id == current_user.id,
            RefreshToken.revoked_at.is_(None),
            RefreshToken.expires_at > now,
        )
        .order_by(RefreshToken.created_at.desc())
        .all()
    )
    return [
        SessionResponse.model_validate(s).model_copy(update={"is_current": s.family_id == current_sid})
        for s in sessions
    ]


@router.post(
    "/verify-email",
    dependencies=[Depends(rate_limit("verify_email", max_requests=10, window_seconds=60))],
)
def verify_email(body: VerifyEmailRequest, db: Session = Depends(get_db)):
    token_hash = hash_token(body.token)
    evt = db.query(EmailVerificationToken).filter(EmailVerificationToken.token_hash == token_hash).first()
    now = datetime.now(timezone.utc)
    if not evt or evt.used_at is not None or _to_utc(evt.expires_at) <= now:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid or expired verification token.")

    user = db.query(User).filter(User.id == evt.user_id).first()
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")

    user.email_verified = True
    evt.used_at = now
    db.commit()
    return {"verified": True, "anvilId": user.anvil_id}


@router.post(
    "/resend-verification",
    dependencies=[Depends(rate_limit("resend_verification", max_requests=5, window_seconds=60))],
)
def resend_verification(
    body: ResendVerificationRequest,
    background: BackgroundTasks,
    db: Session = Depends(get_db),
):
    normalized = body.email.lower().strip()
    user = db.query(User).filter(User.email == normalized).first()
    if user and user.is_active and not user.email_verified:
        raw_verify = _issue_verification_token(db, user)
        db.commit()
        email_service.dispatch(background, email_service.send_verification_email, user.email, raw_verify)
    return {"message": "If an unverified account exists for that email, verification instructions have been sent."}


@router.post(
    "/forgot-password",
    dependencies=[Depends(rate_limit("forgot_password", max_requests=5, window_seconds=60))],
)
def forgot_password(
    body: ForgotPasswordRequest,
    background: BackgroundTasks,
    db: Session = Depends(get_db),
):
    normalized = body.email.lower().strip()
    user = db.query(User).filter(User.email == normalized).first()
    if user and user.is_active:
        raw_reset = generate_opaque_token(32)
        prt = PasswordResetToken(
            user_id=user.id,
            token_hash=hash_token(raw_reset),
            expires_at=datetime.now(timezone.utc) + timedelta(minutes=30),
        )
        db.add(prt)
        db.commit()
        email_service.dispatch(background, email_service.send_password_reset_email, user.email, raw_reset)
    return {"message": "If an account exists for that email, password reset instructions have been sent."}


@router.post(
    "/reset-password",
    dependencies=[Depends(rate_limit("reset_password", max_requests=10, window_seconds=60))],
)
def reset_password(body: ResetPasswordRequest, db: Session = Depends(get_db)):
    strength_err = validate_password_strength(body.new_password)
    if strength_err:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=strength_err)

    token_hash = hash_token(body.token)
    prt = db.query(PasswordResetToken).filter(PasswordResetToken.token_hash == token_hash).first()
    now = datetime.now(timezone.utc)
    if not prt or prt.used_at is not None or _to_utc(prt.expires_at) <= now:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid or expired reset token.")

    user = db.query(User).filter(User.id == prt.user_id).first()
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")

    user.hashed_password = hash_password(body.new_password)
    # Spend every outstanding reset link and end all sessions.
    db.query(PasswordResetToken).filter(
        PasswordResetToken.user_id == user.id,
        PasswordResetToken.used_at.is_(None),
    ).update({"used_at": now}, synchronize_session=False)
    _revoke_sessions(db, user_id=user.id)
    db.commit()
    return {"message": "Password reset successfully."}


@router.post("/authorize", response_model=AuthorizeResponse)
def issue_authorization_code(
    body: AuthorizeRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Issue a short-lived, single-use PKCE-bound authorization code for Chrome extension handoff."""
    if request.state.auth_payload.get("platform") != "website":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="A website session is required.")
    if body.client_id != EXTENSION_CLIENT_ID or not is_allowed_redirect_uri(body.redirect_uri):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Unknown client or redirect_uri.")
    if body.code_challenge_method != "S256" or not is_valid_code_challenge(body.code_challenge):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="PKCE S256 code_challenge is required.")

    raw_code = generate_opaque_token(32)
    ac = AuthorizationCode(
        code_hash=hash_token(raw_code),
        user_id=current_user.id,
        client_id=body.client_id,
        redirect_uri=body.redirect_uri,
        code_challenge=body.code_challenge,
        code_challenge_method="S256",
        state=body.state,
        expires_at=datetime.now(timezone.utc) + timedelta(minutes=settings.AUTH_CODE_EXPIRE_MINUTES),
    )
    db.add(ac)
    db.commit()

    return AuthorizeResponse(code=raw_code, state=body.state, redirect_uri=body.redirect_uri)


@router.post(
    "/token",
    response_model=TokenResponse,
    dependencies=[Depends(rate_limit("token_exchange", max_requests=20, window_seconds=60))],
)
def exchange_authorization_code(body: TokenExchangeRequest, db: Session = Depends(get_db)):
    """Exchange a single-use PKCE authorization code for extension access + refresh tokens."""
    code_hash = hash_token(body.code)
    ac = db.query(AuthorizationCode).filter(AuthorizationCode.code_hash == code_hash).first()
    now = datetime.now(timezone.utc)

    invalid_code = HTTPException(
        status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid or expired authorization code."
    )
    if not ac or _to_utc(ac.expires_at) <= now:
        raise invalid_code

    if ac.client_id != body.client_id or ac.redirect_uri != body.redirect_uri:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Client or redirect_uri mismatch.")

    if not verify_pkce_s256(body.code_verifier, ac.code_challenge):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="PKCE verification failed.")

    user = db.query(User).filter(User.id == ac.user_id).first()
    if not user or not user.is_active:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User account inactive.")

    # Claim the code atomically so it can be exchanged only once.
    claimed = (
        db.query(AuthorizationCode)
        .filter(AuthorizationCode.id == ac.id, AuthorizationCode.consumed_at.is_(None))
        .update({"consumed_at": now}, synchronize_session=False)
    )
    if not claimed:
        # Replayed code: also end the session created by its first use (RFC 6749, 4.1.2).
        _revoke_sessions(db, family_id=ac.id)
        db.commit()
        raise invalid_code

    access_token, raw_refresh = _issue_session_tokens(
        db=db,
        user=user,
        platform="extension",
        device_info="Chrome Extension",
        family_id=ac.id,
    )
    db.commit()

    return TokenResponse(
        access_token=access_token,
        refresh_token=raw_refresh,
        token_type="bearer",
        expires_in=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        user=UserResponse.model_validate(user),
    )


@router.get("/oauth/{provider}/url")
def get_oauth_authorization_url(provider: str):
    """Return OAuth authorization URL if provider credentials are configured; otherwise 503."""
    if provider not in ("google", "github"):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Unsupported OAuth provider.")

    if provider == "google" and not (settings.GOOGLE_CLIENT_ID and settings.GOOGLE_CLIENT_SECRET):
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Google OAuth is not configured on the backend.",
        )
    if provider == "github" and not (settings.GITHUB_CLIENT_ID and settings.GITHUB_CLIENT_SECRET):
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="GitHub OAuth is not configured on the backend.",
        )

    state = generate_opaque_token(24)
    redirect_uri = f"{settings.FRONTEND_URL.rstrip('/')}/oauth/{provider}/callback"
    if provider == "google":
        url = (
            "https://accounts.google.com/o/oauth2/v2/auth"
            f"?client_id={settings.GOOGLE_CLIENT_ID}&redirect_uri={redirect_uri}"
            f"&response_type=code&scope=openid%20email%20profile&state={state}"
        )
    else:
        url = (
            "https://github.com/login/oauth/authorize"
            f"?client_id={settings.GITHUB_CLIENT_ID}&redirect_uri={redirect_uri}"
            f"&scope=user:email&state={state}"
        )
    return {"url": url, "state": state}
