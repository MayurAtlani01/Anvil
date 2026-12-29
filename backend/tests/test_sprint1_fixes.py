from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
import os
from pathlib import Path
from typing import List

from alembic import command
from alembic.config import Config
from fastapi import HTTPException
import pytest
from sqlalchemy import create_engine, event, inspect, text
from sqlalchemy.dialects import postgresql
from sqlalchemy.orm import sessionmaker

from app.core.config import settings
from app.db.database import Base
from app.db.models import (
    AIUsageLedger,
    EvaluationAuditLog,
    EvaluationResult,
    ExamAttempt,
    GeneratedExam,
    GeneratedExamQuestion,
    IdempotencyRecord,
    StudioUser,
    WorkspaceMember,
)
from app.services.ai_quota_service import reconcile_ai_quota, reserve_ai_quota
from app.services.ai_service import ai_service
from app.services.idempotency_service import (
    begin_idempotent_operation,
    complete_idempotent_operation,
    fail_idempotent_operation,
)


def _register_user(client, email: str, name: str = "Sprint One"):
    res = client.post(
        "/api/studio/auth/register",
        json={"email": email, "fullName": name, "password": "StrongPassword123!"},
    )
    assert res.status_code == 201, res.text
    d = res.json()
    return d, {
        "Authorization": f"Bearer {d['accessToken']}",
        "X-Anvil-Workspace-Id": d["workspaceId"],
    }


def _create_sample_exam(db_session, workspace_id: str, user_id: str, marks: int = 10):
    exam = GeneratedExam(
        workspace_id=workspace_id,
        created_by_user_id=user_id,
        subject_name="Operating Systems",
        title="Sprint 1 Test Exam",
        total_marks=marks,
        duration_minutes=30,
        question_count=1,
        marking_scheme_confirmed=True,
    )
    db_session.add(exam)
    db_session.flush()
    q = GeneratedExamQuestion(
        exam_id=exam.id,
        order_index=0,
        question_number="1",
        section_name="Section A",
        question_text="Explain virtual memory and page tables.",
        question_type="short_answer",
        marks=marks,
        topic="Virtual Memory",
        evaluation_supported=True,
    )
    db_session.add(q)
    db_session.commit()
    return exam.id, q.id


# ==========================================
# BUG-001: AI QUOTA LOCKING & POSTGRESQL COMPATIBILITY
# ==========================================


def test_bug001_quota_reservation_exhaustion_scopes_and_reconcile(db_session, monkeypatch):
    monkeypatch.setattr(settings, "AI_QUOTA_ENABLED", True)
    monkeypatch.setattr(settings, "AI_QUOTA_QUIZ_LIMIT", 2)
    monkeypatch.setattr(settings, "AI_QUOTA_REVISION_NOTE_LIMIT", 2)

    # Normal reservation for user A
    l1 = reserve_ai_quota(db_session, "quiz", "gemini", "m", user_id="u_scope_a")
    assert l1.status == "reserved"
    reconcile_ai_quota(db_session, l1.id, success=True, processing_ms=42, input_tokens=10, output_tokens=20, total_tokens=30)

    # Second reservation succeeds
    l2 = reserve_ai_quota(db_session, "quiz", "gemini", "m", user_id="u_scope_a")
    assert l2.status == "reserved"

    # Third reservation in same scope raises 429
    with pytest.raises(HTTPException) as exc_info:
        reserve_ai_quota(db_session, "quiz", "gemini", "m", user_id="u_scope_a")
    assert exc_info.value.status_code == 429

    # Independent operation_type scope is unaffected
    l_other_op = reserve_ai_quota(db_session, "revision_note", "gemini", "m", user_id="u_scope_a")
    assert l_other_op.status == "reserved"

    # Independent user scope is unaffected
    l_other_user = reserve_ai_quota(db_session, "quiz", "gemini", "m", user_id="u_scope_b")
    assert l_other_user.status == "reserved"

    # Releasing a failed AI call frees the quota slot for user A
    reconcile_ai_quota(db_session, l2.id, success=False, processing_ms=15)
    l3 = reserve_ai_quota(db_session, "quiz", "gemini", "m", user_id="u_scope_a")
    assert l3.status == "reserved"


