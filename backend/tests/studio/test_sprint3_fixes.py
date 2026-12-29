import asyncio
import io
import json
import zipfile

from fastapi import HTTPException, UploadFile
from pypdf import PdfWriter
import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.core.config import settings
from app.db.models import (
    Annotation,
    ExamAttempt,
    Note,
)
from app.routers.interview import extract_text_from_upload
from app.services.ai_service import ai_service
from tests.studio.helpers import fresh_postgres, make_user, needs_postgres, open_studio


def _register(client, email: str, name: str = "Sprint Three"):
    return open_studio(client, email, name)


def _encrypted_pdf_bytes() -> bytes:
    w = PdfWriter()
    w.add_blank_page(width=200, height=200)
    w.encrypt("locked-secret")
    buf = io.BytesIO()
    w.write(buf)
    return buf.getvalue()


def _text_pdf_bytes(lines: list[str]) -> bytes:
    from tests.studio.test_pyq_patterns import _build_minimal_pdf

    return _build_minimal_pdf([lines])


def _make_docx_bytes(paragraphs: list[str]) -> bytes:
    buf = io.BytesIO()
    body = "".join(f"<w:p><w:r><w:t>{p}</w:t></w:r></w:p>" for p in paragraphs)
    xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
        f"<w:body>{body}</w:body></w:document>"
    )
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("word/document.xml", xml)
    return buf.getvalue()


# ==========================================
# BUG-010: URL CANONICALIZATION, ISOLATION & PERSISTENCE SAFETY
# ==========================================


def test_bug010_url_canonicalization_rejects_empty_and_unsafe_schemes():
    from app.core.url_utils import normalize_http_url

    assert normalize_http_url("https://Example.COM/docs/page/?a=1#frag") == "https://example.com/docs/page"
    assert normalize_http_url("http://sub.domain.org:8080/article/") == "http://sub.domain.org:8080/article"
    assert normalize_http_url("https://site.dev") == "https://site.dev/"

    for bad in [
        "",
        "   ",
        "?a=1",
        "#section",
        "javascript:alert(1)",
        "data:text/html,<script>alert(1)</script>",
        "ftp://example.com/file",
        "http://",
        "https://",
        "/relative/path",
    ]:
        with pytest.raises(ValueError):
            normalize_http_url(bad)


def test_bug010_clear_and_filter_exact_url_isolation_and_user_scoping(db_session):
    from app.routers.annotations import clear_annotations_for_url, list_annotations
    from app.routers.notes import list_notes

    u1 = make_user(
        id="usr_b10_1",
        email="b10.one@example.com",
        full_name="User One",
    )
    u2 = make_user(
        id="usr_b10_2",
        email="b10.two@example.com",
        full_name="User Two",
    )
    db_session.add_all([u1, u2])
    db_session.commit()

    db_session.add_all(
        [
            Annotation(id="ann_1", user_id=u1.id, url="https://example.com/page", text="hl 1"),
            Annotation(id="ann_2", user_id=u1.id, url="https://example.com/page/sub", text="hl sub"),
            Annotation(id="ann_3", user_id=u2.id, url="https://example.com/page", text="hl u2"),
            Note(id="note_1", user_id=u1.id, url="https://example.com/page", content="note u1"),
            Note(id="note_2", user_id=u1.id, url="https://example.com/page/sub", content="note sub"),
            Note(id="note_3", user_id=u2.id, url="https://example.com/page", content="note u2"),
        ]
    )
    db_session.commit()

    listed_ann = list_annotations(url="https://example.com/page?utm=1#top", db=db_session, current_user=u1)
    assert [a.id for a in listed_ann] == ["ann_1"]

    listed_notes = list_notes(url="https://example.com/page?utm=1", db=db_session, current_user=u1)
    assert [n.id for n in listed_notes] == ["note_1"]

    # Querying or clearing malformed/empty/query-only URL must fail 400/422, NEVER clear all rows
    from fastapi import HTTPException

    with pytest.raises(HTTPException) as exc:
        clear_annotations_for_url(url="?a=1", db=db_session, current_user=u1)
    assert exc.value.status_code in (400, 422)

    clear_annotations_for_url(url="https://example.com/page#sec", db=db_session, current_user=u1)
    remaining_ids = sorted(
        a.id
        for a in db_session.query(Annotation)
        .filter(Annotation.id.in_(["ann_1", "ann_2", "ann_3"]))
        .all()
    )
    assert remaining_ids == ["ann_2", "ann_3"]


