import hashlib
import io
from pathlib import Path
from unittest.mock import patch
from docx import Document
from fastapi import HTTPException, UploadFile
from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject
import pytest
from starlette.datastructures import Headers

from app.utils.resume_parser import (
    MAX_EXTRACTED_RESUME_CHARS,
    MAX_PDF_PAGES,
    normalize_resume_text,
    parse_resume_upload,
)
from app.utils.resume_upload import validate_resume_upload


def _make_upload(filename: str, content: bytes, content_type: str = "application/octet-stream") -> UploadFile:
    return UploadFile(
        file=io.BytesIO(content),
        filename=filename,
        headers=Headers({"content-type": content_type}),
        size=len(content),
    )


def _add_text_page(writer: PdfWriter, text: str | None) -> None:
    page = writer.add_blank_page(width=612, height=792)
    if text is None:
        return

    font_dict = DictionaryObject(
        {
            NameObject("/Type"): NameObject("/Font"),
            NameObject("/Subtype"): NameObject("/Type1"),
            NameObject("/BaseFont"): NameObject("/Helvetica"),
        }
    )
    font_ref = writer._add_object(font_dict)
    resources = DictionaryObject(
        {NameObject("/Font"): DictionaryObject({NameObject("/F1"): font_ref})}
    )
    page[NameObject("/Resources")] = resources

    escaped = text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
    stream = DecodedStreamObject()
    stream.set_data(f"BT /F1 12 Tf 72 720 Td ({escaped}) Tj ET".encode("latin-1"))
    page[NameObject("/Contents")] = writer._add_object(stream)


def _build_pdf_bytes(page_texts: list[str | None], password: str | None = None) -> bytes:
    writer = PdfWriter()
    for txt in page_texts:
        _add_text_page(writer, txt)
    if password is not None:
        writer.encrypt(password)
    buf = io.BytesIO()
    writer.write(buf)
    return buf.getvalue()


def _build_docx_bytes(builder_fn) -> bytes:
    doc = Document()
    builder_fn(doc)
    buf = io.BytesIO()
    doc.save(buf)
    return buf.getvalue()


# ---------------------------------------------------------------------------
# PDF Tests (1 - 9)
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_pdf_single_page():
    pdf_bytes = _build_pdf_bytes(["Alice Backend Engineer Python FastAPI"])
    result = await parse_resume_upload(_make_upload("single.pdf", pdf_bytes, "application/pdf"))

    assert "Alice Backend Engineer" in result.extracted_text
    assert result.document_info.file_type == "PDF"
    assert result.document_info.page_count == 1
    assert result.document_info.extraction_status == "success"
    assert result.document_info.warnings == []


@pytest.mark.asyncio
async def test_pdf_multi_page():
    pdf_bytes = _build_pdf_bytes(["Page One Experience", "Page Two Projects"])
    result = await parse_resume_upload(_make_upload("multi.pdf", pdf_bytes))

    assert "Page One Experience" in result.extracted_text
    assert "Page Two Projects" in result.extracted_text
    assert result.document_info.page_count == 2
    assert result.document_info.extraction_status == "success"


@pytest.mark.asyncio
async def test_pdf_six_pages_allowed():
    pdf_bytes = _build_pdf_bytes([f"Resume Page {i}" for i in range(1, MAX_PDF_PAGES + 1)])
    result = await parse_resume_upload(_make_upload("six.pdf", pdf_bytes))

    assert result.document_info.page_count == 6
    assert result.document_info.extraction_status == "success"


@pytest.mark.asyncio
async def test_pdf_exceeding_page_limit_rejected():
    pdf_bytes = _build_pdf_bytes([f"Page {i}" for i in range(1, MAX_PDF_PAGES + 2)])
    with pytest.raises(HTTPException) as exc:
        await parse_resume_upload(_make_upload("seven.pdf", pdf_bytes))
    assert exc.value.status_code == 413


@pytest.mark.asyncio
async def test_pdf_corrupt_rejected():
    corrupt_bytes = b"%PDF-1.4\n%%corrupt-truncated-xref-and-trailer"
    with pytest.raises(HTTPException) as exc:
        await parse_resume_upload(_make_upload("corrupt.pdf", corrupt_bytes))
    assert exc.value.status_code == 422


@pytest.mark.asyncio
async def test_pdf_encrypted_rejected():
    encrypted_bytes = _build_pdf_bytes(["Secret Resume"], password="secret")
    with pytest.raises(HTTPException) as exc:
        await parse_resume_upload(_make_upload("locked.pdf", encrypted_bytes))
    assert exc.value.status_code == 422
    assert "Encrypted" in exc.value.detail


