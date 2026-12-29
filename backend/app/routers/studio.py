from datetime import datetime, timedelta, timezone
import re
from typing import Any, Dict, List, Literal, Optional
from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    File,
    Form,
    Header,
    HTTPException,
    Query,
    Request,
    Response,
    UploadFile,
    status,
)
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse, StreamingResponse
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.observability import metrics, request_id_ctx
from app.core.security import hash_client_ip
from app.db.database import SessionLocal, get_db
from app.db.models import (
    BackgroundJob,
    EvaluationAuditLog,
    EvaluationResult,
    ExamAttempt,
    GeneratedExam,
    GeneratedExamQuestion,
    StudioResource,
    StudioSubject,
    SubmittedAnswer,
    generate_id,
)
from app.dependencies.studio_auth import StudioAuthContext, require_studio_auth
from app.schemas.studio import (
    AnswerMappingUpdateRequest,
    AttemptAnswerSaveRequest,
    BackgroundJobResponse,
    EvaluationReviewRequest,
    ExamAttemptResponse,
    ExamAttemptStartRequest,
    GeneratedExamResponse,
    GeneratedExamUpdateRequest,
    MockExamGenerateRequest,
    StudioAnalyticsResponse,
    StudioCapabilitiesResponse,
    StudioResourceMetadataUpdate,
    StudioResourceResponse,
    StudioSubjectCreate,
    StudioSubjectResponse,
    TopicAnalyticsItem,
)
from app.services.ai_quota_service import reconcile_ai_quota, reserve_ai_quota
from app.services.ai_service import ai_service, empty_usage, merge_usage
from app.services.exam_studio_service import (
    AI_EVAL_DISCLAIMER,
    evaluate_question_answer_with_ai,
    generate_mock_exam_with_ai,
    get_studio_capabilities,
    inspect_study_resource_pdf,
    process_handwritten_answer_sheet,
    validate_studio_mock_exam_scope,
)
from app.services.file_storage import (
    build_content_disposition,
    get_file_storage,
    validate_pdf_payload,
)
from app.services.formula_reader import MAX_AI_PAGES, has_formulas, read_pages_with_ai
from app.services.idempotency_service import (
    begin_idempotent_operation,
    complete_idempotent_operation,
    fail_idempotent_operation,
)
from app.services.job_service import (
    create_background_job,
    execute_background_job,
    fail_abandoned_job,
    push_job_to_redis_queue,
)
from app.services.pyq_parser import extract_pdf_pages_pypdf
from app.services.rate_limiter import extract_client_ip, rate_limit
from app.services.upload_service import UploadTicket, create_ticket, read_upload

router = APIRouter(prefix="/api/studio", tags=["AI Exam Studio (Web)"])

SAFE_ID_RE = re.compile(r"^[a-zA-Z0-9_-]{4,80}$")

EVALUATION_ABANDONED_AFTER = timedelta(minutes=15)

# Strict state machine transitions for ExamAttempt
ALLOWED_ATTEMPT_TRANSITIONS = {
    "created": {"in_progress", "handwritten_uploaded", "mapping_review"},
    "in_progress": {"in_progress", "submitted", "handwritten_uploaded", "mapping_review"},
    "submitted": {"evaluating", "evaluated", "evaluation_failed"},
    "handwritten_uploaded": {"mapping_review", "evaluating", "evaluated", "evaluation_failed"},
    "mapping_review": {"mapping_review", "handwritten_uploaded", "evaluating"},
    "evaluating": {"evaluated", "needs_review", "evaluation_failed"},
    "evaluation_failed": {"evaluating", "needs_review", "handwritten_uploaded"},
    "needs_review": {"evaluating", "evaluated"},
    "evaluated": {"evaluated"},
}


def _validate_resource_id(value: str, label: str = "ID") -> str:
    clean = (value or "").strip()
    if not SAFE_ID_RE.match(clean):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid {label} format.",
        )
    return clean


def _lock_attempt(db: Session, attempt_id: str, workspace_id: str) -> ExamAttempt:
    """The attempt as it is right now, locked until the next commit so nothing changes it in between."""
    query = db.query(ExamAttempt).filter(ExamAttempt.id == attempt_id, ExamAttempt.workspace_id == workspace_id)
    if db.bind and db.bind.dialect.name != "sqlite":
        query = query.with_for_update()
    attempt = query.populate_existing().first()
    if not attempt:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exam attempt not found.")
    return attempt


def _ensure_answer_sheet_allowed(attempt: ExamAttempt) -> None:
    """An answer sheet may be added until answers are submitted, or replaced while it is being reviewed."""
    allowed = {"created", "in_progress", "handwritten_uploaded", "mapping_review"}
    if attempt.submission_mode == "handwritten_pdf":
        allowed.add("evaluation_failed")
    if attempt.status not in allowed:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Cannot replace answer sheet when attempt is '{attempt.status}'.",
        )


def _ensure_transition(attempt: ExamAttempt, target_status: str) -> None:
    allowed = ALLOWED_ATTEMPT_TRANSITIONS.get(attempt.status, set())
    if target_status not in allowed:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Invalid exam attempt state transition: '{attempt.status}' -> '{target_status}'.",
        )


def _ensure_deadline_allows_mutation(attempt: ExamAttempt) -> None:
    """The server decides when time is over, for typed answers and for answer sheets."""
    if not attempt.deadline_at:
        return
    deadline = attempt.deadline_at
    if deadline.tzinfo is None:
        deadline = deadline.replace(tzinfo=timezone.utc)
    cutoff = deadline + timedelta(seconds=max(0, settings.EXAM_GRACE_PERIOD_SECONDS))
    if datetime.now(timezone.utc) > cutoff:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Time is over for this exam. Start it again to give new answers.",
        )


def _recompute_attempt_totals(
    db: Session,
    attempt: ExamAttempt,
    questions: List[GeneratedExamQuestion],
) -> None:
    evals = db.query(EvaluationResult).filter(EvaluationResult.attempt_id == attempt.id).all()
    q_map = {q.id: q for q in questions}
    evaluable_max = sum(float(q.marks) for q in questions if q.evaluation_supported)
    total_awarded = 0.0
    for ev in evals:
        q = q_map.get(ev.question_id)
        if q and not q.evaluation_supported:
            continue
        effective = ev.student_override_marks if ev.student_override_marks is not None else ev.awarded_marks
        total_awarded += float(effective)

    attempt.total_awarded_marks = round(total_awarded, 2)
    attempt.max_marks = round(evaluable_max, 2)
    attempt.percentage = round((total_awarded / evaluable_max) * 100.0, 2) if evaluable_max > 0 else 0.0


def _build_attempt_response(db: Session, attempt: ExamAttempt) -> ExamAttemptResponse:
    answers = db.query(SubmittedAnswer).filter(SubmittedAnswer.attempt_id == attempt.id).all()
    evals = db.query(EvaluationResult).filter(EvaluationResult.attempt_id == attempt.id).all()
    audits = (
        db.query(EvaluationAuditLog)
        .filter(EvaluationAuditLog.attempt_id == attempt.id)
        .order_by(EvaluationAuditLog.created_at.asc())
        .all()
    )
    return ExamAttemptResponse(
        id=attempt.id,
        exam_id=attempt.exam_id,
        status=attempt.status,
        submission_mode=attempt.submission_mode,
        started_at=attempt.started_at,
        duration_seconds=attempt.duration_seconds,
        deadline_at=attempt.deadline_at,
        submitted_at=attempt.submitted_at,
        time_spent_seconds=attempt.time_spent_seconds or 0,
        version=attempt.version or 1,
        last_error=attempt.last_error,
        answer_sheet_filename=attempt.answer_sheet_filename,
        answer_sheet_page_count=attempt.answer_sheet_page_count,
        total_awarded_marks=attempt.total_awarded_marks,
        max_marks=attempt.max_marks,
        percentage=attempt.percentage,
        overall_feedback=attempt.overall_feedback,
        answers=answers,
        evaluations=evals,
        auditTrail=audits,
    )


def _build_exam_responses_batched(db: Session, exams: List[GeneratedExam]) -> List[GeneratedExamResponse]:
    """Avoid N+1 queries by loading questions for all listed exams in one query."""
    if not exams:
        return []
    exam_ids = [e.id for e in exams]
    all_qs = (
        db.query(GeneratedExamQuestion)
        .filter(GeneratedExamQuestion.exam_id.in_(exam_ids))
        .order_by(GeneratedExamQuestion.order_index.asc())
        .all()
    )
    qs_by_exam: Dict[str, List[GeneratedExamQuestion]] = {}
    for q in all_qs:
        qs_by_exam.setdefault(q.exam_id, []).append(q)

    return [
        GeneratedExamResponse(
            id=exam.id,
            subject_id=exam.subject_id,
            subject_name=exam.subject_name,
            title=exam.title,
            mode=exam.mode,
            total_marks=exam.total_marks,
            duration_minutes=exam.duration_minutes,
            difficulty=exam.difficulty,
            question_count=exam.question_count,
            source_resource_ids=exam.source_resource_ids or [],
            sections_meta=exam.sections_meta or [],
            include_pyq_inspired=bool(exam.include_pyq_inspired),
            marking_scheme_confirmed=bool(exam.marking_scheme_confirmed),
            marking_scheme_note=exam.marking_scheme_note,
            status=exam.status,
            created_at=exam.created_at,
            questions=qs_by_exam.get(exam.id, []),
        )
        for exam in exams
    ]


