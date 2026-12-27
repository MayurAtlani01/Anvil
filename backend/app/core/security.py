import base64
from datetime import datetime, timedelta, timezone
import hashlib
import hmac
import json
import secrets
from typing import Any, Dict, Optional
from fastapi import HTTPException, status

try:
    from argon2 import PasswordHasher  # type: ignore[import-not-found]
    from argon2.exceptions import VerifyMismatchError, InvalidHashError  # type: ignore[import-not-found]

    _argon2_hasher: Optional[Any] = PasswordHasher(time_cost=2, memory_cost=65536, parallelism=2)
except ImportError:
    _argon2_hasher = None

from app.core.config import settings

ACCESS_COOKIE_NAME = "anvil_studio_access"
REFRESH_COOKIE_NAME = "anvil_studio_refresh"
CSRF_COOKIE_NAME = "anvil_studio_csrf"

SCRYPT_N = 16384
SCRYPT_R = 8
SCRYPT_P = 1


def hash_password(password: str) -> str:
    """Hash a plaintext password using Argon2id when installed, otherwise memory-hard RFC 7914 scrypt."""
    if _argon2_hasher is not None:
        return str(_argon2_hasher.hash(password))
    salt = secrets.token_bytes(16)
    derived = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt,
        n=SCRYPT_N,
        r=SCRYPT_R,
        p=SCRYPT_P,
        dklen=32,
    )
    return f"scrypt${SCRYPT_N}${SCRYPT_R}${SCRYPT_P}${_b64url_encode(salt)}${_b64url_encode(derived)}"


def verify_password(password: str, password_hash: str) -> bool:
    """Verify a plaintext password against stored Argon2id or scrypt hash using constant-time comparison."""
    if not password_hash:
        return False
    if password_hash.startswith("$argon2"):
        if _argon2_hasher is None:
            return False
        try:
            return bool(_argon2_hasher.verify(password_hash, password))
        except (VerifyMismatchError, InvalidHashError, Exception):
            return False
    if password_hash.startswith("scrypt$"):
        try:
            _, n_s, r_s, p_s, salt_b64, hash_b64 = password_hash.split("$", 5)
            salt = _b64url_decode(salt_b64)
            expected = _b64url_decode(hash_b64)
            actual = hashlib.scrypt(
                password.encode("utf-8"),
                salt=salt,
                n=int(n_s),
                r=int(r_s),
                p=int(p_s),
                dklen=len(expected),
            )
            return hmac.compare_digest(actual, expected)
        except Exception:
            return False
    return False


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(data: str) -> bytes:
    pad = "=" * (-len(data) % 4)
    return base64.urlsafe_b64decode((data + pad).encode("ascii"))


def _get_signing_key() -> bytes:
    secret = (settings.AUTH_SECRET_KEY or "").strip()
    if len(secret) < 16:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Authentication signing key is not configured.",
        )
    return secret.encode("utf-8")


def create_access_token(user_id: str, email: str, role: str) -> str:
    """Create a short-lived HMAC-SHA256 JWT access token."""
    now = datetime.now(timezone.utc)
    exp = now + timedelta(minutes=max(1, settings.ACCESS_TOKEN_EXPIRE_MINUTES))
    header = {"alg": "HS256", "typ": "JWT"}
    payload = {
        "sub": user_id,
        "email": email,
        "role": role,
        "iat": int(now.timestamp()),
        "exp": int(exp.timestamp()),
        "jti": secrets.token_hex(12),
    }
    h_b64 = _b64url_encode(json.dumps(header, separators=(",", ":")).encode("utf-8"))
    p_b64 = _b64url_encode(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    signing_input = f"{h_b64}.{p_b64}".encode("ascii")
    sig = hmac.new(_get_signing_key(), signing_input, hashlib.sha256).digest()
    return f"{h_b64}.{p_b64}.{_b64url_encode(sig)}"


def decode_access_token(token: str) -> Dict[str, Any]:
    """Decode and validate signature + expiration of a JWT access token."""
    try:
        parts = token.strip().split(".")
        if len(parts) != 3:
            raise ValueError("Malformed token")
        h_b64, p_b64, sig_b64 = parts
        signing_input = f"{h_b64}.{p_b64}".encode("ascii")
        expected_sig = hmac.new(_get_signing_key(), signing_input, hashlib.sha256).digest()
        provided_sig = _b64url_decode(sig_b64)
        if not hmac.compare_digest(expected_sig, provided_sig):
            raise ValueError("Invalid token signature")
        payload = json.loads(_b64url_decode(p_b64).decode("utf-8"))
        exp = int(payload.get("exp") or 0)
        if datetime.now(timezone.utc).timestamp() >= exp:
            raise ValueError("Token expired")
        if not payload.get("sub"):
            raise ValueError("Missing subject")
        return payload
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired access credentials.",
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc


def generate_refresh_token() -> str:
    return secrets.token_urlsafe(48)


def hash_token_sha256(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def generate_csrf_token() -> str:
    return secrets.token_urlsafe(32)


def hash_client_ip(ip_addr: Optional[str]) -> str:
    raw = (ip_addr or "unknown").strip()
    return hashlib.sha256(f"{raw}:{settings.AUTH_SECRET_KEY}".encode("utf-8")).hexdigest()[:24]
