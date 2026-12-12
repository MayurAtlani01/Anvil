import io
import zlib
import pytest
from pypdf import PdfWriter

from app.services.pyq_parser import (
    MAX_PDF_BYTES,
    extract_pdf_pages_pypdf,
    parse_questions_from_pages,
)


def _escape_pdf_text(s: str) -> str:
    return s.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def _build_minimal_pdf(pages_lines: list[list[str]], encrypt_password: str | None = None) -> bytes:
    """Build a valid multi-page PDF with real compressed/raw text streams using pypdf/pure bytes."""
    writer = PdfWriter()
    # Construct raw PDF objects manually with valid Helvetica Type1 font per page via pypdf Writer append
    # Even simpler: assemble valid PDF bytes directly so pypdf parses real TJ/Tj text streams
    objects: list[bytes] = []

    def add_obj(body: bytes) -> int:
        objects.append(body)
        return len(objects)

    catalog_id = add_obj(b"")  # placeholder 1
    pages_id = add_obj(b"")    # placeholder 2
    font_id = add_obj(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>")

    page_ids: list[int] = []
    for lines in pages_lines:
        content_ops = [b"BT /F1 11 Tf 40 760 Td 14 TL"]
        for idx, ln in enumerate(lines):
            escaped = _escape_pdf_text(ln).encode("latin-1", "replace")
            if idx == 0:
                content_ops.append(b"(" + escaped + b") Tj")
            else:
                content_ops.append(b"T* (" + escaped + b") Tj")
        content_ops.append(b"ET")
        stream_data = zlib.compress(b"\n".join(content_ops))
        stream_obj = (
            f"<< /Length {len(stream_data)} /Filter /FlateDecode >>\nstream\n".encode()
            + stream_data
            + b"\nendstream"
        )
        content_id = add_obj(stream_obj)
        page_id = add_obj(
            f"<< /Type /Page /Parent {pages_id} 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 {font_id} 0 R >> >> /Contents {content_id} 0 R >>".encode()
        )
        page_ids.append(page_id)

    kids_str = " ".join(f"{pid} 0 R" for pid in page_ids)
    objects[catalog_id - 1] = f"<< /Type /Catalog /Pages {pages_id} 0 R >>".encode()
    objects[pages_id - 1] = f"<< /Type /Pages /Count {len(page_ids)} /Kids [{kids_str}] >>".encode()

    buf = io.BytesIO()
    buf.write(b"%PDF-1.4\n")
    offsets: list[int] = [0]
    for idx, body in enumerate(objects, start=1):
        offsets.append(buf.tell())
        buf.write(f"{idx} 0 obj\n".encode())
        buf.write(body)
        buf.write(b"\nendobj\n")

    xref_pos = buf.tell()
    buf.write(f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode())
    for off in offsets[1:]:
        buf.write(f"{off:010d} 00000 n \n".encode())
    buf.write(
        f"trailer\n<< /Size {len(objects) + 1} /Root {catalog_id} 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode()
    )

    raw_pdf = buf.getvalue()
    if encrypt_password:
        from pypdf import PdfReader
        reader = PdfReader(io.BytesIO(raw_pdf))
        for p in reader.pages:
            writer.add_page(p)
        writer.encrypt(encrypt_password)
        out = io.BytesIO()
        writer.write(out)
        return out.getvalue()
    return raw_pdf


def test_extract_multipage_pdf_strips_headers_and_merges_questions():
    pdf_bytes = _build_minimal_pdf([
        [
            "UNIVERSITY EXAM 2024 - CS301",
            "Page 1 of 3",
            "Q1. Explain AVL tree rotations with LL, RR, LR and RL examples. [10 Marks]",
            "Show height balance factor at each step.",
        ],
        [
            "UNIVERSITY EXAM 2024 - CS301",
            "Page 2 of 3",
            "Also compare time complexity with Binary Search Tree.",
            "Q2. Construct a B-Tree of order 3 for keys 10, 20, 5, 6, 12. (5M)",
        ],
        [
            "UNIVERSITY EXAM 2024 - CS301",
            "Page 3 of 3",
            "Q3. Derive the recurrence relation for Merge Sort and solve it. [8]",
        ],
    ])

    result = extract_pdf_pages_pypdf(pdf_bytes, "ADSA_2024.pdf")
    assert result["status"] == "extracted"
    assert result["pageCount"] == 3
    assert result["metadataHints"]["examYear"] == 2024
    assert "UNIVERSITY EXAM" not in result["pages"][1]["text"]

    questions = parse_questions_from_pages(
        result["pages"],
        source_doc_id="doc_2024",
        filename="ADSA_2024.pdf",
        exam_year=result["metadataHints"]["examYear"],
    )
    assert len(questions) == 3
    # Multi-page continuation attached to Q1
    assert "compare time complexity with Binary Search Tree" in questions[0]["originalText"]
    assert questions[0]["marks"] == 10
    assert questions[0]["commandWord"] == "Explain"
    assert questions[1]["marks"] == 5
    assert questions[1]["questionType"] == "Construction"
    assert questions[2]["marks"] == 8
    assert questions[2]["questionType"] == "Derivation"


def test_scanned_and_encrypted_and_invalid_pdfs():
    scanned_bytes = _build_minimal_pdf([[""], ["   "]])
    scanned_res = extract_pdf_pages_pypdf(scanned_bytes, "scanned_scan.pdf")
    assert scanned_res["status"] == "scanned"

    enc_bytes = _build_minimal_pdf([["Q1. Secret question [10]"]], encrypt_password="secret")
    enc_res = extract_pdf_pages_pypdf(enc_bytes, "locked.pdf")
    assert enc_res["status"] == "encrypted"

    with pytest.raises(ValueError):
        extract_pdf_pages_pypdf(b"NOT_A_PDF", "fake.pdf")

    with pytest.raises(ValueError):
        extract_pdf_pages_pypdf(b"%PDF-1.4\n" + b"A" * MAX_PDF_BYTES, "huge.pdf")


def test_analyze_endpoint_returns_503_when_ai_unconfigured(client):
    res = client.post(
        "/api/exam/pyq-patterns/analyze",
        json={
            "questions": [
                {"id": "q1", "text": "Explain AVL tree rotations.", "examYear": 2024, "marks": 10}
            ]
        },
    )
    assert res.status_code == 503