def _build_attempt_responses_batched(db: Session, attempts: List[ExamAttempt]) -> List[ExamAttemptResponse]:
    """Avoid N+1 queries when listing attempts."""
    if not attempts:
        return []
    att_ids = [a.id for a in attempts]
    all_ans = db.query(SubmittedAnswer).filter(SubmittedAnswer.attempt_id.in_(att_ids)).all()
    all_evals = db.query(EvaluationResult).filter(EvaluationResult.attempt_id.in_(att_ids)).all()
    all_audits = (
        db.query(EvaluationAuditLog)
        .filter(EvaluationAuditLog.attempt_id.in_(att_ids))
        .order_by(EvaluationAuditLog.created_at.asc())
        .all()
    )

    ans_map: Dict[str, List[SubmittedAnswer]] = {}
    eval_map: Dict[str, List[EvaluationResult]] = {}
    audit_map: Dict[str, List[EvaluationAuditLog]] = {}
    for a in all_ans:
        ans_map.setdefault(a.attempt_id, []).append(a)
    for ev in all_evals:
        eval_map.setdefault(ev.attempt_id, []).append(ev)
    for au in all_audits:
        audit_map.setdefault(au.attempt_id, []).append(au)

    return [
        ExamAttemptResponse(
            id=att.id,
            exam_id=att.exam_id,
            status=att.status,
            submission_mode=att.submission_mode,
            started_at=att.started_at,
            duration_seconds=att.duration_seconds,
            deadline_at=att.deadline_at,
            submitted_at=att.submitted_at,
            time_spent_seconds=att.time_spent_seconds or 0,
            version=att.version or 1,
            last_error=att.last_error,
            answer_sheet_filename=att.answer_sheet_filename,
            answer_sheet_page_count=att.answer_sheet_page_count,
            total_awarded_marks=att.total_awarded_marks,
            max_marks=att.max_marks,
            percentage=att.percentage,
            overall_feedback=att.overall_feedback,
            answers=ans_map.get(att.id, []),
            evaluations=eval_map.get(att.id, []),
            auditTrail=audit_map.get(att.id, []),
        )
        for att in attempts
    ]


@router.get("/capabilities", response_model=StudioCapabilitiesResponse, dependencies=[Depends(rate_limit("read"))])
def studio_capabilities():
    """Report backend DB dialect, private storage backend, and AI/multimodal configuration safely."""
    return get_studio_capabilities()


# ==========================================
# 1. SUBJECTS
# ==========================================


@router.get("/subjects", response_model=List[StudioSubjectResponse], dependencies=[Depends(rate_limit("read"))])
def list_subjects(
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    auth: StudioAuthContext = Depends(require_studio_auth),
    db: Session = Depends(get_db),
):
    return (
        db.query(StudioSubject)
        .filter(StudioSubject.workspace_id == auth.workspace_id)
        .order_by(StudioSubject.created_at.desc())
        .offset(offset)
        .limit(limit)
        .all()
    )


@router.post(
    "/subjects",
    response_model=StudioSubjectResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(rate_limit("read"))],
)
def create_subject(
    body: StudioSubjectCreate,
    auth: StudioAuthContext = Depends(require_studio_auth),
    db: Session = Depends(get_db),
):
    subj = StudioSubject(
        workspace_id=auth.workspace_id,
        name=body.name.strip(),
        code=body.code.strip() if body.code else None,
        university=body.university.strip() if body.university else None,
        course=body.course.strip() if body.course else None,
        semester=body.semester.strip() if body.semester else None,
        description=body.description.strip() if body.description else None,
    )
    db.add(subj)
    db.commit()
    db.refresh(subj)
    return subj


def _cleanup_orphaned_workspace_files(db: Session, workspace_id: str) -> None:
    """Remove only verified orphaned files belonging to workspace_id not referenced in DB."""
    storage = get_file_storage()
    if not hasattr(storage, "list_orphaned_keys"):
        return
    res_keys = [r[0] for r in db.query(StudioResource.storage_key).all() if r[0]]
    att_keys = [a[0] for a in db.query(ExamAttempt.answer_sheet_storage_key).all() if a[0]]
    known_keys = set(res_keys) | set(att_keys)
    try:
        for orphan_key in storage.list_orphaned_keys(known_keys, prefix=f"{workspace_id}/"):
            storage.delete(orphan_key)
    except HTTPException:
        pass  # The records are already deleted; the files are removed by the next cleanup.


def _discard_upload(db: Session, storage_key: Optional[str]) -> None:
    """Delete an uploaded file after a failure, unless a saved record uses it."""
    if storage_key and not _is_key_in_use(db, storage_key):
        get_file_storage().delete(storage_key)


def _is_key_in_use(db: Session, storage_key: str) -> bool:
    return (
        db.query(StudioResource.id).filter(StudioResource.storage_key == storage_key).first() is not None
        or db.query(ExamAttempt.id).filter(ExamAttempt.answer_sheet_storage_key == storage_key).first() is not None
    )


def _ensure_unused_key(db: Session, storage_key: Optional[str]) -> None:
    if storage_key and _is_key_in_use(db, storage_key):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This upload was already used.")


def _pdf_response(content: bytes, filename: str) -> StreamingResponse:
    """Streamed: the hosting limits the size of a response that is sent in one piece."""
    step = 256 * 1024
    return StreamingResponse(
        (content[i : i + step] for i in range(0, len(content), step)),
        media_type="application/pdf",
        headers={"Content-Disposition": build_content_disposition(filename, "inline")},
    )


@router.delete("/subjects/{subject_id}", status_code=status.HTTP_204_NO_CONTENT, dependencies=[Depends(rate_limit("read"))])
def delete_subject(
    subject_id: str,
    auth: StudioAuthContext = Depends(require_studio_auth),
    db: Session = Depends(get_db),
):
    sid = _validate_resource_id(subject_id, "subjectId")
    subj = (
        db.query(StudioSubject)
        .filter(StudioSubject.id == sid, StudioSubject.workspace_id == auth.workspace_id)
        .first()
    )
    if not subj:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Subject not found.")
    db.delete(subj)
    db.commit()
    _cleanup_orphaned_workspace_files(db, auth.workspace_id)


# ==========================================
# 2. STUDY RESOURCES (PDF STORAGE + PARSE)
# ==========================================


@router.get("/resources", response_model=List[StudioResourceResponse], dependencies=[Depends(rate_limit("read"))])
def list_resources(
    subject_id: Optional[str] = Query(None),
    resource_type: Optional[str] = Query(None),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    auth: StudioAuthContext = Depends(require_studio_auth),
    db: Session = Depends(get_db),
):
    query = db.query(StudioResource).filter(StudioResource.workspace_id == auth.workspace_id)
    if subject_id:
        query = query.filter(StudioResource.subject_id == _validate_resource_id(subject_id, "subject_id"))
    if resource_type:
        query = query.filter(StudioResource.resource_type == resource_type)
    return (
        query.order_by(StudioResource.created_at.desc())
        .offset(offset)
        .limit(limit)
        .all()
    )


@router.post("/uploads", response_model=UploadTicket, dependencies=[Depends(rate_limit("upload"))])
def create_direct_upload(
    purpose: Literal["resources", "answer_sheets"] = Query(...),
    auth: StudioAuthContext = Depends(require_studio_auth),
):
    """Ticket to send a PDF straight to storage. Its key then replaces the file in the upload request."""
    return create_ticket(auth.workspace_id, purpose)


async def _read_resource_pages(
    raw_bytes: bytes, filename: str, resource_type: str, auth: StudioAuthContext, db: Session
) -> List[dict]:
    """Page texts read by the AI, for a short PDF that is scanned or has formulas. [] keeps the PDF's own text."""
    extracted = extract_pdf_pages_pypdf(raw_bytes, filename)
    if extracted["pageCount"] > MAX_AI_PAGES or not (
        extracted["status"] == "scanned"
        or (extracted["status"] == "extracted" and has_formulas(raw_bytes, extracted["pages"]))
    ):
        return []
    try:
        return await read_pages_with_ai(
            raw_bytes,
            db,
            as_questions=resource_type in ("pyq", "question_bank"),
            user_id=auth.user_id,
            workspace_id=auth.workspace_id,
        )
    except HTTPException:
        return []  # The day's AI quota is used up; the PDF itself is still kept.


