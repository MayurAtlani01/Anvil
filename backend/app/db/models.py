from datetime import datetime, timezone
import uuid
from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    JSON,
    String,
    Text,
    UniqueConstraint,
)
from app.db.database import Base


def generate_id(prefix: str = "") -> str:
    unique = uuid.uuid4().hex[:12]
    return f"{prefix}{unique}" if prefix else unique


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class Bookmark(Base):
    __tablename__ = "bookmarks"

    id = Column(String(64), primary_key=True, default=lambda: generate_id("bm_"))
    user_id = Column(String(64), ForeignKey("studio_users.id", ondelete="CASCADE"), nullable=False, index=True)
    title = Column(String(500), nullable=False)
    url = Column(Text, nullable=False)
    snippet = Column(Text, nullable=True)
    content_type = Column(String(32), nullable=False, index=True)  # 'question' | 'article' | 'note' | 'formula'
    content_id = Column(String(64), nullable=True, index=True)
    tags = Column(JSON, default=list)
    created_at = Column(DateTime(timezone=True), default=utc_now)


class Note(Base):
    __tablename__ = "notes"

    id = Column(String(64), primary_key=True, default=lambda: generate_id("note_"))
    user_id = Column(String(64), ForeignKey("studio_users.id", ondelete="CASCADE"), nullable=False, index=True)
    url = Column(Text, nullable=False, index=True)
    page_title = Column(String(500), nullable=True)
    selection_text = Column(Text, nullable=True)
    content = Column(Text, nullable=False)
    note_id = Column(String(64), nullable=True)
    source_id = Column(String(64), ForeignKey("reading_sources.id", ondelete="SET NULL"), nullable=True, index=True)
    color = Column(String(32), default="#e0e7ff")
    tags = Column(JSON, default=list)
    created_at = Column(DateTime(timezone=True), default=utc_now)
    updated_at = Column(DateTime(timezone=True), default=utc_now, onupdate=utc_now)


class Annotation(Base):
    __tablename__ = "annotations"

    id = Column(String(64), primary_key=True, default=lambda: generate_id("ann_"))
    user_id = Column(String(64), ForeignKey("studio_users.id", ondelete="CASCADE"), nullable=False, index=True)
    url = Column(Text, nullable=False, index=True)
    text = Column(Text, nullable=False)
    note_id = Column(String(64), ForeignKey("notes.id", ondelete="SET NULL"), nullable=True, index=True)
    color = Column(String(32), default="yellow")  # 'yellow' | 'green' | 'blue' | 'purple' | 'pink'
    range_info = Column(JSON, nullable=True)  # {startOffset, endOffset, textSnippet}
    created_at = Column(DateTime(timezone=True), default=utc_now)


class Flashcard(Base):
    __tablename__ = "flashcards"

    id = Column(String(64), primary_key=True, default=lambda: generate_id("fc_"))
    user_id = Column(String(64), ForeignKey("studio_users.id", ondelete="CASCADE"), nullable=False, index=True)
    front = Column(Text, nullable=False)
    back = Column(Text, nullable=False)
    deck_id = Column(String(64), default="default", index=True)
    deck_ref_id = Column(String(64), ForeignKey("flashcard_decks.id", ondelete="SET NULL"), nullable=True, index=True)
    source_url = Column(Text, nullable=True)
    source_mode = Column(String(32), default="reading", index=True)  # 'reading' | 'interview' | 'exam'
    content_type = Column(String(32), default="note")  # 'question' | 'article' | 'note' | 'formula'
    difficulty = Column(String(32), default="medium")  # 'easy' | 'medium' | 'hard'
    interval = Column(Integer, default=1)  # in days
    repetition = Column(Integer, default=0)
    ease_factor = Column(Float, default=2.5)  # SuperMemo default 2.5
    next_review_date = Column(DateTime(timezone=True), default=utc_now, index=True)
    created_at = Column(DateTime(timezone=True), default=utc_now)
    updated_at = Column(DateTime(timezone=True), default=utc_now, onupdate=utc_now)