def test_bug001_postgresql_sql_never_combines_for_update_with_count(tmp_path: Path, monkeypatch):
    """Verify PostgreSQL SQL emitted by reserve_ai_quota uses advisory locking and an unlocked COUNT(*)."""
    monkeypatch.setattr(settings, "AI_QUOTA_ENABLED", True)
    monkeypatch.setattr(settings, "AI_QUOTA_QUIZ_LIMIT", 5)

    local_engine = create_engine(f"sqlite:///{(tmp_path / 'pg_sql_check.db').as_posix()}")
    Base.metadata.create_all(bind=local_engine)
    LocalSession = sessionmaker(bind=local_engine, autoflush=False, autocommit=False)
    s = LocalSession()

    try:
        s.add(AIUsageLedger(operation_type="quiz", provider="gemini", model="m", status="completed", user_id="other_user"))
        s.commit()

        executed_sqls: List[str] = []
        pg_dialect = postgresql.dialect()
        orig_execute = s.execute

        def spy_execute(statement, *args, **kwargs):
            try:
                compiled = str(statement.compile(dialect=pg_dialect))
            except Exception:
                compiled = str(statement)
            executed_sqls.append(compiled)
            if "pg_advisory_xact_lock" in compiled.lower():
                return None
            return orig_execute(statement, *args, **kwargs)

        monkeypatch.setattr(s.bind.dialect, "name", "postgresql")
        monkeypatch.setattr(s, "execute", spy_execute)

        ledger = reserve_ai_quota(s, "quiz", "gemini", "m", user_id="u_pg_compile")
        assert ledger.status == "reserved"

        assert any("pg_advisory_xact_lock" in sql.lower() for sql in executed_sqls), (
            f"Expected pg_advisory_xact_lock call; got {executed_sqls}"
        )
        select_queries = [
            sql
            for sql in executed_sqls
            if "studio_ai_usage_ledger" in sql.lower() and "count(" in sql.lower()
        ]
        assert select_queries, f"Expected aggregate COUNT SQL on studio_ai_usage_ledger; got {executed_sqls}"
        for sql in select_queries:
            assert "FOR UPDATE" not in sql.upper(), f"Invalid PostgreSQL FOR UPDATE on aggregate SQL: {sql}"
    finally:
        s.close()
        local_engine.dispose()


@pytest.mark.skipif(
    not os.environ.get("ANVIL_TEST_PG_URL"),
    reason="Live PostgreSQL instance not supplied via ANVIL_TEST_PG_URL.",
)
def test_bug001_live_postgresql_concurrent_quota_enforcement():
    pg_url = os.environ["ANVIL_TEST_PG_URL"]
    pg_engine = create_engine(pg_url, pool_size=10, max_overflow=5)
    Base.metadata.create_all(bind=pg_engine)
    PgSession = sessionmaker(bind=pg_engine, autoflush=False, autocommit=False)

    orig_enabled = settings.AI_QUOTA_ENABLED
    orig_limit = settings.AI_QUOTA_QUIZ_LIMIT
    settings.AI_QUOTA_ENABLED = True
    settings.AI_QUOTA_QUIZ_LIMIT = 3
    scope_user = f"pg_conc_{int(datetime.now(timezone.utc).timestamp() * 1000)}"

    def _attempt_reserve(_):
        s = PgSession()
        try:
            reserve_ai_quota(s, "quiz", "gemini", "m", user_id=scope_user)
            return "reserved"
        except HTTPException as exc:
            return f"http_{exc.status_code}"
        finally:
            s.close()

    try:
        with ThreadPoolExecutor(max_workers=8) as pool:
            results = list(pool.map(_attempt_reserve, range(8)))
        assert results.count("reserved") == 3, f"Expected strictly 3 reservations, got {results}"
        assert results.count("http_429") == 5, f"Expected strictly 5 HTTP 429 denials, got {results}"
    finally:
        settings.AI_QUOTA_ENABLED = orig_enabled
        settings.AI_QUOTA_QUIZ_LIMIT = orig_limit
        s = PgSession()
        s.query(AIUsageLedger).filter(AIUsageLedger.user_id == scope_user).delete()
        s.commit()
        s.close()
        pg_engine.dispose()


# ==========================================
# BUG-004: IDEMPOTENCY NOT POISONED BY 429 / ERRORS
# ==========================================


