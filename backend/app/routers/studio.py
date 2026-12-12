from datetime import datetime, timezone
from typing import Dict, List, Optional
from fastapi import APIRouter, Depends, File, Form, Header, HTTPException, Query, Response, UploadFile, status
from sqlalchemy.orm import Session

from app.db.database import get_db
from app.db.models import (
    EvaluationResult,
    ExamAttempt,
    GeneratedExam,
    GeneratedExamQuestion,
    StudioResource,
    StudioSubject,
    SubmittedAnswer,
    generate_id,
)
from app.schemas.studio import (
    AnswerMappingUpdateRequest,
    AttemptAnswerSaveRequest,
    EvaluationResultResponse,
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
from app.services.exam_studio_service import (
    AI_EVAL_DISCLAIMER,
    evaluate_question_answer_with_ai,
    generate_mock_exam_with_ai,
    get_studio_capabilities,
    inspect_study_resource_pdf,
    process_handwritten_answer_sheet,
)
from app.services.file_storage import get_file_storage, validate_pdf_payload, validate_workspace_id

router = APIRouter(prefix="/api/studio", tags=["AI Exam Studio (Web)"])


def require_workspace_id(
    x_anvil_workspace_id: Optional[str] = Header(None, alias="X-Anvil-Workspace-Id"),
) -> str:
    return validate_workspace_id(x_anvil_workspace_id or "")


def _recompute_attempt_totals(db: Session, attempt: ExamAttempt, questions: List[GeneratedExamQuestion]) -> None:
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
    return ExamAttemptResponse(
        id=attempt.id,
        exam_id=attempt.exam_id,
        status=attempt.status,
        submission_mode=attempt.submission_mode,
        started_at=attempt.started_at,
        submitted_at=attempt.submitted_at,
        time_spent_seconds=attempt.time_spent_seconds or 0,
        answer_sheet_filename=attempt.answer_sheet_filename,
        answer_sheet_page_count=attempt.answer_sheet_page_count,
        total_awarded_marks=attempt.total_awarded_marks,
        max_marks=attempt.max_marks,
        percentage=attempt.percentage,
        overall_feedback=attempt.overall_feedback,
        answers=answers,
        evaluations=evals,
    )


def _build_exam_response(db: Session, exam: GeneratedExam) -> GeneratedExamResponse:
    questions = (
        db.query(GeneratedExamQuestion)
        .filter(GeneratedExamQuestion.exam_id == exam.id)
        .order_by(GeneratedExamQuestion.order_index.asc())
        .all()
    )
    return GeneratedExamResponse(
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
        questions=questions,
    )


@router.get("/capabilities", response_model=StudioCapabilitiesResponse)
def studio_capabilities():
    """Report backend DB dialect, private storage backend, and AI/multimodal configuration safely."""
    return get_studio_capabilities()


# ==========================================
# 1. SUBJECTS
# ==========================================


@router.get("/subjects", response_model=List[StudioSubjectResponse])
def list_subjects(
    workspace_id: str = Depends(require_workspace_id),
    db: Session = Depends(get_db),
):
    return (
        db.query(StudioSubject)
        .filter(StudioSubject.workspace_id == workspace_id)
        .order_by(StudioSubject.created_at.desc())
        .all()
    )


@router.post("/subjects", response_model=StudioSubjectResponse, status_code=status.HTTP_201_CREATED)
def create_subject(
    body: StudioSubjectCreate,
    workspace_id: str = Depends(require_workspace_id),
    db: Session = Depends(get_db),
):
    subj = StudioSubject(
        workspace_id=workspace_id,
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


@router.delete("/subjects/{subject_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_subject(
    subject_id: str,
    workspace_id: str = Depends(require_workspace_id),
    db: Session = Depends(get_db),
):
    subj = (
        db.query(StudioSubject)
        .filter(StudioSubject.id == subject_id, StudioSubject.workspace_id == workspace_id)
        .first()
    )
    if not subj:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Subject not found.")
    db.delete(subj)
    db.commit()


# ==========================================
# 2. STUDY RESOURCES (PDF STORAGE + PARSE)
# ==========================================


@router.get("/resources", response_model=List[StudioResourceResponse])
def list_resources(
    subject_id: Optional[str] = Query(None),
    resource_type: Optional[str] = Query(None),
    workspace_id: str = Depends(require_workspace_id),
    db: Session = Depends(get_db),
):
    query = db.query(StudioResource).filter(StudioResource.workspace_id == workspace_id)
    if subject_id:
        query = query.filter(StudioResource.subject_id == subject_id)
    if resource_type:
        query = query.filter(StudioResource.resource_type == resource_type)
    return query.order_by(StudioResource.created_at.desc()).all()


@router.post("/resources/upload", response_model=StudioResourceResponse, status_code=status.HTTP_201_CREATED)
async def upload_study_resource(
    file: UploadFile = File(...),
    subject_id: Optional[str] = Form(None),
    resource_type: str = Form("study_material"),
    university: Optional[str] = Form(None),
    course: Optional[str] = Form(None),
    semester: Optional[str] = Form(None),
    exam_year: Optional[int] = Form(None),
    exam_type: Optional[str] = Form(None),
    paper_code: Optional[str] = Form(None),
    workspace_id: str = Depends(require_workspace_id),
    db: Session = Depends(get_db),
):
    allowed_types = {"syllabus", "pyq", "question_bank", "notes", "study_material"}
    clean_type = resource_type if resource_type in allowed_types else "study_material"

    if subject_id:
        subj = (
            db.query(StudioSubject)
            .filter(StudioSubject.id == subject_id, StudioSubject.workspace_id == workspace_id)
            .first()
        )
        if not subj:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Selected subject not found.")

    raw_bytes = await file.read()
    await file.close()
    safe_name = validate_pdf_payload(file.filename or "resource.pdf", file.content_type, raw_bytes)

    res_id = generate_id("resdoc_")
    try:
        parsed = inspect_study_resource_pdf(
            raw_bytes=raw_bytes,
            filename=safe_name,
            resource_id=res_id,
            resource_type=clean_type,
            explicit_year=exam_year,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    storage = get_file_storage()
    storage_key = storage.save_pdf(workspace_id=workspace_id, category="resources", raw_bytes=raw_bytes)

    hints = parsed["metadata_hints"]
    resource = StudioResource(
        id=res_id,
        workspace_id=workspace_id,
        subject_id=subject_id or None,
        filename=safe_name,
        storage_key=storage_key,
        mime_type="application/pdf",
        file_size_bytes=len(raw_bytes),
        resource_type=clean_type,
        university=(university or "").strip() or None,
        course=(course or "").strip() or None,
        semester=(semester or "").strip() or None,
        exam_year=exam_year if exam_year is not None else hints.get("examYear"),
        exam_type=(exam_type or "").strip() or hints.get("examType"),
        paper_code=(paper_code or "").strip() or hints.get("paperCode"),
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
    return resource


@router.patch("/resources/{resource_id}", response_model=StudioResourceResponse)
def update_resource_metadata(
    resource_id: str,
    body: StudioResourceMetadataUpdate,
    workspace_id: str = Depends(require_workspace_id),
    db: Session = Depends(get_db),
):
    resource = (
        db.query(StudioResource)
        .filter(StudioResource.id == resource_id, StudioResource.workspace_id == workspace_id)
        .first()
    )
    if not resource:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Study resource not found.")

    if body.subjectId is not None:
        if body.subjectId == "":
            resource.subject_id = None
        else:
            subj = (
                db.query(StudioSubject)
                .filter(StudioSubject.id == body.subjectId, StudioSubject.workspace_id == workspace_id)
                .first()
            )
            if not subj:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Subject not found.")
            resource.subject_id = body.subjectId
    if body.resourceType is not None:
        resource.resource_type = body.resourceType
    if body.university is not None:
        resource.university = body.university.strip() or None
    if body.course is not None:
        resource.course = body.course.strip() or None
    if body.semester is not None:
        resource.semester = body.semester.strip() or None
    if body.examYear is not None:
        resource.exam_year = body.examYear
    if body.examType is not None:
        resource.exam_type = body.examType.strip() or None
    if body.paperCode is not None:
        resource.paper_code = body.paperCode.strip() or None
    if body.extractedChapters is not None:
        resource.extracted_chapters = [c.strip() for c in body.extractedChapters if c.strip()][:50]
    if body.metadataConfirmed is not None:
        resource.metadata_confirmed = body.metadataConfirmed

    db.commit()
    db.refresh(resource)
    return resource


@router.get("/resources/{resource_id}/file")
def download_resource_pdf(
    resource_id: str,
    workspace_id: str = Depends(require_workspace_id),
    db: Session = Depends(get_db),
):
    resource = (
        db.query(StudioResource)
        .filter(StudioResource.id == resource_id, StudioResource.workspace_id == workspace_id)
        .first()
    )
    if not resource:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Resource not found.")
    storage = get_file_storage()
    content = storage.read_bytes(resource.storage_key)
    return Response(
        content=content,
        media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="{resource.filename}"'},
    )


@router.delete("/resources/{resource_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_resource(
    resource_id: str,
    workspace_id: str = Depends(require_workspace_id),
    db: Session = Depends(get_db),
):
    resource = (
        db.query(StudioResource)
        .filter(StudioResource.id == resource_id, StudioResource.workspace_id == workspace_id)
        .first()
    )
    if not resource:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Resource not found.")
    storage = get_file_storage()
    storage.delete(resource.storage_key)
    db.delete(resource)
    db.commit()


# ==========================================
# 3. MOCK EXAM GENERATOR
# ==========================================


@router.get("/exams", response_model=List[GeneratedExamResponse])
def list_generated_exams(
    subject_id: Optional[str] = Query(None),
    workspace_id: str = Depends(require_workspace_id),
    db: Session = Depends(get_db),
):
    query = db.query(GeneratedExam).filter(GeneratedExam.workspace_id == workspace_id)
    if subject_id:
        query = query.filter(GeneratedExam.subject_id == subject_id)
    exams = query.order_by(GeneratedExam.created_at.desc()).all()
    return [_build_exam_response(db, ex) for ex in exams]


@router.post("/exams/generate", response_model=GeneratedExamResponse, status_code=status.HTTP_201_CREATED)
async def generate_mock_exam(
    body: MockExamGenerateRequest,
    workspace_id: str = Depends(require_workspace_id),
    db: Session = Depends(get_db),
):
    subject: Optional[StudioSubject] = None
    if body.subjectId:
        subject = (
            db.query(StudioSubject)
            .filter(StudioSubject.id == body.subjectId, StudioSubject.workspace_id == workspace_id)
            .first()
        )
        if not subject:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Subject not found.")

    resources: List[StudioResource] = []
    if body.resourceIds:
        resources = (
            db.query(StudioResource)
            .filter(StudioResource.workspace_id == workspace_id, StudioResource.id.in_(body.resourceIds))
            .all()
        )
    elif subject:
        resources = (
            db.query(StudioResource)
            .filter(StudioResource.workspace_id == workspace_id, StudioResource.subject_id == subject.id)
            .all()
        )

    if not resources and not body.focusTopics:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Select at least one uploaded study resource or provide explicit focusTopics to generate a mock paper.",
        )

    generated = await generate_mock_exam_with_ai(
        req=body,
        resources=resources,
        subject_name=subject.name if subject else body.subjectName,
    )

    sections_meta = [s.model_dump() for s in body.sectionPattern] if body.sectionPattern else []
    exam = GeneratedExam(
        workspace_id=workspace_id,
        subject_id=subject.id if subject else None,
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
    return _build_exam_response(db, exam)


@router.get("/exams/{exam_id}", response_model=GeneratedExamResponse)
def get_generated_exam(
    exam_id: str,
    workspace_id: str = Depends(require_workspace_id),
    db: Session = Depends(get_db),
):
    exam = (
        db.query(GeneratedExam)
        .filter(GeneratedExam.id == exam_id, GeneratedExam.workspace_id == workspace_id)
        .first()
    )
    if not exam:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exam not found.")
    return _build_exam_response(db, exam)


@router.patch("/exams/{exam_id}", response_model=GeneratedExamResponse)
def update_generated_exam(
    exam_id: str,
    body: GeneratedExamUpdateRequest,
    workspace_id: str = Depends(require_workspace_id),
    db: Session = Depends(get_db),
):
    exam = (
        db.query(GeneratedExam)
        .filter(GeneratedExam.id == exam_id, GeneratedExam.workspace_id == workspace_id)
        .first()
    )
    if not exam:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exam not found.")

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
    return _build_exam_response(db, exam)


@router.delete("/exams/{exam_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_generated_exam(
    exam_id: str,
    workspace_id: str = Depends(require_workspace_id),
    db: Session = Depends(get_db),
):
    exam = (
        db.query(GeneratedExam)
        .filter(GeneratedExam.id == exam_id, GeneratedExam.workspace_id == workspace_id)
        .first()
    )
    if not exam:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exam not found.")
    # Clean up stored answer sheet files associated with attempts on this exam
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


@router.get("/attempts", response_model=List[ExamAttemptResponse])
def list_attempts(
    exam_id: Optional[str] = Query(None),
    workspace_id: str = Depends(require_workspace_id),
    db: Session = Depends(get_db),
):
    query = db.query(ExamAttempt).filter(ExamAttempt.workspace_id == workspace_id)
    if exam_id:
        query = query.filter(ExamAttempt.exam_id == exam_id)
    attempts = query.order_by(ExamAttempt.created_at.desc()).all()
    return [_build_attempt_response(db, a) for a in attempts]


@router.post("/attempts/start", response_model=ExamAttemptResponse, status_code=status.HTTP_201_CREATED)
def start_exam_attempt(
    body: ExamAttemptStartRequest,
    workspace_id: str = Depends(require_workspace_id),
    db: Session = Depends(get_db),
):
    exam = (
        db.query(GeneratedExam)
        .filter(GeneratedExam.id == body.examId, GeneratedExam.workspace_id == workspace_id)
        .first()
    )
    if not exam:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Generated exam not found.")

    questions = (
        db.query(GeneratedExamQuestion)
        .filter(GeneratedExamQuestion.exam_id == exam.id)
        .order_by(GeneratedExamQuestion.order_index.asc())
        .all()
    )

    attempt = ExamAttempt(
        workspace_id=workspace_id,
        exam_id=exam.id,
        status="in_progress",
        submission_mode=body.submissionMode,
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


@router.get("/attempts/{attempt_id}", response_model=ExamAttemptResponse)
def get_attempt(
    attempt_id: str,
    workspace_id: str = Depends(require_workspace_id),
    db: Session = Depends(get_db),
):
    attempt = (
        db.query(ExamAttempt)
        .filter(ExamAttempt.id == attempt_id, ExamAttempt.workspace_id == workspace_id)
        .first()
    )
    if not attempt:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exam attempt not found.")
    return _build_attempt_response(db, attempt)


@router.put("/attempts/{attempt_id}/answers", response_model=ExamAttemptResponse)
def save_attempt_answers(
    attempt_id: str,
    body: AttemptAnswerSaveRequest,
    workspace_id: str = Depends(require_workspace_id),
    db: Session = Depends(get_db),
):
    attempt = (
        db.query(ExamAttempt)
        .filter(ExamAttempt.id == attempt_id, ExamAttempt.workspace_id == workspace_id)
        .first()
    )
    if not attempt:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exam attempt not found.")

    if body.timeSpentSeconds is not None:
        attempt.time_spent_seconds = body.timeSpentSeconds

    existing_rows = db.query(SubmittedAnswer).filter(SubmittedAnswer.attempt_id == attempt.id).all()
    by_qid = {row.question_id: row for row in existing_rows if row.question_id}

    for item in body.answers:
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


@router.post("/attempts/{attempt_id}/submit", response_model=ExamAttemptResponse)
def submit_typed_attempt(
    attempt_id: str,
    body: Optional[AttemptAnswerSaveRequest] = None,
    workspace_id: str = Depends(require_workspace_id),
    db: Session = Depends(get_db),
):
    attempt = (
        db.query(ExamAttempt)
        .filter(ExamAttempt.id == attempt_id, ExamAttempt.workspace_id == workspace_id)
        .first()
    )
    if not attempt:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exam attempt not found.")

    if body:
        save_attempt_answers(attempt_id=attempt_id, body=body, workspace_id=workspace_id, db=db)
        db.refresh(attempt)

    attempt.status = "submitted"
    attempt.submitted_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(attempt)
    return _build_attempt_response(db, attempt)


@router.post("/attempts/{attempt_id}/handwritten-upload", response_model=ExamAttemptResponse)
async def upload_handwritten_answer_sheet(
    attempt_id: str,
    file: UploadFile = File(...),
    workspace_id: str = Depends(require_workspace_id),
    db: Session = Depends(get_db),
):
    attempt = (
        db.query(ExamAttempt)
        .filter(ExamAttempt.id == attempt_id, ExamAttempt.workspace_id == workspace_id)
        .first()
    )
    if not attempt:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exam attempt not found.")

    questions = (
        db.query(GeneratedExamQuestion)
        .filter(GeneratedExamQuestion.exam_id == attempt.exam_id)
        .order_by(GeneratedExamQuestion.order_index.asc())
        .all()
    )
    if not questions:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Exam has no questions.")

    raw_bytes = await file.read()
    await file.close()
    safe_name = validate_pdf_payload(file.filename or "answer_sheet.pdf", file.content_type, raw_bytes)

    parsed = await process_handwritten_answer_sheet(
        raw_bytes=raw_bytes,
        filename=safe_name,
        exam_questions=questions,
    )

    storage = get_file_storage()
    if attempt.answer_sheet_storage_key:
        storage.delete(attempt.answer_sheet_storage_key)
    storage_key = storage.save_pdf(workspace_id=workspace_id, category="answer_sheets", raw_bytes=raw_bytes)

    # Clear prior extracted answer rows for this handwritten upload cleanly
    db.query(SubmittedAnswer).filter(SubmittedAnswer.attempt_id == attempt.id).delete()

    for ans in parsed["answers"]:
        db.add(
            SubmittedAnswer(
                attempt_id=attempt.id,
                question_id=ans["questionId"],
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

    db.commit()
    db.refresh(attempt)
    return _build_attempt_response(db, attempt)


@router.get("/attempts/{attempt_id}/answer-sheet/file")
def download_attempt_answer_sheet(
    attempt_id: str,
    workspace_id: str = Depends(require_workspace_id),
    db: Session = Depends(get_db),
):
    attempt = (
        db.query(ExamAttempt)
        .filter(ExamAttempt.id == attempt_id, ExamAttempt.workspace_id == workspace_id)
        .first()
    )
    if not attempt or not attempt.answer_sheet_storage_key:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Answer sheet PDF not found.")
    storage = get_file_storage()
    content = storage.read_bytes(attempt.answer_sheet_storage_key)
    return Response(
        content=content,
        media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="{attempt.answer_sheet_filename or "answer_sheet.pdf"}"'},
    )


@router.patch("/attempts/{attempt_id}/mappings", response_model=ExamAttemptResponse)
def update_answer_mappings(
    attempt_id: str,
    body: AnswerMappingUpdateRequest,
    workspace_id: str = Depends(require_workspace_id),
    db: Session = Depends(get_db),
):
    attempt = (
        db.query(ExamAttempt)
        .filter(ExamAttempt.id == attempt_id, ExamAttempt.workspace_id == workspace_id)
        .first()
    )
    if not attempt:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exam attempt not found.")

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
        if upd.ocrExtractedText is not None:
            row.ocr_extracted_text = upd.ocrExtractedText.strip()
        if upd.needsReview is not None:
            row.needs_review = upd.needsReview
        else:
            row.needs_review = row.question_id is None

    remaining_review = any(r.needs_review for r in rows.values())
    if not remaining_review and attempt.status == "mapping_review":
        attempt.status = "handwritten_uploaded"

    db.commit()
    db.refresh(attempt)
    return _build_attempt_response(db, attempt)


@router.post("/attempts/{attempt_id}/evaluate", response_model=ExamAttemptResponse)
async def evaluate_attempt(
    attempt_id: str,
    workspace_id: str = Depends(require_workspace_id),
    db: Session = Depends(get_db),
):
    attempt = (
        db.query(ExamAttempt)
        .filter(ExamAttempt.id == attempt_id, ExamAttempt.workspace_id == workspace_id)
        .first()
    )
    if not attempt:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exam attempt not found.")

    questions = (
        db.query(GeneratedExamQuestion)
        .filter(GeneratedExamQuestion.exam_id == attempt.exam_id)
        .order_by(GeneratedExamQuestion.order_index.asc())
        .all()
    )
    answers = db.query(SubmittedAnswer).filter(SubmittedAnswer.attempt_id == attempt.id).all()

    unmapped_review = [a for a in answers if a.needs_review and a.question_id is None]
    if unmapped_review:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Some extracted handwritten answers are not mapped to a question yet. Please review and assign them first.",
        )

    # Combine all mapped answer text per question
    grouped_answers: Dict[str, List[SubmittedAnswer]] = {}
    for ans in answers:
        if ans.question_id:
            grouped_answers.setdefault(ans.question_id, []).append(ans)

    # Clear prior evaluation rows on re-evaluation
    db.query(EvaluationResult).filter(EvaluationResult.attempt_id == attempt.id).delete()
    attempt.status = "evaluating"
    db.flush()

    for q in questions:
        mapped = grouped_answers.get(q.id) or []
        combined_parts = []
        primary_ans_id = mapped[0].id if mapped else None
        for item in mapped:
            text_piece = (item.ocr_extracted_text or item.typed_answer or "").strip()
            if text_piece:
                combined_parts.append(text_piece)
        combined_text = "\n\n".join(combined_parts).strip()

        if not q.evaluation_supported:
            db.add(
                EvaluationResult(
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
                    improvement_suggestions=["Use Manual Override after self-checking against the solution."],
                    rubric_breakdown=[],
                    ai_disclaimer=AI_EVAL_DISCLAIMER,
                )
            )
            continue

        if not combined_text:
            db.add(
                EvaluationResult(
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
                )
            )
            continue

        ev_data = await evaluate_question_answer_with_ai(q, combined_text)
        db.add(
            EvaluationResult(
                attempt_id=attempt.id,
                question_id=q.id,
                submitted_answer_id=primary_ans_id,
                **ev_data,
            )
        )

    db.flush()
    _recompute_attempt_totals(db, attempt, questions)
    attempt.status = "evaluated"
    attempt.submitted_at = attempt.submitted_at or datetime.now(timezone.utc)
    attempt.overall_feedback = (
        f"Evaluated {len([q for q in questions if q.evaluation_supported])} theory question(s). "
        f"Score: {attempt.total_awarded_marks}/{attempt.max_marks} ({attempt.percentage}%)."
    )

    db.commit()
    db.refresh(attempt)
    return _build_attempt_response(db, attempt)


@router.post("/attempts/{attempt_id}/evaluations/{eval_id}/review", response_model=ExamAttemptResponse)
def review_or_override_evaluation(
    attempt_id: str,
    eval_id: str,
    body: EvaluationReviewRequest,
    workspace_id: str = Depends(require_workspace_id),
    db: Session = Depends(get_db),
):
    attempt = (
        db.query(ExamAttempt)
        .filter(ExamAttempt.id == attempt_id, ExamAttempt.workspace_id == workspace_id)
        .first()
    )
    if not attempt:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Exam attempt not found.")

    ev = (
        db.query(EvaluationResult)
        .filter(EvaluationResult.id == eval_id, EvaluationResult.attempt_id == attempt.id)
        .first()
    )
    if not ev:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Evaluation result not found.")

    if body.studentOverrideMarks is not None:
        ev.student_override_marks = round(min(float(ev.max_marks), max(0.0, float(body.studentOverrideMarks))), 2)
    if body.studentChallengeNote is not None:
        ev.student_challenge_note = body.studentChallengeNote.strip() or None

    questions = db.query(GeneratedExamQuestion).filter(GeneratedExamQuestion.exam_id == attempt.exam_id).all()
    _recompute_attempt_totals(db, attempt, questions)
    db.commit()
    db.refresh(attempt)
    return _build_attempt_response(db, attempt)


# ==========================================
# 5. ANALYTICS (FROM REAL DB DATA ONLY)
# ==========================================


@router.get("/analytics", response_model=StudioAnalyticsResponse)
def get_studio_analytics(
    workspace_id: str = Depends(require_workspace_id),
    db: Session = Depends(get_db),
):
    total_subjects = db.query(StudioSubject).filter(StudioSubject.workspace_id == workspace_id).count()
    total_resources = db.query(StudioResource).filter(StudioResource.workspace_id == workspace_id).count()
    exams = db.query(GeneratedExam).filter(GeneratedExam.workspace_id == workspace_id).all()
    attempts = (
        db.query(ExamAttempt)
        .filter(ExamAttempt.workspace_id == workspace_id)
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
