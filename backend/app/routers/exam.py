import logging
from datetime import datetime, timezone
from typing import List, Optional
from fastapi import APIRouter, Depends, File, Form, Header, HTTPException, Query, Request, UploadFile, status
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session

from app.core.observability import metrics, request_id_ctx
from app.core.security import hash_client_ip
from app.db.database import get_db
from app.db.models import Bookmark, Formula, Question, RevisionNote, User
from app.dependencies.auth import get_current_user, get_optional_user
from app.dependencies.studio_auth import get_optional_studio_user_id
from app.schemas.bookmarks import BookmarkResponse
from app.schemas.exam import (
    QuestionCreate,
    QuestionResponse,
    FormulaCreate,
    FormulaReadResponse,
    FormulaResponse,
    RevisionNoteCreate,
    RevisionNoteResponse,
    ExamRevisionNoteGenerateRequest,
    ExamRevisionNoteGenerateResponse,
    ExamQuizGenerateRequest,
    ExamQuizGenerateResponse,
    PyqPaperExtractResponse,
    PyqPatternAnalyzeRequest,
    PyqPatternAnalyzeResponse,
)
from app.services.ai_quota_service import reconcile_ai_quota, reserve_ai_quota
from app.services.ai_service import ai_service
from app.services.cache_service import curated_library_cache
from app.services.idempotency_service import (
    begin_idempotent_operation,
    complete_idempotent_operation,
    fail_idempotent_operation,
)
from app.services.formula_reader import MAX_AI_PAGES, has_formulas, read_pages_with_ai
from app.services.pyq_parser import (
    MAX_PDF_BYTES,
    extract_pdf_pages_pypdf,
    has_real_question,
    parse_questions_from_pages,
)
from app.services.rate_limiter import extract_client_ip, rate_limit
from app.services.upload_service import read_transient_upload

logger = logging.getLogger("anvil.exam")

router = APIRouter(prefix="/api/exam", tags=["Exam Mode"])


def _apply_scope(query, model, scope: Optional[str], current_user: Optional[User]):
    """Curated library rows have no owner. Owned rows are visible to their owner only."""
    if scope in ("my", "mine"):
        if not current_user:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Sign in to view your own content.",
                headers={"WWW-Authenticate": "Bearer"},
            )
        return query.filter(model.user_id == current_user.id)
    if scope == "library" or not current_user:
        return query.filter(model.user_id.is_(None))
    return query.filter((model.user_id.is_(None)) | (model.user_id == current_user.id))


# ==========================================
# 1. PYQS (Previous Year Questions)
# ==========================================

@router.get("/pyqs", response_model=List[QuestionResponse])
def list_pyqs(
    subject: Optional[str] = Query(None),
    topic: Optional[str] = Query(None),
    year: Optional[int] = Query(None),
    difficulty: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
    scope: Optional[str] = Query("all", description="Filter by scope: 'all', 'library' (Anvil Library), or 'my' (My PYQs)"),
    db: Session = Depends(get_db),
    current_user: Optional[User] = Depends(get_optional_user),
):
    """Retrieve Exam Mode Previous Year Questions (PYQs) with isolation to exam mode only.
    Only curated Anvil Library PYQs are accessible without user authentication.
    """
    query = db.query(Question).filter(Question.mode == "exam")

    # Scope separation: Anvil Library vs My PYQs
    query = _apply_scope(query, Question, scope, current_user)

    if subject and subject.lower() != "all":
        query = query.filter(Question.subject.ilike(subject.strip()))
    if topic and topic.lower() != "all":
        query = query.filter(Question.topic.ilike(topic.strip()))
    if year:
        query = query.filter(Question.year == year)
    if difficulty and difficulty.lower() != "all":
        query = query.filter(Question.difficulty == difficulty)

    if search and search.strip():
        term = f"%{search.strip().lower()}%"
        query = query.filter(
            (Question.title.ilike(term))
            | (Question.prompt.ilike(term))
            | (Question.topic.ilike(term))
        )

    return query.order_by(Question.created_at.desc()).all()


