from dataclasses import dataclass
import io
import re
import unicodedata
import zipfile
from docx import Document
from docx.oxml.table import CT_Tbl
from docx.oxml.text.paragraph import CT_P
from docx.table import Table
from docx.text.paragraph import Paragraph
from fastapi import HTTPException, UploadFile, status
from pypdf import PdfReader
from pypdf.errors import PdfReadError, PdfStreamError

from app.schemas.resume import ExtractionStatus, ResumeDocumentInfo
from app.utils.resume_upload import (
    MAX_RESUME_UPLOAD_BYTES,
    READ_CHUNK_BYTES,
    ValidatedResumeUpload,
    validate_resume_upload,
)

MAX_PDF_PAGES: int = 6
MAX_EXTRACTED_RESUME_CHARS: int = 30_000

_NON_BREAKING_SPACES = ("\u00a0", "\u2007", "\u202f")
_UNICODE_HYPHENS = ("\u2010", "\u2011")
_MULTI_NEWLINE_RE = re.compile(r"\n{3,}")
# Many PDF generators map bullet glyphs to DEL (U+007F) or geometric/PUA symbols at line starts.
_LEADING_DEL_BULLET_RE = re.compile(
    r"^[ \t]*[\x7f\u25a0\u25aa\u25cf\u25e6\u2023\u2043\uf0b7\uf0a7]+[ \t]*(?=\S)",
    re.MULTILINE,
)
_HYPHEN_LINE_WRAP_RE = re.compile(r"(?<=[A-Za-z0-9])[-\u00ad][ \t]*\n[ \t]*(?=[a-z0-9])")


@dataclass(frozen=True)
class ParsedResumeDocument:
    """Result of validating and extracting text from an uploaded resume."""

    extracted_text: str
    document_info: ResumeDocumentInfo


def normalize_resume_text(text: str) -> str:
    """Normalize Unicode, line endings, and whitespace while preserving technical content."""
    normalized = unicodedata.normalize("NFC", text)
    normalized = normalized.replace("\r\n", "\n").replace("\r", "\n")

    for nbsp in _NON_BREAKING_SPACES:
        normalized = normalized.replace(nbsp, " ")
    for hyphen in _UNICODE_HYPHENS:
        normalized = normalized.replace(hyphen, "-")

    normalized = _LEADING_DEL_BULLET_RE.sub("- ", normalized)
    normalized = _HYPHEN_LINE_WRAP_RE.sub("-", normalized)
    normalized = normalized.replace("\u00ad", "")

    # Strip C0 control characters (and DEL) while preserving '\n' and '\t'.
    cleaned_chars = [
        ch for ch in normalized if (ord(ch) >= 32 and ord(ch) != 127) or ch in ("\n", "\t")
    ]
    normalized = "".join(cleaned_chars)

    lines = [line.rstrip(" \t") for line in normalized.split("\n")]
    normalized = "\n".join(lines)
    normalized = _MULTI_NEWLINE_RE.sub("\n\n", normalized)
    return normalized.strip()


async def _read_upload_bytes(upload_file: UploadFile) -> bytes:
    """Read validated upload stream from byte 0 and restore stream position."""
    try:
        await upload_file.seek(0)
        buffer = bytearray()
        while True:
            chunk = await upload_file.read(READ_CHUNK_BYTES)
            if not chunk:
                break
            buffer.extend(chunk)
            if len(buffer) > MAX_RESUME_UPLOAD_BYTES:
                raise HTTPException(
                    status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                    detail="Resume file exceeds the 5 MB maximum upload size.",
                )
        return bytes(buffer)
    finally:
        try:
            await upload_file.seek(0)
        except Exception:
            pass


def _parse_pdf_bytes(data: bytes) -> tuple[str, int, ExtractionStatus, list[str]]:
    try:
        reader = PdfReader(io.BytesIO(data))
    except (PdfReadError, PdfStreamError, ValueError, EOFError, OSError):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Invalid or corrupt PDF document.",
        )

    if reader.is_encrypted:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Encrypted or password-protected PDFs are not supported. Please upload an unlocked PDF.",
        )

    try:
        page_count = len(reader.pages)
    except (PdfReadError, PdfStreamError, ValueError, EOFError, OSError):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Invalid or corrupt PDF document.",
        )

    if page_count == 0:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="PDF document contains no pages.",
        )

    if page_count > MAX_PDF_PAGES:
        raise HTTPException(
            status_code=status.HTTP_413_CONTENT_TOO_LARGE,
            detail=f"PDF exceeds the maximum limit of {MAX_PDF_PAGES} pages.",
        )

    extracted_pages: list[str] = []
    warnings: list[str] = []
    failed_or_empty_pages: list[int] = []

    for page_num, page in enumerate(reader.pages, start=1):
        try:
            raw_text = page.extract_text() or ""
        except (PdfReadError, PdfStreamError, ValueError, KeyError, TypeError):
            failed_or_empty_pages.append(page_num)
            warnings.append(f"Page {page_num} could not be extracted.")
            continue

        cleaned = normalize_resume_text(raw_text)
        if not cleaned:
            failed_or_empty_pages.append(page_num)
            warnings.append(f"Page {page_num} contained no extractable text.")
            continue

        extracted_pages.append(cleaned)

    if not extracted_pages:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=(
                "No extractable text found in PDF. "
                "Scanned image-only PDFs are not supported in the current version."
            ),
        )

    extraction_status: ExtractionStatus = "partial" if failed_or_empty_pages else "success"
    combined = normalize_resume_text("\n\n".join(extracted_pages))
    return combined, page_count, extraction_status, warnings


