"""Canonical HTTP(S) URL validation and normalization helpers."""

from typing import Optional
from urllib.parse import urlsplit


def normalize_http_url(raw_url: str) -> str:
    """Validate and canonicalize an HTTP(S) URL for exact matching and storage."""
    if not isinstance(raw_url, str):
        raise ValueError("URL must be a non-empty string.")
    trimmed = raw_url.strip()
    if not trimmed:
        raise ValueError("URL must not be empty.")
    if any(ch in trimmed for ch in ("\r", "\n", "\x00")):
        raise ValueError("URL contains invalid control characters.")

    parts = urlsplit(trimmed)
    scheme = parts.scheme.lower()
    if scheme not in ("http", "https"):
        raise ValueError("Only http:// and https:// URLs are supported.")

    hostname = (parts.hostname or "").lower()
    if not hostname:
        raise ValueError("URL must include a valid host.")

    port = parts.port
    if ":" in hostname and not hostname.startswith("["):
        host_port = f"[{hostname}]"
    else:
        host_port = hostname
    if port is not None:
        if not ((scheme == "http" and port == 80) or (scheme == "https" and port == 443)):
            host_port = f"{host_port}:{port}"

    path = parts.path or "/"
    if len(path) > 1:
        path = path.rstrip("/") or "/"

    return f"{scheme}://{host_port}{path}"


def normalize_optional_http_url(raw_url: Optional[str]) -> Optional[str]:
    """Normalize an optional URL query filter; explicit empty/unsafe values raise ValueError."""
    if raw_url is None:
        return None
    return normalize_http_url(raw_url)
