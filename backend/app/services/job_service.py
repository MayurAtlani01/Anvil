from datetime import datetime, timedelta, timezone
from typing import Any, Dict, Optional
from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.core.config import settings
from app.db.models import BackgroundJob, ExamAttempt, GeneratedExam, GeneratedExamQuestion, StudioResource, StudioSubject
from app.schemas.studio import MockExamGenerateRequest
from app.services.ai_quota_service import reconcile_ai_quota, reserve_ai_quota
from app.services.ai_service import ai_service
from app.services.exam_studio_service import (
    AI_EVAL_DISCLAIMER,
    evaluate_question_answer_with_ai,
    generate_mock_exam_with_ai,
    validate_studio_mock_exam_scope,
)


WORKER_ALIVE_KEY = "anvil:studio:worker-alive"
JOB_ABANDONED_AFTER = timedelta(minutes=15)


def fail_abandoned_job(db: Session, job: BackgroundJob) -> None:
    """A job nobody finished would wait forever; as failed it can be retried."""
    since = job.started_at or job.created_at
    if job.status not in ("queued", "running") or not since:
        return
    if since.tzinfo is None:
        since = since.replace(tzinfo=timezone.utc)
    if datetime.now(timezone.utc) - since < JOB_ABANDONED_AFTER:
        return
    job.status = "failed"
    job.stage = "Failed"
    job.error_code = "JOB_ABANDONED"
    job.error_message = "This took too long and was stopped. Please try again."
    job.completed_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(job)


async def push_job_to_redis_queue(job_id: str) -> bool:
    """Give the job to the standalone worker. False when no worker is running to pick it up."""
    if not settings.REDIS_URL.strip():
        return False
    try:
        import redis.asyncio as aioredis  # type: ignore[import-not-found]

        client = aioredis.from_url(settings.REDIS_URL, decode_responses=True, socket_timeout=2.0)
        try:
            if not await client.exists(WORKER_ALIVE_KEY):
                return False
            await client.rpush("anvil:studio:jobs", job_id)
            return True
        finally:
            await client.aclose()
    except Exception:
        return False


def create_background_job(
    db: Session,
    workspace_id: str,
    user_id: Optional[str],
    job_type: str,
    payload: Dict[str, Any],
    max_attempts: int = 2,
) -> BackgroundJob:
    job = BackgroundJob(
        workspace_id=workspace_id,
        user_id=user_id,
        job_type=job_type,
        status="queued",
        progress_pct=0,
        stage="Queued",
        payload=payload,
        max_attempts=max_attempts,
    )
    db.add(job)
    db.commit()
    db.refresh(job)
    return job


async def execute_background_job(db: Session, job_id: str, request_id: Optional[str] = None) -> BackgroundJob:
    """Execute a queued/failed background job durably and idempotently without duplicating AI charges."""
    job = db.query(BackgroundJob).filter(BackgroundJob.id == job_id).first()
    if not job:
        raise ValueError(f"Job '{job_id}' not found.")

    if job.status in ("completed", "cancelled"):
        return job

    # Taken in one step, so the same job never runs twice at once.
    taken = (
        db.query(BackgroundJob)
        .filter(BackgroundJob.id == job_id, BackgroundJob.status.in_(["queued", "failed"]))
        .update({BackgroundJob.status: "running"}, synchronize_session=False)
    )
    db.commit()
    db.refresh(job)
    if not taken:
        return job

    job.started_at = datetime.now(timezone.utc)
    job.attempts_count = (job.attempts_count or 0) + 1
    job.progress_pct = 15
    job.stage = "Validating job inputs"
    job.error_code = None
    job.error_message = None
    db.commit()

    try:
        if job.job_type == "mock_generate":
            result = await _run_mock_generate_job(db, job, request_id)
        elif job.job_type == "evaluate":
            result = await _run_evaluate_attempt_job(db, job, request_id)
        else:
            raise ValueError(f"Unsupported background job_type: {job.job_type}")

        job.status = "completed"
        job.progress_pct = 100
        job.stage = "Completed"
        job.result_data = result
        job.completed_at = datetime.now(timezone.utc)
        db.commit()
        db.refresh(job)
        return job

    except HTTPException as exc:
        db.rollback()
        job = db.query(BackgroundJob).filter(BackgroundJob.id == job_id).first()
        if job:
            job.status = "failed"
            job.error_code = f"HTTP_{exc.status_code}"
            job.error_message = str(exc.detail)
            job.stage = "Failed"
            job.completed_at = datetime.now(timezone.utc)
            db.commit()
            db.refresh(job)
        raise
    except Exception as exc:
        db.rollback()
        job = db.query(BackgroundJob).filter(BackgroundJob.id == job_id).first()
        if job:
            job.status = "failed"
            job.error_code = "INTERNAL_JOB_ERROR"
            job.error_message = "Background job encountered an unexpected error."
            job.stage = "Failed"
            job.completed_at = datetime.now(timezone.utc)
            db.commit()
            db.refresh(job)
        raise ValueError(str(exc)) from exc