@router.get("/pyqs/library", response_model=List[QuestionResponse], dependencies=[Depends(rate_limit("read"))])
def list_library_pyqs(
    subject: Optional[str] = Query(None),
    topic: Optional[str] = Query(None),
    year: Optional[int] = Query(None),
    difficulty: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
    db: Session = Depends(get_db),
):
    """Retrieve curated Anvil Library PYQs only (public read-only, short-TTL cached)."""
    cache_key = f"pyqs:{subject or ''}:{topic or ''}:{year or ''}:{difficulty or ''}:{search or ''}"
    cached = curated_library_cache.get(cache_key)
    if cached is not None:
        return cached
    rows = list_pyqs(
        subject=subject,
        topic=topic,
        year=year,
        difficulty=difficulty,
        search=search,
        scope="library",
        db=db,
        current_user=None,
    )
    serialized = [QuestionResponse.model_validate(r).model_dump(by_alias=True) for r in rows]
    curated_library_cache.set(cache_key, serialized)
    return serialized


@router.get("/pyqs/my", response_model=List[QuestionResponse])
def list_my_pyqs(
    subject: Optional[str] = Query(None),
    topic: Optional[str] = Query(None),
    year: Optional[int] = Query(None),
    difficulty: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Retrieve student-created PYQs (My PYQs) only."""
    return list_pyqs(
        subject=subject,
        topic=topic,
        year=year,
        difficulty=difficulty,
        search=search,
        scope="my",
        db=db,
        current_user=current_user,
    )


@router.get("/pyqs/{id}", response_model=QuestionResponse)
def get_pyq(
    id: str,
    db: Session = Depends(get_db),
    current_user: Optional[User] = Depends(get_optional_user),
):
    q = db.query(Question).filter(Question.id == id, Question.mode == "exam").first()
    if not q or (q.user_id is not None and (not current_user or q.user_id != current_user.id)):
        raise HTTPException(status_code=404, detail="Question not found")
    return q


@router.post("/pyqs", response_model=QuestionResponse, status_code=status.HTTP_201_CREATED)
def create_pyq(
    pyq_in: QuestionCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Add a new Exam Mode question / PYQ."""
    pyq = Question(
        user_id=current_user.id,
        title=pyq_in.title,
        prompt=pyq_in.prompt,
        description=pyq_in.description,
        mode="exam",  # Strict mode isolation
        category=pyq_in.category or "general",
        subject=pyq_in.subject,
        topic=pyq_in.topic,
        year=pyq_in.year,
        difficulty=pyq_in.difficulty or "medium",
        tags=pyq_in.tags,
        hints=pyq_in.hints,
        sample_answer=pyq_in.sampleAnswer,
        rubrics=pyq_in.rubrics,
        formulas=pyq_in.formulas,
        frequency_rank=pyq_in.frequencyRank,
        options=pyq_in.options,
        correct_answer=pyq_in.correctAnswer,
        code_snippet=pyq_in.codeSnippet,
    )
    db.add(pyq)
    db.commit()
    db.refresh(pyq)
    return pyq


# ==========================================
# 2. FORMULAS
# ==========================================

@router.get("/formulas", response_model=List[FormulaResponse])
def list_formulas(
    subject: Optional[str] = Query(None),
    topic: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
    scope: Optional[str] = Query("all", description="Filter by scope: 'all', 'library' (Anvil Formulas), or 'my' (My Formulas)"),
    db: Session = Depends(get_db),
    current_user: Optional[User] = Depends(get_optional_user),
):
    """Retrieve Exam Mode Formula Repository.
    Only curated Anvil Formulas are accessible without user authentication.
    """
    query = db.query(Formula)

    # Scope separation: Anvil Formulas vs My Formulas
    query = _apply_scope(query, Formula, scope, current_user)

    if subject and subject.lower() != "all":
        query = query.filter(Formula.subject.ilike(subject.strip()))
    if topic and topic.lower() != "all":
        query = query.filter(Formula.topic.ilike(topic.strip()))
    if search and search.strip():
        term = f"%{search.strip().lower()}%"
        query = query.filter(
            (Formula.name.ilike(term))
            | (Formula.formula.ilike(term))
            | (Formula.explanation.ilike(term))
            | (Formula.topic.ilike(term))
        )

    return query.order_by(Formula.created_at.desc()).all()


@router.get("/formulas/library", response_model=List[FormulaResponse], dependencies=[Depends(rate_limit("read"))])
def list_library_formulas(
    subject: Optional[str] = Query(None),
    topic: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
    db: Session = Depends(get_db),
):
    """Retrieve curated Anvil Formulas only (public read-only, short-TTL cached)."""
    cache_key = f"formulas:{subject or ''}:{topic or ''}:{search or ''}"
    cached = curated_library_cache.get(cache_key)
    if cached is not None:
        return cached
    rows = list_formulas(
        subject=subject,
        topic=topic,
        search=search,
        scope="library",
        db=db,
        current_user=None,
    )
    serialized = [FormulaResponse.model_validate(r).model_dump(by_alias=True) for r in rows]
    curated_library_cache.set(cache_key, serialized)
    return serialized


@router.get("/formulas/my", response_model=List[FormulaResponse])
def list_my_formulas(
    subject: Optional[str] = Query(None),
    topic: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Retrieve student-created formulas (My Formulas) only."""
    return list_formulas(
        subject=subject,
        topic=topic,
        search=search,
        scope="my",
        db=db,
        current_user=current_user,
    )


@router.post("/formulas", response_model=FormulaResponse, status_code=status.HTTP_201_CREATED)
def create_formula(
    f_in: FormulaCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Add a formula to the Exam Mode repository."""
    formula = Formula(
        user_id=current_user.id,
        name=f_in.name,
        subject=f_in.subject,
        topic=f_in.topic,
        formula=f_in.formula,
        explanation=f_in.explanation,
        variables=[v.model_dump() for v in f_in.variables],
        example=f_in.example,
        difficulty=f_in.difficulty,
    )
    db.add(formula)
    db.commit()
    db.refresh(formula)
    return formula


# ==========================================
# 3. REVISION NOTES (Student-Owned)
# ==========================================

@router.get("/revision-notes", response_model=List[RevisionNoteResponse])
def list_revision_notes(
    subject: Optional[str] = Query(None),
    topic: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Retrieve high-yield revision notes. Strictly student-owned."""
    query = db.query(RevisionNote).filter(RevisionNote.user_id == current_user.id)

    if subject and subject.lower() != "all":
        query = query.filter(RevisionNote.subject.ilike(subject.strip()))
    if topic and topic.lower() != "all":
        query = query.filter(RevisionNote.topic.ilike(topic.strip()))

    return query.order_by(RevisionNote.created_at.desc()).all()


@router.post("/revision-notes", response_model=RevisionNoteResponse, status_code=status.HTTP_201_CREATED)
def create_revision_note(
    note_in: RevisionNoteCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Add a revision note for exam preparation (strictly student-owned)."""
    rev = RevisionNote(
        user_id=current_user.id,
        title=note_in.title,
        subject=note_in.subject,
        topic=note_in.topic,
        summary=note_in.summary,
        key_points=note_in.keyPoints,
        code_or_snippet=note_in.codeOrSnippet,
        important_formulas=note_in.importantFormulas,
    )
    db.add(rev)
    db.commit()
    db.refresh(rev)
    return rev


# ==========================================
# 4. SUBJECTS & TOPICS
# ==========================================

@router.get("/subjects", response_model=List[str])
def list_subjects(
    db: Session = Depends(get_db),
    current_user: Optional[User] = Depends(get_optional_user),
):
    """Get distinct subjects across the library and the caller's own content."""
    pyq_subjects = _apply_scope(
        db.query(Question.subject).filter(Question.mode == "exam", Question.subject.isnot(None)),
        Question, "all", current_user,
    ).distinct().all()
    formula_subjects = _apply_scope(
        db.query(Formula.subject).filter(Formula.subject.isnot(None)), Formula, "all", current_user
    ).distinct().all()
    rev_subjects = (
        db.query(RevisionNote.subject).filter(RevisionNote.user_id == current_user.id).distinct().all()
        if current_user
        else []
    )

    all_subs = set()
    for rows in (pyq_subjects, formula_subjects, rev_subjects):
        for (sub,) in rows:
            if sub and sub.strip():
                all_subs.add(sub.strip())

    return sorted(list(all_subs))


@router.get("/topics", response_model=List[str])
def list_topics(
    subject: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    current_user: Optional[User] = Depends(get_optional_user),
):
    """Get distinct topics visible to the caller, optionally for one subject."""
    q_query = _apply_scope(
        db.query(Question.topic).filter(Question.mode == "exam", Question.topic.isnot(None)),
        Question, "all", current_user,
    )
    f_query = _apply_scope(
        db.query(Formula.topic).filter(Formula.topic.isnot(None)), Formula, "all", current_user
    )

    if subject and subject.lower() != "all":
        q_query = q_query.filter(Question.subject.ilike(subject.strip()))
        f_query = f_query.filter(Formula.subject.ilike(subject.strip()))

    all_topics = set()
    for (top,) in q_query.distinct().all():
        if top and top.strip():
            all_topics.add(top.strip())
    for (top,) in f_query.distinct().all():
        if top and top.strip():
            all_topics.add(top.strip())

    return sorted(list(all_topics))


# ==========================================
# 5. EXAM BOOKMARKS ISOLATION
# ==========================================

@router.get("/bookmarks", response_model=List[BookmarkResponse])
def list_exam_bookmarks(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Retrieve only bookmarked items belonging strictly to Exam Mode."""
    query = db.query(Bookmark).filter(Bookmark.user_id == current_user.id)

    # Subqueries for actual exam items
    exam_q_ids = [r[0] for r in db.query(Question.id).filter(Question.mode == "exam").all()]
    formula_ids = [r[0] for r in db.query(Formula.id).all()]
    rev_note_ids = [r[0] for r in db.query(RevisionNote.id).all()]
    valid_ids = set(exam_q_ids + formula_ids + rev_note_ids)

    query = query.filter(
        (Bookmark.url.ilike("anvil://exam/%"))
        | (Bookmark.content_id.in_(valid_ids))
    )
    return query.order_by(Bookmark.created_at.desc()).all()


# ==========================================
# 6. STATELESS EXAM AI GENERATION
# ==========================================

@router.post("/revision-notes/generate", response_model=ExamRevisionNoteGenerateResponse, dependencies=[Depends(rate_limit("ai"))])
async def generate_exam_revision_note(
    body: ExamRevisionNoteGenerateRequest,
    request: Request,
    idempotency_key: Optional[str] = Header(None, alias="Idempotency-Key"),
    user_id: Optional[str] = Depends(get_optional_studio_user_id),
    db: Session = Depends(get_db),
):
    """Statelessly generate structured Exam Mode revision notes from selected text.
    Returns HTTP 503 if AI provider is not configured. Never persists user content.
    """
    client_ip = hash_client_ip(extract_client_ip(request) if request else "unknown")
    scope_key = f"{user_id or client_ip}:exam_revision_note"
    idemp = begin_idempotent_operation(
        db=db,
        scope_key=scope_key,
        operation="exam_revision_note",
        idempotency_key=idempotency_key,
        request_payload=body.model_dump(),
    )
    if idemp.replayed and idemp.response_body is not None:
        return JSONResponse(status_code=idemp.response_status, content=idemp.response_body)

    ledger = None
    started = datetime.now(timezone.utc)
    try:
        ledger = reserve_ai_quota(
            db=db,
            operation_type="revision_note",
            provider=ai_service.provider,
            model=ai_service.model,
            user_id=user_id,
            client_ip_hash=client_ip,
            request_id=request_id_ctx.get("-"),
        )
        result, usage = await ai_service.generate_exam_revision_note(
            text=body.text,
            title=body.title,
            subject=body.subject,
            chapter=body.chapter,
            return_usage=True,
        )
        reconcile_ai_quota(
            db,
            ledger.id,
            success=True,
            processing_ms=int((datetime.now(timezone.utc) - started).total_seconds() * 1000),
            input_tokens=usage.get("input_tokens"),
            output_tokens=usage.get("output_tokens"),
            total_tokens=usage.get("total_tokens"),
        )
        complete_idempotent_operation(db, idemp.record_id, 200, result.model_dump(mode="json"))
        return result
    except Exception:
        if ledger is not None:
            reconcile_ai_quota(
                db,
                ledger.id,
                success=False,
                processing_ms=int((datetime.now(timezone.utc) - started).total_seconds() * 1000),
            )
        fail_idempotent_operation(db, idemp.record_id)
        raise


@router.post("/quiz/generate", response_model=ExamQuizGenerateResponse, dependencies=[Depends(rate_limit("ai"))])
async def generate_exam_quiz(
    body: ExamQuizGenerateRequest,
    request: Request,
    idempotency_key: Optional[str] = Header(None, alias="Idempotency-Key"),
    user_id: Optional[str] = Depends(get_optional_studio_user_id),
    db: Session = Depends(get_db),
):
    """Statelessly generate Exam Mode MCQ quiz questions from selected text.
    Returns HTTP 503 if AI provider is not configured. Never persists user content.
    """
    client_ip = hash_client_ip(extract_client_ip(request) if request else "unknown")
    scope_key = f"{user_id or client_ip}:exam_quiz"
    idemp = begin_idempotent_operation(
        db=db,
        scope_key=scope_key,
        operation="exam_quiz",
        idempotency_key=idempotency_key,
        request_payload=body.model_dump(),
    )
    if idemp.replayed and idemp.response_body is not None:
        return JSONResponse(status_code=idemp.response_status, content=idemp.response_body)

    ledger = None
    started = datetime.now(timezone.utc)
    try:
        ledger = reserve_ai_quota(
            db=db,
            operation_type="quiz",
            provider=ai_service.provider,
            model=ai_service.model,
            user_id=user_id,
            client_ip_hash=client_ip,
            request_id=request_id_ctx.get("-"),
        )
        result, usage = await ai_service.generate_exam_quiz(
            text=body.text,
            count=body.count,
            difficulty=body.difficulty,
            question_type=body.questionType,
            subject=body.subject,
            chapter=body.chapter,
            return_usage=True,
        )
        reconcile_ai_quota(
            db,
            ledger.id,
            success=True,
            processing_ms=int((datetime.now(timezone.utc) - started).total_seconds() * 1000),
            input_tokens=usage.get("input_tokens"),
            output_tokens=usage.get("output_tokens"),
            total_tokens=usage.get("total_tokens"),
        )
        complete_idempotent_operation(db, idemp.record_id, 200, result.model_dump(mode="json"))
        return result
    except Exception:
        if ledger is not None:
            reconcile_ai_quota(
                db,
                ledger.id,
                success=False,
                processing_ms=int((datetime.now(timezone.utc) - started).total_seconds() * 1000),
            )
        fail_idempotent_operation(db, idemp.record_id)
        raise


# ==========================================
# 7. PYQ PATTERN EXPLORER (TRANSIENT PDF + AI)
# ==========================================

FORMULA_FILE_TYPES = (
    (b"%PDF-", "application/pdf"),
    (b"\x89PNG\r\n", "image/png"),
    (b"\xff\xd8\xff", "image/jpeg"),
)


def _formula_file_type(raw_bytes: bytes) -> Optional[str]:
    """The type from the file's own first bytes; its name and declared type are not trusted."""
    if raw_bytes[:4] == b"RIFF" and raw_bytes[8:12] == b"WEBP":
        return "image/webp"
    return next((mime for magic, mime in FORMULA_FILE_TYPES if raw_bytes.startswith(magic)), None)


@router.post("/formulas/read", response_model=FormulaReadResponse, dependencies=[Depends(rate_limit("ai"))])
async def read_formulas_from_file(
    request: Request,
    file: Optional[UploadFile] = File(None),
    upload_key: Optional[str] = Form(None, max_length=200),
    upload_name: Optional[str] = Form(None, max_length=300),
    user_id: Optional[str] = Depends(get_optional_studio_user_id),
    db: Session = Depends(get_db),
):
    """Read the formulas in a photo or a short PDF as LaTeX. Never keeps the file."""
    raw_bytes = await read_transient_upload(file, upload_key, user_id)
    if len(raw_bytes) > MAX_PDF_BYTES:
        raise HTTPException(status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, detail="This file is too big.")
    mime_type = _formula_file_type(raw_bytes)
    if not mime_type:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Use a PNG, JPG, WebP or PDF file.")
    if mime_type == "application/pdf":
        try:
            page_count = extract_pdf_pages_pypdf(raw_bytes, upload_name or "file.pdf")["pageCount"]
        except ValueError as exc:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
        if page_count > MAX_AI_PAGES:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"This PDF has {page_count} pages. Use one with up to {MAX_AI_PAGES}.",
            )

    ledger = reserve_ai_quota(
        db=db,
        operation_type="ocr",
        provider=ai_service.provider,
        model=ai_service.model,
        user_id=user_id,
        client_ip_hash=hash_client_ip(extract_client_ip(request)),
        request_id=request_id_ctx.get("-"),
    )
    started = datetime.now(timezone.utc)
    done, usage = False, {}
    try:
        result, usage = await ai_service.read_formulas(raw_bytes, mime_type)
        done = True
        return result
    finally:
        reconcile_ai_quota(
            db,
            ledger.id,
            success=done,
            processing_ms=int((datetime.now(timezone.utc) - started).total_seconds() * 1000),
            input_tokens=usage.get("input_tokens"),
            output_tokens=usage.get("output_tokens"),
            total_tokens=usage.get("total_tokens"),
        )


@router.post("/pyq-patterns/extract-pdf", response_model=PyqPaperExtractResponse, dependencies=[Depends(rate_limit("upload"))])
async def extract_pyq_pdf(
    request: Request,
    file: Optional[UploadFile] = File(None),
    upload_key: Optional[str] = Form(None, max_length=200),
    upload_name: Optional[str] = Form(None, max_length=300),
    source_doc_id: Optional[str] = Query(None, max_length=120),
    exam_year: Optional[int] = Query(None, ge=1950, le=2100),
    user_id: Optional[str] = Depends(get_optional_studio_user_id),
    db: Session = Depends(get_db),
):
    """Transiently extract text, metadata hints, and question candidates from a single uploaded PDF.
    Never keeps the PDF: one uploaded to storage (see /api/uploads/transient) is deleted once read.
    """
    raw_bytes = await read_transient_upload(file, upload_key, user_id)
    filename = ((file.filename if file else upload_name) or "paper.pdf").strip() or "paper.pdf"
    content_type = (file.content_type if file else "") or ""
    if not filename.lower().endswith(".pdf") and content_type.lower() not in (
        "application/pdf",
        "application/x-pdf",
        "application/octet-stream",
        "",
    ):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid file type for '{filename}'. Only PDF documents are supported.",
        )

    if len(raw_bytes) > MAX_PDF_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"'{filename}' exceeds maximum PDF upload size limit.",
        )

    doc_id = (source_doc_id or f"doc_{abs(hash(filename)) % 1000000}").strip()
    try:
        extracted = extract_pdf_pages_pypdf(raw_bytes, filename)
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(exc),
        ) from exc

    metrics.inc("pdf_parses_total")
    effective_year = exam_year if exam_year is not None else extracted["metadataHints"].get("examYear")
    questions = (
        parse_questions_from_pages(
            extracted["pages"],
            source_doc_id=doc_id,
            filename=filename,
            exam_year=effective_year,
        )
        if extracted["status"] == "extracted"
        else []
    )

    readable = has_real_question(questions)
    if extracted["status"] in ("extracted", "scanned") and (
        not readable or has_formulas(raw_bytes, extracted["pages"])
    ):
        pages = []
        if extracted["pageCount"] <= MAX_AI_PAGES:
            try:
                pages = await read_pages_with_ai(
                    raw_bytes, db, user_id=user_id, client_ip=hash_client_ip(extract_client_ip(request))
                )
            except HTTPException:
                if not readable:
                    raise
        ai_questions = parse_questions_from_pages(
            pages, source_doc_id=doc_id, filename=filename, exam_year=effective_year
        )
        if has_real_question(ai_questions):
            questions = ai_questions
            extracted.update(status="extracted", error=None, pages=pages)
        elif not readable:
            questions = []
            if extracted["status"] == "extracted":
                extracted.update(status="scanned", error=f"No questions could be read from '{filename}'.")

    return PyqPaperExtractResponse(
        filename=filename,
        status=extracted["status"],
        error=extracted["error"],
        pageCount=extracted["pageCount"],
        pages=extracted["pages"],
        metadataHints=extracted["metadataHints"],
        questions=questions,
    )


