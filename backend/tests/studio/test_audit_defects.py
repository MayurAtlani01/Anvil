"""One test for every critical defect found in the audit (backend part)."""
import asyncio
from datetime import datetime, timedelta, timezone
import io
import zipfile

from fastapi import HTTPException
from pypdf import PdfWriter
import pytest
from sqlalchemy.orm import sessionmaker

from app.core.config import settings
from app.db.models import AIUsageLedger, BackgroundJob, EvaluationResult, ExamAttempt, SubmittedAnswer
from app.routers import studio
from app.services import job_service
from app.services.ai_service import ai_service
from tests.studio.helpers import open_studio

EXAM = {
    "title": "Exam",
    "questions": [
        {
            "questionNumber": "1",
            "sectionName": "A",
            "questionText": "Explain ACID.",
            "questionType": "explain",
            "marks": 10,
            "topic": "Transactions",
            "rubricPoints": ["Atomicity"],
            "sourceProvenance": [],
        }
    ],
}
EXAM_REQUEST = {
    "mode": "custom_practice",
    "totalMarks": 10,
    "durationMinutes": 10,
    "questionCount": 1,
    "focusTopics": ["ACID"],
}


def _pdf(pages: int = 1) -> bytes:
    writer = PdfWriter()
    for _ in range(pages):
        writer.add_blank_page(width=200, height=200)
    buf = io.BytesIO()
    writer.write(buf)
    return buf.getvalue()


@pytest.fixture
def new_session(db_session, monkeypatch):
    """Opens another session on the test database, as a second request or a background job does."""
    factory = sessionmaker(autoflush=False, bind=db_session.get_bind())
    monkeypatch.setattr(studio, "SessionLocal", factory)
    return factory


@pytest.fixture
def graded(monkeypatch):
    """Every text the AI was asked to grade."""
    seen: list[str] = []

    async def fake_llm(prompt: str, system_instruction: str, **kwargs):
        return EXAM

    async def fake_grading(question, text, return_usage=False):
        seen.append(text)
        result = {
            "max_marks": 10.0, "awarded_marks": 6.0, "confidence": "high", "conceptual_correctness": "ok",
            "important_points_covered": [], "missing_concepts": [], "explanation_quality": "ok",
            "relevance_to_question": "ok", "answer_structure": "ok", "technical_terminology": "ok",
            "factual_errors": [], "improvement_suggestions": [], "rubric_breakdown": [], "ai_disclaimer": "",
        }
        return result, {"input_tokens": 1, "output_tokens": 1, "total_tokens": 2}


    monkeypatch.setattr(ai_service, "api_key", "test-key")
    monkeypatch.setattr(ai_service, "_call_llm_exam_safe", fake_llm)
    monkeypatch.setattr(studio, "evaluate_question_answer_with_ai", fake_grading)
    return seen


def _start(client, email: str, mode: str = "typed"):
    _, headers = open_studio(client, email)
    exam = client.post("/api/studio/exams/generate", headers=headers, json=EXAM_REQUEST).json()
    attempt = client.post(
        "/api/studio/attempts/start", headers=headers, json={"examId": exam["id"], "submissionMode": mode}
    ).json()
    return headers, exam["questions"][0]["id"], attempt


def _submit(client, headers, question_id, attempt, text="My own answer"):
    saved = client.put(
        f"/api/studio/attempts/{attempt['id']}/answers",
        headers=headers,
        json={"expectedVersion": 1, "answers": [{"questionId": question_id, "typedAnswer": text}]},
    )
    assert saved.status_code == 200, saved.text
    done = client.post(f"/api/studio/attempts/{attempt['id']}/submit", headers=headers, json={})
    assert done.status_code == 200, done.text
    return done.json()


def _row(db, attempt) -> ExamAttempt:
    db.expire_all()
    return db.get(ExamAttempt, attempt["id"])


def _upload(client, headers, attempt):
    return client.post(
        f"/api/studio/attempts/{attempt['id']}/handwritten-upload",
        headers=headers,
        files={"file": ("answers.pdf", _pdf(), "application/pdf")},
    )


# ---------- DEF-001: answers are final once submitted ----------


def test_submitted_typed_answer_cannot_be_changed(client, db_session, graded):
    headers, question_id, attempt = _start(client, "def001@example.com")
    answer = _submit(client, headers, question_id, attempt)["answers"][0]

    change = client.patch(
        f"/api/studio/attempts/{attempt['id']}/mappings",
        headers=headers,
        json={"mappings": [{"submittedAnswerId": answer["id"], "questionId": question_id, "ocrExtractedText": "Better"}]},
    )
    assert change.status_code == 409
    assert _upload(client, headers, attempt).status_code == 409

    # Even text that got there some other way is not graded in a typed exam
    db_session.query(SubmittedAnswer).filter_by(id=answer["id"]).update({"ocr_extracted_text": "Better"})
    db_session.commit()
    result = client.post(f"/api/studio/attempts/{attempt['id']}/evaluate", headers=headers)
    assert result.status_code == 200, result.text
    assert graded == ["My own answer"]


