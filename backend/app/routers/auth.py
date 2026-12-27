from datetime import datetime, timedelta, timezone
import re
import secrets
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.rate_limit import rate_limit
from app.core.security import (
    create_access_token,
    generate_opaque_token,
    hash_password,
    hash_token,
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
from app.dependencies.auth import get_current_user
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

router = APIRouter(prefix="/api/auth", tags=["Authentication"])

EMAIL_REGEX = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")


def _to_utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


def _set_auth_cookies(response: Response, access_token: str, refresh_token: str) -> None:
    is_prod = settings.ENVIRONMENT == "production"
    samesite = "none" if is_prod else "lax"
    response.set_cookie(
        key="anvil_access_token",
        value=access_token,
        httponly=True,
        secure=is_prod,
        samesite=samesite,
        max_age=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        path="/",
    )
    response.set_cookie(
        key="anvil_refresh_token",
        value=refresh_token,
        httponly=True,
        secure=is_prod,
        samesite=samesite,
        max_age=settings.REFRESH_TOKEN_EXPIRE_DAYS * 86400,
        path="/api/auth",
    )


def _clear_auth_cookies(response: Response) -> None:
    response.delete_cookie("anvil_access_token", path="/")
    response.delete_cookie("anvil_refresh_token", path="/api/auth")


def _issue_session_tokens(
    db: Session,
    user: User,
    platform: str,
    device_info: Optional[str] = None,
    family_id: Optional[str] = None,
) -> tuple[str, str]:
    access_token = create_access_token(
        subject=user.id,
        anvil_id=user.anvil_id,
        platform=platform,
    )
    raw_refresh = generate_opaque_token(48)
    rt = RefreshToken(
        user_id=user.id,
        token_hash=hash_token(raw_refresh),
        family_id=family_id or secrets.token_hex(16),
        platform=platform,
        device_info=device_info,
        expires_at=datetime.now(timezone.utc) + timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS),
    )
    db.add(rt)
    return access_token, raw_refresh


@router.post(
    "/register",
    response_model=UserResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(rate_limit("register", max_requests=10, window_seconds=60))],
)
def register_user(user_in: UserCreate, db: Session = Depends(get_db)):
    """Register a new central ANVIL ID account."""
    normalized_email = user_in.email.lower().strip()
    if not EMAIL_REGEX.match(normalized_email):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Please enter a valid email address.",
        )

    strength_err = validate_password_strength(user_in.password)
    if strength_err:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=strength_err)

    existing = db.query(User).filter(User.email == normalized_email).first()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists.",
        )

    anvil_id = generate_anvil_id()
    while db.query(User).filter(User.anvil_id == anvil_id).first():
        anvil_id = generate_anvil_id()

    user = User(
        anvil_id=anvil_id,
        email=normalized_email,
        hashed_password=hash_password(user_in.password),
        full_name=(user_in.full_name or "").strip(),
        is_active=True,
        email_verified=False,
    )
    db.add(user)
    db.flush()

    profile = UserProfile(
        user_id=user.id,
        display_name=user.full_name or normalized_email.split("@")[0],
    )
    db.add(profile)

    raw_verify = generate_opaque_token(32)
    evt = EmailVerificationToken(
        user_id=user.id,
        token_hash=hash_token(raw_verify),
        expires_at=datetime.now(timezone.utc) + timedelta(hours=24),
    )
    db.add(evt)

    db.commit()
    db.refresh(user)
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
    if not user or not user.hashed_password or not verify_password(credentials.password, user.hashed_password):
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
    raw_refresh = body.refresh_token or request.cookies.get("anvil_refresh_token")
    if not raw_refresh:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Refresh token required.")

    token_hash = hash_token(raw_refresh)
    rt = db.query(RefreshToken).filter(RefreshToken.token_hash == token_hash).first()
    if not rt:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid refresh token.")

    now = datetime.now(timezone.utc)
    if rt.revoked_at is not None:
        # Reuse detected: revoke entire family
        db.query(RefreshToken).filter(
            RefreshToken.family_id == rt.family_id,
            RefreshToken.revoked_at.is_(None),
        ).update({"revoked_at": now})
        db.commit()
        _clear_auth_cookies(response)
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Refresh token reuse detected.")

    if _to_utc(rt.expires_at) <= now:
        rt.revoked_at = now
        db.commit()
        _clear_auth_cookies(response)
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Refresh token expired.")

    user = db.query(User).filter(User.id == rt.user_id).first()
    if not user or not user.is_active:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User account inactive.")

    rt.revoked_at = now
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
    body: Optional[LogoutRequest] = None,
    request: Request = None,  # type: ignore
    response: Response = None,  # type: ignore
    db: Session = Depends(get_db),
):
    """Revoke the current session's refresh token and clear cookies."""
    raw_refresh = (body.refresh_token if body else None) or (
        request.cookies.get("anvil_refresh_token") if request else None
    )
    if raw_refresh:
        rt = db.query(RefreshToken).filter(RefreshToken.token_hash == hash_token(raw_refresh)).first()
        if rt and rt.revoked_at is None:
            rt.revoked_at = datetime.now(timezone.utc)
            db.commit()

    if response is not None:
        _clear_auth_cookies(response)
    return None


