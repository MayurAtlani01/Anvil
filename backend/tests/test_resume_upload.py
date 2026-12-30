import io
import zipfile
from fastapi import HTTPException, UploadFile
import pytest
from starlette.datastructures import Headers

from app.utils.resume_upload import (
    DOCX_MAX_ENTRY_COUNT,
    MAX_RESUME_FILENAME_CHARS,
    MAX_RESUME_UPLOAD_BYTES,
    validate_resume_upload,
)


def _make_upload(filename: str | None, content: bytes, content_type: str = "application/octet-stream") -> UploadFile:
    headers = Headers({"content-type": content_type}) if content_type else Headers()
    return UploadFile(
        file=io.BytesIO(content),
        filename=filename,  # type: ignore[arg-type]
        headers=headers,
        size=len(content),
    )


def _build_valid_docx_bytes(extra_entries: dict[str, bytes] | None = None, compression: int = zipfile.ZIP_DEFLATED) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=compression) as zf:
        zf.writestr("[Content_Types].xml", "<Types></Types>")
        zf.writestr("word/document.xml", "<w:document><w:body><w:p><w:r><w:t>Resume</w:t></w:r></w:p></w:body></w:document>")
        if extra_entries:
            for name, payload in extra_entries.items():
                zf.writestr(name, payload)
    return buf.getvalue()


@pytest.mark.asyncio
async def test_valid_pdf_upload():
    pdf_bytes = b"%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF"
    upload = _make_upload("candidate_resume.pdf", pdf_bytes, "application/pdf")

    result = await validate_resume_upload(upload)

    assert result.file_name == "candidate_resume.pdf"
    assert result.file_type == "PDF"
    assert result.size_bytes == len(pdf_bytes)


@pytest.mark.asyncio
async def test_valid_docx_upload():
    docx_bytes = _build_valid_docx_bytes()
    upload = _make_upload(
        "candidate_resume.docx",
        docx_bytes,
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    )

    result = await validate_resume_upload(upload)

    assert result.file_name == "candidate_resume.docx"
    assert result.file_type == "DOCX"
    assert result.size_bytes == len(docx_bytes)


@pytest.mark.asyncio
async def test_valid_txt_upload_with_bom_and_unicode():
    txt_bytes = "\ufeffResume — José Álvarez\nSkills: Python, FastAPI".encode("utf-8")
    upload = _make_upload("resume.txt", txt_bytes, "text/plain")

    result = await validate_resume_upload(upload)

    assert result.file_name == "resume.txt"
    assert result.file_type == "TXT"
    assert result.size_bytes == len(txt_bytes)


@pytest.mark.asyncio
async def test_empty_file_rejected():
    upload = _make_upload("empty.pdf", b"", "application/pdf")
    with pytest.raises(HTTPException) as exc:
        await validate_resume_upload(upload)
    assert exc.value.status_code == 400


@pytest.mark.asyncio
async def test_missing_filename_rejected():
    upload = _make_upload(None, b"%PDF-1.4\n%%EOF", "application/pdf")
    with pytest.raises(HTTPException) as exc:
        await validate_resume_upload(upload)
    assert exc.value.status_code == 400

    blank_upload = _make_upload("   ", b"%PDF-1.4\n%%EOF", "application/pdf")
    with pytest.raises(HTTPException) as exc2:
        await validate_resume_upload(blank_upload)
    assert exc2.value.status_code == 400


@pytest.mark.asyncio
async def test_unsupported_extension_rejected():
    upload = _make_upload("resume.exe", b"MZ...", "application/octet-stream")
    with pytest.raises(HTTPException) as exc:
        await validate_resume_upload(upload)
    assert exc.value.status_code == 415


@pytest.mark.asyncio
async def test_pdf_extension_with_non_pdf_content_rejected():
    upload = _make_upload("fake.pdf", b"This is plain text pretending to be PDF", "application/pdf")
    with pytest.raises(HTTPException) as exc:
        await validate_resume_upload(upload)
    assert exc.value.status_code == 422


@pytest.mark.asyncio
async def test_docx_extension_with_invalid_zip_content_rejected():
    upload = _make_upload("fake.docx", b"Not a zip archive at all", "application/octet-stream")
    with pytest.raises(HTTPException) as exc:
        await validate_resume_upload(upload)
    assert exc.value.status_code == 422


@pytest.mark.asyncio
async def test_docx_archive_missing_required_components_rejected():
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as zf:
        zf.writestr("[Content_Types].xml", "<Types></Types>")
        # missing word/document.xml
    upload = _make_upload("incomplete.docx", buf.getvalue(), "application/octet-stream")
    with pytest.raises(HTTPException) as exc:
        await validate_resume_upload(upload)
    assert exc.value.status_code == 422