def test_typed_answers_cannot_be_replaced_by_a_sheet_after_failed_grading(client, db_session, graded):
    headers, question_id, attempt = _start(client, "def001b@example.com")
    _submit(client, headers, question_id, attempt)
    _row(db_session, attempt).status = "evaluation_failed"
    db_session.commit()
    assert _upload(client, headers, attempt).status_code == 409


# ---------- DEF-002: an attempt is graded once ----------


def test_only_one_of_two_grading_requests_runs(client, db_session, graded, new_session):
    headers, question_id, attempt = _start(client, "def002@example.com")
    _submit(client, headers, question_id, attempt)

    with new_session() as first, new_session() as second:
        # Both requests have read the attempt as "submitted" before either starts grading
        seen_by_first, seen_by_second = first.get(ExamAttempt, attempt["id"]), second.get(ExamAttempt, attempt["id"])
        assert seen_by_first.status == seen_by_second.status == "submitted"
        first.commit()
        studio._claim_for_evaluation(first, seen_by_first)
        with pytest.raises(HTTPException) as refused:
            studio._claim_for_evaluation(second, seen_by_second)
        assert refused.value.status_code == 409

    # While it is being graded a new request is refused; long afterwards it may start again
    url = f"/api/studio/attempts/{attempt['id']}/evaluate"
    assert client.post(url, headers=headers).status_code == 409
    db_session.query(ExamAttempt).filter_by(id=attempt["id"]).update(
        {"updated_at": datetime.now(timezone.utc) - timedelta(hours=1)}
    )
    db_session.commit()
    result = client.post(url, headers=headers)
    assert result.status_code == 200, result.text
    assert result.json()["totalAwardedMarks"] == 6
    assert db_session.query(EvaluationResult).filter_by(attempt_id=attempt["id"]).count() == 1


def test_reaching_the_ai_limit_does_not_block_the_attempt(client, db_session, graded, monkeypatch):
    headers, question_id, attempt = _start(client, "def002b@example.com")
    _submit(client, headers, question_id, attempt)
    monkeypatch.setattr(studio, "reserve_ai_quota", _quota_reached)
    assert client.post(f"/api/studio/attempts/{attempt['id']}/evaluate", headers=headers).status_code == 429
    assert _row(db_session, attempt).status == "submitted"


def _quota_reached(**kwargs):
    raise HTTPException(status_code=429, detail="AI usage quota reached.")


# ---------- DEF-007: answer sheets have a deadline too ----------


@pytest.mark.parametrize("mode", ["typed", "handwritten_pdf"])
def test_late_answer_sheet_is_refused(client, db_session, graded, mode):
    headers, _, attempt = _start(client, f"def007.{mode}@example.com", mode)
    row = _row(db_session, attempt)
    assert row.deadline_at is not None
    row.deadline_at = datetime.now(timezone.utc) - timedelta(hours=5)
    db_session.commit()
    late = _upload(client, headers, attempt)
    assert late.status_code == 409
    assert "Time is over" in late.json()["detail"]


def test_handwritten_exam_gets_extra_time_to_scan(client, db_session, graded):
    _, _, attempt = _start(client, "def007b@example.com", "handwritten_pdf")
    row = _row(db_session, attempt)
    assert row.deadline_at - row.started_at == timedelta(minutes=10 + settings.EXAM_SCAN_UPLOAD_MINUTES)


# ---------- DEF-006: a job never waits for a worker that is not there ----------


class FakeRedis:
    def __init__(self, worker_running: bool):
        self.worker_running, self.pushed = worker_running, []

    async def exists(self, key):
        return int(self.worker_running)

    async def rpush(self, key, value):
        self.pushed.append(value)

    async def aclose(self):
        pass


@pytest.mark.parametrize("worker_running", [False, True])
def test_job_runs_here_when_no_worker_is_running(client, graded, monkeypatch, new_session, worker_running):
    import redis.asyncio as aioredis

    redis = FakeRedis(worker_running)
    monkeypatch.setattr(aioredis, "from_url", lambda *a, **k: redis)
    monkeypatch.setattr(settings, "REDIS_URL", "redis://test")
    monkeypatch.setattr(settings, "VERCEL", "1")
    _, headers = open_studio(client, f"def006.{worker_running}@example.com")
    job = client.post("/api/studio/jobs/exams/generate", headers=headers, json=EXAM_REQUEST)
    assert job.status_code == 202, job.text
    assert job.json()["status"] == ("queued" if worker_running else "completed")
    assert redis.pushed == ([job.json()["id"]] if worker_running else [])