def test_bug004_idempotency_retry_after_429_and_failures(client, db_session, monkeypatch):
    monkeypatch.setattr(ai_service, "api_key", "dummy-key")
    monkeypatch.setattr(settings, "AI_QUOTA_ENABLED", True)
    monkeypatch.setattr(settings, "AI_QUOTA_REVISION_NOTE_LIMIT", 1)
    monkeypatch.setattr(settings, "AI_QUOTA_QUIZ_LIMIT", 1)
    monkeypatch.setattr(settings, "AI_QUOTA_MOCK_EXAM_LIMIT", 1)

    u, headers = _register_user(client, "idem.retry@example.com", "Idem User")

    # Exhaust revision note quota beforehand
    l_seed = AIUsageLedger(
        user_id=u["user"]["id"],
        operation_type="revision_note",
        provider="gemini",
        model="m",
        status="completed",
    )
    db_session.add(l_seed)
    db_session.commit()

    payload = {"text": "Deadlock requires mutual exclusion, hold and wait, no preemption, and circular wait."}
    idem_key = "sprint1-retry-429-key"

    # 1. First attempt fails with HTTP 429
    r1 = client.post(
        "/api/exam/revision-notes/generate",
        headers={**headers, "Idempotency-Key": idem_key},
        json=payload,
    )
    assert r1.status_code == 429

    # Record MUST NOT remain stuck in "in_progress"
    rec = db_session.query(IdempotencyRecord).filter(IdempotencyRecord.idempotency_key == idem_key).first()
    if rec:
        assert rec.status == "failed"

    # 2. Quota opens up (limit raised) -> SAME idempotency key must retry and succeed!
    monkeypatch.setattr(settings, "AI_QUOTA_REVISION_NOTE_LIMIT", 5)

    async def fake_llm(prompt, system_instruction, **kwargs):
        return {
            "title": "Deadlock Conditions",
            "subject": "OS",
            "topic": "Deadlocks",
            "summary": "Four Coffman conditions cause deadlock.",
            "keyPoints": ["Mutual exclusion", "Circular wait"],
            "importantFormulas": [],
            "codeOrSnippet": None,
        }

    monkeypatch.setattr(ai_service, "_call_llm_exam_safe", fake_llm)
    r2 = client.post(
        "/api/exam/revision-notes/generate",
        headers={**headers, "Idempotency-Key": idem_key},
        json=payload,
    )
    assert r2.status_code == 200, r2.text

    # 3. Repeating completed idempotency key replays exact stored response without second AI call
    called_again = {"flag": False}

    async def fail_if_called(*args, **kwargs):
        called_again["flag"] = True
        raise AssertionError("Completed idempotent retry should replay, not invoke AI")

    monkeypatch.setattr(ai_service, "_call_llm_exam_safe", fail_if_called)
    r3 = client.post(
        "/api/exam/revision-notes/generate",
        headers={**headers, "Idempotency-Key": idem_key},
        json=payload,
    )
    assert r3.status_code == 200
    assert r3.json() == r2.json()
    assert called_again["flag"] is False

    # 4. Also check quiz & studio mock exam idempotency release on 429
    db_session.add(AIUsageLedger(user_id=u["user"]["id"], operation_type="quiz", provider="gemini", model="m", status="completed"))
    db_session.add(AIUsageLedger(user_id=u["user"]["id"], operation_type="mock_exam", provider="gemini", model="m", status="completed"))
    db_session.commit()

    rq = client.post(
        "/api/exam/quiz/generate",
        headers={**headers, "Idempotency-Key": "quiz-429-key"},
        json={"text": "Paging avoids external fragmentation cleanly."},
    )
    assert rq.status_code == 429
    rq_rec = db_session.query(IdempotencyRecord).filter(IdempotencyRecord.idempotency_key == "quiz-429-key").first()
    if rq_rec:
        assert rq_rec.status == "failed"

    rs = client.post(
        "/api/studio/exams/generate",
        headers={**headers, "Idempotency-Key": "mock-429-key"},
        json={"focusTopics": ["Paging"], "totalMarks": 10, "questionCount": 2},
    )
    assert rs.status_code == 429
    rs_rec = db_session.query(IdempotencyRecord).filter(IdempotencyRecord.idempotency_key == "mock-429-key").first()
    if rs_rec:
        assert rs_rec.status == "failed"

    # 5. Concurrent in-progress conflict still yields 409, and independent keys remain unaffected
    in_prog = begin_idempotent_operation(
        db_session,
        scope_key=f"{u['user']['id']}:exam_quiz",
        operation="exam_quiz",
        idempotency_key="active-inflight-key",
        request_payload={"x": 1},
    )
    assert in_prog.replayed is False
    with pytest.raises(HTTPException) as conflict:
        begin_idempotent_operation(
            db_session,
            scope_key=f"{u['user']['id']}:exam_quiz",
            operation="exam_quiz",
            idempotency_key="active-inflight-key",
            request_payload={"x": 1},
        )
    assert conflict.value.status_code == 409
    # cleanup does not mask callers
    fail_idempotent_operation(db_session, in_prog.record_id)
    complete_check = begin_idempotent_operation(
        db_session,
        scope_key=f"{u['user']['id']}:exam_quiz",
        operation="exam_quiz",
        idempotency_key="active-inflight-key",
        request_payload={"x": 1},
    )
    assert complete_check.replayed is False
    complete_idempotent_operation(db_session, complete_check.record_id, 200, {"ok": True})