@router.post(
    "/resources/upload",
    response_model=StudioResourceResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(rate_limit("upload"))],
)
async def upload_study_resource(
    file: Optional[UploadFile] = File(None),
    upload_key: Optional[str] = Form(None, max_length=200),
    upload_name: Optional[str] = Form(None, max_length=300),
    subject_id: Optional[str] = Form(None),
    resource_type: str = Form("study_material"),
    university: Optional[str] = Form(None),
    course: Optional[str] = Form(None),
    semester: Optional[str] = Form(None),
    exam_year: Optional[int] = Form(None),
    exam_type: Optional[str] = Form(None),
    paper_code: Optional[str] = Form(None),
    auth: StudioAuthContext = Depends(require_studio_auth),
    db: Session = Depends(get_db),
):
    allowed_types = {"syllabus", "pyq", "question_bank", "notes", "study_material"}
    if resource_type not in allowed_types:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Invalid resource_type '{resource_type}'. Must be one of: {', '.join(sorted(allowed_types))}.",
        )
    clean_type = resource_type

    if exam_year is not None and not (1950 <= exam_year <= 2100):
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="exam_year must be between 1950 and 2100.")

    if subject_id:
        sid = _validate_resource_id(subject_id, "subject_id")
        subj = (
            db.query(StudioSubject)
            .filter(StudioSubject.id == sid, StudioSubject.workspace_id == auth.workspace_id)
            .first()
        )
        if not subj:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Selected subject not found.")
    else:
        sid = None

    direct_key = None if file else upload_key
    _ensure_unused_key(db, direct_key)
    raw_bytes = await read_upload(file, upload_key, auth.workspace_id, "resources")

    res_id = generate_id("resdoc_")
    try:
        safe_name = validate_pdf_payload(
            (file.filename if file else upload_name) or "resource.pdf",
            file.content_type if file else None,
            raw_bytes,
        )
        parsed = inspect_study_resource_pdf(
            raw_bytes=raw_bytes,
            filename=safe_name,
            resource_id=res_id,
            resource_type=clean_type,
            explicit_year=exam_year,
            ai_pages=await _read_resource_pages(raw_bytes, safe_name, clean_type, auth, db),
        )
    except ValueError as exc:
        _discard_upload(db, direct_key)
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    except Exception:
        _discard_upload(db, direct_key)
        raise

    storage_key = direct_key or await run_in_threadpool(
        get_file_storage().save_pdf, auth.workspace_id, "resources", raw_bytes
    )

    try:
        hints = parsed["metadata_hints"]
        resource = StudioResource(
            id=res_id,
            workspace_id=auth.workspace_id,
            subject_id=sid,
            uploaded_by_user_id=auth.user_id,
            filename=safe_name,
            storage_key=storage_key,
            mime_type="application/pdf",
            file_size_bytes=len(raw_bytes),
            upload_status="uploaded",
            scan_status="not_scanned",
            resource_type=clean_type,
            university=(university or "").strip()[:200] or None,
            course=(course or "").strip()[:200] or None,
            semester=(semester or "").strip()[:64] or None,
            exam_year=exam_year if exam_year is not None else hints.get("examYear"),
            exam_type=(exam_type or "").strip()[:64] or hints.get("examType"),
            paper_code=(paper_code or "").strip()[:64] or hints.get("paperCode"),
            page_count=parsed["page_count"],
            extraction_status=parsed["extraction_status"],
            extraction_warnings=parsed["extraction_warnings"],
            extracted_chapters=parsed["extracted_chapters"],
            extracted_questions=parsed["extracted_questions"],
            extracted_text_excerpt=parsed["extracted_text_excerpt"],
            metadata_confirmed=False,
        )
        db.add(resource)
        db.commit()
        db.refresh(resource)
        metrics.inc("pdf_parses_total")
        return resource
    except Exception:
        db.rollback()
        _discard_upload(db, storage_key)
        raise


@router.patch("/resources/{resource_id}", response_model=StudioResourceResponse, dependencies=[Depends(rate_limit("read"))])
def update_resource_metadata(
    resource_id: str,
    body: StudioResourceMetadataUpdate,
    auth: StudioAuthContext = Depends(require_studio_auth),
    db: Session = Depends(get_db),
):
    rid = _validate_resource_id(resource_id, "resourceId")
    resource = (
        db.query(StudioResource)
        .filter(StudioResource.id == rid, StudioResource.workspace_id == auth.workspace_id)
        .first()
    )
    if not resource:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Study resource not found.")

    fields_set = body.model_fields_set
    if "subjectId" in fields_set:
        if not body.subjectId:
            resource.subject_id = None
        else:
            sid = _validate_resource_id(body.subjectId, "subjectId")
            subj = (
                db.query(StudioSubject)
                .filter(StudioSubject.id == sid, StudioSubject.workspace_id == auth.workspace_id)
                .first()
            )
            if not subj:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Subject not found.")
            resource.subject_id = sid
    if "resourceType" in fields_set and body.resourceType is not None:
        resource.resource_type = body.resourceType
    if "university" in fields_set:
        resource.university = body.university.strip() or None if body.university else None
    if "course" in fields_set:
        resource.course = body.course.strip() or None if body.course else None
    if "semester" in fields_set:
        resource.semester = body.semester.strip() or None if body.semester else None
    if "examYear" in fields_set:
        resource.exam_year = body.examYear
    if "examType" in fields_set:
        resource.exam_type = body.examType.strip() or None if body.examType else None
    if "paperCode" in fields_set:
        resource.paper_code = body.paperCode.strip() or None if body.paperCode else None
    if "extractedChapters" in fields_set and body.extractedChapters is not None:
        resource.extracted_chapters = [c.strip() for c in body.extractedChapters if c.strip()][:50]
    if "metadataConfirmed" in fields_set and body.metadataConfirmed is not None:
        resource.metadata_confirmed = body.metadataConfirmed

    db.commit()
    db.refresh(resource)
    return resource


@router.get("/resources/{resource_id}/file", dependencies=[Depends(rate_limit("read"))])
def download_resource_pdf(
    resource_id: str,
    auth: StudioAuthContext = Depends(require_studio_auth),
    db: Session = Depends(get_db),
):
    rid = _validate_resource_id(resource_id, "resourceId")
    resource = (
        db.query(StudioResource)
        .filter(StudioResource.id == rid, StudioResource.workspace_id == auth.workspace_id)
        .first()
    )
    if not resource:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Resource not found.")
    return _pdf_response(get_file_storage().read_bytes(resource.storage_key), resource.filename)


@router.delete("/resources/{resource_id}", status_code=status.HTTP_204_NO_CONTENT, dependencies=[Depends(rate_limit("read"))])
def delete_resource(
    resource_id: str,
    auth: StudioAuthContext = Depends(require_studio_auth),
    db: Session = Depends(get_db),
):
    rid = _validate_resource_id(resource_id, "resourceId")
    resource = (
        db.query(StudioResource)
        .filter(StudioResource.id == rid, StudioResource.workspace_id == auth.workspace_id)
        .first()
    )
    if not resource:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Resource not found.")
    storage_key = resource.storage_key
    other_refs = (
        db.query(StudioResource)
        .filter(StudioResource.storage_key == storage_key, StudioResource.id != resource.id)
        .count()
    )
    db.delete(resource)
    db.commit()
    if storage_key and other_refs == 0:
        get_file_storage().delete(storage_key)


# ==========================================
# 3. MOCK EXAM GENERATOR
# ==========================================


@router.get("/exams", response_model=List[GeneratedExamResponse], dependencies=[Depends(rate_limit("read"))])
def list_generated_exams(
    subject_id: Optional[str] = Query(None),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    auth: StudioAuthContext = Depends(require_studio_auth),
    db: Session = Depends(get_db),
):
    query = db.query(GeneratedExam).filter(GeneratedExam.workspace_id == auth.workspace_id)
    if subject_id:
        query = query.filter(GeneratedExam.subject_id == _validate_resource_id(subject_id, "subject_id"))
    exams = query.order_by(GeneratedExam.created_at.desc()).offset(offset).limit(limit).all()
    return _build_exam_responses_batched(db, exams)