class Question(Base):
    __tablename__ = "questions"

    id = Column(String(64), primary_key=True, default=lambda: generate_id("q_"))
    user_id = Column(String(64), ForeignKey("studio_users.id", ondelete="CASCADE"), nullable=True, index=True)
    title = Column(String(500), nullable=False)
    prompt = Column(Text, nullable=False)
    description = Column(Text, nullable=True)
    mode = Column(String(32), nullable=False, index=True)  # 'interview' | 'exam'
    category = Column(String(64), nullable=False, index=True)  # 'dsa' | 'technical' | 'hr' | 'system_design' | 'math' | 'physics' | 'cs' | 'general'
    subject = Column(String(128), nullable=True, index=True)
    topic = Column(String(128), nullable=True, index=True)
    year = Column(Integer, nullable=True)
    difficulty = Column(String(32), default="medium")  # 'easy' | 'medium' | 'hard'
    tags = Column(JSON, default=list)
    hints = Column(JSON, nullable=True)
    sample_answer = Column(Text, nullable=True)
    rubrics = Column(JSON, nullable=True)
    formulas = Column(JSON, nullable=True)
    frequency_rank = Column(Integer, nullable=True)  # 1 to 10
    options = Column(JSON, nullable=True)  # for multiple choice
    correct_answer = Column(Text, nullable=True)
    code_snippet = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utc_now)


class Formula(Base):
    __tablename__ = "formulas"

    id = Column(String(64), primary_key=True, default=lambda: generate_id("f_"))
    user_id = Column(String(64), ForeignKey("studio_users.id", ondelete="CASCADE"), nullable=True, index=True)
    name = Column(String(255), nullable=False)
    subject = Column(String(128), nullable=False, index=True)
    topic = Column(String(128), nullable=False, index=True)
    formula = Column(Text, nullable=False)
    explanation = Column(Text, nullable=False)
    variables = Column(JSON, default=list)  # list of {symbol, meaning}
    example = Column(Text, nullable=False)
    difficulty = Column(String(32), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utc_now)


class RevisionNote(Base):
    __tablename__ = "revision_notes"

    id = Column(String(64), primary_key=True, default=lambda: generate_id("rev_"))
    user_id = Column(String(64), ForeignKey("studio_users.id", ondelete="CASCADE"), nullable=True, index=True)
    title = Column(String(500), nullable=False)
    subject = Column(String(128), nullable=False, index=True)
    topic = Column(String(128), nullable=False, index=True)
    summary = Column(Text, nullable=False)
    key_points = Column(JSON, default=list)
    code_or_snippet = Column(Text, nullable=True)
    important_formulas = Column(JSON, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utc_now)


class InterviewRound(Base):
    __tablename__ = "interview_rounds"

    id = Column(String(64), primary_key=True)
    title = Column(String(255), nullable=False)
    category = Column(String(64), nullable=False, index=True)  # 'dsa' | 'technical' | 'hr' | 'system_design'
    description = Column(Text, nullable=False)
    estimated_duration_min = Column(Integer, default=30)
    difficulty = Column(String(32), default="medium")
    icon_name = Column(String(64), nullable=True)


class InterviewSession(Base):
    __tablename__ = "interview_sessions"

    id = Column(String(64), primary_key=True, default=lambda: generate_id("sess_"))
    user_id = Column(String(64), ForeignKey("studio_users.id", ondelete="CASCADE"), nullable=False, index=True)
    round_id = Column(String(64), nullable=False, index=True)
    round_title = Column(String(255), nullable=False)
    status = Column(String(32), default="in_progress")  # 'in_progress' | 'completed'
    start_time = Column(DateTime(timezone=True), default=utc_now)
    end_time = Column(DateTime(timezone=True), nullable=True)
    current_question_index = Column(Integer, default=0)
    questions = Column(JSON, default=list)
    answers = Column(JSON, default=list)  # list of {questionId, answerText, feedback}
    overall_feedback = Column(JSON, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utc_now)


