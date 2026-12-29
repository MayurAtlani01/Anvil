from abc import ABC, abstractmethod
from datetime import datetime, timezone
import hashlib
import logging
import os
from pathlib import Path
import re
import time
from typing import Dict, Iterable, List, Optional
from urllib.parse import quote, urlsplit
import uuid
from fastapi import HTTPException, status
import httpx

from app.core.config import settings

logger = logging.getLogger("anvil.storage")

SAFE_WORKSPACE_RE = re.compile(r"^[a-zA-Z0-9_-]{8,80}$")
SAFE_CATEGORY_RE = re.compile(r"^[a-z0-9_-]{2,40}$")
PDF_MAGIC = b"%PDF-"
_KEY_NAME_RE = re.compile(r"^[0-9a-f]{32}\.pdf$")
_CTRL_AND_HEADER_RE = re.compile(r'[\x00-\x1f\x7f"\\;]+')


def sanitize_download_filename(filename: str, fallback: str = "document.pdf") -> str:
    """Strip path traversal, quotes, semicolons, and CR/LF control bytes from filenames."""
    raw = (filename or "").replace("\\", "/").split("/")[-1]
    cleaned = raw.replace("..", "")
    cleaned = _CTRL_AND_HEADER_RE.sub("", cleaned).strip()
    cleaned = re.sub(r"\s+", " ", cleaned)
    if not cleaned:
        return fallback
    return cleaned[:180]


def build_content_disposition(filename: str, disposition: str = "inline") -> str:
    """Construct a safe RFC 5987 Content-Disposition header preventing header injection."""
    safe_unicode = sanitize_download_filename(filename)
    ascii_fallback = safe_unicode.encode("ascii", "ignore").decode("ascii").strip()
    ascii_fallback = _CTRL_AND_HEADER_RE.sub("", ascii_fallback) or "document.pdf"
    encoded = quote(safe_unicode, safe="")
    mode = "attachment" if disposition == "attachment" else "inline"
    return f"{mode}; filename=\"{ascii_fallback}\"; filename*=UTF-8''{encoded}"
# Security note: Antivirus/ClamAV scanning is not integrated in this repository; uploaded files
# undergo extension, MIME, magic-byte, page-count, encryption, and extracted-text-size checks
# and are stored privately outside public static routes under server-generated UUID keys.


def validate_workspace_id(workspace_id: str) -> str:
    cleaned = (workspace_id or "").strip()
    if not SAFE_WORKSPACE_RE.match(cleaned):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Missing or invalid X-Anvil-Workspace-Id header (must be 8-80 safe characters).",
        )
    return cleaned


def validate_pdf_payload(filename: str, content_type: str | None, raw_bytes: bytes) -> str:
    safe_name = sanitize_download_filename(filename or "document.pdf")
    max_bytes = settings.max_pdf_mb * 1024 * 1024

    if not raw_bytes:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Uploaded file '{safe_name}' is empty.",
        )

    if len(raw_bytes) > max_bytes:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"'{safe_name}' exceeds maximum PDF upload size of {settings.max_pdf_mb} MB.",
        )

    ct = (content_type or "").lower()
    if not safe_name.lower().endswith(".pdf") and ct not in (
        "application/pdf",
        "application/x-pdf",
        "application/octet-stream",
        "",
    ):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid file type for '{safe_name}'. Only PDF files are supported.",
        )

    if not raw_bytes.lstrip()[:10].startswith(PDF_MAGIC):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"'{safe_name}' does not have a valid PDF file header.",
        )

    return safe_name


def new_storage_key(scope: str, category: str) -> str:
    """`<scope>/<category>/<random>.pdf`. The scope is a workspace ID, or a user ID for transient files."""
    owner = validate_workspace_id(scope)
    cat = (category or "resources").strip().lower()
    if not SAFE_CATEGORY_RE.match(cat):
        cat = "resources"
    return f"{owner}/{cat}/{uuid.uuid4().hex}.pdf"


def require_own_key(storage_key: str, scope: str, category: str) -> str:
    """Accept only a key this server issued for the same owner and purpose."""
    prefix = f"{scope}/{category}/"
    if not storage_key.startswith(prefix) or not _KEY_NAME_RE.match(storage_key[len(prefix):]):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid upload reference.")
    return storage_key