@router.post(
    "/exams/generate",
    response_model=GeneratedExamResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(rate_limit("ai"))],
)
async def generate_mock_exam(
    body: MockExamGenerateRequest,
    idempotency_key: Optional[str] = Header(None, alias="Idempotency-Key"),
    request: Request = None,  # type: ignore[assignment]
    auth: StudioAuthContext = Depends(require_studio_auth),
    db: Session = Depends(get_db),
):
    scope_key = f"{auth.user_id or 'dev'}:{auth.workspace_id}"
    idemp = begin_idempotent_operation(
        db=db,
        scope_key=scope_key,
        operation="studio_generate_exam",
        idempotency_key=idempotency_key,
        request_payload=body.model_dump(),
    )
    if idemp.replayed and idemp.response_body is not None:
        return JSONResponse(status_code=idemp.response_status, content=idemp.response_body)

    ledger = None
    started = datetime.now(timezone.utc)
    try:
        subject, resources = validate_studio_mock_exam_scope(
            db=db,
            workspace_id=auth.workspace_id,
            subject_id=body.subjectId,
            resource_ids=body.resourceIds,
            focus_topics=body.focusTopics,
        )

        client_ip = hash_client_ip(extract_client_ip(request) if request else "unknown")
        ledger = reserve_ai_quota(
            db=db,
            operation_type="mock_exam",
            provider=ai_service.provider,
            model=ai_service.model,
            user_id=auth.user_id,
            workspace_id=auth.workspace_id,
            client_ip_hash=client_ip,
            request_id=request_id_ctx.get("-"),
        )
        started = datetime.now(timezone.utc)

        generated, usage = await generate_mock_exam_with_ai(
            req=body,
            resources=resources,
            subject_name=subject.name if subject else body.subjectName,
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

        sections_meta = [s.model_dump() for s in body.sectionPattern] if body.sectionPattern else []
        exam = GeneratedExam(
            workspace_id=auth.workspace_id,
            subject_id=subject.id if subject else None,
            created_by_user_id=auth.user_id,
            subject_name=subject.name if subject else body.subjectName,
            title=generated["title"],
            mode=body.mode,
            total_marks=generated["totalMarks"],
            duration_minutes=body.durationMinutes,
            difficulty=body.difficulty,
            question_count=generated["questionCount"],
            source_resource_ids=[r.id for r in resources],
            sections_meta=sections_meta,
            include_pyq_inspired=body.includePyqInspired,
            marking_scheme_confirmed=bool(body.confirmCustomScheme or body.sectionPattern or body.mode == "custom_practice"),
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
        db.refresh(exam)
        res_obj = _build_exam_responses_batched(db, [exam])[0]
        complete_idempotent_operation(
            db=db,
            record_id=idemp.record_id,
            status_code=status.HTTP_201_CREATED,
            response_body=res_obj.model_dump(mode="json"),
        )
        return res_obj
    except Exception:
        if ledger is not None:
            elapsed_ms = int((datetime.now(timezone.utc) - started).total_seconds() * 1000)
            reconcile_ai_quota(db, ledger.id, success=False, processing_ms=elapsed_ms)
        fail_idempotent_operation(db, idemp.record_id)
        raise


@router.get("/exams/{exam_id}", response_model=GeneratedExamResponse, dependencies=[Depends(rate_limit("read"))])
def get_generated_exam(
    exam_id: str,
    auth: StudioAuthContext = Depends(require_studio_auth),
    db: Session = Depends(get_db),
):
    eid = _validate_resource_id(exam_id, "examId")
    exam = (
        db.query(GeneratedExam)
        .filter(GeneratedExam.id == eid, GeneratedExam.workspace_id == auth.workspace_id)
        .first()
    )
    if not exam:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exam not found.")
    return _build_exam_responses_batched(db, [exam])[0]


@router.patch("/exams/{exam_id}", response_model=GeneratedExamResponse, dependencies=[Depends(rate_limit("read"))])
def update_generated_exam(
    exam_id: str,
    body: GeneratedExamUpdateRequest,
    auth: StudioAuthContext = Depends(require_studio_auth),
    db: Session = Depends(get_db),
):
    eid = _validate_resource_id(exam_id, "examId")
    query = db.query(GeneratedExam).filter(
        GeneratedExam.id == eid,
        GeneratedExam.workspace_id == auth.workspace_id,
    )
    # Row lock serializes concurrent attempt creation vs exam structure modification on PostgreSQL
    if db.bind and db.bind.dialect.name != "sqlite":
        query = query.with_for_update()
    exam = query.first()
    if not exam:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exam not found.")

    has_structural_edit = body.questions is not None or body.markingSchemeConfirmed is not None
    if has_structural_edit:
        attempt_exists = db.query(ExamAttempt.id).filter(ExamAttempt.exam_id == exam.id).first() is not None
        if attempt_exists:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=(
                    "Cannot modify exam questions, marks, or marking scheme after an attempt "
                    "has been started or evaluated. Only harmless metadata such as title may be edited."
                ),
            )

    if body.title is not None and body.title.strip():
        exam.title = body.title.strip()
    if body.markingSchemeConfirmed is not None:
        exam.marking_scheme_confirmed = body.markingSchemeConfirmed

    if body.questions:
        qs = db.query(GeneratedExamQuestion).filter(GeneratedExamQuestion.exam_id == exam.id).all()
        q_map = {q.id: q for q in qs}
        for edit in body.questions:
            target = q_map.get(edit.id)
            if not target:
                continue
            if edit.questionText is not None and edit.questionText.strip():
                target.question_text = edit.questionText.strip()
            if edit.marks is not None:
                target.marks = edit.marks
            if edit.topic is not None:
                target.topic = edit.topic.strip() or target.topic
        exam.total_marks = sum(q.marks for q in qs)

    db.commit()
    db.refresh(exam)
    return _build_exam_responses_batched(db, [exam])[0]


@router.delete("/exams/{exam_id}", status_code=status.HTTP_204_NO_CONTENT, dependencies=[Depends(rate_limit("read"))])
def delete_generated_exam(
    exam_id: str,
    auth: StudioAuthContext = Depends(require_studio_auth),
    db: Session = Depends(get_db),
):
    eid = _validate_resource_id(exam_id, "examId")
    exam = (
        db.query(GeneratedExam)
        .filter(GeneratedExam.id == eid, GeneratedExam.workspace_id == auth.workspace_id)
        .first()
    )
    if not exam:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exam not found.")
    storage = get_file_storage()
    attempts = db.query(ExamAttempt).filter(ExamAttempt.exam_id == exam.id).all()
    for att in attempts:
        if att.answer_sheet_storage_key:
            storage.delete(att.answer_sheet_storage_key)
    db.delete(exam)
    db.commit()


# ==========================================
# 4. TIMED ATTEMPTS, HANDWRITTEN PDF & AI EVALUATION
# ==========================================


@router.get("/attempts", response_model=List[ExamAttemptResponse], dependencies=[Depends(rate_limit("read"))])
def list_attempts(
    exam_id: Optional[str] = Query(None),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    auth: StudioAuthContext = Depends(require_studio_auth),
    db: Session = Depends(get_db),
):
    query = db.query(ExamAttempt).filter(ExamAttempt.workspace_id == auth.workspace_id)
    if exam_id:
        query = query.filter(ExamAttempt.exam_id == _validate_resource_id(exam_id, "exam_id"))
    attempts = query.order_by(ExamAttempt.created_at.desc()).offset(offset).limit(limit).all()
    return _build_attempt_responses_batched(db, attempts)


@router.post(
    "/attempts/start",
    response_model=ExamAttemptResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(rate_limit("read"))],
)
def start_exam_attempt(
    body: ExamAttemptStartRequest,
    auth: StudioAuthContext = Depends(require_studio_auth),
    db: Session = Depends(get_db),
):
    eid = _validate_resource_id(body.examId, "examId")
    exam_query = db.query(GeneratedExam).filter(GeneratedExam.id == eid, GeneratedExam.workspace_id == auth.workspace_id)
    if db.bind and db.bind.dialect.name != "sqlite":
        exam_query = exam_query.with_for_update()
    exam = exam_query.first()
    if not exam:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Generated exam not found.")

    questions = (
        db.query(GeneratedExamQuestion)
        .filter(GeneratedExamQuestion.exam_id == exam.id)
        .order_by(GeneratedExamQuestion.order_index.asc())
        .all()
    )

    now = datetime.now(timezone.utc)
    duration_sec = max(60, int(exam.duration_minutes) * 60)
    deadline_at = now + timedelta(seconds=duration_sec)
    if body.submissionMode == "handwritten_pdf":
        deadline_at += timedelta(minutes=max(0, settings.EXAM_SCAN_UPLOAD_MINUTES))

    attempt = ExamAttempt(
        workspace_id=auth.workspace_id,
        user_id=auth.user_id,
        exam_id=exam.id,
        status="in_progress",
        submission_mode=body.submissionMode,
        started_at=now,
        duration_seconds=duration_sec,
        deadline_at=deadline_at,
        version=1,
        max_marks=float(sum(q.marks for q in questions if q.evaluation_supported)),
    )
    db.add(attempt)
    db.flush()

    if body.submissionMode == "typed":
        for q in questions:
            db.add(
                SubmittedAnswer(
                    attempt_id=attempt.id,
                    question_id=q.id,
                    detected_question_label=f"Q{q.question_number}",
                    typed_answer="",
                    ocr_confidence="high",
                    mapping_confidence="high",
                    needs_review=False,
                )
            )

    db.commit()
    db.refresh(attempt)
    return _build_attempt_response(db, attempt)


@router.get("/attempts/{attempt_id}", response_model=ExamAttemptResponse, dependencies=[Depends(rate_limit("read"))])
def get_attempt(
    attempt_id: str,
    auth: StudioAuthContext = Depends(require_studio_auth),
    db: Session = Depends(get_db),
):
    aid = _validate_resource_id(attempt_id, "attemptId")
    attempt = (
        db.query(ExamAttempt)
        .filter(ExamAttempt.id == aid, ExamAttempt.workspace_id == auth.workspace_id)
        .first()
    )
    if not attempt:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exam attempt not found.")
    return _build_attempt_response(db, attempt)