async def _run_mock_generate_job(db: Session, job: BackgroundJob, request_id: Optional[str]) -> Dict[str, Any]:
    req = MockExamGenerateRequest(**(job.payload or {}))
    existing_exam_id = (job.result_data or {}).get("examId") if job.result_data else None
    if existing_exam_id:
        return {"examId": existing_exam_id}

    subject, resources = validate_studio_mock_exam_scope(
        db=db,
        workspace_id=job.workspace_id,
        subject_id=req.subjectId,
        resource_ids=req.resourceIds,
        focus_topics=req.focusTopics,
    )

    job.progress_pct = 40
    job.stage = "Reserving AI quota and generating questions"
    db.commit()

    ledger = reserve_ai_quota(
        db=db,
        operation_type="mock_exam",
        provider=ai_service.provider,
        model=ai_service.model,
        user_id=job.user_id,
        workspace_id=job.workspace_id,
        request_id=request_id,
    )
    started = datetime.now(timezone.utc)
    try:
        generated, usage = await generate_mock_exam_with_ai(
            req=req,
            resources=resources,
            subject_name=subject.name if subject else req.subjectName,
            return_usage=True,
        )
        elapsed_ms = int((datetime.now(timezone.utc) - started).total_seconds() * 1000)
        reconcile_ai_quota(
            db,
            ledger.id,
            success=True,
            processing_ms=elapsed_ms,
            input_tokens=usage.get("input_tokens"),
            output_tokens=usage.get("output_tokens"),
            total_tokens=usage.get("total_tokens"),
        )
    except Exception:
        elapsed_ms = int((datetime.now(timezone.utc) - started).total_seconds() * 1000)
        reconcile_ai_quota(db, ledger.id, success=False, processing_ms=elapsed_ms)
        raise

    job.progress_pct = 80
    job.stage = "Saving mock exam"
    db.commit()

    sections_meta = [s.model_dump() for s in req.sectionPattern] if req.sectionPattern else []
    exam = GeneratedExam(
        workspace_id=job.workspace_id,
        subject_id=subject.id if subject else None,
        created_by_user_id=job.user_id,
        subject_name=subject.name if subject else req.subjectName,
        title=generated["title"],
        mode=req.mode,
        total_marks=generated["totalMarks"],
        duration_minutes=req.durationMinutes,
        difficulty=req.difficulty,
        question_count=generated["questionCount"],
        source_resource_ids=[r.id for r in resources],
        sections_meta=sections_meta,
        include_pyq_inspired=req.includePyqInspired,
        marking_scheme_confirmed=bool(req.confirmCustomScheme or req.sectionPattern or req.mode == "custom_practice"),
        marking_scheme_note=generated.get("markingSchemeNote"),
        status="ready",
    )
    db.add(exam)
    db.flush()
    for q_data in generated["questions"]:
        db.add(
            GeneratedExamQuestion(
                exam_id=exam.id,
                order_index=q_data["orderIndex"],
                question_number=q_data["questionNumber"],
                section_name=q_data["sectionName"],
                question_text=q_data["questionText"],
                question_type=q_data["questionType"],
                marks=q_data["marks"],
                topic=q_data["topic"],
                chapter=q_data["chapter"],
                difficulty=q_data["difficulty"],
                rubric_points=q_data["rubricPoints"],
                model_answer_outline=q_data["modelAnswerOutline"],
                source_provenance=q_data["sourceProvenance"],
                evaluation_supported=q_data["evaluationSupported"],
                evaluation_support_note=q_data["evaluationSupportNote"],
            )
        )
    db.commit()
    return {"examId": exam.id, "title": exam.title, "totalMarks": exam.total_marks}


async def _run_evaluate_attempt_job(db: Session, job: BackgroundJob, request_id: Optional[str]) -> Dict[str, Any]:
    from app.routers.studio import execute_attempt_evaluation

    attempt_id = str((job.payload or {}).get("attemptId") or "")
    attempt = (
        db.query(ExamAttempt)
        .filter(ExamAttempt.id == attempt_id, ExamAttempt.workspace_id == job.workspace_id)
        .first()
    )
    if not attempt:
        raise ValueError("Exam attempt not found.")
    if attempt.status == "evaluated":
        return {"attemptId": attempt.id, "percentage": attempt.percentage}

    job.progress_pct = 45
    job.stage = "Evaluating answers against rubric"
    db.commit()

    evaluated = await execute_attempt_evaluation(
        db=db,
        attempt=attempt,
        user_id=job.user_id,
        request_id=request_id,
    )
    return {
        "attemptId": evaluated.id,
        "status": evaluated.status,
        "totalAwardedMarks": evaluated.totalAwardedMarks,
        "maxMarks": evaluated.maxMarks,
        "percentage": evaluated.percentage,
    }
