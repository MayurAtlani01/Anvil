from datetime import datetime, timezone
import secrets
import string
import uuid
from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Column,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    JSON,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import relationship
from app.db.database import Base


def generate_id(prefix: str = "") -> str:
    unique = uuid.uuid4().hex[:12]
    return f"{prefix}{unique}" if prefix else unique


def generate_anvil_id() -> str:
    alphabet = string.ascii_uppercase + string.digits
    code = "".join(secrets.choice(alphabet) for _ in range(8))
    return f"ANV-{code}"


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class User(Base):
    __tablename__ = "users"
    __table_args__ = (
        CheckConstraint("email = lower(trim(email))", name="ck_users_email_normalized"),
    )

    id = Column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    anvil_id = Column(String(20), unique=True, index=True, nullable=False, default=generate_anvil_id)
    email = Column(String(255), unique=True, index=True, nullable=False)
    hashed_password = Column(String(255), nullable=True)
    full_name = Column(String(255), nullable=True, default="")
    is_active = Column(Boolean, default=True, nullable=False)
    email_verified = Column(Boolean, default=False, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)

    profile = relationship("UserProfile", back_populates="user", uselist=False, cascade="all, delete-orphan")
    oauth_accounts = relationship("OAuthAccount", back_populates="user", cascade="all, delete-orphan")
    refresh_tokens = relationship("RefreshToken", back_populates="user", cascade="all, delete-orphan")
    authorization_codes = relationship("AuthorizationCode", back_populates="user", cascade="all, delete-orphan")
    email_verification_tokens = relationship("EmailVerificationToken", back_populates="user", cascade="all, delete-orphan")
    password_reset_tokens = relationship("PasswordResetToken", back_populates="user", cascade="all, delete-orphan")

    bookmarks = relationship("Bookmark", back_populates="user", cascade="all, delete-orphan")
    notes = relationship("Note", back_populates="user", cascade="all, delete-orphan")
    annotations = relationship("Annotation", back_populates="user", cascade="all, delete-orphan")
    flashcards = relationship("Flashcard", back_populates="user", cascade="all, delete-orphan")
    interview_sessions = relationship("InterviewSession", back_populates="user", cascade="all, delete-orphan")
    progress_entries = relationship("ProgressEntry", back_populates="user", cascade="all, delete-orphan")
    resume_analyses = relationship("ResumeAnalysis", back_populates="user", cascade="all, delete-orphan")
    revision_notes = relationship("RevisionNote", back_populates="user", cascade="all, delete-orphan")


class UserProfile(Base):
    __tablename__ = "user_profiles"

    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    display_name = Column(String(255), nullable=True)
    avatar_url = Column(Text, nullable=True)
    preferences = Column(JSON, default=dict)
    created_at = Column(DateTime(timezone=True), default=utc_now)
    updated_at = Column(DateTime(timezone=True), default=utc_now, onupdate=utc_now)

    user = relationship("User", back_populates="profile")


class OAuthAccount(Base):
    __tablename__ = "oauth_accounts"
    __table_args__ = (
        UniqueConstraint("provider", "provider_account_id", name="uq_oauth_provider_account"),
    )

    id = Column(String(36), primary_key=True, default=lambda: generate_id("oa_"))
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    provider = Column(String(32), nullable=False, index=True)
    provider_account_id = Column(String(255), nullable=False)
    created_at = Column(DateTime(timezone=True), default=utc_now)

    user = relationship("User", back_populates="oauth_accounts")


class RefreshToken(Base):
    __tablename__ = "refresh_tokens"

    id = Column(String(36), primary_key=True, default=lambda: generate_id("rt_"))
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    token_hash = Column(String(128), unique=True, index=True, nullable=False)
    family_id = Column(String(64), index=True, nullable=False)
    platform = Column(String(32), nullable=False, default="website")  # 'website' | 'extension'
    device_info = Column(String(255), nullable=True)
    expires_at = Column(DateTime(timezone=True), nullable=False)
    revoked_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utc_now)

    user = relationship("User", back_populates="refresh_tokens")