@router.put("/attempts/{attempt_id}/answers", response_model=ExamAttemptResponse, dependencies=[Depends(rate_limit("read"))])
def save_attempt_answers(
    attempt_id: str,
    body: AttemptAnswerSaveRequest,
    if_match: Optional[str] = Header(None, alias="If-Match"),
    auth: StudioAuthContext = Depends(require_studio_auth),
    db: Session = Depends(get_db),
):
    aid = _validate_resource_id(attempt_id, "attemptId")
    query = db.query(ExamAttempt).filter(ExamAttempt.id == aid, ExamAttempt.workspace_id == auth.workspace_id)
    if db.bind and db.bind.dialect.name != "sqlite":
        query = query.with_for_update()
    attempt = query.first()
    if not attempt:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exam attempt not found.")

    if attempt.status not in ("created", "in_progress"):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Cannot modify answers when attempt is '{attempt.status}'.",
        )

    _ensure_deadline_allows_mutation(attempt)

    # Optimistic concurrency guard via If-Match header or body.expectedVersion
    expected_v: Optional[int] = body.expectedVersion
    if if_match and if_match.strip().strip('"').isdigit():
        expected_v = int(if_match.strip().strip('"'))
    current_v = attempt.version or 1
    if expected_v is not None and expected_v != current_v:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Autosave conflict: client version {expected_v} is stale (server version {current_v}).",
        )

    # Compute authoritative elapsed time server-side instead of trusting client clock
    started = attempt.started_at
    if started.tzinfo is None:
        started = started.replace(tzinfo=timezone.utc)
    elapsed_sec = max(0, int((datetime.now(timezone.utc) - started).total_seconds()))

    # Atomic Compare-And-Swap (CAS) prevents lost updates across concurrent requests
    cas_filters = [
        ExamAttempt.id == attempt.id,
        ExamAttempt.workspace_id == auth.workspace_id,
        ExamAttempt.status.in_(["created", "in_progress"]),
    ]
    if expected_v is not None:
        cas_filters.append(ExamAttempt.version == expected_v)
    else:
        cas_filters.append(ExamAttempt.version == current_v)

    updated_count = (
        db.query(ExamAttempt)
        .filter(*cas_filters)
        .update(
            {
                ExamAttempt.version: ExamAttempt.version + 1,
                ExamAttempt.time_spent_seconds: elapsed_sec,
            },
            synchronize_session=False,
        )
    )
    if updated_count == 0:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Autosave conflict: another newer save completed concurrently.",
        )

    valid_qids = {
        q.id
        for q in db.query(GeneratedExamQuestion).filter(GeneratedExamQuestion.exam_id == attempt.exam_id).all()
    }
    existing_rows = db.query(SubmittedAnswer).filter(SubmittedAnswer.attempt_id == attempt.id).all()
    by_qid = {row.question_id: row for row in existing_rows if row.question_id}

    for item in body.answers:
        if item.questionId not in valid_qids:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Question '{item.questionId}' does not belong to this exam.",
            )
        row = by_qid.get(item.questionId)
        if row:
            row.typed_answer = item.typedAnswer or ""
            row.is_marked_for_review = item.isMarkedForReview
        else:
            db.add(
                SubmittedAnswer(
                    attempt_id=attempt.id,
                    question_id=item.questionId,
                    typed_answer=item.typedAnswer or "",
                    is_marked_for_review=item.isMarkedForReview,
                    ocr_confidence="high",
                    mapping_confidence="high",
                )
            )

    db.commit()
    db.refresh(attempt)
    return _build_attempt_response(db, attempt)


@router.post("/attempts/{attempt_id}/submit", response_model=ExamAttemptResponse, dependencies=[Depends(rate_limit("read"))])
def submit_typed_attempt(
    attempt_id: str,
    body: Optional[AttemptAnswerSaveRequest] = None,
    idempotency_key: Optional[str] = Header(None, alias="Idempotency-Key"),
    auth: StudioAuthContext = Depends(require_studio_auth),
    db: Session = Depends(get_db),
):
    aid = _validate_resource_id(attempt_id, "attemptId")
    scope_key = f"{auth.user_id or 'dev'}:{auth.workspace_id}:{aid}"
    idemp = begin_idempotent_operation(
        db=db,
        scope_key=scope_key,
        operation="studio_submit_attempt",
        idempotency_key=idempotency_key,
        request_payload=body.model_dump() if body else {},
    )
    if idemp.replayed and idemp.response_body is not None:
        return JSONResponse(status_code=idemp.response_status, content=idemp.response_body)

    try:
        query = db.query(ExamAttempt).filter(ExamAttempt.id == aid, ExamAttempt.workspace_id == auth.workspace_id)
        if db.bind and db.bind.dialect.name != "sqlite":
            query = query.with_for_update()
        attempt = query.first()
        if not attempt:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exam attempt not found.")

        # Safe idempotent behavior: returning existing submitted/evaluated attempt if already submitted
        if attempt.status in ("submitted", "evaluating", "evaluated", "needs_review"):
            res_obj = _build_attempt_response(db, attempt)
            complete_idempotent_operation(db, idemp.record_id, 200, res_obj.model_dump(mode="json"))
            return res_obj

        _ensure_transition(attempt, "submitted")
        _ensure_deadline_allows_mutation(attempt)

        if body:
            valid_qids = {
                q.id
                for q in db.query(GeneratedExamQuestion).filter(GeneratedExamQuestion.exam_id == attempt.exam_id).all()
            }
            existing_rows = db.query(SubmittedAnswer).filter(SubmittedAnswer.attempt_id == attempt.id).all()
            by_qid = {row.question_id: row for row in existing_rows if row.question_id}
            for item in body.answers:
                if item.questionId not in valid_qids:
                    raise HTTPException(
                        status_code=status.HTTP_400_BAD_REQUEST,
                        detail=f"Question '{item.questionId}' does not belong to this exam.",
                    )
                row = by_qid.get(item.questionId)
                if row:
                    row.typed_answer = item.typedAnswer or ""
                    row.is_marked_for_review = item.isMarkedForReview
                else:
                    db.add(
                        SubmittedAnswer(
                            attempt_id=attempt.id,
                            question_id=item.questionId,
                            typed_answer=item.typedAnswer or "",
                            is_marked_for_review=item.isMarkedForReview,
                            ocr_confidence="high",
                            mapping_confidence="high",
                        )
                    )

        now = datetime.now(timezone.utc)
        started = attempt.started_at
        if started.tzinfo is None:
            started = started.replace(tzinfo=timezone.utc)
        attempt.status = "submitted"
        attempt.submitted_at = now
        attempt.time_spent_seconds = max(0, int((now - started).total_seconds()))
        attempt.version = (attempt.version or 1) + 1
        db.commit()
        db.refresh(attempt)

        res_obj = _build_attempt_response(db, attempt)
        complete_idempotent_operation(db, idemp.record_id, 200, res_obj.model_dump(mode="json"))
        return res_obj
    except Exception:
        fail_idempotent_operation(db, idemp.record_id)
        raise


@router.post(
    "/attempts/{attempt_id}/handwritten-upload",
    response_model=ExamAttemptResponse,
    dependencies=[Depends(rate_limit("upload"))],
)
async def upload_handwritten_answer_sheet(
    attempt_id: str,
    file: Optional[UploadFile] = File(None),
    upload_key: Optional[str] = Form(None, max_length=200),
    upload_name: Optional[str] = Form(None, max_length=300),
    request: Request = None,  # type: ignore[assignment]
    auth: StudioAuthContext = Depends(require_studio_auth),
    db: Session = Depends(get_db),
):
    aid = _validate_resource_id(attempt_id, "attemptId")
    attempt = (
        db.query(ExamAttempt)
        .filter(ExamAttempt.id == aid, ExamAttempt.workspace_id == auth.workspace_id)
        .first()
    )
    if not attempt:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exam attempt not found.")

    _ensure_answer_sheet_allowed(attempt)
    # Checked when the upload arrives: reading the sheet may take longer than the time that was left.
    _ensure_deadline_allows_mutation(attempt)
    version_at_upload = attempt.version or 1

    questions = (
        db.query(GeneratedExamQuestion)
        .filter(GeneratedExamQuestion.exam_id == attempt.exam_id)
        .order_by(GeneratedExamQuestion.order_index.asc())
        .all()
    )
    if not questions:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Exam has no questions.")

    direct_key = None if file else upload_key
    _ensure_unused_key(db, direct_key)
    raw_bytes = await read_upload(file, upload_key, auth.workspace_id, "answer_sheets")

    client_ip = hash_client_ip(extract_client_ip(request) if request else "unknown")
    try:
        safe_name = validate_pdf_payload(
            (file.filename if file else upload_name) or "answer_sheet.pdf",
            file.content_type if file else None,
            raw_bytes,
        )
        ledger = reserve_ai_quota(
            db=db,
            operation_type="ocr",
            provider=ai_service.provider,
            model=ai_service.model,
            user_id=auth.user_id,
            workspace_id=auth.workspace_id,
            client_ip_hash=client_ip,
            request_id=request_id_ctx.get("-"),
        )
    except Exception:
        _discard_upload(db, direct_key)
        raise

    started_t = datetime.now(timezone.utc)
    try:
        parsed, ocr_usage = await process_handwritten_answer_sheet(
            raw_bytes=raw_bytes,
            filename=safe_name,
            exam_questions=questions,
            return_usage=True,
        )
        elapsed_ms = int((datetime.now(timezone.utc) - started_t).total_seconds() * 1000)
        reconcile_ai_quota(
            db,
            ledger.id,
            success=True,
            processing_ms=elapsed_ms,
            input_tokens=ocr_usage.get("input_tokens"),
            output_tokens=ocr_usage.get("output_tokens"),
            total_tokens=ocr_usage.get("total_tokens"),
        )
    except Exception:
        elapsed_ms = int((datetime.now(timezone.utc) - started_t).total_seconds() * 1000)
        reconcile_ai_quota(db, ledger.id, success=False, processing_ms=elapsed_ms)
        _discard_upload(db, direct_key)
        raise

    storage_key = direct_key or await run_in_threadpool(
        get_file_storage().save_pdf, auth.workspace_id, "answer_sheets", raw_bytes
    )

    try:
        attempt = _lock_attempt(db, aid, auth.workspace_id)
        _ensure_answer_sheet_allowed(attempt)
        if (attempt.version or 1) != version_at_upload:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="This attempt changed while your answer sheet was being read. Please upload it again.",
            )
        replaced_key = attempt.answer_sheet_storage_key
        existing_rows = db.query(SubmittedAnswer).filter(SubmittedAnswer.attempt_id == attempt.id).all()
        typed_by_qid = {}
        for row in existing_rows:
            if row.typed_answer and row.typed_answer.strip():
                row.detected_question_label = None
                row.ocr_extracted_text = None
                row.source_pages = []
                row.ocr_confidence = "high"
                row.mapping_confidence = "high"
                row.needs_review = False
                if row.question_id:
                    typed_by_qid[row.question_id] = row
            else:
                db.delete(row)

        db.flush()

        for ans in parsed["answers"]:
            qid = ans["questionId"]
            existing_typed = typed_by_qid.get(qid) if qid else None
            if existing_typed is not None:
                existing_typed.detected_question_label = ans["detectedQuestionLabel"]
                existing_typed.ocr_extracted_text = ans["ocrExtractedText"]
                existing_typed.source_pages = ans["sourcePages"]
                existing_typed.ocr_confidence = ans["ocrConfidence"]
                existing_typed.mapping_confidence = ans["mappingConfidence"]
                existing_typed.needs_review = bool(ans["needsReview"])
            else:
                db.add(
                    SubmittedAnswer(
                        attempt_id=attempt.id,
                        question_id=qid,
                        detected_question_label=ans["detectedQuestionLabel"],
                        ocr_extracted_text=ans["ocrExtractedText"],
                        source_pages=ans["sourcePages"],
                        ocr_confidence=ans["ocrConfidence"],
                        mapping_confidence=ans["mappingConfidence"],
                        needs_review=bool(ans["needsReview"]),
                    )
                )

        attempt.submission_mode = "handwritten_pdf"
        attempt.answer_sheet_storage_key = storage_key
        attempt.answer_sheet_filename = safe_name
        attempt.answer_sheet_page_count = parsed["pageCount"]
        attempt.submitted_at = attempt.submitted_at or datetime.now(timezone.utc)
        attempt.status = "mapping_review" if any(a["needsReview"] for a in parsed["answers"]) or not parsed["answers"] else "handwritten_uploaded"
        if parsed["warnings"]:
            attempt.overall_feedback = " ".join(parsed["warnings"])
        attempt.version = (attempt.version or 1) + 1

        db.commit()
        db.refresh(attempt)
    except Exception:
        db.rollback()
        _discard_upload(db, storage_key)
        raise
    # Only now: a failed replacement must not lose the previous answer sheet.
    _discard_upload(db, replaced_key)
    return _build_attempt_response(db, attempt)