def _extract_table_text(table: Table) -> str:
    """Extract table rows and cells while deduplicating merged cells."""
    rows_out: list[str] = []
    seen_tcs: set[int] = set()

    for row in table.rows:
        cell_texts: list[str] = []
        for cell in row.cells:
            tc_id = id(cell._tc)
            if tc_id in seen_tcs:
                continue
            seen_tcs.add(tc_id)
            cell_text = normalize_resume_text(cell.text)
            if cell_text:
                cell_texts.append(cell_text)
        if cell_texts:
            rows_out.append(" | ".join(cell_texts))

    return "\n".join(rows_out)


def _extract_container_blocks(container: object, parent: object) -> list[str]:
    """Extract paragraphs and tables in XML document order from a DOCX container."""
    blocks: list[str] = []
    element = getattr(container, "_element", None)
    if element is None:
        return blocks

    for child in element.iterchildren():
        if isinstance(child, CT_P):
            text = normalize_resume_text(Paragraph(child, parent).text)
            if text:
                blocks.append(text)
        elif isinstance(child, CT_Tbl):
            table_text = _extract_table_text(Table(child, parent))
            if table_text:
                blocks.append(table_text)

    return blocks


def _parse_docx_bytes(data: bytes) -> tuple[str, None, ExtractionStatus, list[str]]:
    try:
        doc = Document(io.BytesIO(data))
    except (zipfile.BadZipFile, ValueError, KeyError, OSError, Exception):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Invalid or corrupt DOCX document.",
        )

    header_blocks: list[str] = []
    footer_blocks: list[str] = []
    seen_hf: set[str] = set()

    for section in doc.sections:
        for block in _extract_container_blocks(section.header, doc):
            if block not in seen_hf:
                seen_hf.add(block)
                header_blocks.append(block)
        for block in _extract_container_blocks(section.footer, doc):
            if block not in seen_hf:
                seen_hf.add(block)
                footer_blocks.append(block)

    body_blocks: list[str] = []
    body = doc.element.body
    for child in body.iterchildren():
        if isinstance(child, CT_P):
            text = normalize_resume_text(Paragraph(child, doc).text)
            if text:
                body_blocks.append(text)
        elif isinstance(child, CT_Tbl):
            table_text = _extract_table_text(Table(child, doc))
            if table_text:
                body_blocks.append(table_text)

    all_blocks = [*header_blocks, *body_blocks, *footer_blocks]
    combined = normalize_resume_text("\n\n".join(all_blocks))

    if not combined:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="No extractable text found in DOCX document.",
        )

    return combined, None, "success", []


def _parse_txt_bytes(data: bytes) -> tuple[str, None, ExtractionStatus, list[str]]:
    try:
        raw_text = data.decode("utf-8-sig")
    except UnicodeDecodeError:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="TXT file must be valid UTF-8 encoded text.",
        )

    combined = normalize_resume_text(raw_text)
    if not combined:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Uploaded TXT file contains no extractable text.",
        )

    return combined, None, "success", []


_PARSERS = {
    "PDF": _parse_pdf_bytes,
    "DOCX": _parse_docx_bytes,
    "TXT": _parse_txt_bytes,
}


async def parse_resume_upload(
    upload_file: UploadFile,
    validated: ValidatedResumeUpload | None = None,
) -> ParsedResumeDocument:
    """Validate (if needed) and extract normalized text and metadata from a resume upload."""
    if validated is None:
        validated = await validate_resume_upload(upload_file)

    data = await _read_upload_bytes(upload_file)
    extracted_text, page_count, extraction_status, warnings = _PARSERS[validated.file_type](data)

    if len(extracted_text) > MAX_EXTRACTED_RESUME_CHARS:
        raise HTTPException(
            status_code=status.HTTP_413_CONTENT_TOO_LARGE,
            detail=(
                f"Extracted resume text exceeds the {MAX_EXTRACTED_RESUME_CHARS:,}-character "
                "maximum limit. Please upload a more concise resume."
            ),
        )

    doc_info = ResumeDocumentInfo(
        file_name=validated.file_name,
        file_type=validated.file_type,
        page_count=page_count,
        extracted_characters=len(extracted_text),
        extraction_status=extraction_status,
        warnings=warnings,
    )

    return ParsedResumeDocument(
        extracted_text=extracted_text,
        document_info=doc_info,
    )
