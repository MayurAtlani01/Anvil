from dataclasses import dataclass
import io
from pathlib import Path, PurePosixPath
import zipfile
import zlib
from fastapi import HTTPException, UploadFile, status

from app.schemas.resume import ResumeFileType

MAX_RESUME_UPLOAD_BYTES: int = 5 * 1024 * 1024  # 5 MB
MAX_RESUME_FILENAME_CHARS: int = 255
READ_CHUNK_BYTES: int = 64 * 1024  # 64 KB

ALLOWED_RESUME_EXTENSIONS: dict[str, ResumeFileType] = {
    ".pdf": "PDF",
    ".docx": "DOCX",
    ".txt": "TXT",
}

DOCX_REQUIRED_ENTRIES: tuple[str, ...] = (
    "[Content_Types].xml",
    "word/document.xml",
)
DOCX_MAX_ENTRY_COUNT: int = 200
DOCX_MAX_UNCOMPRESSED_BYTES: int = 25 * 1024 * 1024  # 25 MB
DOCX_MAX_COMPRESSION_RATIO: float = 100.0
DOCX_RATIO_CHECK_MIN_BYTES: int = 1024


@dataclass(frozen=True)
class ValidatedResumeUpload:
    """Validated upload metadata returned without exposing filesystem paths."""

    file_name: str
    file_type: ResumeFileType
    size_bytes: int


def _extract_safe_filename(raw_filename: str | None) -> str:
    if not raw_filename or not raw_filename.strip():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Uploaded file must include a valid filename.",
        )

    if any(ord(ch) < 32 or ord(ch) == 127 for ch in raw_filename):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Uploaded filename contains invalid control characters.",
        )

    safe_name = PurePosixPath(raw_filename.strip().replace("\\", "/")).name.strip()
    if not safe_name or safe_name in {".", ".."}:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Uploaded file must include a valid filename.",
        )

    if len(safe_name) > MAX_RESUME_FILENAME_CHARS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Uploaded filename exceeds the {MAX_RESUME_FILENAME_CHARS}-character maximum length.",
        )

    return safe_name


def _detect_expected_type(safe_filename: str) -> ResumeFileType:
    ext = Path(safe_filename).suffix.lower()
    file_type = ALLOWED_RESUME_EXTENSIONS.get(ext)
    if not file_type:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="Unsupported file type. Only PDF, DOCX, and TXT resumes are allowed.",
        )
    return file_type


async def _read_bounded_upload(upload_file: UploadFile) -> bytes:
    """Read upload stream in chunks, enforcing MAX_RESUME_UPLOAD_BYTES without unbounded buffering."""
    if upload_file.size is not None and upload_file.size > MAX_RESUME_UPLOAD_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="Resume file exceeds the 5 MB maximum upload size.",
        )

    await upload_file.seek(0)
    buffer = bytearray()

    while True:
        chunk = await upload_file.read(READ_CHUNK_BYTES)
        if not chunk:
            break
        buffer.extend(chunk)
        if len(buffer) > MAX_RESUME_UPLOAD_BYTES:
            raise HTTPException(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                detail="Resume file exceeds the 5 MB maximum upload size.",
            )

    if not buffer:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Uploaded resume file is empty.",
        )

    return bytes(buffer)


def _validate_pdf_bytes(data: bytes) -> None:
    if not data.lstrip().startswith(b"%PDF-"):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="File content does not match a valid PDF document.",
        )


def _validate_docx_bytes(data: bytes) -> None:
    """Validate DOCX ZIP structure, required XML parts, and ZIP-bomb safety limits in memory."""
    try:
        with zipfile.ZipFile(io.BytesIO(data), mode="r") as zf:
            infos = zf.infolist()
            if len(infos) > DOCX_MAX_ENTRY_COUNT:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    detail="DOCX archive exceeds the maximum allowed entry count.",
                )

            names = {info.filename for info in infos}
            if any(req not in names for req in DOCX_REQUIRED_ENTRIES):
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    detail="DOCX archive is missing required document components.",
                )

            cumulative_uncompressed = 0
            for info in infos:
                cumulative_uncompressed += info.file_size
                if cumulative_uncompressed > DOCX_MAX_UNCOMPRESSED_BYTES:
                    raise HTTPException(
                        status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                        detail="DOCX archive exceeds the maximum uncompressed size limit.",
                    )

                if info.file_size > DOCX_RATIO_CHECK_MIN_BYTES:
                    if info.compress_size <= 0 or (info.file_size / info.compress_size) > DOCX_MAX_COMPRESSION_RATIO:
                        raise HTTPException(
                            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                            detail="DOCX archive failed compression safety checks.",
                        )

            bad_entry = zf.testzip()
            if bad_entry is not None:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    detail="DOCX archive is corrupt or unreadable.",
                )
    except HTTPException:
        raise
    except (zipfile.BadZipFile, zipfile.LargeZipFile, zlib.error, EOFError, OSError):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Invalid or corrupt DOCX archive.",
        )


def _validate_txt_bytes(data: bytes) -> None:
    if b"\x00" in data:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="TXT file contains invalid binary data.",
        )

    try:
        decoded = data.decode("utf-8-sig")
    except UnicodeDecodeError:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="TXT file must be valid UTF-8 encoded text.",
        )

    if not decoded.strip():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Uploaded resume file is empty.",
        )


_CONTENT_VALIDATORS = {
    "PDF": _validate_pdf_bytes,
    "DOCX": _validate_docx_bytes,
    "TXT": _validate_txt_bytes,
}


async def validate_resume_upload(upload_file: UploadFile) -> ValidatedResumeUpload:
    """Validate an uploaded resume file's name, size, and actual content signature."""
    safe_name = _extract_safe_filename(upload_file.filename)
    expected_type = _detect_expected_type(safe_name)

    try:
        data = await _read_bounded_upload(upload_file)
        _CONTENT_VALIDATORS[expected_type](data)
        return ValidatedResumeUpload(
            file_name=safe_name,
            file_type=expected_type,
            size_bytes=len(data),
        )
    finally:
        # Restore stream position so downstream parsers can read from byte 0.
        try:
            await upload_file.seek(0)
        except Exception:
            pass
