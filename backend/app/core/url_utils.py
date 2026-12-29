"""Canonical HTTP(S) URL validation and normalization helpers."""

import re
from typing import Optional
from urllib.parse import urlsplit

from sqlalchemy import or_

_INTERNAL_URL = re.compile(r"^anvil://[A-Za-z0-9_\-./]+$")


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


def matches_page(column, raw_url: str):
    """SQL condition for rows saved on this page.

    Query, fragment and a trailing slash are ignored. The path must be the same: unlike a plain
    "contains", clearing /page never touches /page/sub.
    """
    clean = normalize_http_url(raw_url)
    bases = {clean, clean.rstrip("/"), clean.rstrip("/") + "/"}
    conditions = [column.in_(sorted(bases))]
    for base in sorted(bases):
        conditions += [column.startswith(base + mark, autoescape=True) for mark in ("?", "#")]
    return or_(*conditions)


def clean_saved_url(raw_url: str, allow_internal: bool = False) -> str:
    """Validate a URL that is stored with a user's data and tidy its scheme, host and path.

    The query and fragment are kept: for pages like `watch?v=...` they are the page. Lookups by page
    ignore them (see `matches_page`). `anvil://` links point at items inside the extension.
    """
    trimmed = raw_url.strip() if isinstance(raw_url, str) else ""
    if allow_internal and _INTERNAL_URL.match(trimmed):
        return trimmed
    clean = normalize_http_url(raw_url)
    parts = urlsplit(trimmed)
    if parts.query:
        clean += f"?{parts.query}"
    if parts.fragment:
        clean += f"#{parts.fragment}"
    return clean