def test_bug010_private_routes_require_sign_in(client):
    assert client.get("/api/annotations").status_code == 401
    assert client.delete("/api/annotations/clear?url=https://example.com/a").status_code == 401
    assert client.get("/api/notes").status_code == 401
    assert client.get("/api/bookmarks").status_code == 401
    assert client.get("/api/flashcards").status_code == 401
    assert client.get("/api/progress/stats").status_code == 401


def test_saved_urls_keep_the_query_and_internal_links(client):
    """`watch?v=...` pages differ only by query, and anvil:// bookmarks point into the extension."""
    _, headers = _register(client, "urls@example.com")
    for url in ("https://video.example.com/watch?v=abc", "anvil://exam/formula/f_123"):
        body = {"title": "T", "url": url, "contentType": "article"}
        saved = client.post("/api/bookmarks", headers=headers, json=body)
        assert saved.status_code == 201, saved.text
        assert saved.json()["url"] == url
        assert client.get("/api/bookmarks/check", params={"target": url}, headers=headers).json() == {"isBookmarked": True}
    other = client.get("/api/bookmarks/check", params={"target": "https://video.example.com/watch?v=xyz"}, headers=headers)
    assert other.json() == {"isBookmarked": False}
    assert len(client.get("/api/exam/bookmarks", headers=headers).json()) == 1
    bad = client.post("/api/bookmarks", headers=headers, json={"title": "T", "url": "javascript:alert(1)", "contentType": "article"})
    assert bad.status_code == 422


# ==========================================
# BUG-011: INTERVIEW RESUME EXTRACTION & TRACK ID ALIGNMENT
# ==========================================


def test_bug011_resume_upload_extraction_validates_pdf_docx_and_rejects_bad_files():
    from fastapi import HTTPException

    valid_pdf = UploadFile(
        filename="resume.pdf",
        file=io.BytesIO(_text_pdf_bytes(["Alice Engineer", "Python FastAPI PostgreSQL Distributed Systems"])),
    )
    extracted_pdf = asyncio.run(extract_text_from_upload(valid_pdf.filename, valid_pdf.file.read()))
    assert "Alice Engineer" in extracted_pdf
    assert "PostgreSQL" in extracted_pdf

    valid_docx = UploadFile(
        filename="resume.docx",
        file=io.BytesIO(_make_docx_bytes(["Bob Architect", "Microservices and Kubernetes"])),
    )
    extracted_docx = asyncio.run(extract_text_from_upload(valid_docx.filename, valid_docx.file.read()))
    assert "Bob Architect" in extracted_docx
    assert "Kubernetes" in extracted_docx
    assert "PK" not in extracted_docx[:10]

    for bad_name, bad_bytes in [
        ("locked.pdf", _encrypted_pdf_bytes()),
        ("corrupt.pdf", b"%PDF-1.4\nnot-a-valid-xref"),
        ("malware.exe", b"MZ\x90\x00\x03\x00"),
        ("empty.txt", b"   \n\t  "),
        ("binary.txt", b"\xff\xfe\x00\x80\x81\x82"),
    ]:
        bad_file = UploadFile(filename=bad_name, file=io.BytesIO(bad_bytes))
        with pytest.raises(HTTPException) as exc:
            asyncio.run(extract_text_from_upload(bad_file.filename, bad_file.file.read()))
        assert exc.value.status_code in (400, 422), f"Expected rejection for {bad_name}"