class ResumeAnalysis(Base):
    __tablename__ = "resume_analyses"

    id = Column(String(64), primary_key=True, default=lambda: generate_id("res_"))
    user_id = Column(String(64), ForeignKey("studio_users.id", ondelete="CASCADE"), nullable=False, index=True)
    file_name = Column(String(255), nullable=False)
    uploaded_at = Column(DateTime(timezone=True), default=utc_now)
    overall_fit_score = Column(Integer, default=0)
    target_role = Column(String(255), nullable=False)
    key_strengths = Column(JSON, default=list)
    skill_gaps = Column(JSON, default=list)
    recommended_rounds = Column(JSON, default=list)
    matching_keywords = Column(JSON, default=list)
    suggested_action_items = Column(JSON, default=list)
    sample_questions = Column(JSON, default=list)
    created_at = Column(DateTime(timezone=True), default=utc_now)


class ProgressEntry(Base):
    __tablename__ = "progress_entries"

    id = Column(String(64), primary_key=True, default=lambda: generate_id("act_"))
    user_id = Column(String(64), ForeignKey("studio_users.id", ondelete="CASCADE"), nullable=False, index=True)
    date = Column(DateTime(timezone=True), default=utc_now, index=True)
    mode = Column(String(32), nullable=False, index=True)  # 'reading' | 'exam' | 'interview'
    activity_type = Column(String(64), nullable=False, index=True)
    score = Column(Integer, nullable=True)
    duration_sec = Column(Integer, nullable=True)
    metadata_json = Column(JSON, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utc_now)


# ==========================================
# AI EXAM STUDIO MODELS (ANVIL WEB)
# ==========================================