class AuthorizationCode(Base):
    __tablename__ = "authorization_codes"

    id = Column(String(36), primary_key=True, default=lambda: generate_id("ac_"))
    code_hash = Column(String(128), unique=True, index=True, nullable=False)
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    client_id = Column(String(128), nullable=False)
    redirect_uri = Column(Text, nullable=False)
    code_challenge = Column(String(255), nullable=False)
    code_challenge_method = Column(String(16), nullable=False, default="S256")
    state = Column(String(255), nullable=False)
    expires_at = Column(DateTime(timezone=True), nullable=False)
    consumed_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utc_now)

    user = relationship("User", back_populates="authorization_codes")


class EmailVerificationToken(Base):
    __tablename__ = "email_verification_tokens"

    id = Column(String(36), primary_key=True, default=lambda: generate_id("evt_"))
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    token_hash = Column(String(128), unique=True, index=True, nullable=False)
    expires_at = Column(DateTime(timezone=True), nullable=False)
    used_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utc_now)

    user = relationship("User", back_populates="email_verification_tokens")


class PasswordResetToken(Base):
    __tablename__ = "password_reset_tokens"

    id = Column(String(36), primary_key=True, default=lambda: generate_id("prt_"))
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    token_hash = Column(String(128), unique=True, index=True, nullable=False)
    expires_at = Column(DateTime(timezone=True), nullable=False)
    used_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utc_now)

    user = relationship("User", back_populates="password_reset_tokens")


class Bookmark(Base):
    __tablename__ = "bookmarks"

    id = Column(String(64), primary_key=True, default=lambda: generate_id("bm_"))
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    title = Column(String(500), nullable=False)
    url = Column(Text, nullable=False)
    snippet = Column(Text, nullable=True)
    content_type = Column(String(32), nullable=False, index=True)
    content_id = Column(String(64), nullable=True, index=True)
    tags = Column(JSON, default=list)
    created_at = Column(DateTime(timezone=True), default=utc_now)

    user = relationship("User", back_populates="bookmarks")


class Note(Base):
    __tablename__ = "notes"

    id = Column(String(64), primary_key=True, default=lambda: generate_id("note_"))
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    url = Column(Text, nullable=False, index=True)
    page_title = Column(String(500), nullable=True)
    selection_text = Column(Text, nullable=True)
    content = Column(Text, nullable=False)
    color = Column(String(32), default="#e0e7ff")
    tags = Column(JSON, default=list)
    created_at = Column(DateTime(timezone=True), default=utc_now)
    updated_at = Column(DateTime(timezone=True), default=utc_now, onupdate=utc_now)

    user = relationship("User", back_populates="notes")


class Annotation(Base):
    __tablename__ = "annotations"

    id = Column(String(64), primary_key=True, default=lambda: generate_id("ann_"))
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    url = Column(Text, nullable=False, index=True)
    text = Column(Text, nullable=False)
    note_id = Column(String(64), nullable=True)
    color = Column(String(32), default="yellow")
    range_info = Column(JSON, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utc_now)

    user = relationship("User", back_populates="annotations")


class Flashcard(Base):
    __tablename__ = "flashcards"

    id = Column(String(64), primary_key=True, default=lambda: generate_id("fc_"))
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    front = Column(Text, nullable=False)
    back = Column(Text, nullable=False)
    deck_id = Column(String(64), default="default", index=True)
    source_url = Column(Text, nullable=True)
    source_mode = Column(String(32), default="reading", index=True)
    content_type = Column(String(32), default="note")
    difficulty = Column(String(32), default="medium")
    interval = Column(Integer, default=1)
    repetition = Column(Integer, default=0)
    ease_factor = Column(Float, default=2.5)
    next_review_date = Column(DateTime(timezone=True), default=utc_now, index=True)
    created_at = Column(DateTime(timezone=True), default=utc_now)
    updated_at = Column(DateTime(timezone=True), default=utc_now, onupdate=utc_now)

    user = relationship("User", back_populates="flashcards")