# ==========================================
# BUG-005: PRESERVE EVALUATION AUDIT HISTORY ON RE-EVALUATION & MIGRATION 004
# ==========================================


def test_bug005_reevaluation_preserves_audit_history_and_nullable_fk(client, db_session, monkeypatch):
    monkeypatch.setattr(ai_service, "api_key", "dummy-key")
    stud, headers_s = _register_user(client, "stud.bug5@example.com", "Student B5")
    inst, _ = _register_user(client, "inst.bug5@example.com", "Instructor B5")

    inst_user = db_session.query(StudioUser).filter(StudioUser.id == inst["user"]["id"]).first()
    inst_user.role = "instructor"
    db_session.add(WorkspaceMember(workspace_id=stud["workspaceId"], user_id=inst_user.id, role="member"))
    db_session.commit()

    login_inst = client.post(
        "/api/studio/auth/login",
        json={"email": "inst.bug5@example.com", "password": "StrongPassword123!"},
    )
    assert login_inst.status_code == 200
    headers_inst = {
        "Authorization": f"Bearer {login_inst.json()['accessToken']}",
        "X-Anvil-Workspace-Id": stud["workspaceId"],
    }

    exam_id, q_id = _create_sample_exam(db_session, stud["workspaceId"], stud["user"]["id"], marks=10)
    att_res = client.post("/api/studio/attempts/start", headers=headers_s, json={"examId": exam_id})
    assert att_res.status_code == 201
    att_id = att_res.json()["id"]

    sub_res = client.post(
        f"/api/studio/attempts/{att_id}/submit",
        headers=headers_s,
        json={"answers": [{"questionId": q_id, "typedAnswer": "Page tables map virtual pages to physical frames."}]},
    )
    assert sub_res.status_code == 200

    async def fake_eval(*args, **kwargs):
        return {
            "awardedMarks": 7.0,
            "confidence": "high",
            "conceptualCorrectness": "Solid",
            "importantPointsCovered": ["Mapping"],
            "missingConcepts": ["TLB"],
            "explanationQuality": "Clear",
            "relevanceToQuestion": "Direct",
            "answerStructure": "Good",
            "technicalTerminology": "Accurate",
            "factualErrors": [],
            "improvementSuggestions": ["Mention TLB"],
            "rubricBreakdown": [],
        }

    monkeypatch.setattr(ai_service, "_call_llm_exam_safe", fake_eval)

    # 1. Initial AI evaluation
    ev1 = client.post(f"/api/studio/attempts/{att_id}/evaluate", headers=headers_s)
    assert ev1.status_code == 200
    eval1_id = ev1.json()["evaluations"][0]["id"]

    # 2. Student submits challenge dispute
    dispute = client.post(
        f"/api/studio/attempts/{att_id}/evaluations/{eval1_id}/review",
        headers=headers_s,
        json={"studentChallengeNote": "I discussed multi-level page tables too."},
    )
    assert dispute.status_code == 200

    # 3. Instructor overrides marks
    adj = client.post(
        f"/api/studio/attempts/{att_id}/evaluations/{eval1_id}/review",
        headers=headers_inst,
        json={"studentOverrideMarks": 9.0, "studentChallengeNote": "Accepted multi-level detail."},
    )
    assert adj.status_code == 200
    assert len(adj.json()["auditTrail"]) == 3

    # 4. Simulate re-evaluation (e.g. attempt returned to submitted/needs_review -> evaluated again)
    att_obj = db_session.query(ExamAttempt).filter(ExamAttempt.id == att_id).first()
    att_obj.status = "submitted"
    db_session.commit()

    ev2 = client.post(f"/api/studio/attempts/{att_id}/evaluate", headers=headers_s)
    assert ev2.status_code == 200, ev2.text
    payload = ev2.json()
    eval2_id = payload["evaluations"][0]["id"]
    assert eval2_id != eval1_id

    actions = [item["action"] for item in payload["auditTrail"]]
    assert actions == ["ai_initial", "student_dispute", "reviewer_adjustment", "ai_initial"], actions
    # Old audit entries retain NULL evaluationId, while new entry links to eval2_id
    assert payload["auditTrail"][0]["evaluationId"] is None
    assert payload["auditTrail"][1]["evaluationId"] is None
    assert payload["auditTrail"][2]["evaluationId"] is None
    assert payload["auditTrail"][3]["evaluationId"] == eval2_id

    # 5. Directly deleting evaluation row preserves audit rows via SET NULL
    db_session.query(EvaluationResult).filter(EvaluationResult.id == eval2_id).delete()
    db_session.commit()
    persisted_audits = (
        db_session.query(EvaluationAuditLog)
        .filter(EvaluationAuditLog.attempt_id == att_id)
        .order_by(EvaluationAuditLog.created_at.asc())
        .all()
    )
    assert len(persisted_audits) == 4
    assert all(a.evaluation_id is None for a in persisted_audits)