@pytest.mark.asyncio
async def test_pdf_no_extractable_text_rejected():
    blank_pdf = _build_pdf_bytes([None, None])
    with pytest.raises(HTTPException) as exc:
        await parse_resume_upload(_make_upload("scanned.pdf", blank_pdf))
    assert exc.value.status_code == 422
    assert "Scanned image-only PDFs are not supported" in exc.value.detail


@pytest.mark.asyncio
async def test_pdf_with_empty_pages_marks_partial():
    pdf_bytes = _build_pdf_bytes(["Skills Python SQL", None, "Experience Backend Intern"])
    result = await parse_resume_upload(_make_upload("empty_mid.pdf", pdf_bytes))

    assert result.document_info.page_count == 3
    assert result.document_info.extraction_status == "partial"
    assert any("Page 2" in w for w in result.document_info.warnings)
    assert "Skills Python SQL" in result.extracted_text
    assert "Experience Backend Intern" in result.extracted_text


@pytest.mark.asyncio
async def test_pdf_partially_extractable_page_error():
    pdf_bytes = _build_pdf_bytes(["Page 1 Content", "Page 2 Content"])

    with patch("app.utils.resume_parser.PdfReader") as mock_reader_cls:
        class _PageOK:
            def extract_text(self):
                return "Valid Page 1 Text"

        class _PageFail:
            def extract_text(self):
                raise ValueError("Malformed page stream")

        mock_reader = mock_reader_cls.return_value
        mock_reader.is_encrypted = False
        mock_reader.pages = [_PageOK(), _PageFail()]

        result = await parse_resume_upload(_make_upload("partial_fail.pdf", pdf_bytes))
        assert result.document_info.extraction_status == "partial"
        assert result.document_info.page_count == 2
        assert any("Page 2" in w for w in result.document_info.warnings)
        assert "Valid Page 1 Text" in result.extracted_text


# ---------------------------------------------------------------------------
# DOCX Tests (10 - 16)
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_docx_paragraphs():
    docx_bytes = _build_docx_bytes(lambda d: d.add_paragraph("Built REST APIs in FastAPI."))
    result = await parse_resume_upload(_make_upload("para.docx", docx_bytes))

    assert "Built REST APIs in FastAPI." in result.extracted_text
    assert result.document_info.file_type == "DOCX"
    assert result.document_info.page_count is None
    assert result.document_info.extraction_status == "success"


@pytest.mark.asyncio
async def test_docx_headings_and_lists():
    def build(doc: Document):
        doc.add_heading("Technical Skills", level=1)
        doc.add_paragraph("Python, FastAPI, PostgreSQL", style="List Bullet")

    result = await parse_resume_upload(_make_upload("headings.docx", _build_docx_bytes(build)))
    assert "Technical Skills" in result.extracted_text
    assert "Python, FastAPI, PostgreSQL" in result.extracted_text


@pytest.mark.asyncio
async def test_docx_tables():
    def build(doc: Document):
        table = doc.add_table(rows=2, cols=2)
        table.cell(0, 0).text = "Languages"
        table.cell(0, 1).text = "Python, TypeScript"
        table.cell(1, 0).text = "Databases"
        table.cell(1, 1).text = "PostgreSQL, Redis"

    result = await parse_resume_upload(_make_upload("tables.docx", _build_docx_bytes(build)))
    assert "Languages | Python, TypeScript" in result.extracted_text
    assert "Databases | PostgreSQL, Redis" in result.extracted_text


@pytest.mark.asyncio
async def test_docx_headers_and_footers():
    def build(doc: Document):
        section = doc.sections[0]
        section.header.paragraphs[0].text = "Candidate Portfolio Header"
        section.footer.paragraphs[0].text = "Confidential Resume Footer"
        doc.add_paragraph("Core Experience Section")

    result = await parse_resume_upload(_make_upload("hf.docx", _build_docx_bytes(build)))
    assert "Candidate Portfolio Header" in result.extracted_text
    assert "Core Experience Section" in result.extracted_text
    assert "Confidential Resume Footer" in result.extracted_text


@pytest.mark.asyncio
async def test_docx_unicode_text():
    docx_bytes = _build_docx_bytes(lambda d: d.add_paragraph("José Álvarez — Développeur C++ / Python"))
    result = await parse_resume_upload(_make_upload("unicode.docx", docx_bytes))
    assert "José Álvarez — Développeur C++ / Python" in result.extracted_text