@router.get("/attempts/{attempt_id}/answer-sheet/file", dependencies=[Depends(rate_limit("read"))])
def download_attempt_answer_sheet(
    attempt_id: str,
    auth: StudioAuthContext = Depends(require_studio_auth),
    db: Session = Depends(get_db),
):
    aid = _validate_resource_id(attempt_id, "attemptId")
    attempt = (
        db.query(ExamAttempt)
        .filter(ExamAttempt.id == aid, ExamAttempt.workspace_id == auth.workspace_id)
        .first()
    )
    if not attempt or not attempt.answer_sheet_storage_key:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Answer sheet PDF not found.")
    return _pdf_response(
        get_file_storage().read_bytes(attempt.answer_sheet_storage_key),
        attempt.answer_sheet_filename or "answer_sheet.pdf",
    )


@router.patch("/attempts/{attempt_id}/mappings", response_model=ExamAttemptResponse, dependencies=[Depends(rate_limit("read"))])
def update_answer_mappings(
    attempt_id: str,
    body: AnswerMappingUpdateRequest,
    auth: StudioAuthContext = Depends(require_studio_auth),
    db: Session = Depends(get_db),
):
    aid = _validate_resource_id(attempt_id, "attemptId")
    attempt = _lock_attempt(db, aid, auth.workspace_id)

    # Only the text read from an answer sheet can be corrected. Typed answers are final once submitted.
    if attempt.submission_mode != "handwritten_pdf" or attempt.status not in (
        "handwritten_uploaded",
        "mapping_review",
        "evaluation_failed",
    ):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Cannot remap answers when attempt is '{attempt.status}'.",
        )

    valid_qids = {
        q.id
        for q in db.query(GeneratedExamQuestion).filter(GeneratedExamQuestion.exam_id == attempt.exam_id).all()
    }
    rows = {
        r.id: r
        for r in db.query(SubmittedAnswer).filter(SubmittedAnswer.attempt_id == attempt.id).all()
    }

    for upd in body.mappings:
        row = rows.get(upd.submittedAnswerId)
        if not row:
            continue
        if upd.questionId is not None:
            if upd.questionId == "":
                row.question_id = None
                row.mapping_confidence = "ambiguous"
            elif upd.questionId in valid_qids:
                row.question_id = upd.questionId
                row.mapping_confidence = "high"
            else:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Invalid target question '{upd.questionId}'.",
                )
        if upd.ocrExtractedText is not None:
            row.ocr_extracted_text = upd.ocrExtractedText.strip()
        if upd.needsReview is not None:
            row.needs_review = upd.needsReview
        else:
            row.needs_review = row.question_id is None

    remaining_review = any(r.needs_review for r in rows.values())
    if not remaining_review and attempt.status == "mapping_review":
        attempt.status = "handwritten_uploaded"
    attempt.version = (attempt.version or 1) + 1

    db.commit()
    db.refresh(attempt)
    return _build_attempt_response(db, attempt)


async def execute_attempt_evaluation(
    db: Session,
    attempt: ExamAttempt,
    user_id: Optional[str],
    request_id: Optional[str],
    client_ip_hash: Optional[str] = None,
) -> ExamAttemptResponse:
    questions = (
        db.query(GeneratedExamQuestion)
        .filter(GeneratedExamQuestion.exam_id == attempt.exam_id)
        .order_by(GeneratedExamQuestion.order_index.asc())
        .all()
    )
    previous_status = _claim_for_evaluation(db, attempt)
    try:
        return await _evaluate_claimed_attempt(db, attempt, questions, user_id, request_id, client_ip_hash)
    except Exception:
        db.rollback()
        # Nothing was checked (for example the AI limit was reached), so the attempt can be tried again.
        db.query(ExamAttempt).filter(ExamAttempt.id == attempt.id, ExamAttempt.status == "evaluating").update(
            {ExamAttempt.status: previous_status}, synchronize_session=False
        )
        db.commit()
        raise


def _claim_for_evaluation(db: Session, attempt: ExamAttempt) -> str:
    """Mark the attempt as being checked. Of several requests at once, exactly one succeeds."""
    seen = attempt.status
    conditions = [ExamAttempt.id == attempt.id, ExamAttempt.status == seen]
    if seen == "evaluating":
        # Left behind by a server that stopped halfway: after a while, checking may start again.
        conditions.append(ExamAttempt.updated_at < datetime.now(timezone.utc) - EVALUATION_ABANDONED_AFTER)
        seen = "evaluation_failed"
    else:
        _ensure_transition(attempt, "evaluating")
    claimed = (
        db.query(ExamAttempt)
        .filter(*conditions)
        .update(
            {
                ExamAttempt.status: "evaluating",
                ExamAttempt.last_error: None,
                ExamAttempt.version: ExamAttempt.version + 1,
                ExamAttempt.updated_at: datetime.now(timezone.utc),
            },
            synchronize_session=False,
        )
    )
    db.commit()
    if not claimed:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This attempt is already being checked.")
    db.refresh(attempt)
    return seen