class FileStorageBackend(ABC):
    """Private PDF storage: the local disk in development, Cloudinary in production."""

    def create_upload_ticket(self, storage_key: str) -> Optional[Dict[str, object]]:
        """Signed form for a direct browser upload, or None when files must go through the backend."""
        return None

    @abstractmethod
    def list_orphaned_keys(self, known_keys: Iterable[str], prefix: str = "") -> List[str]:
        """Keys under prefix that no database record refers to."""

    @abstractmethod
    def save_pdf(self, workspace_id: str, category: str, raw_bytes: bytes) -> str:
        """Persist PDF bytes and return an opaque storage key."""

    @abstractmethod
    def read_bytes(self, storage_key: str) -> bytes:
        """Read stored bytes for an opaque storage key."""

    @abstractmethod
    def delete(self, storage_key: str) -> None:
        """Delete stored object if it exists."""

    @abstractmethod
    def exists(self, storage_key: str) -> bool:
        """Check whether stored object exists."""


class LocalFileStorageBackend(FileStorageBackend):
    """Private local-filesystem storage adapter with UUID filenames and path-traversal guard."""

    def __init__(self, base_dir: str):
        self.base_path = Path(base_dir).resolve()

    def _resolve_key(self, storage_key: str) -> Path:
        clean_key = storage_key.replace("\\", "/").lstrip("/")
        if ".." in clean_key.split("/"):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid storage key path.",
            )
        target = (self.base_path / clean_key).resolve()
        if not str(target).startswith(str(self.base_path)):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Storage path escaped storage root.",
            )
        return target

    def save_pdf(self, workspace_id: str, category: str, raw_bytes: bytes) -> str:
        key = new_storage_key(workspace_id, category)
        target = self._resolve_key(key)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(raw_bytes)
        return key

    def read_bytes(self, storage_key: str) -> bytes:
        target = self._resolve_key(storage_key)
        if not target.exists():
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Stored PDF file could not be found.",
            )
        return target.read_bytes()

    def delete(self, storage_key: str) -> None:
        if not storage_key:
            return
        try:
            target = self._resolve_key(storage_key)
            if target.exists():
                target.unlink()
        except Exception:
            pass

    def exists(self, storage_key: str) -> bool:
        if not storage_key:
            return False
        try:
            return self._resolve_key(storage_key).exists()
        except Exception:
            return False

    def list_orphaned_keys(self, known_keys: Iterable[str], prefix: str = "") -> List[str]:
        """Identify files inside local storage root no longer referenced in database records."""
        if not self.base_path.exists():
            return []
        known_set = {k.replace("\\", "/").lstrip("/") for k in known_keys if k}
        orphans: List[str] = []
        for path in self.base_path.rglob("*.pdf"):
            rel = path.relative_to(self.base_path).as_posix()
            if rel.startswith(prefix) and rel not in known_set:
                orphans.append(rel)
        return orphans

    def purge_expired_files(self, retention_days: int) -> int:
        """Delete local PDFs older than configured retention_days."""
        if retention_days <= 0 or not self.base_path.exists():
            return 0
        cutoff = time.time() - (retention_days * 86400)
        removed = 0
        for path in self.base_path.rglob("*.pdf"):
            try:
                if path.stat().st_mtime < cutoff:
                    path.unlink()
                    removed += 1
            except Exception:
                continue
        return removed