@pytest.mark.asyncio
async def test_docx_empty_content_rejected():
    docx_bytes = _build_docx_bytes(lambda d: d.add_paragraph("   "))
    with pytest.raises(HTTPException) as exc:
        await parse_resume_upload(_make_upload("empty.docx", docx_bytes))
    assert exc.value.status_code == 422


@pytest.mark.asyncio
async def test_docx_malformed_handling():
    # Passes ZIP/component check if mocked or malformed XML inside word/document.xml
    import zipfile

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr("[Content_Types].xml", "<Types></Types>")
        zf.writestr("word/document.xml", "<<not-valid-xml>>")

    with pytest.raises(HTTPException) as exc:
        await parse_resume_upload(_make_upload("badxml.docx", buf.getvalue()))
    assert exc.value.status_code == 422


# ---------------------------------------------------------------------------
# TXT and Normalization Tests (17 - 23)
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_txt_valid_utf8():
    txt = "Backend Engineer\nPython • FastAPI • Docker".encode("utf-8")
    result = await parse_resume_upload(_make_upload("resume.txt", txt))
    assert "Backend Engineer\nPython • FastAPI • Docker" == result.extracted_text
    assert result.document_info.page_count is None


@pytest.mark.asyncio
async def test_txt_utf8_bom_handled():
    txt = "\ufeffResume Title\nExperience".encode("utf-8")
    result = await parse_resume_upload(_make_upload("bom.txt", txt))
    assert not result.extracted_text.startswith("\ufeff")
    assert result.extracted_text == "Resume Title\nExperience"


def test_normalization_crlf_and_cr():
    assert normalize_resume_text("Line 1\r\nLine 2\rLine 3") == "Line 1\nLine 2\nLine 3"


def test_normalization_non_breaking_spaces():
    assert normalize_resume_text("Python\u00a03.12\u202fFastAPI") == "Python 3.12 FastAPI"


def test_normalization_multiple_blank_lines():
    assert normalize_resume_text("Section A\n\n\n\n\nSection B") == "Section A\n\nSection B"


def test_normalization_preserves_symbols_and_bullets():
    sample = "• Built C++/C# & Node.js v20.11 APIs (https://example.com/app)\n\t- 99.9% uptime"
    assert normalize_resume_text(sample) == sample


@pytest.mark.asyncio
async def test_txt_empty_or_whitespace_rejected():
    with pytest.raises(HTTPException) as exc:
        await parse_resume_upload(_make_upload("blank.txt", b"   \r\n\t  "))
    assert exc.value.status_code == 400


# ---------------------------------------------------------------------------
# Validator + Parser Integration Tests (24 - 27)
# ---------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_parser_works_after_prompt3_validation():
    pdf_bytes = _build_pdf_bytes(["Validated Resume Content"])
    upload = _make_upload("validated.pdf", pdf_bytes, "application/pdf")

    validated = await validate_resume_upload(upload)
    parsed = await parse_resume_upload(upload, validated=validated)

    assert "Validated Resume Content" in parsed.extracted_text
    assert parsed.document_info.file_name == "validated.pdf"


@pytest.mark.asyncio
async def test_upload_stream_position_reset_after_parse():
    txt_bytes = b"Python Developer Resume"
    upload = _make_upload("stream.txt", txt_bytes)

    await parse_resume_upload(upload)
    assert await upload.read() == txt_bytes


@pytest.mark.asyncio
async def test_document_metadata_populated_accurately():
    pdf_bytes = _build_pdf_bytes(["Hello Resume"])
    parsed = await parse_resume_upload(_make_upload("/fakepath/my_resume.pdf", pdf_bytes))
    info = parsed.document_info

    assert info.file_name == "my_resume.pdf"
    assert info.file_type == "PDF"
    assert info.page_count == 1
    assert info.extracted_characters == len(parsed.extracted_text)
    assert info.extraction_status == "success"


