"""Formulas in PDFs and photos come out as LaTeX instead of loose symbols."""
import json

import pytest

from app.services.ai_service import ai_service, empty_usage, repair_latex_escapes
from app.services.formula_reader import has_formulas
from tests.studio.helpers import open_studio
from tests.studio.test_sprint2_fixes import _text_pdf_bytes

EXTRACT = "/api/exam/pyq-patterns/extract-pdf"
READ = "/api/exam/formulas/read"
PLAIN = ["Q1. Explain virtual memory paging and TLB hit ratio. [10 Marks]"]
PNG = b"\x89PNG\r\n\x1a\n" + b"0" * 40
INTEGRAL = r"$\int_{0}^{\pi/2} \frac{\sin^3 x}{\sin^3 x + \cos^3 x}\,dx$"


def math_pdf() -> bytes:
    """The same small PDF, with the font LaTeX uses for formulas."""
    return _text_pdf_bytes(PLAIN).replace(b"/BaseFont /Helvetica", b"/BaseFont /AAAAAA+CMMI10")


@pytest.fixture
def ai(monkeypatch):
    monkeypatch.setattr(ai_service, "api_key", "dummy-key")
    monkeypatch.setattr(ai_service, "provider", "gemini")
    calls = []

    def answer(raw):
        async def call(**kwargs):
            calls.append(kwargs)
            return raw, empty_usage()

        monkeypatch.setattr(ai_service, "_call_llm_with_usage", call)
        return calls

    return answer


def _extract(client, pdf):
    res = client.post(EXTRACT, files={"file": ("p.pdf", pdf, "application/pdf")})
    assert res.status_code == 200, res.text
    return res.json()


@pytest.mark.parametrize("raw, value", [
    (r'{"a": "\frac{1}{2} \beta \theta \nabla f \rho \int \{x\} \, \,"}', r"\frac{1}{2} \beta \theta \nabla f \rho \int \{x\} \, \,"),
    (r'{"a": "\\frac{1}{2} \\\\ \\nu"}', r"\frac{1}{2} \\ \nu"),
    (r'{"a": "line one\nNext \"quoted\" \u00e9 \/ tab\tend"}', 'line one\nNext "quoted" é / tab\tend'),
])
def test_latex_survives_json(raw, value):
    assert json.loads(repair_latex_escapes(raw))["a"] == value


def test_formula_pdfs_are_recognised():
    assert has_formulas(math_pdf(), [{"text": PLAIN[0]}])
    assert not has_formulas(_text_pdf_bytes(PLAIN), [{"text": PLAIN[0] + " speed ≥ 5"}])
    assert has_formulas(_text_pdf_bytes(PLAIN), [{"text": "∫ x dx = ∑ √y"}])


def test_paper_with_formulas_is_read_by_the_ai(client, ai):
    calls = ai(json.dumps({"questions": [
        {"pageNumber": 1, "questionNumber": "1", "part": None, "text": f"Evaluate the integral {INTEGRAL}", "marks": 5}
    ]}))
    question = _extract(client, math_pdf())["questions"][0]
    assert len(calls) == 1 and question["marks"] == 5
    assert question["normalisedText"] == f"Evaluate the integral {INTEGRAL}"


@pytest.mark.parametrize("raw", ["not json", '{"questions": []}'])
def test_paper_text_is_kept_when_the_ai_cannot_read_it(client, ai, raw):
    ai(raw)
    body = _extract(client, math_pdf())
    assert body["status"] == "extracted" and "virtual memory" in body["questions"][0]["originalText"]


def test_formulas_are_read_from_a_photo(client, ai):
    calls = ai('{"formulas": [{"name": "Quadratic", "formula": "$x = \\frac{-b}{2a}$", "variables": '
               '[{"symbol": "a", "meaning": "first number"}, {"symbol": "b"}]}, {"formula": ""}, "junk"]}')
    res = client.post(READ, files={"file": ("photo.jpg", PNG, "image/jpeg")})
    assert res.status_code == 200, res.text
    assert res.json()["formulas"] == [{
        "name": "Quadratic", "formula": r"x = \frac{-b}{2a}", "explanation": "",
        "variables": [{"symbol": "a", "meaning": "first number"}],
    }]
    assert calls[0]["mime_type"] == "image/png"


def test_other_files_are_refused(client, ai):
    calls = ai("{}")
    assert client.post(READ, files={"file": ("a.png", b"<html>", "image/png")}).status_code == 400
    assert calls == []


def test_my_pdfs_keep_formulas(client, ai):
    _, headers = open_studio(client, "formulas@example.com", "Formulas")
    ai(json.dumps({"questions": [{"pageNumber": 1, "questionNumber": "1", "text": f"Evaluate the integral {INTEGRAL}", "marks": 5}]}))
    res = client.post(
        "/api/studio/resources/upload", headers=headers,
        files={"file": ("p.pdf", math_pdf(), "application/pdf")}, data={"resource_type": "pyq"},
    )
    assert res.status_code == 201, res.text
    assert INTEGRAL in res.json()["extractedQuestions"][0]["originalText"]