def test_bug005_alembic_004_upgrade_and_safe_downgrade(tmp_path: Path):
    db_path = tmp_path / "mig004.db"
    db_url = f"sqlite:///{db_path.as_posix()}"
    backend_dir = Path(__file__).resolve().parents[1]
    cfg = Config(str(backend_dir / "alembic.ini"))
    cfg.set_main_option("script_location", str(backend_dir / "alembic"))
    cfg.set_main_option("sqlalchemy.url", db_url)

    # Upgrade empty DB through 004
    command.upgrade(cfg, "head")
    eng = create_engine(db_url)
    insp = inspect(eng)
    cols = {c["name"]: c for c in insp.get_columns("studio_evaluation_audit_logs")}
    assert cols["evaluation_id"]["nullable"] is True
    fks = [fk for fk in insp.get_foreign_keys("studio_evaluation_audit_logs") if "evaluation_id" in fk.get("constrained_columns", [])]
    assert fks and (fks[0].get("options") or {}).get("ondelete", "").upper() == "SET NULL"

    # Insert an audit row with NULL evaluation_id -> downgrade to 003 MUST refuse safely!
    with eng.begin() as conn:
        conn.execute(text("INSERT INTO studio_users (id, anvil_id, email, full_name, password_hash, role, account_status, is_active) VALUES ('u1','ANV-1','u1@x.com','U1','h','student','active',true)"))
        conn.execute(text("INSERT INTO studio_workspaces (id, name, owner_user_id) VALUES ('ws_mig004_01','W','u1')"))
        conn.execute(text("INSERT INTO studio_generated_exams (id, workspace_id, title, total_marks, duration_minutes, question_count) VALUES ('ex1','ws_mig004_01','T',10,30,1)"))
        conn.execute(text("INSERT INTO studio_exam_attempts (id, workspace_id, user_id, exam_id, status, duration_seconds, version) VALUES ('att1','ws_mig004_01','u1','ex1','evaluated',1800,1)"))
        conn.execute(text("INSERT INTO studio_evaluation_audit_logs (id, evaluation_id, attempt_id, actor_role, action, evaluation_version) VALUES ('aud1', NULL, 'att1', 'system', 'reviewer_adjustment', 1)"))

    with pytest.raises(RuntimeError, match="Cannot downgrade"):
        command.downgrade(cfg, "003_readiness_remediation")

    # Deleting the synthetic null row lets clean downgrade + re-upgrade work deterministically
    with eng.begin() as conn:
        conn.execute(text("DELETE FROM studio_evaluation_audit_logs WHERE id='aud1'"))
    command.downgrade(cfg, "003_readiness_remediation")
    command.upgrade(cfg, "head")
    eng.dispose()


# ==========================================
# BUG-006: LOCK EXAM STRUCTURE & MARKS ONCE ATTEMPTS EXIST
# ==========================================


