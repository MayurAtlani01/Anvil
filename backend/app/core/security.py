import base64
from datetime import datetime, timedelta, timezone
import hashlib
import hmac
import re
import secrets
from typing import Any, Dict, Optional
import bcrypt
import jwt

from app.core.config import settings

try:
    from argon2 import PasswordHasher
    from argon2.exceptions import VerifyMismatchError

    _argon2_hasher: Optional[PasswordHasher] = PasswordHasher(
        time_cost=2,
        memory_cost=65536,
        parallelism=2,
    )
except ImportError:
    _argon2_hasher = None
    VerifyMismatchError = Exception  # type: ignore


def validate_password_strength(password: str) -> Optional[str]:
    if not password or len(password) < 8:
        return "Password must be at least 8 characters long."
    if not re.search(r"[A-Za-z]", password) or not re.search(r"[0-9]", password):
        return "Password must include at least one letter and one number."
    return None


def hash_password(password: str) -> str:
    """Hash a plaintext password using Argon2id (or bcrypt fallback if argon2-cffi is unavailable)."""
    if _argon2_hasher is not None:
        return _argon2_hasher.hash(password)
    salt = bcrypt.gensalt(rounds=12)
    return bcrypt.hashpw(password.encode("utf-8"), salt).decode("utf-8")


def verify_password(plain_password: str, hashed_password: str) -> bool:
    """Verify a plaintext password against Argon2id or legacy bcrypt hash."""
    if not hashed_password:
        return False
    try:
        if hashed_password.startswith("$argon2"):
            if _argon2_hasher is None:
                return False
            return bool(_argon2_hasher.verify(hashed_password, plain_password))
        return bcrypt.checkpw(plain_password.encode("utf-8"), hashed_password.encode("utf-8"))
    except (VerifyMismatchError, Exception):
        return False


def _get_signing_key() -> str:
    key = (settings.SECRET_KEY or "").strip()
    if not key:
        if settings.ENVIRONMENT == "production":
            raise RuntimeError("SECRET_KEY must be configured in production.")
        return "anvil-dev-ephemeral-secret-key-do-not-use-in-prod"
    return key


def create_access_token(
    subject: str,
    anvil_id: str,
    platform: str = "website",
    expires_delta: Optional[timedelta] = None,
) -> str:
    """Create a short-lived signed JWT access token."""
    now = datetime.now(timezone.utc)
    expire = now + (expires_delta or timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES))
    payload: Dict[str, Any] = {
        "sub": str(subject),
        "anvil_id": anvil_id,
        "platform": platform,
        "jti": secrets.token_hex(12),
        "iat": now,
        "exp": expire,
    }
    return jwt.encode(payload, _get_signing_key(), algorithm=settings.ALGORITHM)


def decode_access_token(token: str) -> Optional[Dict[str, Any]]:
    """Decode and validate a JWT access token."""
    try:
        return jwt.decode(token, _get_signing_key(), algorithms=[settings.ALGORITHM])
    except (jwt.PyJWTError, Exception):
        return None


def generate_opaque_token(nbytes: int = 48) -> str:
    return secrets.token_urlsafe(nbytes)


def hash_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def verify_pkce_s256(code_verifier: str, code_challenge: str) -> bool:
    """Verify PKCE S256 challenge: BASE64URL(SHA256(code_verifier)) == code_challenge."""
    if not code_verifier or not code_challenge:
        return False
    digest = hashlib.sha256(code_verifier.encode("ascii")).digest()
    computed = base64.urlsafe_b64encode(digest).rstrip(b"=").decode("ascii")
    return hmac.compare_digest(computed, code_challenge)