def test_bug011_interview_track_taxonomy_alignment(client):
    from app.routers.interview import normalize_round_identifier

    assert normalize_round_identifier("round-system-design") == ("round-system_design", "system_design")
    assert normalize_round_identifier("round-tech-depth") == ("round-technical", "technical")
    assert normalize_round_identifier("round-behavioral") == ("round-hr", "hr")
    assert normalize_round_identifier("round-dsa") == ("round-dsa", "dsa")

    rounds = client.get("/api/interview/rounds").json()
    round_ids = {r["id"] for r in rounds}
    assert {"round-dsa", "round-system_design", "round-technical", "round-hr"}.issubset(round_ids)

    # Alias IDs return real matching questions instead of falling back silently
    sys_res = client.get("/api/interview/questions?roundId=round-system-design")
    assert sys_res.status_code == 200
    assert all(q["category"] == "system_design" for q in sys_res.json())
    tech_res = client.get("/api/interview/questions?roundId=round-tech-depth")
    assert tech_res.status_code == 200
    assert all(q["category"] == "technical" for q in tech_res.json())


# ==========================================
# BUG-017: HANDWRITTEN UPLOAD PRESERVES TYPED ANSWERS & STATUS GUARDS
# ==========================================


def test_bug017_handwritten_upload_preserves_typed_answers_and_guards_status(client, db_session, monkeypatch):
    _, headers = _register(client, "hw.preserve@example.com", "Preserve HW")
    monkeypatch.setattr(ai_service, "api_key", "s3-test-key")

    async def fake_llm(prompt: str, system_instruction: str = "", **kwargs):
        if "Respond ONLY with raw JSON matching this exact structure" in prompt:
            return json.dumps(
                {
                    "title": "DBMS Mock Exam",
                    "questions": [
                        {
                            "questionNumber": "1",
                            "sectionName": "Section A",
                            "questionText": "Define B+ Tree indexing.",
                            "questionType": "explain",
                            "marks": 5,
                            "topic": "Indexing",
                            "rubricPoints": ["Balanced", "Leaf links"],
                            "sourceProvenance": [],
                        },
                        {
                            "questionNumber": "2",
                            "sectionName": "Section A",
                            "questionText": "Explain two-phase locking.",
                            "questionType": "explain",
                            "marks": 5,
                            "topic": "Concurrency",
                            "rubricPoints": ["Growing phase", "Shrinking phase"],
                            "sourceProvenance": [],
                        },
                    ],
                }
            )
        if "Transcribe Page" in prompt:
            return json.dumps(
                {
                    "segments": [
                        {
                            "detectedQuestionLabel": "2",
                            "transcribedText": "Two-phase locking acquires locks before releasing any.",
                            "ocrConfidence": "high",
                        }
                    ]
                }
            )
        return json.dumps({})

    monkeypatch.setattr(ai_service, "_call_llm", fake_llm)

    subj = client.post("/api/studio/subjects", headers=headers, json={"name": "DBMS"}).json()
    exam = client.post(
        "/api/studio/exams/generate",
        headers=headers,
        json={
            "subjectId": subj["id"],
            "mode": "custom_practice",
            "title": "DBMS Midsem",
            "totalMarks": 10,
            "durationMinutes": 45,
            "questionCount": 2,
            "focusTopics": ["Indexing", "Concurrency"],
        },
    ).json()
    q1 = next(q for q in exam["questions"] if q["questionNumber"] == "1")
    q2 = next(q for q in exam["questions"] if q["questionNumber"] == "2")

    att = client.post(
        "/api/studio/attempts/start",
        headers=headers,
        json={"examId": exam["id"], "submissionMode": "typed"},
    ).json()

    # Save typed answer for Q1
    put_res = client.put(
        f"/api/studio/attempts/{att['id']}/answers",
        headers=headers,
        json={
            "answers": [{"questionId": q1["id"], "typedAnswer": "B+ trees keep all keys in sorted leaf nodes."}],
            "expectedVersion": att["version"],
        },
    )
    assert put_res.status_code == 200, put_res.text

    # Upload handwritten answer sheet covering Q2
    up_res = client.post(
        f"/api/studio/attempts/{att['id']}/handwritten-upload",
        headers=headers,
        files={
            "file": (
                "ans_page2.pdf",
                _text_pdf_bytes(["Q2: Two-phase locking acquires locks before releasing any."]),
                "application/pdf",
            )
        },
    )
    assert up_res.status_code == 200, up_res.text
    after_rows = {a["questionId"]: a for a in up_res.json()["answers"]}
    assert after_rows[q1["id"]]["typedAnswer"] == "B+ trees keep all keys in sorted leaf nodes."
    assert "Two-phase locking acquires locks before releasing any." in after_rows[q2["id"]]["ocrExtractedText"]

    # Re-upload handwritten sheet that also covers Q1 — still preserves typedAnswer!
    re_up = client.post(
        f"/api/studio/attempts/{att['id']}/handwritten-upload",
        headers=headers,
        files={
            "file": (
                "ans_retry.pdf",
                _text_pdf_bytes(["Q1: Handwritten supplement explaining B+ Tree balanced height and sorted leaf pointers in detail."]),
                "application/pdf",
            )
        },
    )
    assert re_up.status_code == 200, re_up.text
    re_rows = re_up.json()["answers"]
    q1_rows = [a for a in re_rows if a["questionId"] == q1["id"]]
    assert len(q1_rows) == 1
    assert q1_rows[0]["typedAnswer"] == "B+ trees keep all keys in sorted leaf nodes."
    assert "Handwritten supplement explaining B+ Tree balanced height" in q1_rows[0]["ocrExtractedText"]
    # Previous handwritten-only Q2 row was replaced cleanly
    assert not any(a["questionId"] == q2["id"] for a in re_rows)

    # Disallow upload when attempt is needs_review or submitted or evaluated
    for blocked_status in ("needs_review", "submitted", "evaluating", "evaluated"):
        row = db_session.query(ExamAttempt).filter(ExamAttempt.id == att["id"]).first()
        row.status = blocked_status
        db_session.commit()
        blocked = client.post(
            f"/api/studio/attempts/{att['id']}/handwritten-upload",
            headers=headers,
            files={"file": ("blocked.pdf", _text_pdf_bytes(["Blocked"]), "application/pdf")},
        )
        assert blocked.status_code == 409, f"Expected 409 for {blocked_status}"