@router.post("/logout-all", status_code=status.HTTP_204_NO_CONTENT)
def logout_all_sessions(
    response: Response,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Revoke all active website and extension sessions for the current user."""
    now = datetime.now(timezone.utc)
    db.query(RefreshToken).filter(
        RefreshToken.user_id == current_user.id,
        RefreshToken.revoked_at.is_(None),
    ).update({"revoked_at": now})
    db.commit()
    _clear_auth_cookies(response)
    return None


@router.get("/me", response_model=UserResponse)
def get_current_user_profile(current_user: User = Depends(get_current_user)):
    """Retrieve current authenticated user's ANVIL ID and profile."""
    return current_user


@router.get("/sessions", response_model=List[SessionResponse])
def list_active_sessions(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """List active refresh-token sessions for the current user."""
    now = datetime.now(timezone.utc)
    return (
        db.query(RefreshToken)
        .filter(
            RefreshToken.user_id == current_user.id,
            RefreshToken.revoked_at.is_(None),
            RefreshToken.expires_at > now,
        )
        .order_by(RefreshToken.created_at.desc())
        .all()
    )


@router.post("/verify-email")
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
def resend_verification(body: ResendVerificationRequest, db: Session = Depends(get_db)):
    normalized = body.email.lower().strip()
    user = db.query(User).filter(User.email == normalized).first()
    if user and not user.email_verified:
        raw_verify = generate_opaque_token(32)
        evt = EmailVerificationToken(
            user_id=user.id,
            token_hash=hash_token(raw_verify),
            expires_at=datetime.now(timezone.utc) + timedelta(hours=24),
        )
        db.add(evt)
        db.commit()
    return {"message": "If an unverified account exists for that email, verification instructions have been queued."}


@router.post(
    "/forgot-password",
    dependencies=[Depends(rate_limit("forgot_password", max_requests=5, window_seconds=60))],
)
def forgot_password(body: ForgotPasswordRequest, db: Session = Depends(get_db)):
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
    return {"message": "If an account exists for that email, password reset instructions have been queued."}


@router.post("/reset-password")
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
    prt.used_at = now
    db.query(RefreshToken).filter(
        RefreshToken.user_id == user.id,
        RefreshToken.revoked_at.is_(None),
    ).update({"revoked_at": now})
    db.commit()
    return {"message": "Password reset successfully."}


@router.post("/authorize", response_model=AuthorizeResponse)
def issue_authorization_code(
    body: AuthorizeRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Issue a short-lived, single-use PKCE-bound authorization code for Chrome extension handoff."""
    if body.code_challenge_method != "S256" or not body.code_challenge:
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

    if not ac or ac.consumed_at is not None or _to_utc(ac.expires_at) <= now:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid or expired authorization code.")

    if ac.client_id != body.client_id or ac.redirect_uri != body.redirect_uri:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Client or redirect_uri mismatch.")

    if not verify_pkce_s256(body.code_verifier, ac.code_challenge):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="PKCE verification failed.")

    user = db.query(User).filter(User.id == ac.user_id).first()
    if not user or not user.is_active:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User account inactive.")

    ac.consumed_at = now
    access_token, raw_refresh = _issue_session_tokens(
        db=db,
        user=user,
        platform="extension",
        device_info="Chrome Extension",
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