@router.post("/pyq-patterns/analyze", response_model=PyqPatternAnalyzeResponse, dependencies=[Depends(rate_limit("ai"))])
async def analyze_pyq_patterns(
    body: PyqPatternAnalyzeRequest,
    request: Request,
    idempotency_key: Optional[str] = Header(None, alias="Idempotency-Key"),
    user_id: Optional[str] = Depends(get_optional_studio_user_id),
    db: Session = Depends(get_db),
):
    """Statelessly enrich extracted PYQ questions with topic/type classification & similarity groups."""
    client_ip = hash_client_ip(extract_client_ip(request) if request else "unknown")
    scope_key = f"{user_id or client_ip}:pyq_analyze"
    idemp = begin_idempotent_operation(
        db=db,
        scope_key=scope_key,
        operation="pyq_analyze",
        idempotency_key=idempotency_key,
        request_payload=body.model_dump(),
    )
    if idemp.replayed and idemp.response_body is not None:
        return JSONResponse(status_code=idemp.response_status, content=idemp.response_body)

    ledger = None
    started = datetime.now(timezone.utc)
    try:
        ledger = reserve_ai_quota(
            db=db,
            operation_type="pyq_analyze",
            provider=ai_service.provider,
            model=ai_service.model,
            user_id=user_id,
            client_ip_hash=client_ip,
            request_id=request_id_ctx.get("-"),
        )
        result, usage = await ai_service.analyze_pyq_patterns(body, return_usage=True)
        reconcile_ai_quota(
            db,
            ledger.id,
            success=True,
            processing_ms=int((datetime.now(timezone.utc) - started).total_seconds() * 1000),
            input_tokens=usage.get("input_tokens"),
            output_tokens=usage.get("output_tokens"),
            total_tokens=usage.get("total_tokens"),
        )
        complete_idempotent_operation(db, idemp.record_id, 200, result.model_dump(mode="json"))
        return result
    except Exception:
        if ledger is not None:
            reconcile_ai_quota(
                db,
                ledger.id,
                success=False,
                processing_ms=int((datetime.now(timezone.utc) - started).total_seconds() * 1000),
            )
        fail_idempotent_operation(db, idemp.record_id)
        raise