async def _evaluate_claimed_attempt(
    db: Session,
    attempt: ExamAttempt,
    questions: List[GeneratedExamQuestion],
    user_id: Optional[str],
    request_id: Optional[str],
    client_ip_hash: Optional[str],
) -> ExamAttemptResponse:
    answers = db.query(SubmittedAnswer).filter(SubmittedAnswer.attempt_id == attempt.id).all()

    unmapped_review = [a for a in answers if a.needs_review and a.question_id is None]
    if unmapped_review:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Some extracted handwritten answers are not mapped to a question yet. Please review and assign them first.",
        )

    ledger = reserve_ai_quota(
        db=db,
        operation_type="evaluation",
        provider=ai_service.provider,
        model=ai_service.model,
        user_id=user_id,
        workspace_id=attempt.workspace_id,
        client_ip_hash=client_ip_hash,
        request_id=request_id,
    )

    grouped_answers: Dict[str, List[SubmittedAnswer]] = {}
    for ans in answers:
        if ans.question_id:
            grouped_answers.setdefault(ans.question_id, []).append(ans)

    # Preserve historical EvaluationAuditLog rows (reviewer adjustments, student disputes) before clearing old EvaluationResult rows
    db.query(EvaluationAuditLog).filter(
        EvaluationAuditLog.attempt_id == attempt.id,
        EvaluationAuditLog.evaluation_id.isnot(None),
    ).update({"evaluation_id": None}, synchronize_session=False)
    db.query(EvaluationResult).filter(EvaluationResult.attempt_id == attempt.id).delete(synchronize_session=False)
    db.flush()

    started_t = datetime.now(timezone.utc)
    total_eval_usage = empty_usage()

    try:
        for q in questions:
            mapped = grouped_answers.get(q.id) or []
            combined_parts = []
            primary_ans_id = mapped[0].id if mapped else None
            for item in mapped:
                # In a typed exam only what the student typed counts.
                read_text = None if attempt.submission_mode == "typed" else item.ocr_extracted_text
                text_piece = (read_text or item.typed_answer or "").strip()
                if text_piece:
                    combined_parts.append(text_piece)
            combined_text = "\n\n".join(combined_parts).strip()

            if not q.evaluation_supported:
                ev_row = EvaluationResult(
                    attempt_id=attempt.id,
                    question_id=q.id,
                    submitted_answer_id=primary_ans_id,
                    max_marks=float(q.marks),
                    awarded_marks=0.0,
                    confidence="low",
                    conceptual_correctness="Automated evaluation for numerical/programming questions is not enabled in v1.",
                    important_points_covered=[],
                    missing_concepts=[],
                    explanation_quality="Manual review required.",
                    relevance_to_question="Not auto-graded.",
                    answer_structure="Not auto-graded.",
                    technical_terminology="Not auto-graded.",
                    factual_errors=[],
                    improvement_suggestions=["Requires instructor review or manual self-check."],
                    rubric_breakdown=[],
                    ai_disclaimer=AI_EVAL_DISCLAIMER,
                    ai_provider="system",
                    ai_model="deterministic",
                    evaluation_version=1,
                )
                db.add(ev_row)
                db.flush()
                db.add(
                    EvaluationAuditLog(
                        evaluation_id=ev_row.id,
                        attempt_id=attempt.id,
                        actor_user_id=user_id,
                        actor_role="system",
                        action="ai_initial",
                        previous_marks=None,
                        new_marks=0.0,
                        reason="Unsupported question type for auto-grading in v1.",
                        ai_provider="system",
                        ai_model="deterministic",
                        evaluation_version=1,
                    )
                )
                continue

            if not combined_text:
                ev_row = EvaluationResult(
                    attempt_id=attempt.id,
                    question_id=q.id,
                    submitted_answer_id=primary_ans_id,
                    max_marks=float(q.marks),
                    awarded_marks=0.0,
                    confidence="high",
                    conceptual_correctness="No answer was submitted for this question.",
                    important_points_covered=[],
                    missing_concepts=q.rubric_points or ["All key answer points missing"],
                    explanation_quality="Unanswered.",
                    relevance_to_question="Unanswered.",
                    answer_structure="Unanswered.",
                    technical_terminology="Unanswered.",
                    factual_errors=[],
                    improvement_suggestions=["Attempt this question using the rubric concepts listed."],
                    rubric_breakdown=[],
                    ai_disclaimer="No student answer was found for this question; 0 marks assigned deterministically.",
                    ai_provider="system",
                    ai_model="deterministic",
                    evaluation_version=1,
                )
                db.add(ev_row)
                db.flush()
                db.add(
                    EvaluationAuditLog(
                        evaluation_id=ev_row.id,
                        attempt_id=attempt.id,
                        actor_user_id=user_id,
                        actor_role="system",
                        action="ai_initial",
                        previous_marks=None,
                        new_marks=0.0,
                        reason="Blank answer deterministically scored 0.",
                        ai_provider="system",
                        ai_model="deterministic",
                        evaluation_version=1,
                    )
                )
                continue

            ev_data, q_usage = await evaluate_question_answer_with_ai(q, combined_text, return_usage=True)
            total_eval_usage = merge_usage(total_eval_usage, q_usage)
            ev_row = EvaluationResult(
                attempt_id=attempt.id,
                question_id=q.id,
                submitted_answer_id=primary_ans_id,
                ai_provider=ai_service.provider,
                ai_model=ai_service.model,
                evaluation_version=1,
                **ev_data,
            )
            db.add(ev_row)
            db.flush()
            db.add(
                EvaluationAuditLog(
                    evaluation_id=ev_row.id,
                    attempt_id=attempt.id,
                    actor_user_id=user_id,
                    actor_role="system",
                    action="ai_initial",
                    previous_marks=None,
                    new_marks=ev_row.awarded_marks,
                    reason="Initial AI rubric evaluation.",
                    ai_provider=ai_service.provider,
                    ai_model=ai_service.model,
                    evaluation_version=1,
                )
            )

        elapsed_ms = int((datetime.now(timezone.utc) - started_t).total_seconds() * 1000)
        reconcile_ai_quota(
            db,
            ledger.id,
            success=True,
            processing_ms=elapsed_ms,
            input_tokens=total_eval_usage.get("input_tokens"),
            output_tokens=total_eval_usage.get("output_tokens"),
            total_tokens=total_eval_usage.get("total_tokens"),
        )
    except Exception as exc:
        elapsed_ms = int((datetime.now(timezone.utc) - started_t).total_seconds() * 1000)
        reconcile_ai_quota(db, ledger.id, success=False, processing_ms=elapsed_ms)
        attempt.status = "evaluation_failed"
        attempt.last_error = str(getattr(exc, "detail", str(exc)))[:500]
        db.commit()
        raise

    db.flush()
    _recompute_attempt_totals(db, attempt, questions)
    attempt.status = "evaluated"
    attempt.submitted_at = attempt.submitted_at or datetime.now(timezone.utc)
    attempt.overall_feedback = (
        f"Evaluated {len([q for q in questions if q.evaluation_supported])} theory question(s). "
        f"Score: {attempt.total_awarded_marks}/{attempt.max_marks} ({attempt.percentage}%)."
    )
    attempt.version = (attempt.version or 1) + 1

    db.commit()
    db.refresh(attempt)
    return _build_attempt_response(db, attempt)


@router.post(
    "/attempts/{attempt_id}/evaluate",
    response_model=ExamAttemptResponse,
    dependencies=[Depends(rate_limit("ai"))],
)
async def evaluate_attempt(
    attempt_id: str,
    idempotency_key: Optional[str] = Header(None, alias="Idempotency-Key"),
    request: Request = None,  # type: ignore[assignment]
    auth: StudioAuthContext = Depends(require_studio_auth),
    db: Session = Depends(get_db),
):
    aid = _validate_resource_id(attempt_id, "attemptId")
    scope_key = f"{auth.user_id or 'dev'}:{auth.workspace_id}:{aid}"
    idemp = begin_idempotent_operation(
        db=db,
        scope_key=scope_key,
        operation="studio_evaluate_attempt",
        idempotency_key=idempotency_key,
        request_payload={"attemptId": aid},
    )
    if idemp.replayed and idemp.response_body is not None:
        return JSONResponse(status_code=idemp.response_status, content=idemp.response_body)

    attempt = (
        db.query(ExamAttempt)
        .filter(ExamAttempt.id == aid, ExamAttempt.workspace_id == auth.workspace_id)
        .first()
    )
    if not attempt:
        fail_idempotent_operation(db, idemp.record_id)
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exam attempt not found.")

    if attempt.status == "evaluated":
        res_obj = _build_attempt_response(db, attempt)
        complete_idempotent_operation(db, idemp.record_id, 200, res_obj.model_dump(mode="json"))
        return res_obj

    client_ip = hash_client_ip(extract_client_ip(request) if request else "unknown")
    try:
        res_obj = await execute_attempt_evaluation(
            db=db,
            attempt=attempt,
            user_id=auth.user_id,
            request_id=request_id_ctx.get("-"),
            client_ip_hash=client_ip,
        )
        complete_idempotent_operation(db, idemp.record_id, 200, res_obj.model_dump(mode="json"))
        return res_obj
    except Exception:
        fail_idempotent_operation(db, idemp.record_id)
        raise


@router.post(
    "/attempts/{attempt_id}/evaluations/{eval_id}/review",
    response_model=ExamAttemptResponse,
    dependencies=[Depends(rate_limit("read"))],
)
def review_or_override_evaluation(
    attempt_id: str,
    eval_id: str,
    body: EvaluationReviewRequest,
    auth: StudioAuthContext = Depends(require_studio_auth),
    db: Session = Depends(get_db),
):
    aid = _validate_resource_id(attempt_id, "attemptId")
    evid = _validate_resource_id(eval_id, "evalId")

    attempt = (
        db.query(ExamAttempt)
        .filter(ExamAttempt.id == aid, ExamAttempt.workspace_id == auth.workspace_id)
        .first()
    )
    if not attempt:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exam attempt not found.")

    ev = (
        db.query(EvaluationResult)
        .filter(EvaluationResult.id == evid, EvaluationResult.attempt_id == attempt.id)
        .first()
    )
    if not ev:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Evaluation result not found.")

    # Authorization guard: Students can lodge a review dispute note, NEVER modify server marks directly
    is_privileged_reviewer = auth.role in ("instructor", "admin")
    if body.studentOverrideMarks is not None and not is_privileged_reviewer:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Students may submit a challenge note for review, but only an authorized reviewer/instructor may adjust awarded marks.",
        )

    if body.studentChallengeNote is not None:
        ev.student_challenge_note = body.studentChallengeNote.strip()

    if body.studentOverrideMarks is not None and is_privileged_reviewer:
        if body.studentOverrideMarks > float(ev.max_marks):
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"Adjusted marks cannot exceed question maxMarks ({ev.max_marks}).",
            )
        prev_marks = ev.student_override_marks if ev.student_override_marks is not None else ev.awarded_marks
        new_marks = round(float(body.studentOverrideMarks), 2)
        ev.student_override_marks = new_marks
        ev.evaluation_version = (ev.evaluation_version or 1) + 1
        db.add(
            EvaluationAuditLog(
                evaluation_id=ev.id,
                attempt_id=attempt.id,
                actor_user_id=auth.user_id,
                actor_role=auth.role,
                action="reviewer_adjustment",
                previous_marks=prev_marks,
                new_marks=new_marks,
                reason=(body.studentChallengeNote or "Authorized reviewer adjustment").strip(),
                ai_provider=ev.ai_provider,
                ai_model=ev.ai_model,
                evaluation_version=ev.evaluation_version,
            )
        )
        questions = db.query(GeneratedExamQuestion).filter(GeneratedExamQuestion.exam_id == attempt.exam_id).all()
        _recompute_attempt_totals(db, attempt, questions)
    else:
        if not body.studentChallengeNote:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Provide a challenge note when requesting evaluation review.",
            )
        db.add(
            EvaluationAuditLog(
                evaluation_id=ev.id,
                attempt_id=attempt.id,
                actor_user_id=auth.user_id,
                actor_role=auth.role,
                action="student_dispute",
                previous_marks=ev.student_override_marks if ev.student_override_marks is not None else ev.awarded_marks,
                new_marks=ev.student_override_marks if ev.student_override_marks is not None else ev.awarded_marks,
                reason=body.studentChallengeNote.strip(),
                ai_provider=ev.ai_provider,
                ai_model=ev.ai_model,
                evaluation_version=ev.evaluation_version or 1,
            )
        )

    db.commit()
    db.refresh(attempt)
    return _build_attempt_response(db, attempt)