def test_bug006_exam_structure_locked_after_attempt_exists(client, db_session, monkeypatch):
    monkeypatch.setattr(ai_service, "api_key", "dummy-key")
    stud, headers_s = _register_user(client, "stud.bug6@example.com", "Student B6")
    other, headers_other = _register_user(client, "other.bug6@example.com", "Other B6")

    exam_id, q_id = _create_sample_exam(db_session, stud["workspaceId"], stud["user"]["id"], marks=10)

    # 1. BEFORE any attempt exists -> marks and question edits succeed
    pre = client.patch(
        f"/api/studio/exams/{exam_id}",
        headers=headers_s,
        json={"title": "Updated Before Attempt", "questions": [{"id": q_id, "marks": 15, "questionText": "Updated question stem?"}]},
    )
    assert pre.status_code == 200
    assert pre.json()["totalMarks"] == 15

    # Cross-workspace user cannot modify exam
    cross = client.patch(
        f"/api/studio/exams/{exam_id}",
        headers=headers_other,
        json={"title": "Hijacked"},
    )
    assert cross.status_code == 404

    # 2. Start and evaluate an attempt
    att = client.post("/api/studio/attempts/start", headers=headers_s, json={"examId": exam_id})
    assert att.status_code == 201
    att_id = att.json()["id"]
    client.post(f"/api/studio/attempts/{att_id}/submit", headers=headers_s, json={"answers": [{"questionId": q_id, "typedAnswer": "Answer."}]})

    async def fake_eval(*args, **kwargs):
        return {
            "awardedMarks": 12.0,
            "confidence": "high",
            "conceptualCorrectness": "Good",
            "importantPointsCovered": ["A"],
            "missingConcepts": [],
            "explanationQuality": "Clear",
            "relevanceToQuestion": "Direct",
            "answerStructure": "Good",
            "technicalTerminology": "Accurate",
            "factualErrors": [],
            "improvementSuggestions": [],
            "rubricBreakdown": [],
        }

    monkeypatch.setattr(ai_service, "_call_llm_exam_safe", fake_eval)
    ev = client.post(f"/api/studio/attempts/{att_id}/evaluate", headers=headers_s)
    assert ev.status_code == 200
    assert ev.json()["maxMarks"] == 15.0
    assert ev.json()["percentage"] == 80.0

    # 3. Harmless title edit AFTER attempt exists IS permitted
    title_only = client.patch(
        f"/api/studio/exams/{exam_id}",
        headers=headers_s,
        json={"title": "Renamed After Evaluation"},
    )
    assert title_only.status_code == 200
    assert title_only.json()["title"] == "Renamed After Evaluation"
    assert title_only.json()["totalMarks"] == 15

    # 4. Changing marks, question text, topic, or markingSchemeConfirmed AFTER attempt exists -> 409 Conflict
    for forbidden_payload in (
        {"questions": [{"id": q_id, "marks": 30}]},
        {"questions": [{"id": q_id, "questionText": "Mutated text after eval?"}]},
        {"questions": [{"id": q_id, "topic": "Different Topic"}]},
        {"markingSchemeConfirmed": False},
    ):
        resp = client.patch(f"/api/studio/exams/{exam_id}", headers=headers_s, json=forbidden_payload)
        assert resp.status_code == 409, f"Expected 409 for {forbidden_payload}, got {resp.status_code}"

    # Verify evaluated attempt marks/percentage remain untouched & consistent with exam.totalMarks
    refetch_att = client.get(f"/api/studio/attempts/{att_id}", headers=headers_s).json()
    refetch_exam = client.get(f"/api/studio/exams/{exam_id}", headers=headers_s).json()
    assert refetch_exam["totalMarks"] == 15
    assert refetch_att["maxMarks"] == 15.0
    assert refetch_att["percentage"] == 80.0

    # 5. Workspace member (instructor) is allowed title edit BEFORE/AFTER attempt when member, non-member gets 403
    inst, _ = _register_user(client, "inst.bug6@example.com", "Instructor B6")
    inst_row = db_session.query(StudioUser).filter(StudioUser.id == inst["user"]["id"]).first()
    inst_row.role = "instructor"
    db_session.commit()
    login_inst = client.post("/api/studio/auth/login", json={"email": "inst.bug6@example.com", "password": "StrongPassword123!"})
    forb_headers = {
        "Authorization": f"Bearer {login_inst.json()['accessToken']}",
        "X-Anvil-Workspace-Id": stud["workspaceId"],
    }
    assert client.patch(f"/api/studio/exams/{exam_id}", headers=forb_headers, json={"title": "Not Member"}).status_code == 403


