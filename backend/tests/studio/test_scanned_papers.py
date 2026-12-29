"""Past papers that are photos: the AI reads them, and long file names do not break the result."""
import pytest

from app.services.ai_service import ai_service, empty_usage
from tests.studio.test_sprint2_fixes import _text_pdf_bytes

URL = "/api/exam/pyq-patterns/extract-pdf"
WATERMARK = ["1684X428YEE168-X428YEF XIKYEE6 28YEE", "Q6) B A 5 1 16428YEF16 8 D E 165X40/YB 28YEE"]


@pytest.fixture
def reader(monkeypatch):
    calls = []
    monkeypatch.setattr(ai_service, "api_key", "dummy-key")
    monkeypatch.setattr(ai_service, "provider", "gemini")

    def answer(questions):
        async def read(pdf_bytes):
            calls.append(len(pdf_bytes))
            return questions, empty_usage()

        monkeypatch.setattr(ai_service, "read_scanned_paper", read)
        return calls

    return answer


def _upload(client, lines, doc_id="doc_1"):
    res = client.post(URL, files={"file": ("p.pdf", _text_pdf_bytes(lines), "application/pdf")}, params={"source_doc_id": doc_id})
    assert res.status_code == 200, res.text
    return res.json()


def test_watermark_only_text_is_read_by_the_ai(client, reader):
    calls = reader([
        {"pageNumber": 1, "questionNumber": "1", "part": "a", "text": "Explain the master theorem.", "marks": 5},
        {"pageNumber": 2, "questionNumber": "Q.2", "part": None, "text": "Solve the 0/1 knapsack\nproblem.", "marks": None},
        "nonsense",
    ])
    body = _upload(client, WATERMARK)
    assert len(calls) == 1 and body["status"] == "extracted"
    first, second = body["questions"]
    assert (first["questionNumber"], first["marks"], first["pageNumber"]) == ("Q1(a)", 5, 1)
    assert first["normalisedText"] == "Explain the master theorem."
    assert (second["questionNumber"], second["marks"], second["pageNumber"]) == ("Q2", None, 2)


def test_unread_scan_is_reported_as_scanned(client, reader):
    reader([])
    body = _upload(client, WATERMARK)
    assert body["status"] == "scanned" and body["questions"] == [] and body["error"]


def test_paper_with_text_does_not_use_the_ai(client, reader):
    calls = reader([])
    body = _upload(client, ["Q1. Explain virtual memory paging and TLB hit ratio. [10 Marks]"], doc_id="long-name-" * 12)
    assert calls == [] and len(body["questions"]) == 1
    assert body["questions"][0]["sourceDocId"] == "long-name-" * 12