# ==========================================
# BUG-018: BOOLEAN correctOptionIndex REJECTION
# ==========================================


def test_bug018_quiz_rejects_boolean_and_missing_correct_option_index(monkeypatch):
    monkeypatch.setattr(ai_service, "api_key", "quiz-s3-key")

    for bad_idx in (True, False, -1, 4):
        async def fake_bad(*args, _idx=bad_idx, **kwargs):
            return json.dumps(
                {
                    "title": "Bad Quiz",
                    "questions": [
                        {
                            "questionText": "What is 2+2?",
                            "options": ["3", "4", "5"],
                            "correctOptionIndex": _idx,
                            "explanation": "2+2=4",
                        }
                    ],
                }
            )

        monkeypatch.setattr(ai_service, "_call_llm", fake_bad)
        with pytest.raises(HTTPException) as exc:
            asyncio.run(ai_service.generate_exam_quiz("2+2=4", count=1))
        assert exc.value.status_code == 502

    async def fake_missing(*args, **kwargs):
        return json.dumps(
            {
                "title": "Missing Idx",
                "questions": [
                    {
                        "questionText": "What is 2+2?",
                        "options": ["3", "4"],
                        "explanation": "Missing index",
                    }
                ],
            }
        )

    monkeypatch.setattr(ai_service, "_call_llm", fake_missing)
    with pytest.raises(HTTPException) as exc:
        asyncio.run(ai_service.generate_exam_quiz("2+2=4", count=1))
    assert exc.value.status_code == 502

    async def fake_good(*args, **kwargs):
        return json.dumps(
            {
                "title": "Good Quiz",
                "questions": [
                    {
                        "questionText": "What is 2+2?",
                        "options": ["3", "4", "5"],
                        "correctOptionIndex": 1,
                        "explanation": "2+2=4",
                    }
                ],
            }
        )

    monkeypatch.setattr(ai_service, "_call_llm", fake_good)
    quiz = asyncio.run(ai_service.generate_exam_quiz("2+2=4", count=1))
    assert quiz.questions[0].correctOptionIndex == 1