class CloudinaryStorageBackend(FileStorageBackend):
    """PDFs as `raw` files of type `authenticated`: no public URL, readable only with our signature."""

    API = "https://api.cloudinary.com/v1_1"
    TYPE = "authenticated"
    # An upload that its page never finished with is removed after the signature has expired.
    ABANDONED_AFTER_SECONDS = 2 * 3600

    def __init__(self, url: str, folder: str, client: Optional[httpx.Client] = None):
        parts = urlsplit(url)
        self._api_key = parts.username or ""
        self._api_secret = parts.password or ""
        self._base = f"{self.API}/{parts.netloc.rsplit('@', 1)[-1]}"
        self._folder = folder
        self._http = client or httpx.Client(timeout=httpx.Timeout(60.0, connect=10.0))

    def _public_id(self, storage_key: str) -> str:
        if ".." in storage_key.split("/"):
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid storage key path.")
        return f"{self._folder}/{storage_key}"

    def _signed(self, params: Dict[str, object]) -> Dict[str, object]:
        params = {**params, "timestamp": int(time.time())}
        text = "&".join(f"{name}={params[name]}" for name in sorted(params))
        signature = hashlib.sha256((text + self._api_secret).encode()).hexdigest()
        return {**params, "api_key": self._api_key, "signature": signature}

    @staticmethod
    def _failed(action: str, reason: object) -> HTTPException:
        # Request URLs carry signatures, so log only the action and a status or exception type.
        logger.error("Cloudinary %s failed (%s).", action, reason)
        return HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="PDF storage is not responding. Please try again.",
        )

    def create_upload_ticket(self, storage_key: str) -> Dict[str, object]:
        fields = self._signed(
            {"public_id": self._public_id(storage_key), "type": self.TYPE, "overwrite": "false"}
        )
        return {"url": f"{self._base}/raw/upload", "fields": {k: str(v) for k, v in fields.items()}}

    def save_pdf(self, workspace_id: str, category: str, raw_bytes: bytes) -> str:
        key = new_storage_key(workspace_id, category)
        ticket = self.create_upload_ticket(key)
        try:
            res = self._http.post(
                str(ticket["url"]), data=ticket["fields"], files={"file": ("document.pdf", raw_bytes, "application/pdf")}
            )
        except httpx.HTTPError as exc:
            raise self._failed("upload", type(exc).__name__) from None
        if res.status_code != 200:
            raise self._failed("upload", res.status_code)
        return key

    def read_bytes(self, storage_key: str) -> bytes:
        params = self._signed(
            {
                "public_id": self._public_id(storage_key),
                "type": self.TYPE,
                "expires_at": int(time.time()) + 300,
            }
        )
        max_bytes = settings.max_pdf_mb * 1024 * 1024
        chunks: List[bytes] = []
        size = 0
        try:
            with self._http.stream("GET", f"{self._base}/raw/download", params=params, follow_redirects=True) as res:
                if res.status_code == 404:
                    raise HTTPException(
                        status_code=status.HTTP_404_NOT_FOUND, detail="Stored PDF file could not be found."
                    )
                if res.status_code != 200:
                    raise self._failed("download", res.status_code)
                for chunk in res.iter_bytes():
                    size += len(chunk)
                    # The browser uploads directly, so the size is only certain here.
                    if size > max_bytes:
                        raise HTTPException(
                            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                            detail=f"The file exceeds maximum PDF upload size of {settings.max_pdf_mb} MB.",
                        )
                    chunks.append(chunk)
        except httpx.HTTPError as exc:
            raise self._failed("download", type(exc).__name__) from None
        return b"".join(chunks)

    def delete(self, storage_key: str) -> None:
        if not storage_key:
            return
        try:
            data = self._signed(
                {"public_id": self._public_id(storage_key), "type": self.TYPE, "invalidate": "true"}
            )
            res = self._http.post(f"{self._base}/raw/destroy", data=data)
            if res.status_code != 200:
                self._failed("delete", res.status_code)
        except Exception as exc:
            self._failed("delete", type(exc).__name__)

    def _list(self, prefix: str) -> List[Dict[str, object]]:
        found: List[Dict[str, object]] = []
        params: Dict[str, object] = {"prefix": f"{self._folder}/{prefix}", "max_results": 500}
        while True:
            res = self._http.get(
                f"{self._base}/resources/raw/{self.TYPE}", params=params, auth=(self._api_key, self._api_secret)
            )
            if res.status_code != 200:
                raise self._failed("listing", res.status_code)
            page = res.json()
            found += page.get("resources", [])
            if not page.get("next_cursor"):
                return found
            params["next_cursor"] = page["next_cursor"]

    def exists(self, storage_key: str) -> bool:
        if not storage_key:
            return False
        try:
            public_id = self._public_id(storage_key)
            return any(item.get("public_id") == public_id for item in self._list(storage_key))
        except Exception:
            return False

    def list_orphaned_keys(self, known_keys: Iterable[str], prefix: str = "") -> List[str]:
        known = set(known_keys)
        cutoff = time.time() - self.ABANDONED_AFTER_SECONDS
        orphans: List[str] = []
        for item in self._list(prefix):
            key = str(item["public_id"])[len(self._folder) + 1:]
            created = datetime.fromisoformat(str(item["created_at"]).replace("Z", "+00:00"))
            if created.tzinfo is None:
                created = created.replace(tzinfo=timezone.utc)
            if key not in known and created.timestamp() < cutoff:
                orphans.append(key)
        return orphans


_cloudinary: Optional[CloudinaryStorageBackend] = None


def get_file_storage() -> FileStorageBackend:
    global _cloudinary
    if settings.STORAGE_BACKEND == "local":
        return LocalFileStorageBackend(settings.LOCAL_STORAGE_DIR)
    if settings.STORAGE_BACKEND == "cloudinary":
        if _cloudinary is None:
            _cloudinary = CloudinaryStorageBackend(settings.CLOUDINARY_URL, settings.CLOUDINARY_FOLDER)
        return _cloudinary
    raise HTTPException(
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        detail="PDF storage is not configured. STORAGE_BACKEND must be 'local' or 'cloudinary'.",
    )
