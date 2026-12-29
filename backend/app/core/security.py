import base64
from datetime import datetime, timedelta, timezone
import hashlib
import hmac
import re
import secrets
from typing import Any, Dict, Optional

# Required, not optional: a missing package must fail at startup instead of silently
# downgrading new passwords to bcrypt.
from argon2 import PasswordHasher
from argon2.exceptions import Argon2Error, InvalidHashError
import bcrypt
import jwt

from app.core.config import settings

ACCESS_TOKEN_TYPE = "access"
MAX_PASSWORD_LENGTH = 128

# argon2-cffi hashes with Argon2id by default.
_hasher = PasswordHasher(time_cost=2, memory_cost=65536, parallelism=2)
# Verified when an account does not exist, so response time does not reveal which emails do.
_DUMMY_HASH = _hasher.hash(secrets.token_urlsafe(16))

_PKCE_VERIFIER = re.compile(r"^[A-Za-z0-9\-._~]{43,128}$")
_PKCE_CHALLENGE = re.compile(r"^[A-Za-z0-9\-_]{43}$")


def validate_password_strength(password: str) -> Optional[str]:
    if not password or len(password) < 8:
        return "Password must be at least 8 characters long."
    if len(password) > MAX_PASSWORD_LENGTH:
        return f"Password must be at most {MAX_PASSWORD_LENGTH} characters long."
    if not re.search(r"[A-Za-z]", password) or not re.search(r"[0-9]", password):
        return "Password must include at least one letter and one number."
    return None


def hash_password(password: str) -> str:
    """Hash a plaintext password using Argon2id."""
    return _hasher.hash(password)


def verify_password(plain_password: str, hashed_password: Optional[str]) -> bool:
    """Verify a password against an Argon2id hash or a legacy bcrypt hash."""
    if len(plain_password) > MAX_PASSWORD_LENGTH:
        return False
    try:
        if not hashed_password:
            _hasher.verify(_DUMMY_HASH, plain_password)
            return False
        if hashed_password.startswith("$argon2"):
            return _hasher.verify(hashed_password, plain_password)
        # bcrypt only ever used the first 72 bytes; bcrypt 5 raises on longer input.
        return bcrypt.checkpw(plain_password.encode("utf-8")[:72], hashed_password.encode("utf-8"))
    except (Argon2Error, InvalidHashError, ValueError):
        return False


def password_needs_rehash(hashed_password: str) -> bool:
    return not hashed_password.startswith("$argon2id$") or _hasher.check_needs_rehash(hashed_password)


def create_access_token(
    subject: str,
    anvil_id: str,
    session_id: str,
    platform: str = "website",
    expires_delta: Optional[timedelta] = None,
) -> str:
    """Create a short-lived signed JWT bound to a revocable session (`sid`)."""
    now = datetime.now(timezone.utc)
    expire = now + (expires_delta or timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES))
    payload: Dict[str, Any] = {
        "typ": ACCESS_TOKEN_TYPE,
        "sub": str(subject),
        "sid": session_id,
        "anvil_id": anvil_id,
        "platform": platform,
        "jti": secrets.token_hex(12),
        "iat": now,
        "exp": expire,
    }
    return jwt.encode(payload, settings.SECRET_KEY, algorithm=settings.ALGORITHM)


def decode_access_token(token: str) -> Optional[Dict[str, Any]]:
    """Decode and validate a JWT access token. Returns None if it is invalid or expired."""
    try:
        payload = jwt.decode(
            token,
            settings.SECRET_KEY,
            algorithms=[settings.ALGORITHM],
            options={"require": ["exp", "sub", "sid"]},
        )
    except jwt.PyJWTError:
        return None
    return payload if payload.get("typ") == ACCESS_TOKEN_TYPE else None


def generate_opaque_token(nbytes: int = 48) -> str:
    return secrets.token_urlsafe(nbytes)


def hash_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def is_valid_code_challenge(code_challenge: str) -> bool:
    return bool(_PKCE_CHALLENGE.match(code_challenge or ""))


def verify_pkce_s256(code_verifier: str, code_challenge: str) -> bool:
    """Verify PKCE S256 challenge: BASE64URL(SHA256(code_verifier)) == code_challenge."""
    if not _PKCE_VERIFIER.match(code_verifier or "") or not code_challenge:
        return False
    digest = hashlib.sha256(code_verifier.encode("ascii")).digest()
    computed = base64.urlsafe_b64encode(digest).rstrip(b"=").decode("ascii")
    return hmac.compare_digest(computed, code_challenge)


def hash_client_ip(ip_addr: Optional[str]) -> str:
    """Keyed hash, so usage limits can tell callers apart without storing their address."""
    raw = (ip_addr or "unknown").strip()
    return hashlib.sha256(f"{raw}:{settings.SECRET_KEY}".encode("utf-8")).hexdigest()[:24]