def test_bug004_provider_failure_and_submit_deadline_release_idempotency(client, db_session, monkeypatch):
    monkeypatch.setattr(ai_service, "api_key", "dummy-key")
    u, headers = _register_user(client, "idem.fail@example.com", "Fail Idem")

    async def boom(*args, **kwargs):
        raise RuntimeError("Unexpected provider crash")

    monkeypatch.setattr(ai_service, "_call_llm_exam_safe", boom)
    with pytest.raises(RuntimeError):
        client.post(
            "/api/exam/quiz/generate",
            headers={**headers, "Idempotency-Key": "provider-boom-key"},
            json={"text": "Transactions obey atomicity, consistency, isolation, durability."},
        )

    rec = db_session.query(IdempotencyRecord).filter(IdempotencyRecord.idempotency_key == "provider-boom-key").first()
    if rec:
        assert rec.status == "failed"

    # Also verify no reserved quota record was left dangling (should be released)
    dangling = db_session.query(AIUsageLedger).filter(AIUsageLedger.user_id == u["user"]["id"], AIUsageLedger.status == "reserved").count()
    assert dangling == 0

    # Verify submit_typed_attempt failure (e.g., expired deadline 409) releases idempotency lock cleanly
    exam_id, q_id = _create_sample_exam(db_session, u["workspaceId"], u["user"]["id"], marks=10)
    att = client.post("/api/studio/attempts/start", headers=headers, json={"examId": exam_id}).json()
    att_row = db_session.query(ExamAttempt).filter(ExamAttempt.id == att["id"]).first()
    att_row.deadline_at = datetime.now(timezone.utc) - timedelta(minutes=10)
    db_session.commit()

    sub_payload = {"answers": [{"questionId": q_id, "typedAnswer": "Valid answer"}]}
    exp_sub = client.post(
        f"/api/studio/attempts/{att['id']}/submit",
        headers={**headers, "Idempotency-Key": "deadline-sub-key"},
        json=sub_payload,
    )
    assert exp_sub.status_code == 409
    sub_rec = db_session.query(IdempotencyRecord).filter(IdempotencyRecord.idempotency_key == "deadline-sub-key").first()
    if sub_rec:
        assert sub_rec.status == "failed"

    # Once deadline is extended, retrying the EXACT SAME Idempotency-Key + payload succeeds cleanly
    att_row.deadline_at = datetime.now(timezone.utc) + timedelta(minutes=30)
    db_session.commit()
    good_sub = client.post(
        f"/api/studio/attempts/{att['id']}/submit",
        headers={**headers, "Idempotency-Key": "deadline-sub-key"},
        json=sub_payload,
    )
    assert good_sub.status_code == 200, good_sub.text