class Question(Base):
    __tablename__ = "questions"

    id = Column(String(64), primary_key=True, default=lambda: generate_id("q_"))
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=True, index=True)
    title = Column(String(500), nullable=False)
    prompt = Column(Text, nullable=False)
    description = Column(Text, nullable=True)
    mode = Column(String(32), nullable=False, index=True)
    category = Column(String(64), nullable=False, index=True)
    subject = Column(String(128), nullable=True, index=True)
    topic = Column(String(128), nullable=True, index=True)
    year = Column(Integer, nullable=True)
    difficulty = Column(String(32), default="medium")
    tags = Column(JSON, default=list)
    hints = Column(JSON, nullable=True)
    sample_answer = Column(Text, nullable=True)
    rubrics = Column(JSON, nullable=True)
    formulas = Column(JSON, nullable=True)
    frequency_rank = Column(Integer, nullable=True)
    options = Column(JSON, nullable=True)
    correct_answer = Column(Text, nullable=True)
    code_snippet = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utc_now)


class Formula(Base):
    __tablename__ = "formulas"

    id = Column(String(64), primary_key=True, default=lambda: generate_id("f_"))
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=True, index=True)
    name = Column(String(255), nullable=False)
    subject = Column(String(128), nullable=False, index=True)
    topic = Column(String(128), nullable=False, index=True)
    formula = Column(Text, nullable=False)
    explanation = Column(Text, nullable=False)
    variables = Column(JSON, default=list)
    example = Column(Text, nullable=False)
    difficulty = Column(String(32), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utc_now)


class RevisionNote(Base):
    __tablename__ = "revision_notes"

    id = Column(String(64), primary_key=True, default=lambda: generate_id("rev_"))
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    title = Column(String(500), nullable=False)
    subject = Column(String(128), nullable=False, index=True)
    topic = Column(String(128), nullable=False, index=True)
    summary = Column(Text, nullable=False)
    key_points = Column(JSON, default=list)
    code_or_snippet = Column(Text, nullable=True)
    important_formulas = Column(JSON, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utc_now)

    user = relationship("User", back_populates="revision_notes")


class InterviewRound(Base):
    __tablename__ = "interview_rounds"

    id = Column(String(64), primary_key=True)
    title = Column(String(255), nullable=False)
    category = Column(String(64), nullable=False, index=True)
    description = Column(Text, nullable=False)
    estimated_duration_min = Column(Integer, default=30)
    difficulty = Column(String(32), default="medium")
    icon_name = Column(String(64), nullable=True)


class InterviewSession(Base):
    __tablename__ = "interview_sessions"

    id = Column(String(64), primary_key=True, default=lambda: generate_id("sess_"))
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    round_id = Column(String(64), nullable=False, index=True)
    round_title = Column(String(255), nullable=False)
    status = Column(String(32), default="in_progress")
    start_time = Column(DateTime(timezone=True), default=utc_now)
    end_time = Column(DateTime(timezone=True), nullable=True)
    current_question_index = Column(Integer, default=0)
    questions = Column(JSON, default=list)
    answers = Column(JSON, default=list)
    overall_feedback = Column(JSON, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utc_now)

    user = relationship("User", back_populates="interview_sessions")


class ResumeAnalysis(Base):
    __tablename__ = "resume_analyses"

    id = Column(String(64), primary_key=True, default=lambda: generate_id("res_"))
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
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

    user = relationship("User", back_populates="resume_analyses")


class ProgressEntry(Base):
    __tablename__ = "progress_entries"

    id = Column(String(64), primary_key=True, default=lambda: generate_id("act_"))
    user_id = Column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)
    date = Column(DateTime(timezone=True), default=utc_now, index=True)
    mode = Column(String(32), nullable=False, index=True)
    activity_type = Column(String(64), nullable=False, index=True)
    score = Column(Integer, nullable=True)
    duration_sec = Column(Integer, nullable=True)
    metadata_json = Column(JSON, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utc_now)

    user = relationship("User", back_populates="progress_entries")