def test_abandoned_job_fails_and_can_be_retried(client, db_session, graded, new_session):
    session, headers = open_studio(client, "def006b@example.com")
    job = BackgroundJob(
        workspace_id=session["workspaceId"], user_id=session["user"]["id"], job_type="mock_generate",
        payload=EXAM_REQUEST, created_at=datetime.now(timezone.utc) - timedelta(hours=1),
    )
    db_session.add(job)
    db_session.commit()
    assert client.get(f"/api/studio/jobs/{job.id}", headers=headers).json()["status"] == "failed"
    retried = client.post(f"/api/studio/jobs/{job.id}/retry", headers=headers)
    assert retried.status_code == 202 and retried.json()["status"] == "queued"
    db_session.expire_all()  # the job ran in a session of its own
    done = client.get(f"/api/studio/jobs/{job.id}", headers=headers).json()
    assert done["status"] == "completed", done


def test_same_job_is_not_run_twice(client, db_session, graded):
    session, _ = open_studio(client, "def006c@example.com")
    job = BackgroundJob(workspace_id=session["workspaceId"], job_type="mock_generate", payload=EXAM_REQUEST)
    job.status = "running"
    db_session.add(job)
    db_session.commit()
    asyncio.run(job_service.execute_background_job(db_session, job.id))
    assert (job.attempts_count or 0) == 0


# ---------- DEF-003: interview AI is limited ----------


def _docx(xml: bytes) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("word/document.xml", xml)
    return buf.getvalue()


def _resume(client, headers, name, content):
    return client.post("/api/interview/resume/upload", headers=headers, files={"file": (name, content)})


def test_interview_ai_calls_are_counted_and_limited(client, db_session, monkeypatch):
    session, headers = open_studio(client, "def003@example.com")
    calls = {"ok": 0}

    async def resume(**kwargs):
        calls["ok"] += 1
        return {"overallFitScore": 70}

    async def broken(**kwargs):
        raise HTTPException(status_code=502, detail="AI is down")

    monkeypatch.setattr(settings, "RATE_LIMIT_ENABLED", False)
    monkeypatch.setattr(settings, "AI_API_KEY", "test-key")
    monkeypatch.setattr(settings, "AI_QUOTA_ENABLED", True)
    monkeypatch.setattr(settings, "AI_QUOTA_RESUME_LIMIT", 2)
    text = b"Python developer with projects"

    monkeypatch.setattr(ai_service, "analyze_resume", broken)
    assert _resume(client, headers, "cv.txt", text).status_code == 502  # does not use up the limit
    monkeypatch.setattr(ai_service, "analyze_resume", resume)
    codes = [_resume(client, headers, "cv.txt", text).status_code for _ in range(3)]
    assert codes[:2] == [codes[0]] * 2 and codes[0] < 300
    assert codes[2] == 429 and calls["ok"] == 2
    rows = db_session.query(AIUsageLedger).filter_by(user_id=session["user"]["id"], operation_type="resume").all()
    assert sorted(r.status for r in rows) == ["completed", "completed", "released"]


def test_interview_ai_routes_have_a_rate_limit(client, monkeypatch):
    _, headers = open_studio(client, "def003b@example.com")
    monkeypatch.setattr(settings, "RATE_LIMIT_ENABLED", True)
    monkeypatch.setattr(settings, "RATE_LIMIT_AI_PER_MIN", 1)
    codes = [_resume(client, headers, "cv.exe", b"x").status_code for _ in range(2)]
    assert codes == [400, 429]


def test_oversized_and_unsafe_resumes_are_refused(client, monkeypatch):
    _, headers = open_studio(client, "def003c@example.com")
    monkeypatch.setattr(settings, "RATE_LIMIT_ENABLED", False)
    bomb = _docx(b"<a>" + b" " * (60 * 1024 * 1024) + b"</a>")
    assert len(bomb) < 100_000
    assert _resume(client, headers, "cv.docx", bomb).status_code == 413
    entities = _docx(b'<!DOCTYPE a [<!ENTITY x "xxxx">]><a>&x;</a>')
    assert _resume(client, headers, "cv.docx", entities).status_code == 400
    many = _resume(client, headers, "cv.pdf", _pdf(31))
    assert many.status_code == 400 and "31 pages" in many.json()["detail"]


# ---------- DEF-008: blank options do not move the correct answer ----------


def _quiz(monkeypatch, options, correct):
    async def fake(*args, **kwargs):
        question = {"questionText": "Pick B", "options": options, "correctOptionIndex": correct, "explanation": "e"}
        return {"title": "Quiz", "questions": [question]}, {}

    monkeypatch.setattr(ai_service, "api_key", "test-key")
    monkeypatch.setattr(ai_service, "_call_llm_exam_safe_with_usage", fake)
    return asyncio.run(ai_service.generate_exam_quiz("Some source text that is long enough", count=1))


def test_correct_option_follows_when_blanks_are_removed(monkeypatch):
    quiz = _quiz(monkeypatch, ["A", "", None, "B"], 3)
    question = (quiz if isinstance(quiz, dict) else quiz.model_dump())["questions"][0]
    assert question["options"] == ["A", "B"]
    assert question["options"][question["correctOptionIndex"]] == "B"


def test_question_without_a_real_correct_option_is_refused(monkeypatch):
    with pytest.raises(HTTPException):
        _quiz(monkeypatch, ["A", "", "B"], 1)