@pytest.mark.asyncio
async def test_no_permanent_files_created_during_parsing(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    before = set(Path(tmp_path).iterdir())

    pdf_bytes = _build_pdf_bytes(["In-memory only"])
    await parse_resume_upload(_make_upload("mem.pdf", pdf_bytes))

    after = set(Path(tmp_path).iterdir())
    assert before == after


def _generate_incompressible_text(target_length: int) -> str:
    """Generate deterministic high-entropy text so DOCX/PDF fixtures stay well below ZIP-bomb ratios."""
    chunks: list[str] = []
    current = 0
    counter = 0
    while current < target_length:
        token = hashlib.sha256(f"anvil-resume-line-{counter}".encode("utf-8")).hexdigest()
        piece = f"Line{counter:04d} {token} "
        chunks.append(piece)
        current += len(piece)
        counter += 1
    return "".join(chunks)[:target_length].rstrip()


@pytest.mark.asyncio
async def test_txt_at_and_above_30000_char_limit():
    exact_text = "x" * MAX_EXTRACTED_RESUME_CHARS
    res = await parse_resume_upload(_make_upload("exact.txt", exact_text.encode("utf-8"), "text/plain"))
    assert res.document_info.extracted_characters == MAX_EXTRACTED_RESUME_CHARS

    over_text = "x" * (MAX_EXTRACTED_RESUME_CHARS + 1)
    with pytest.raises(HTTPException) as exc:
        await parse_resume_upload(_make_upload("over.txt", over_text.encode("utf-8"), "text/plain"))
    assert exc.value.status_code == 413
    assert "30,000" in exc.value.detail


@pytest.mark.asyncio
async def test_oversized_docx_extracted_content_rejected():
    oversized_text = _generate_incompressible_text(MAX_EXTRACTED_RESUME_CHARS + 500)
    assert len(oversized_text) > MAX_EXTRACTED_RESUME_CHARS

    def build(doc: Document):
        for i in range(0, len(oversized_text), 1000):
            doc.add_paragraph(oversized_text[i : i + 1000])

    docx_bytes = _build_docx_bytes(build)
    with pytest.raises(HTTPException) as exc:
        await parse_resume_upload(_make_upload("oversized.docx", docx_bytes))
    assert exc.value.status_code == 413
    assert "30,000" in exc.value.detail


@pytest.mark.asyncio
async def test_oversized_pdf_extracted_content_rejected():
    # Split 30,500 chars across 5 pages (<= 6 page limit, <= 5 MB)
    full_text = _generate_incompressible_text(MAX_EXTRACTED_RESUME_CHARS + 500)
    chunk_size = len(full_text) // 5 + 1
    pages = [full_text[i : i + chunk_size] for i in range(0, len(full_text), chunk_size)]
    assert len(pages) <= MAX_PDF_PAGES
    pdf_bytes = _build_pdf_bytes(pages)

    with pytest.raises(HTTPException) as exc:
        await parse_resume_upload(_make_upload("oversized.pdf", pdf_bytes, "application/pdf"))
    assert exc.value.status_code == 413
    assert "30,000" in exc.value.detail


@pytest.mark.asyncio
async def test_partial_pdf_within_30000_char_limit_remains_supported():
    pdf_bytes = _build_pdf_bytes(["Backend Python Engineer", None, "Built FastAPI services"])
    result = await parse_resume_upload(_make_upload("partial_ok.pdf", pdf_bytes, "application/pdf"))

    assert result.document_info.extraction_status == "partial"
    assert result.document_info.extracted_characters <= MAX_EXTRACTED_RESUME_CHARS
    assert any("Page 2" in w for w in result.document_info.warnings)


def test_normalization_converts_leading_del_bullets_without_corrupting_midline_del():
    raw = (
        "Projects\n"
        "\x7f Built GearGrid backend APIs.\n"
        "  \x7fWrote 333 Jest tests\x7f.\n"
        "Mid\x7fWord stays joined\n"
        "\x7f   \n"
        "Education\n"
        "B.Tech Computer Science (2026)"
    )
    normalized = normalize_resume_text(raw)
    assert "- Built GearGrid backend APIs." in normalized
    assert "- Wrote 333 Jest tests." in normalized
    assert "MidWord stays joined" in normalized
    assert "\x7f" not in normalized


@pytest.mark.asyncio
async def test_pdf_del_bullet_glyph_extraction_preserves_bullets():
    pdf_bytes = _build_pdf_bytes(
        [
            "Professional Summary\n"
            "\x7f Built REST APIs with Express and React.\n"
            "\x7f Wrote 333 Jest/Supertest tests across 24 suites."
        ]
    )
    parsed = await parse_resume_upload(_make_upload("del_bullets.pdf", pdf_bytes, "application/pdf"))
    assert "- Built REST APIs with Express and React." in parsed.extracted_text
    assert "- Wrote 333 Jest/Supertest tests across 24 suites." in parsed.extracted_text


def test_normalization_repairs_line_wrapped_hyphenated_words():
    raw = (
        "PROJECTS\n"
        "LumaCart - Responsive Storefront\n"
        "- Managed Git branches and pull-\nrequest reviews during a 24-hour prototype sprint."
    )
    normalized = normalize_resume_text(raw)
    assert "LumaCart - Responsive Storefront" in normalized
    assert "pull-request reviews" in normalized