class StudioSubject(Base):
    __tablename__ = "studio_subjects"

    id = Column(String(64), primary_key=True, default=lambda: generate_id("subj_"))
    workspace_id = Column(String(80), ForeignKey("studio_workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(200), nullable=False, index=True)
    code = Column(String(64), nullable=True)
    university = Column(String(200), nullable=True)
    course = Column(String(200), nullable=True)
    semester = Column(String(64), nullable=True)
    description = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utc_now)
    updated_at = Column(DateTime(timezone=True), default=utc_now, onupdate=utc_now)


class StudioResource(Base):
    __tablename__ = "studio_resources"

    id = Column(String(64), primary_key=True, default=lambda: generate_id("resdoc_"))
    workspace_id = Column(String(80), ForeignKey("studio_workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    subject_id = Column(String(64), ForeignKey("studio_subjects.id", ondelete="SET NULL"), nullable=True, index=True)
    uploaded_by_user_id = Column(String(64), ForeignKey("studio_users.id", ondelete="SET NULL"), nullable=True, index=True)
    filename = Column(String(255), nullable=False)
    storage_key = Column(String(500), nullable=False, unique=True)
    mime_type = Column(String(120), default="application/pdf")
    file_size_bytes = Column(Integer, default=0)
    upload_status = Column(String(32), nullable=False, default="uploaded")  # pending | uploaded | deleted
    scan_status = Column(String(32), nullable=False, default="not_scanned")  # not_scanned | clean | flagged
    resource_type = Column(String(48), default="study_material", index=True)  # syllabus|pyq|question_bank|notes|study_material
    university = Column(String(200), nullable=True)
    course = Column(String(200), nullable=True)
    semester = Column(String(64), nullable=True)
    exam_year = Column(Integer, nullable=True, index=True)
    exam_type = Column(String(64), nullable=True)
    paper_code = Column(String(64), nullable=True)
    page_count = Column(Integer, default=0)
    extraction_status = Column(String(32), default="extracted")  # extracted|scanned|failed
    extraction_warnings = Column(JSON, default=list)
    extracted_chapters = Column(JSON, default=list)
    extracted_questions = Column(JSON, default=list)
    extracted_text_excerpt = Column(Text, nullable=True)
    metadata_confirmed = Column(Boolean, default=False)
    created_at = Column(DateTime(timezone=True), default=utc_now)
    updated_at = Column(DateTime(timezone=True), default=utc_now, onupdate=utc_now)


class GeneratedExam(Base):
    __tablename__ = "studio_generated_exams"

    id = Column(String(64), primary_key=True, default=lambda: generate_id("exam_"))
    workspace_id = Column(String(80), ForeignKey("studio_workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    subject_id = Column(String(64), ForeignKey("studio_subjects.id", ondelete="SET NULL"), nullable=True, index=True)
    created_by_user_id = Column(String(64), ForeignKey("studio_users.id", ondelete="SET NULL"), nullable=True, index=True)
    subject_name = Column(String(200), nullable=True)
    title = Column(String(255), nullable=False)
    mode = Column(String(48), default="custom_practice")  # university_pattern|custom_practice
    total_marks = Column(Integer, nullable=False)
    duration_minutes = Column(Integer, nullable=False)
    difficulty = Column(String(32), default="mixed")  # easy|medium|hard|mixed
    question_count = Column(Integer, nullable=False)
    source_resource_ids = Column(JSON, default=list)
    sections_meta = Column(JSON, default=list)
    include_pyq_inspired = Column(Boolean, default=True)
    marking_scheme_confirmed = Column(Boolean, default=False)
    marking_scheme_note = Column(Text, nullable=True)
    status = Column(String(32), default="ready")  # draft|ready|archived
    created_at = Column(DateTime(timezone=True), default=utc_now)


class GeneratedExamQuestion(Base):
    __tablename__ = "studio_exam_questions"

    id = Column(String(64), primary_key=True, default=lambda: generate_id("exq_"))
    exam_id = Column(String(64), ForeignKey("studio_generated_exams.id", ondelete="CASCADE"), nullable=False, index=True)
    source_question_id = Column(String(64), ForeignKey("questions.id", ondelete="SET NULL"), nullable=True, index=True)
    order_index = Column(Integer, nullable=False, default=0)
    question_number = Column(String(32), nullable=False)
    section_name = Column(String(120), nullable=True)
    question_text = Column(Text, nullable=False)
    question_type = Column(String(48), default="short_answer")
    marks = Column(Integer, nullable=False)
    topic = Column(String(160), nullable=True, index=True)
    chapter = Column(String(160), nullable=True)
    difficulty = Column(String(32), default="medium")
    rubric_points = Column(JSON, default=list)
    model_answer_outline = Column(Text, nullable=True)
    source_provenance = Column(JSON, default=list)  # list of {resourceId, filename, pageNumber, snippet}
    evaluation_supported = Column(Boolean, default=True)
    evaluation_support_note = Column(String(255), nullable=True)


class ExamAttempt(Base):
    __tablename__ = "studio_exam_attempts"

    id = Column(String(64), primary_key=True, default=lambda: generate_id("att_"))
    workspace_id = Column(String(80), ForeignKey("studio_workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = Column(String(64), ForeignKey("studio_users.id", ondelete="SET NULL"), nullable=True, index=True)
    exam_id = Column(String(64), ForeignKey("studio_generated_exams.id", ondelete="CASCADE"), nullable=False, index=True)
    status = Column(String(48), default="in_progress", index=True)
    # in_progress|submitted|handwritten_uploaded|mapping_review|evaluating|evaluated
    submission_mode = Column(String(32), default="typed")  # typed|handwritten_pdf
    started_at = Column(DateTime(timezone=True), default=utc_now)
    duration_seconds = Column(Integer, nullable=False, default=3600)
    deadline_at = Column(DateTime(timezone=True), nullable=True)
    submitted_at = Column(DateTime(timezone=True), nullable=True)
    time_spent_seconds = Column(Integer, default=0)
    version = Column(Integer, nullable=False, default=1)
    last_error = Column(Text, nullable=True)
    answer_sheet_storage_key = Column(String(500), nullable=True)
    answer_sheet_filename = Column(String(255), nullable=True)
    answer_sheet_page_count = Column(Integer, nullable=True)
    total_awarded_marks = Column(Float, nullable=True)
    max_marks = Column(Float, nullable=True)
    percentage = Column(Float, nullable=True)
    overall_feedback = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utc_now)
    updated_at = Column(DateTime(timezone=True), default=utc_now, onupdate=utc_now)


class SubmittedAnswer(Base):
    __tablename__ = "studio_submitted_answers"

    id = Column(String(64), primary_key=True, default=lambda: generate_id("subans_"))
    attempt_id = Column(String(64), ForeignKey("studio_exam_attempts.id", ondelete="CASCADE"), nullable=False, index=True)
    question_id = Column(String(64), ForeignKey("studio_exam_questions.id", ondelete="SET NULL"), nullable=True, index=True)
    detected_question_label = Column(String(64), nullable=True)
    typed_answer = Column(Text, nullable=True)
    ocr_extracted_text = Column(Text, nullable=True)
    source_pages = Column(JSON, default=list)
    ocr_confidence = Column(String(32), default="high")  # high|medium|low|unreadable
    mapping_confidence = Column(String(32), default="high")  # high|medium|low|ambiguous
    needs_review = Column(Boolean, default=False)
    is_marked_for_review = Column(Boolean, default=False)
    updated_at = Column(DateTime(timezone=True), default=utc_now, onupdate=utc_now)


class EvaluationResult(Base):
    __tablename__ = "studio_evaluation_results"

    id = Column(String(64), primary_key=True, default=lambda: generate_id("eval_"))
    attempt_id = Column(String(64), ForeignKey("studio_exam_attempts.id", ondelete="CASCADE"), nullable=False, index=True)
    question_id = Column(String(64), ForeignKey("studio_exam_questions.id", ondelete="CASCADE"), nullable=False, index=True)
    submitted_answer_id = Column(String(64), ForeignKey("studio_submitted_answers.id", ondelete="SET NULL"), nullable=True)
    max_marks = Column(Float, nullable=False)
    awarded_marks = Column(Float, nullable=False)
    confidence = Column(String(32), default="medium")  # high|medium|low
    conceptual_correctness = Column(Text, nullable=True)
    important_points_covered = Column(JSON, default=list)
    missing_concepts = Column(JSON, default=list)
    explanation_quality = Column(Text, nullable=True)
    relevance_to_question = Column(Text, nullable=True)
    answer_structure = Column(Text, nullable=True)
    technical_terminology = Column(Text, nullable=True)
    factual_errors = Column(JSON, default=list)
    improvement_suggestions = Column(JSON, default=list)
    rubric_breakdown = Column(JSON, default=list)
    ai_disclaimer = Column(String(300), default="AI-assisted evaluation estimate. Review rubric feedback and override marks if needed.")
    ai_provider = Column(String(64), nullable=True)
    ai_model = Column(String(120), nullable=True)
    evaluation_version = Column(Integer, nullable=False, default=1)
    student_override_marks = Column(Float, nullable=True)
    student_challenge_note = Column(Text, nullable=True)
    evaluated_at = Column(DateTime(timezone=True), default=utc_now)


# ==========================================
# STUDIO AUTH, OWNERSHIP, QUOTAS, IDEMPOTENCY, JOBS & AUDIT
# ==========================================


class StudioUser(Base):
    __tablename__ = "studio_users"

    id = Column(String(64), primary_key=True, default=lambda: generate_id("susr_"))
    anvil_id = Column(String(32), nullable=False, unique=True, index=True, default=lambda: f"ANV-{uuid.uuid4().hex[:12].upper()}")
    email = Column(String(255), nullable=False, unique=True, index=True)
    full_name = Column(String(200), nullable=False)
    password_hash = Column(String(500), nullable=False)
    role = Column(String(32), nullable=False, default="student")  # student | instructor | admin
    account_status = Column(String(32), nullable=False, default="active")  # active | suspended | deleted
    is_active = Column(Boolean, nullable=False, default=True)
    created_at = Column(DateTime(timezone=True), default=utc_now)
    updated_at = Column(DateTime(timezone=True), default=utc_now, onupdate=utc_now)


class UserPreference(Base):
    __tablename__ = "user_preferences"

    id = Column(String(64), primary_key=True, default=lambda: generate_id("pref_"))
    user_id = Column(String(64), ForeignKey("studio_users.id", ondelete="CASCADE"), nullable=False, unique=True, index=True)
    default_mode = Column(String(32), nullable=False, default="exam")  # reading | exam | interview
    theme = Column(String(16), nullable=False, default="dark")
    accent_color = Column(String(32), nullable=False, default="#34D399")
    default_pomodoro_focus_min = Column(Integer, nullable=False, default=25)
    default_pomodoro_break_min = Column(Integer, nullable=False, default=5)
    preferences_json = Column(JSON, default=dict)
    updated_at = Column(DateTime(timezone=True), default=utc_now, onupdate=utc_now)


class ApplicationAuditLog(Base):
    __tablename__ = "application_audit_logs"
    __table_args__ = (
        Index("ix_app_audit_actor_created", "actor_user_id", "created_at"),
        Index("ix_app_audit_event_created", "event_type", "created_at"),
    )

    id = Column(String(64), primary_key=True, default=lambda: generate_id("aud_"))
    actor_user_id = Column(String(64), ForeignKey("studio_users.id", ondelete="SET NULL"), nullable=True, index=True)
    workspace_id = Column(String(80), nullable=True, index=True)
    event_type = Column(String(64), nullable=False, index=True)
    target_type = Column(String(64), nullable=True)
    target_id = Column(String(80), nullable=True)
    ip_hash = Column(String(64), nullable=True)
    details_json = Column(JSON, default=dict)
    created_at = Column(DateTime(timezone=True), default=utc_now)


class ReadingSource(Base):
    __tablename__ = "reading_sources"
    __table_args__ = (
        UniqueConstraint("user_id", "canonical_url", name="uq_reading_source_user_url"),
    )

    id = Column(String(64), primary_key=True, default=lambda: generate_id("rsrc_"))
    user_id = Column(String(64), ForeignKey("studio_users.id", ondelete="CASCADE"), nullable=False, index=True)
    canonical_url = Column(String(1000), nullable=False)
    domain = Column(String(255), nullable=True, index=True)
    title = Column(String(500), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utc_now)
    last_visited_at = Column(DateTime(timezone=True), default=utc_now, onupdate=utc_now)


class FlashcardDeck(Base):
    __tablename__ = "flashcard_decks"
    __table_args__ = (
        UniqueConstraint("user_id", "title", name="uq_flashcard_deck_user_title"),
    )

    id = Column(String(64), primary_key=True, default=lambda: generate_id("deck_"))
    user_id = Column(String(64), ForeignKey("studio_users.id", ondelete="CASCADE"), nullable=False, index=True)
    title = Column(String(200), nullable=False)
    description = Column(Text, nullable=True)
    source_mode = Column(String(32), nullable=False, default="reading")
    is_default = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime(timezone=True), default=utc_now)
    updated_at = Column(DateTime(timezone=True), default=utc_now, onupdate=utc_now)


class FlashcardReview(Base):
    __tablename__ = "flashcard_reviews"
    __table_args__ = (
        Index("ix_fc_review_user_reviewed", "user_id", "reviewed_at"),
    )

    id = Column(String(64), primary_key=True, default=lambda: generate_id("fcrev_"))
    flashcard_id = Column(String(64), ForeignKey("flashcards.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = Column(String(64), ForeignKey("studio_users.id", ondelete="CASCADE"), nullable=False, index=True)
    rating = Column(Integer, nullable=False)
    previous_interval = Column(Integer, nullable=True)
    new_interval = Column(Integer, nullable=False)
    previous_ease = Column(Float, nullable=True)
    new_ease = Column(Float, nullable=False)
    next_review_date = Column(DateTime(timezone=True), nullable=False)
    reviewed_at = Column(DateTime(timezone=True), default=utc_now)


class SyllabusChapter(Base):
    __tablename__ = "syllabus_chapters"
    __table_args__ = (
        Index("ix_syl_chap_subj_order", "subject_id", "order_index"),
    )

    id = Column(String(64), primary_key=True, default=lambda: generate_id("chap_"))
    subject_id = Column(String(64), ForeignKey("studio_subjects.id", ondelete="CASCADE"), nullable=False, index=True)
    workspace_id = Column(String(80), ForeignKey("studio_workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    title = Column(String(255), nullable=False)
    description = Column(Text, nullable=True)
    order_index = Column(Integer, nullable=False, default=0)
    created_at = Column(DateTime(timezone=True), default=utc_now)
    updated_at = Column(DateTime(timezone=True), default=utc_now, onupdate=utc_now)


class SyllabusTopic(Base):
    __tablename__ = "syllabus_topics"
    __table_args__ = (
        Index("ix_syl_top_chap_order", "chapter_id", "order_index"),
    )

    id = Column(String(64), primary_key=True, default=lambda: generate_id("top_"))
    chapter_id = Column(String(64), ForeignKey("syllabus_chapters.id", ondelete="CASCADE"), nullable=False, index=True)
    workspace_id = Column(String(80), ForeignKey("studio_workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    title = Column(String(255), nullable=False)
    completed = Column(Boolean, nullable=False, default=False)
    completed_at = Column(DateTime(timezone=True), nullable=True)
    order_index = Column(Integer, nullable=False, default=0)
    notes = Column(Text, nullable=True)


class PomodoroSession(Base):
    __tablename__ = "pomodoro_sessions"
    __table_args__ = (
        Index("ix_pomodoro_ws_ended", "workspace_id", "ended_at"),
    )

    id = Column(String(64), primary_key=True, default=lambda: generate_id("pomo_"))
    workspace_id = Column(String(80), ForeignKey("studio_workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = Column(String(64), ForeignKey("studio_users.id", ondelete="CASCADE"), nullable=False, index=True)
    subject_id = Column(String(64), ForeignKey("studio_subjects.id", ondelete="SET NULL"), nullable=True, index=True)
    chapter_id = Column(String(64), ForeignKey("syllabus_chapters.id", ondelete="SET NULL"), nullable=True, index=True)
    focus_title = Column(String(255), nullable=True)
    preset = Column(String(32), nullable=False, default="25_5")
    planned_minutes = Column(Integer, nullable=False, default=25)
    actual_seconds = Column(Integer, nullable=False, default=0)
    started_at = Column(DateTime(timezone=True), nullable=False)
    ended_at = Column(DateTime(timezone=True), default=utc_now)


class StudioRefreshToken(Base):
    __tablename__ = "studio_refresh_tokens"

    id = Column(String(64), primary_key=True, default=lambda: generate_id("rtok_"))
    user_id = Column(String(64), ForeignKey("studio_users.id", ondelete="CASCADE"), nullable=False, index=True)
    token_hash = Column(String(128), nullable=False, unique=True, index=True)
    family_id = Column(String(64), nullable=False, index=True)
    expires_at = Column(DateTime(timezone=True), nullable=False)
    revoked_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utc_now)


class StudioWorkspace(Base):
    __tablename__ = "studio_workspaces"

    id = Column(String(80), primary_key=True)
    name = Column(String(200), nullable=False, default="Personal Workspace")
    owner_user_id = Column(String(64), ForeignKey("studio_users.id", ondelete="CASCADE"), nullable=False, index=True)
    created_at = Column(DateTime(timezone=True), default=utc_now)


class WorkspaceMember(Base):
    __tablename__ = "studio_workspace_members"
    __table_args__ = (
        UniqueConstraint("workspace_id", "user_id", name="uq_studio_ws_member"),
        Index("ix_studio_ws_member_lookup", "user_id", "workspace_id"),
    )

    id = Column(String(64), primary_key=True, default=lambda: generate_id("wsm_"))
    workspace_id = Column(String(80), ForeignKey("studio_workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = Column(String(64), ForeignKey("studio_users.id", ondelete="CASCADE"), nullable=False, index=True)
    role = Column(String(32), nullable=False, default="owner")  # owner | member
    created_at = Column(DateTime(timezone=True), default=utc_now)


class AIUsageLedger(Base):
    __tablename__ = "studio_ai_usage_ledger"
    __table_args__ = (
        Index("ix_ai_ledger_user_op_created", "user_id", "operation_type", "created_at"),
        Index("ix_ai_ledger_ip_op_created", "client_ip_hash", "operation_type", "created_at"),
    )

    id = Column(String(64), primary_key=True, default=lambda: generate_id("ail_"))
    user_id = Column(String(64), nullable=True, index=True)
    workspace_id = Column(String(80), nullable=True, index=True)
    client_ip_hash = Column(String(64), nullable=True, index=True)
    operation_type = Column(String(64), nullable=False, index=True)
    provider = Column(String(64), nullable=False)
    model = Column(String(120), nullable=False)
    input_tokens = Column(Integer, nullable=True)
    output_tokens = Column(Integer, nullable=True)
    total_tokens = Column(Integer, nullable=True)
    estimated_cost_usd = Column(Float, nullable=True)
    request_id = Column(String(80), nullable=True, index=True)
    processing_ms = Column(Integer, nullable=True)
    status = Column(String(32), nullable=False, default="reserved", index=True)  # reserved | completed | failed | released
    created_at = Column(DateTime(timezone=True), default=utc_now, index=True)
    updated_at = Column(DateTime(timezone=True), default=utc_now, onupdate=utc_now)


class IdempotencyRecord(Base):
    __tablename__ = "studio_idempotency_records"
    __table_args__ = (
        UniqueConstraint("scope_key", "operation", "idempotency_key", name="uq_idemp_scope_op_key"),
        Index("ix_idemp_expires", "expires_at"),
    )

    id = Column(String(64), primary_key=True, default=lambda: generate_id("idemp_"))
    scope_key = Column(String(120), nullable=False, index=True)
    operation = Column(String(80), nullable=False, index=True)
    idempotency_key = Column(String(160), nullable=False)
    request_hash = Column(String(64), nullable=False)
    status = Column(String(32), nullable=False, default="in_progress")  # in_progress | completed | failed
    response_status = Column(Integer, nullable=True)
    response_body = Column(JSON, nullable=True)
    expires_at = Column(DateTime(timezone=True), nullable=False)
    created_at = Column(DateTime(timezone=True), default=utc_now)


class BackgroundJob(Base):
    __tablename__ = "studio_background_jobs"
    __table_args__ = (
        Index("ix_bg_job_ws_status", "workspace_id", "status", "created_at"),
    )

    id = Column(String(64), primary_key=True, default=lambda: generate_id("job_"))
    workspace_id = Column(String(80), ForeignKey("studio_workspaces.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = Column(String(64), ForeignKey("studio_users.id", ondelete="SET NULL"), nullable=True, index=True)
    job_type = Column(String(64), nullable=False, index=True)  # pdf_extract | ocr | pyq_analyze | mock_generate | evaluate
    status = Column(String(32), nullable=False, default="queued", index=True)  # queued | running | completed | failed | cancelled
    progress_pct = Column(Integer, nullable=False, default=0)
    stage = Column(String(120), nullable=False, default="Queued")
    payload = Column(JSON, default=dict)
    result_data = Column(JSON, nullable=True)
    error_code = Column(String(64), nullable=True)
    error_message = Column(Text, nullable=True)
    attempts_count = Column(Integer, nullable=False, default=0)
    max_attempts = Column(Integer, nullable=False, default=2)
    created_at = Column(DateTime(timezone=True), default=utc_now)
    started_at = Column(DateTime(timezone=True), nullable=True)
    completed_at = Column(DateTime(timezone=True), nullable=True)


class EvaluationAuditLog(Base):
    __tablename__ = "studio_evaluation_audit_logs"
    __table_args__ = (
        Index("ix_eval_audit_lookup", "evaluation_id", "created_at"),
    )

    id = Column(String(64), primary_key=True, default=lambda: generate_id("evaud_"))
    evaluation_id = Column(String(64), ForeignKey("studio_evaluation_results.id", ondelete="CASCADE"), nullable=False, index=True)
    attempt_id = Column(String(64), ForeignKey("studio_exam_attempts.id", ondelete="CASCADE"), nullable=False, index=True)
    actor_user_id = Column(String(64), ForeignKey("studio_users.id", ondelete="SET NULL"), nullable=True, index=True)
    actor_role = Column(String(32), nullable=False, default="system")
    action = Column(String(48), nullable=False)  # ai_initial | student_dispute | reviewer_adjustment
    previous_marks = Column(Float, nullable=True)
    new_marks = Column(Float, nullable=True)
    reason = Column(Text, nullable=True)
    ai_provider = Column(String(64), nullable=True)
    ai_model = Column(String(120), nullable=True)
    evaluation_version = Column(Integer, nullable=False, default=1)
    created_at = Column(DateTime(timezone=True), default=utc_now)


Index("ix_studio_subj_ws_created", StudioSubject.workspace_id, StudioSubject.created_at)
Index("ix_studio_res_ws_subj_created", StudioResource.workspace_id, StudioResource.subject_id, StudioResource.created_at)
Index("ix_studio_exam_ws_created", GeneratedExam.workspace_id, GeneratedExam.created_at)
Index("ix_studio_att_ws_exam_status", ExamAttempt.workspace_id, ExamAttempt.exam_id, ExamAttempt.status)
