"""Which browser origins and extension redirect URIs this API trusts."""
import re
from typing import List, Optional

from app.core.config import settings

EXTENSION_CLIENT_ID = "anvil-chrome-extension"
_ANY_EXTENSION = r"[a-p]{32}"


def _extension_id_pattern() -> Optional[str]:
    if settings.EXTENSION_IDS:
        return "(?:" + "|".join(settings.EXTENSION_IDS) + ")"
    # Unpacked extensions get a machine-specific ID, so development accepts any of them.
    return None if settings.is_production else _ANY_EXTENSION


def allowed_origins() -> List[str]:
    return list(settings.CORS_ORIGINS)


def extension_origin_regex() -> Optional[str]:
    ids = _extension_id_pattern()
    return rf"^chrome-extension://{ids}$" if ids else None


def is_allowed_origin(origin: str) -> bool:
    regex = extension_origin_regex()
    return origin in settings.CORS_ORIGINS or bool(regex and re.match(regex, origin))


def is_allowed_redirect_uri(uri: str) -> bool:
    """Only the exact callback produced by chrome.identity.getRedirectURL('anvil-auth')."""
    ids = _extension_id_pattern()
    return bool(ids and re.fullmatch(rf"https://{ids}\.chromiumapp\.org/anvil-auth", uri))
