"""Deprecated local test helper retained only for in-memory SQLite fixtures.

Production, staging, and local development database initialization MUST use Alembic
(`alembic upgrade head`) rather than invoking this helper at application startup.
"""

from typing import List
from sqlalchemy import Engine, inspect, text

MIGRATION_VERSION = "003_readiness_remediation"


def run_idempotent_migrations(target_engine: Engine) -> List[str]:
    """Create missing tables and non-destructively apply additive hardening & central architecture columns."""
    from app.db.database import Base
    import app.db.models  # noqa: F401

    applied: List[str] = []
    Base.metadata.create_all(bind=target_engine)

    inspector = inspect(target_engine)
    existing_tables = set(inspector.get_table_names())

    with target_engine.begin() as conn:
        conn.execute(
            text(
                "CREATE TABLE IF NOT EXISTS anvil_schema_migrations ("
                "version VARCHAR(120) PRIMARY KEY, "
                "applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP"
                ")"
            )
        )

        if "studio_users" in existing_tables:
            cols = {c["name"] for c in inspector.get_columns("studio_users")}
            if "anvil_id" not in cols:
                conn.execute(text("ALTER TABLE studio_users ADD COLUMN anvil_id VARCHAR(32)"))
                conn.execute(text("CREATE UNIQUE INDEX IF NOT EXISTS ix_studio_users_anvil_id ON studio_users (anvil_id)"))
                applied.append("studio_users.anvil_id")
            if "account_status" not in cols:
                conn.execute(text("ALTER TABLE studio_users ADD COLUMN account_status VARCHAR(32) NOT NULL DEFAULT 'active'"))
                applied.append("studio_users.account_status")

        if "notes" in existing_tables:
            cols = {c["name"] for c in inspector.get_columns("notes")}
            if "source_id" not in cols:
                conn.execute(text("ALTER TABLE notes ADD COLUMN source_id VARCHAR(64)"))
                applied.append("notes.source_id")

        if "flashcards" in existing_tables:
            cols = {c["name"] for c in inspector.get_columns("flashcards")}
            if "deck_ref_id" not in cols:
                conn.execute(text("ALTER TABLE flashcards ADD COLUMN deck_ref_id VARCHAR(64)"))
                applied.append("flashcards.deck_ref_id")

        if "studio_resources" in existing_tables:
            cols = {c["name"] for c in inspector.get_columns("studio_resources")}
            if "uploaded_by_user_id" not in cols:
                conn.execute(text("ALTER TABLE studio_resources ADD COLUMN uploaded_by_user_id VARCHAR(64)"))
                applied.append("studio_resources.uploaded_by_user_id")
            if "upload_status" not in cols:
                conn.execute(text("ALTER TABLE studio_resources ADD COLUMN upload_status VARCHAR(32) NOT NULL DEFAULT 'uploaded'"))
                applied.append("studio_resources.upload_status")
            if "scan_status" not in cols:
                conn.execute(text("ALTER TABLE studio_resources ADD COLUMN scan_status VARCHAR(32) NOT NULL DEFAULT 'not_scanned'"))
                applied.append("studio_resources.scan_status")

        if "studio_generated_exams" in existing_tables:
            cols = {c["name"] for c in inspector.get_columns("studio_generated_exams")}
            if "created_by_user_id" not in cols:
                conn.execute(text("ALTER TABLE studio_generated_exams ADD COLUMN created_by_user_id VARCHAR(64)"))
                applied.append("studio_generated_exams.created_by_user_id")

        if "studio_exam_questions" in existing_tables:
            cols = {c["name"] for c in inspector.get_columns("studio_exam_questions")}
            if "source_question_id" not in cols:
                conn.execute(text("ALTER TABLE studio_exam_questions ADD COLUMN source_question_id VARCHAR(64)"))
                applied.append("studio_exam_questions.source_question_id")

        if "studio_exam_attempts" in existing_tables:
            cols = {c["name"] for c in inspector.get_columns("studio_exam_attempts")}
            if "user_id" not in cols:
                conn.execute(text("ALTER TABLE studio_exam_attempts ADD COLUMN user_id VARCHAR(64)"))
                applied.append("studio_exam_attempts.user_id")
            if "duration_seconds" not in cols:
                conn.execute(text("ALTER TABLE studio_exam_attempts ADD COLUMN duration_seconds INTEGER NOT NULL DEFAULT 3600"))
                applied.append("studio_exam_attempts.duration_seconds")
            if "deadline_at" not in cols:
                conn.execute(text("ALTER TABLE studio_exam_attempts ADD COLUMN deadline_at TIMESTAMP"))
                applied.append("studio_exam_attempts.deadline_at")
            if "version" not in cols:
                conn.execute(text("ALTER TABLE studio_exam_attempts ADD COLUMN version INTEGER NOT NULL DEFAULT 1"))
                applied.append("studio_exam_attempts.version")
            if "last_error" not in cols:
                conn.execute(text("ALTER TABLE studio_exam_attempts ADD COLUMN last_error TEXT"))
                applied.append("studio_exam_attempts.last_error")

        if "studio_evaluation_results" in existing_tables:
            cols = {c["name"] for c in inspector.get_columns("studio_evaluation_results")}
            if "ai_provider" not in cols:
                conn.execute(text("ALTER TABLE studio_evaluation_results ADD COLUMN ai_provider VARCHAR(64)"))
                applied.append("studio_evaluation_results.ai_provider")
            if "ai_model" not in cols:
                conn.execute(text("ALTER TABLE studio_evaluation_results ADD COLUMN ai_model VARCHAR(120)"))
                applied.append("studio_evaluation_results.ai_model")
            if "evaluation_version" not in cols:
                conn.execute(text("ALTER TABLE studio_evaluation_results ADD COLUMN evaluation_version INTEGER NOT NULL DEFAULT 1"))
                applied.append("studio_evaluation_results.evaluation_version")

        for version_tag in ("001_exam_studio_hardening", "002_central_architecture", MIGRATION_VERSION):
            existing = conn.execute(
                text("SELECT version FROM anvil_schema_migrations WHERE version = :v"),
                {"v": version_tag},
            ).first()
            if not existing:
                conn.execute(
                    text("INSERT INTO anvil_schema_migrations (version) VALUES (:v)"),
                    {"v": version_tag},
                )
                applied.append(f"recorded:{version_tag}")

    return applied