@pytest.mark.asyncio
async def test_corrupt_docx_archive_rejected():
    raw = bytearray(_build_valid_docx_bytes())
    # Corrupt byte inside compressed payload while keeping ZIP headers intact
    raw[len(raw) // 2] ^= 0xFF
    upload = _make_upload("corrupt.docx", bytes(raw), "application/octet-stream")
    with pytest.raises(HTTPException) as exc:
        await validate_resume_upload(upload)
    assert exc.value.status_code == 422


@pytest.mark.asyncio
async def test_invalid_utf8_txt_rejected():
    upload = _make_upload("binary.txt", b"\xff\xfe\x00\x01invalid-utf8", "text/plain")
    with pytest.raises(HTTPException) as exc:
        await validate_resume_upload(upload)
    assert exc.value.status_code == 422


@pytest.mark.asyncio
async def test_file_exceeding_5mb_limit_rejected():
    oversized = b"%PDF-1.4\n" + (b"a" * (MAX_RESUME_UPLOAD_BYTES + 1))
    upload = _make_upload("huge.pdf", oversized, "application/pdf")
    with pytest.raises(HTTPException) as exc:
        await validate_resume_upload(upload)
    assert exc.value.status_code == 413


@pytest.mark.asyncio
async def test_stream_position_reset_after_validation():
    pdf_bytes = b"%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF"
    upload = _make_upload("stream_test.pdf", pdf_bytes, "application/pdf")

    await validate_resume_upload(upload)
    re_read = await upload.read()
    assert re_read == pdf_bytes

    # Also verify reset when validation fails
    bad_upload = _make_upload("bad.pdf", b"not-a-pdf", "application/pdf")
    with pytest.raises(HTTPException):
        await validate_resume_upload(bad_upload)
    assert await bad_upload.read() == b"not-a-pdf"


@pytest.mark.asyncio
async def test_mime_type_spoofing_ignored_when_signature_matches_or_mismatches():
    # Spoofed text/plain MIME on valid PDF still detects PDF from extension + magic bytes
    pdf_bytes = b"%PDF-1.7\n%%EOF"
    valid_spoof = _make_upload("resume.pdf", pdf_bytes, "text/plain")
    res = await validate_resume_upload(valid_spoof)
    assert res.file_type == "PDF"

    # Spoofed application/pdf MIME on .exe extension is still rejected with 415
    bad_spoof = _make_upload("malware.exe", pdf_bytes, "application/pdf")
    with pytest.raises(HTTPException) as exc:
        await validate_resume_upload(bad_spoof)
    assert exc.value.status_code == 415


@pytest.mark.asyncio
async def test_docx_archive_safety_limits():
    # 1. Too many entries
    too_many = {f"word/extra_{i}.xml": b"<x/>" for i in range(DOCX_MAX_ENTRY_COUNT + 5)}
    docx_many = _build_valid_docx_bytes(extra_entries=too_many)
    upload_many = _make_upload("many_entries.docx", docx_many)
    with pytest.raises(HTTPException) as exc:
        await validate_resume_upload(upload_many)
    assert exc.value.status_code == 422

    # 2. Suspicious high compression ratio (highly repetitive 300 KB XML compresses to < 1 KB)
    repetitive_xml = b"<w:p>A</w:p>" * 30000
    docx_bomb = _build_valid_docx_bytes(extra_entries={"word/media.xml": repetitive_xml}, compression=zipfile.ZIP_DEFLATED)
    upload_bomb = _make_upload("bomb.docx", docx_bomb)
    with pytest.raises(HTTPException) as exc2:
        await validate_resume_upload(upload_bomb)
    assert exc2.value.status_code == 422


@pytest.mark.asyncio
async def test_valid_windows_posix_and_unicode_filenames():
    pdf_bytes = b"%PDF-1.4\n%%EOF"

    win_res = await validate_resume_upload(_make_upload(r"C:\Users\Student\Documents\resume_2026.pdf", pdf_bytes))
    assert win_res.file_name == "resume_2026.pdf"

    posix_res = await validate_resume_upload(_make_upload("/home/student/resumes/José_Álvarez_CV.pdf", pdf_bytes))
    assert posix_res.file_name == "José_Álvarez_CV.pdf"


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "bad_name",
    [
        "resume\r\n.pdf",
        "resume\nname.pdf",
        "resume\x00.pdf",
        "resume\x7f.pdf",
        "resume\tname.pdf",
    ],
)
async def test_control_character_filenames_rejected(bad_name):
    upload = _make_upload(bad_name, b"%PDF-1.4\n%%EOF", "application/pdf")
    with pytest.raises(HTTPException) as exc:
        await validate_resume_upload(upload)
    assert exc.value.status_code == 400


@pytest.mark.asyncio
async def test_filename_length_at_and_above_255_chars():
    pdf_bytes = b"%PDF-1.4\n%%EOF"

    exact_name = ("a" * (MAX_RESUME_FILENAME_CHARS - 4)) + ".pdf"
    assert len(exact_name) == MAX_RESUME_FILENAME_CHARS
    res_exact = await validate_resume_upload(_make_upload(exact_name, pdf_bytes, "application/pdf"))
    assert res_exact.file_name == exact_name

    too_long_name = ("a" * (MAX_RESUME_FILENAME_CHARS - 3)) + ".pdf"
    assert len(too_long_name) == MAX_RESUME_FILENAME_CHARS + 1
    with pytest.raises(HTTPException) as exc:
        await validate_resume_upload(_make_upload(too_long_name, pdf_bytes, "application/pdf"))
    assert exc.value.status_code == 400
