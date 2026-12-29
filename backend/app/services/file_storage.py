from abc import ABC, abstractmethod
import os
from pathlib import Path
import re
import time
from typing import Iterable, List
from urllib.parse import quote
import uuid
from fastapi import HTTPException, status

from app.core.config import settings

SAFE_WORKSPACE_RE = re.compile(r"^[a-zA-Z0-9_-]{8,80}$")
SAFE_CATEGORY_RE = re.compile(r"^[a-z0-9_-]{2,40}$")
PDF_MAGIC = b"%PDF-"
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
    max_bytes = max(1, settings.MAX_STUDIO_PDF_MB) * 1024 * 1024

    if not raw_bytes:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Uploaded file '{safe_name}' is empty.",
        )

    if len(raw_bytes) > max_bytes:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"'{safe_name}' exceeds maximum PDF upload size of {settings.MAX_STUDIO_PDF_MB} MB.",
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


class FileStorageBackend(ABC):
    """Abstract storage interface so dev local disk can swap cleanly to S3/R2/GCS in production."""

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
        ws = validate_workspace_id(workspace_id)
        cat = (category or "resources").strip().lower()
        if not SAFE_CATEGORY_RE.match(cat):
            cat = "resources"
        key = f"{ws}/{cat}/{uuid.uuid4().hex}.pdf"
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

    def list_orphaned_keys(self, known_keys: Iterable[str]) -> List[str]:
        """Identify files inside local storage root no longer referenced in database records."""
        if not self.base_path.exists():
            return []
        known_set = {k.replace("\\", "/").lstrip("/") for k in known_keys if k}
        orphans: List[str] = []
        for path in self.base_path.rglob("*.pdf"):
            rel = path.relative_to(self.base_path).as_posix()
            if rel not in known_set:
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


def get_file_storage() -> FileStorageBackend:
    backend_kind = (settings.STORAGE_BACKEND or "local").strip().lower()
    if backend_kind == "local":
        return LocalFileStorageBackend(settings.LOCAL_STORAGE_DIR)
    raise HTTPException(
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        detail=(
            f"STORAGE_BACKEND='{settings.STORAGE_BACKEND}' is configured without an external object-storage "
            "provider adapter. Use STORAGE_BACKEND=local for local development or configure an S3/R2/GCS adapter."
        ),
    )


file_storage: FileStorageBackend = LocalFileStorageBackend(settings.LOCAL_STORAGE_DIR)