# ==========================================
# LIVE POSTGRESQL VERIFICATION (BUG-017)
# ==========================================


@needs_postgres
def test_live_postgresql_sprint3_handwritten_preserves_typed_answers(monkeypatch):
    from fastapi.testclient import TestClient
    from app.db.database import get_db
    from app.main import app

    pg_url = fresh_postgres()
    pg_engine = create_engine(pg_url, pool_size=4, max_overflow=2)

    PgSession = sessionmaker(bind=pg_engine, autoflush=False, autocommit=False)

    def _override_pg():
        s = PgSession()
        try:
            yield s
        finally:
            s.close()

    app.dependency_overrides[get_db] = _override_pg
    monkeypatch.setattr(ai_service, "api_key", "pg-s3-key")
    monkeypatch.setattr(settings, "AI_QUOTA_ENABLED", False)

    async def fake_llm(prompt: str, system_instruction: str = "", **kwargs):
        if "Respond ONLY with raw JSON matching this exact structure" in prompt:
            return json.dumps(
                {
                    "title": "PG OS Mock",
                    "questions": [
                        {
                            "questionNumber": "1",
                            "sectionName": "Section A",
                            "questionText": "Explain deadlocks.",
                            "questionType": "explain",
                            "marks": 5,
                            "topic": "Deadlocks",
                            "rubricPoints": ["Mutual exclusion"],
                            "sourceProvenance": [],
                        },
                        {
                            "questionNumber": "2",
                            "sectionName": "Section A",
                            "questionText": "Explain semaphores.",
                            "questionType": "explain",
                            "marks": 5,
                            "topic": "Sync",
                            "rubricPoints": ["Wait/Signal"],
                            "sourceProvenance": [],
                        },
                    ],
                }
            )
        if "Transcribe Page" in prompt:
            return json.dumps(
                {
                    "segments": [
                        {
                            "detectedQuestionLabel": "2",
                            "transcribedText": "Semaphore coordinates critical sections.",
                            "ocrConfidence": "high",
                        }
                    ]
                }
            )
        return json.dumps({})

    monkeypatch.setattr(ai_service, "_call_llm", fake_llm)

    try:
        with TestClient(app) as c:
            _, h = _register(c, "pg.s3@example.com", "PG Sprint3")
            subj = c.post("/api/studio/subjects", headers=h, json={"name": "OS"}).json()
            exam = c.post(
                "/api/studio/exams/generate",
                headers=h,
                json={
                    "subjectId": subj["id"],
                    "mode": "custom_practice",
                    "title": "PG OS Quiz",
                    "totalMarks": 10,
                    "durationMinutes": 30,
                    "questionCount": 2,
                    "focusTopics": ["Deadlocks", "Sync"],
                },
            ).json()
            q1 = next(q for q in exam["questions"] if q["questionNumber"] == "1")
            q2 = next(q for q in exam["questions"] if q["questionNumber"] == "2")
            att = c.post(
                "/api/studio/attempts/start",
                headers=h,
                json={"examId": exam["id"], "submissionMode": "typed"},
            ).json()
            c.put(
                f"/api/studio/attempts/{att['id']}/answers",
                headers=h,
                json={
                    "answers": [{"questionId": q1["id"], "typedAnswer": "Deadlock requires four Coffman conditions."}],
                    "expectedVersion": att["version"],
                },
            )
            up = c.post(
                f"/api/studio/attempts/{att['id']}/handwritten-upload",
                headers=h,
                files={
                    "file": (
                        "pg_hw.pdf",
                        _text_pdf_bytes(["Q2: Semaphore coordinates critical sections using atomic wait and signal primitives across threads."]),
                        "application/pdf",
                    )
                },
            )
            assert up.status_code == 200, up.text
            by_q = {a["questionId"]: a for a in up.json()["answers"]}
            assert by_q[q1["id"]]["typedAnswer"] == "Deadlock requires four Coffman conditions."
            assert "Semaphore coordinates critical sections" in by_q[q2["id"]]["ocrExtractedText"]
    finally:
        app.dependency_overrides.clear()
        pg_engine.dispose()