# ==========================================
# 5. BACKGROUND JOBS (HTTP 202 + STATUS + RETRY)
# ==========================================


async def _run_job_with_own_session(job_id: str, req_id: str) -> None:
    db = SessionLocal()
    try:
        await execute_background_job(db, job_id=job_id, request_id=req_id)
    except Exception:
        pass
    finally:
        db.close()


async def _start_job(db: Session, job: BackgroundJob, background_tasks: BackgroundTasks) -> BackgroundJob:
    """Hand the job to a running worker, or do it here when there is none."""
    if await push_job_to_redis_queue(job.id):
        return job
    if settings.VERCEL == "1":
        # Vercel may pause the process after the response, so the work has to finish first.
        await _run_job_with_own_session(job.id, request_id_ctx.get("-"))
        db.refresh(job)
    else:
        background_tasks.add_task(_run_job_with_own_session, job.id, request_id_ctx.get("-"))
    return job


@router.post(
    "/jobs/exams/generate",
    response_model=BackgroundJobResponse,
    status_code=status.HTTP_202_ACCEPTED,
    dependencies=[Depends(rate_limit("ai"))],
)
async def enqueue_mock_exam_job(
    body: MockExamGenerateRequest,
    background_tasks: BackgroundTasks,
    auth: StudioAuthContext = Depends(require_studio_auth),
    db: Session = Depends(get_db),
):
    validate_studio_mock_exam_scope(
        db=db,
        workspace_id=auth.workspace_id,
        subject_id=body.subjectId,
        resource_ids=body.resourceIds,
        focus_topics=body.focusTopics,
    )
    job = create_background_job(
        db=db,
        workspace_id=auth.workspace_id,
        user_id=auth.user_id,
        job_type="mock_generate",
        payload=body.model_dump(),
    )
    return await _start_job(db, job, background_tasks)


@router.post(
    "/jobs/attempts/{attempt_id}/evaluate",
    response_model=BackgroundJobResponse,
    status_code=status.HTTP_202_ACCEPTED,
    dependencies=[Depends(rate_limit("ai"))],
)
async def enqueue_evaluate_attempt_job(
    attempt_id: str,
    background_tasks: BackgroundTasks,
    auth: StudioAuthContext = Depends(require_studio_auth),
    db: Session = Depends(get_db),
):
    aid = _validate_resource_id(attempt_id, "attemptId")
    attempt = (
        db.query(ExamAttempt)
        .filter(ExamAttempt.id == aid, ExamAttempt.workspace_id == auth.workspace_id)
        .first()
    )
    if not attempt:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exam attempt not found.")

    job = create_background_job(
        db=db,
        workspace_id=auth.workspace_id,
        user_id=auth.user_id,
        job_type="evaluate",
        payload={"attemptId": aid},
    )
    return await _start_job(db, job, background_tasks)


@router.get("/jobs/{job_id}", response_model=BackgroundJobResponse, dependencies=[Depends(rate_limit("read"))])
def get_job_status(
    job_id: str,
    auth: StudioAuthContext = Depends(require_studio_auth),
    db: Session = Depends(get_db),
):
    jid = _validate_resource_id(job_id, "jobId")
    job = (
        db.query(BackgroundJob)
        .filter(BackgroundJob.id == jid, BackgroundJob.workspace_id == auth.workspace_id)
        .first()
    )
    if not job:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Job not found.")
    fail_abandoned_job(db, job)
    return job


@router.post("/jobs/{job_id}/retry", response_model=BackgroundJobResponse, status_code=status.HTTP_202_ACCEPTED, dependencies=[Depends(rate_limit("ai"))])
async def retry_job(
    job_id: str,
    background_tasks: BackgroundTasks,
    auth: StudioAuthContext = Depends(require_studio_auth),
    db: Session = Depends(get_db),
):
    jid = _validate_resource_id(job_id, "jobId")
    job = (
        db.query(BackgroundJob)
        .filter(BackgroundJob.id == jid, BackgroundJob.workspace_id == auth.workspace_id)
        .first()
    )
    if not job:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Job not found.")
    fail_abandoned_job(db, job)
    if job.status not in ("failed", "cancelled"):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=f"Cannot retry job in status '{job.status}'.")
    if job.attempts_count >= job.max_attempts:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Maximum job retry limit reached.")
    job.status = "queued"
    job.stage = "Re-queued for retry"
    job.started_at = datetime.now(timezone.utc)
    job.error_code = None
    job.error_message = None
    db.commit()
    db.refresh(job)

    return await _start_job(db, job, background_tasks)


@router.post("/jobs/{job_id}/cancel", response_model=BackgroundJobResponse, dependencies=[Depends(rate_limit("read"))])
def cancel_job(
    job_id: str,
    auth: StudioAuthContext = Depends(require_studio_auth),
    db: Session = Depends(get_db),
):
    jid = _validate_resource_id(job_id, "jobId")
    job = (
        db.query(BackgroundJob)
        .filter(BackgroundJob.id == jid, BackgroundJob.workspace_id == auth.workspace_id)
        .first()
    )
    if not job:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Job not found.")
    if job.status in ("completed", "cancelled"):
        return job
    job.status = "cancelled"
    job.stage = "Cancelled by user"
    job.completed_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(job)
    return job


# ==========================================
# 6. ANALYTICS (FROM REAL DB DATA ONLY)
# ==========================================


@router.get("/analytics", response_model=StudioAnalyticsResponse, dependencies=[Depends(rate_limit("read"))])
def get_studio_analytics(
    auth: StudioAuthContext = Depends(require_studio_auth),
    db: Session = Depends(get_db),
):
    total_subjects = db.query(StudioSubject).filter(StudioSubject.workspace_id == auth.workspace_id).count()
    total_resources = db.query(StudioResource).filter(StudioResource.workspace_id == auth.workspace_id).count()
    exams = db.query(GeneratedExam).filter(GeneratedExam.workspace_id == auth.workspace_id).all()
    attempts = (
        db.query(ExamAttempt)
        .filter(ExamAttempt.workspace_id == auth.workspace_id)
        .order_by(ExamAttempt.created_at.desc())
        .all()
    )
    evaluated = [a for a in attempts if a.status == "evaluated" and a.percentage is not None]
    avg_pct = (
        round(sum(float(a.percentage or 0.0) for a in evaluated) / len(evaluated), 2)
        if evaluated
        else None
    )

    topic_totals: Dict[str, Dict[str, float]] = {}
    evaluated_ids = [a.id for a in evaluated]
    if evaluated_ids:
        eval_rows = db.query(EvaluationResult).filter(EvaluationResult.attempt_id.in_(evaluated_ids)).all()
        q_ids = list({e.question_id for e in eval_rows})
        qs = {q.id: q for q in db.query(GeneratedExamQuestion).filter(GeneratedExamQuestion.id.in_(q_ids)).all()} if q_ids else {}
        for e in eval_rows:
            q = qs.get(e.question_id)
            if not q or not q.evaluation_supported:
                continue
            topic = q.topic or "General"
            bucket = topic_totals.setdefault(topic, {"awarded": 0.0, "max": 0.0, "count": 0.0})
            eff = e.student_override_marks if e.student_override_marks is not None else e.awarded_marks
            bucket["awarded"] += float(eff)
            bucket["max"] += float(e.max_marks)
            bucket["count"] += 1.0

    topic_items = [
        TopicAnalyticsItem(
            topic=topic,
            attemptsCount=int(vals["count"]),
            totalAwardedMarks=round(vals["awarded"], 2),
            totalMaxMarks=round(vals["max"], 2),
            accuracyPercentage=round((vals["awarded"] / vals["max"]) * 100.0, 2) if vals["max"] > 0 else 0.0,
        )
        for topic, vals in sorted(topic_totals.items(), key=lambda kv: kv[1]["max"], reverse=True)
    ]

    exam_titles = {e.id: e.title for e in exams}
    recent_trend = [
        {
            "attemptId": a.id,
            "examId": a.exam_id,
            "examTitle": exam_titles.get(a.exam_id, "Mock Exam"),
            "percentage": a.percentage,
            "awardedMarks": a.total_awarded_marks,
            "maxMarks": a.max_marks,
            "submissionMode": a.submission_mode,
            "evaluatedAt": (a.submitted_at or a.created_at).isoformat(),
        }
        for a in evaluated[:12]
    ]

    return StudioAnalyticsResponse(
        totalSubjects=total_subjects,
        totalResources=total_resources,
        totalExamsGenerated=len(exams),
        totalAttempts=len(attempts),
        evaluatedAttempts=len(evaluated),
        averageScorePercentage=avg_pct,
        topicPerformance=topic_items,
        recentScoreTrend=recent_trend,
    )
