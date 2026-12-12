from datetime import datetime, timezone
import uuid
from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    JSON,
    String,
    Text,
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
    user_id = Column(String(36), nullable=True, index=True)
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
    user_id = Column(String(36), nullable=True, index=True)
    url = Column(Text, nullable=False, index=True)
    page_title = Column(String(500), nullable=True)
    selection_text = Column(Text, nullable=True)
    content = Column(Text, nullable=False)
    color = Column(String(32), default="#e0e7ff")
    tags = Column(JSON, default=list)
    created_at = Column(DateTime(timezone=True), default=utc_now)
    updated_at = Column(DateTime(timezone=True), default=utc_now, onupdate=utc_now)


class Annotation(Base):
    __tablename__ = "annotations"

    id = Column(String(64), primary_key=True, default=lambda: generate_id("ann_"))
    user_id = Column(String(36), nullable=True, index=True)
    url = Column(Text, nullable=False, index=True)
    text = Column(Text, nullable=False)
    note_id = Column(String(64), nullable=True)
    color = Column(String(32), default="yellow")  # 'yellow' | 'green' | 'blue' | 'purple' | 'pink'
    range_info = Column(JSON, nullable=True)  # {startOffset, endOffset, textSnippet}
    created_at = Column(DateTime(timezone=True), default=utc_now)


class Flashcard(Base):
    __tablename__ = "flashcards"

    id = Column(String(64), primary_key=True, default=lambda: generate_id("fc_"))
    user_id = Column(String(36), nullable=True, index=True)
    front = Column(Text, nullable=False)
    back = Column(Text, nullable=False)
    deck_id = Column(String(64), default="default", index=True)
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
    user_id = Column(String(36), nullable=True, index=True)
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
    user_id = Column(String(36), nullable=True, index=True)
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
    user_id = Column(String(36), nullable=True, index=True)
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
    user_id = Column(String(36), nullable=True, index=True)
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
    user_id = Column(String(36), nullable=True, index=True)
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
    user_id = Column(String(36), nullable=True, index=True)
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
    workspace_id = Column(String(80), nullable=False, index=True)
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
    workspace_id = Column(String(80), nullable=False, index=True)
    subject_id = Column(String(64), ForeignKey("studio_subjects.id", ondelete="SET NULL"), nullable=True, index=True)
    filename = Column(String(255), nullable=False)
    storage_key = Column(String(500), nullable=False)
    mime_type = Column(String(120), default="application/pdf")
    file_size_bytes = Column(Integer, default=0)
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
    workspace_id = Column(String(80), nullable=False, index=True)
    subject_id = Column(String(64), ForeignKey("studio_subjects.id", ondelete="SET NULL"), nullable=True, index=True)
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
    workspace_id = Column(String(80), nullable=False, index=True)
    exam_id = Column(String(64), ForeignKey("studio_generated_exams.id", ondelete="CASCADE"), nullable=False, index=True)
    status = Column(String(48), default="in_progress", index=True)
    # in_progress|submitted|handwritten_uploaded|mapping_review|evaluating|evaluated
    submission_mode = Column(String(32), default="typed")  # typed|handwritten_pdf
    started_at = Column(DateTime(timezone=True), default=utc_now)
    submitted_at = Column(DateTime(timezone=True), nullable=True)
    time_spent_seconds = Column(Integer, default=0)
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
    student_override_marks = Column(Float, nullable=True)
    student_challenge_note = Column(Text, nullable=True)
    evaluated_at = Column(DateTime(timezone=True), default=utc_now)