@pytest.mark.skipif(
    not os.environ.get("ANVIL_TEST_PG_URL"),
    reason="Live PostgreSQL instance not supplied via ANVIL_TEST_PG_URL.",
)
def test_live_postgresql_migrations_audit_and_concurrent_exam_lock():
    """Run real PostgreSQL Alembic 001->004 upgrade/downgrade, quota+idempotency, audit preservation, and concurrent exam lock."""
    from fastapi.testclient import TestClient
    from app.db.database import get_db
    from app.main import app

    pg_url = os.environ["ANVIL_TEST_PG_URL"]
    pg_engine = create_engine(pg_url, pool_size=10, max_overflow=5)
    backend_dir = Path(__file__).resolve().parents[1]
    cfg = Config(str(backend_dir / "alembic.ini"))
    cfg.set_main_option("script_location", str(backend_dir / "alembic"))
    cfg.set_main_option("sqlalchemy.url", pg_url.replace("%", "%%"))

    # Clean empty -> full upgrade 001 -> 002 -> 003 -> 004
    command.downgrade(cfg, "base")
    command.upgrade(cfg, "head")

    insp = inspect(pg_engine)
    cols = {c["name"]: c for c in insp.get_columns("studio_evaluation_audit_logs")}
    assert cols["evaluation_id"]["nullable"] is True
    fks = [fk for fk in insp.get_foreign_keys("studio_evaluation_audit_logs") if fk["constrained_columns"] == ["evaluation_id"]]
    assert fks and (fks[0].get("options") or {}).get("ondelete", "").upper() == "SET NULL"

    PgSession = sessionmaker(bind=pg_engine, autoflush=False, autocommit=False)

    def _override_pg_db():
        s = PgSession()
        try:
            yield s
        finally:
            s.close()

    orig_override = app.dependency_overrides.get(get_db)
    app.dependency_overrides[get_db] = _override_pg_db
    orig_key = ai_service.api_key
    orig_eval_fn = ai_service._call_llm_exam_safe
    orig_quota_enabled = settings.AI_QUOTA_ENABLED
    orig_eval_limit = settings.AI_QUOTA_EVALUATION_LIMIT
    ai_service.api_key = "pg-test-key"
    settings.AI_QUOTA_ENABLED = True
    settings.AI_QUOTA_EVALUATION_LIMIT = 5

    async def fake_pg_eval(*args, **kwargs):
        return {
            "awardedMarks": 8.0,
            "confidence": "high",
            "conceptualCorrectness": "Good",
            "importantPointsCovered": ["Paging"],
            "missingConcepts": [],
            "explanationQuality": "Clear",
            "relevanceToQuestion": "Direct",
            "answerStructure": "Good",
            "technicalTerminology": "Accurate",
            "factualErrors": [],
            "improvementSuggestions": [],
            "rubricBreakdown": [],
        }

    ai_service._call_llm_exam_safe = fake_pg_eval

    try:
        with TestClient(app) as pg_client:
            reg = pg_client.post(
                "/api/studio/auth/register",
                json={"email": "pg.user@example.com", "fullName": "PG User", "password": "StrongPassword123!"},
            )
            assert reg.status_code == 201, reg.text
            ud = reg.json()
            hdrs = {"Authorization": f"Bearer {ud['accessToken']}", "X-Anvil-Workspace-Id": ud["workspaceId"]}

            db = PgSession()
            exam_id, q_id = _create_sample_exam(db, ud["workspaceId"], ud["user"]["id"], marks=10)

            # BUG-006 concurrent start vs edit on real PostgreSQL FOR UPDATE lock
            def _edit_exam(_):
                return pg_client.patch(f"/api/studio/exams/{exam_id}", headers=hdrs, json={"questions": [{"id": q_id, "marks": 25}]})

            def _start_att(_):
                return pg_client.post("/api/studio/attempts/start", headers=hdrs, json={"examId": exam_id})

            with ThreadPoolExecutor(max_workers=2) as pool:
                f_att = pool.submit(_start_att, 0)
                f_edit = pool.submit(_edit_exam, 0)
                r_att = f_att.result()
                r_edit = f_edit.result()

            assert r_att.status_code == 201
            assert r_edit.status_code in (200, 409)
            r_post_edit = pg_client.patch(f"/api/studio/exams/{exam_id}", headers=hdrs, json={"questions": [{"id": q_id, "marks": 40}]})
            assert r_post_edit.status_code == 409

            # BUG-001 + BUG-005 on real PostgreSQL: submit, evaluate (reserves quota under PG advisory lock), override, re-evaluate
            att_id = r_att.json()["id"]
            assert pg_client.post(f"/api/studio/attempts/{att_id}/submit", headers=hdrs, json={"answers": [{"questionId": q_id, "typedAnswer": "PG answer"}]}).status_code == 200
            ev1 = pg_client.post(f"/api/studio/attempts/{att_id}/evaluate", headers=hdrs)
            assert ev1.status_code == 200, ev1.text
            assert pg_client.post(
                f"/api/studio/attempts/{att_id}/evaluations/{ev1.json()['evaluations'][0]['id']}/review",
                headers=hdrs,
                json={"studentChallengeNote": "PG dispute"},
            ).status_code == 200

            att_row = db.query(ExamAttempt).filter(ExamAttempt.id == att_id).first()
            att_row.status = "submitted"
            db.commit()
            ev2 = pg_client.post(f"/api/studio/attempts/{att_id}/evaluate", headers=hdrs)
            assert ev2.status_code == 200, ev2.text
            assert [a["action"] for a in ev2.json()["auditTrail"]] == ["ai_initial", "student_dispute", "ai_initial"]
            db.close()

            # Verify PG NULL evaluation_id blocks destructive downgrade 004 -> 003
            with pytest.raises(RuntimeError, match="Cannot downgrade"):
                command.downgrade(cfg, "003_readiness_remediation")
    finally:
        ai_service.api_key = orig_key
        ai_service._call_llm_exam_safe = orig_eval_fn
        settings.AI_QUOTA_ENABLED = orig_quota_enabled
        settings.AI_QUOTA_EVALUATION_LIMIT = orig_eval_limit
        if orig_override is not None:
            app.dependency_overrides[get_db] = orig_override
        else:
            app.dependency_overrides.pop(get_db, None)
        # Clean NULL rows before dropping base so tear-down succeeds
        with pg_engine.begin() as conn:
            conn.execute(text("DELETE FROM studio_evaluation_audit_logs"))
        command.downgrade(cfg, "base")
        pg_engine.dispose()
