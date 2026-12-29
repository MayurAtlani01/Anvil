"""ANVIL ID central identity and auth tables migration.

On a database that predates Alembic, existing tables are kept and only missing pieces are added.
On an empty database, the pre-Alembic tables are created first so migrations are self-sufficient.

Revision ID: 0001_anvil_id_auth
Revises:
Create Date: 2026-12-27
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy import inspect

revision = "0001_anvil_id_auth"
down_revision = None
branch_labels = None
depends_on = None


def _baseline_metadata() -> sa.MetaData:
    """Frozen copy of the pre-Alembic schema. Never import the live ORM models here."""
    md = sa.MetaData()
    ts = lambda name: sa.Column(name, sa.DateTime(timezone=True))  # noqa: E731

    def owner(ondelete: str) -> sa.Column:
        return sa.Column("user_id", sa.String(36), sa.ForeignKey("users.id", ondelete=ondelete), index=True)

    sa.Table(
        "users", md,
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("email", sa.String(255), nullable=False, unique=True, index=True),
        sa.Column("hashed_password", sa.String(255), nullable=False),
        sa.Column("full_name", sa.String(255)),
        sa.Column("is_active", sa.Boolean()),
        ts("created_at"), ts("updated_at"),
    )
    sa.Table(
        "bookmarks", md,
        sa.Column("id", sa.String(64), primary_key=True), owner("CASCADE"),
        sa.Column("title", sa.String(500), nullable=False),
        sa.Column("url", sa.Text(), nullable=False),
        sa.Column("snippet", sa.Text()),
        sa.Column("content_type", sa.String(32), nullable=False, index=True),
        sa.Column("content_id", sa.String(64), index=True),
        sa.Column("tags", sa.JSON()), ts("created_at"),
    )
    sa.Table(
        "notes", md,
        sa.Column("id", sa.String(64), primary_key=True), owner("CASCADE"),
        sa.Column("url", sa.Text(), nullable=False, index=True),
        sa.Column("page_title", sa.String(500)),
        sa.Column("selection_text", sa.Text()),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column("color", sa.String(32)),
        sa.Column("tags", sa.JSON()), ts("created_at"), ts("updated_at"),
    )
    sa.Table(
        "annotations", md,
        sa.Column("id", sa.String(64), primary_key=True), owner("CASCADE"),
        sa.Column("url", sa.Text(), nullable=False, index=True),
        sa.Column("text", sa.Text(), nullable=False),
        sa.Column("note_id", sa.String(64)),
        sa.Column("color", sa.String(32)),
        sa.Column("range_info", sa.JSON()), ts("created_at"),
    )
    sa.Table(
        "flashcards", md,
        sa.Column("id", sa.String(64), primary_key=True), owner("CASCADE"),
        sa.Column("front", sa.Text(), nullable=False),
        sa.Column("back", sa.Text(), nullable=False),
        sa.Column("deck_id", sa.String(64), index=True),
        sa.Column("source_url", sa.Text()),
        sa.Column("source_mode", sa.String(32), index=True),
        sa.Column("content_type", sa.String(32)),
        sa.Column("difficulty", sa.String(32)),
        sa.Column("interval", sa.Integer()),
        sa.Column("repetition", sa.Integer()),
        sa.Column("ease_factor", sa.Float()),
        sa.Column("next_review_date", sa.DateTime(timezone=True), index=True),
        ts("created_at"), ts("updated_at"),
    )
    sa.Table(
        "questions", md,
        sa.Column("id", sa.String(64), primary_key=True), owner("SET NULL"),
        sa.Column("title", sa.String(500), nullable=False),
        sa.Column("prompt", sa.Text(), nullable=False),
        sa.Column("description", sa.Text()),
        sa.Column("mode", sa.String(32), nullable=False, index=True),
        sa.Column("category", sa.String(64), nullable=False, index=True),
        sa.Column("subject", sa.String(128), index=True),
        sa.Column("topic", sa.String(128), index=True),
        sa.Column("year", sa.Integer()),
        sa.Column("difficulty", sa.String(32)),
        sa.Column("tags", sa.JSON()),
        sa.Column("hints", sa.JSON()),
        sa.Column("sample_answer", sa.Text()),
        sa.Column("rubrics", sa.JSON()),
        sa.Column("formulas", sa.JSON()),
        sa.Column("frequency_rank", sa.Integer()),
        sa.Column("options", sa.JSON()),
        sa.Column("correct_answer", sa.Text()),
        sa.Column("code_snippet", sa.Text()), ts("created_at"),
    )
    sa.Table(
        "formulas", md,
        sa.Column("id", sa.String(64), primary_key=True), owner("SET NULL"),
        sa.Column("name", sa.String(255), nullable=False),
        sa.Column("subject", sa.String(128), nullable=False, index=True),
        sa.Column("topic", sa.String(128), nullable=False, index=True),
        sa.Column("formula", sa.Text(), nullable=False),
        sa.Column("explanation", sa.Text(), nullable=False),
        sa.Column("variables", sa.JSON()),
        sa.Column("example", sa.Text(), nullable=False),
        sa.Column("difficulty", sa.String(32)), ts("created_at"),
    )
    sa.Table(
        "revision_notes", md,
        sa.Column("id", sa.String(64), primary_key=True), owner("SET NULL"),
        sa.Column("title", sa.String(500), nullable=False),
        sa.Column("subject", sa.String(128), nullable=False, index=True),
        sa.Column("topic", sa.String(128), nullable=False, index=True),
        sa.Column("summary", sa.Text(), nullable=False),
        sa.Column("key_points", sa.JSON()),
        sa.Column("code_or_snippet", sa.Text()),
        sa.Column("important_formulas", sa.JSON()), ts("created_at"),
    )
    sa.Table(
        "interview_rounds", md,
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("title", sa.String(255), nullable=False),
        sa.Column("category", sa.String(64), nullable=False, index=True),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("estimated_duration_min", sa.Integer()),
        sa.Column("difficulty", sa.String(32)),
        sa.Column("icon_name", sa.String(64)),
    )
    sa.Table(
        "interview_sessions", md,
        sa.Column("id", sa.String(64), primary_key=True), owner("CASCADE"),
        sa.Column("round_id", sa.String(64), nullable=False, index=True),
        sa.Column("round_title", sa.String(255), nullable=False),
        sa.Column("status", sa.String(32)),
        ts("start_time"), ts("end_time"),
        sa.Column("current_question_index", sa.Integer()),
        sa.Column("questions", sa.JSON()),
        sa.Column("answers", sa.JSON()),
        sa.Column("overall_feedback", sa.JSON()), ts("created_at"),
    )
    sa.Table(
        "resume_analyses", md,
        sa.Column("id", sa.String(64), primary_key=True), owner("SET NULL"),
        sa.Column("file_name", sa.String(255), nullable=False),
        ts("uploaded_at"),
        sa.Column("overall_fit_score", sa.Integer()),
        sa.Column("target_role", sa.String(255), nullable=False),
        sa.Column("key_strengths", sa.JSON()),
        sa.Column("skill_gaps", sa.JSON()),
        sa.Column("recommended_rounds", sa.JSON()),
        sa.Column("matching_keywords", sa.JSON()),
        sa.Column("suggested_action_items", sa.JSON()),
        sa.Column("sample_questions", sa.JSON()), ts("created_at"),
    )
    sa.Table(
        "progress_entries", md,
        sa.Column("id", sa.String(64), primary_key=True), owner("CASCADE"),
        sa.Column("date", sa.DateTime(timezone=True), index=True),
        sa.Column("mode", sa.String(32), nullable=False, index=True),
        sa.Column("activity_type", sa.String(64), nullable=False, index=True),
        sa.Column("score", sa.Integer()),
        sa.Column("duration_sec", sa.Integer()),
        sa.Column("metadata_json", sa.JSON()), ts("created_at"),
    )
    return md


def upgrade() -> None:
    bind = op.get_bind()
    if "users" not in inspect(bind).get_table_names():
        _baseline_metadata().create_all(bind)

    insp = inspect(bind)
    existing_tables = set(insp.get_table_names())

    if "users" in existing_tables:
        user_cols = {c["name"] for c in insp.get_columns("users")}
        if "anvil_id" not in user_cols:
            op.add_column("users", sa.Column("anvil_id", sa.String(length=20), nullable=True))
            op.create_index("ix_users_anvil_id", "users", ["anvil_id"], unique=True)
        if "email_verified" not in user_cols:
            op.add_column(
                "users",
                sa.Column("email_verified", sa.Boolean(), nullable=False, server_default=sa.false()),
            )

    if "user_profiles" not in existing_tables:
        op.create_table(
            "user_profiles",
            sa.Column("user_id", sa.String(length=36), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
            sa.Column("display_name", sa.String(length=255), nullable=True),
            sa.Column("avatar_url", sa.Text(), nullable=True),
            sa.Column("preferences", sa.JSON(), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
        )

    if "oauth_accounts" not in existing_tables:
        op.create_table(
            "oauth_accounts",
            sa.Column("id", sa.String(length=36), primary_key=True),
            sa.Column("user_id", sa.String(length=36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
            sa.Column("provider", sa.String(length=32), nullable=False),
            sa.Column("provider_account_id", sa.String(length=255), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
            sa.UniqueConstraint("provider", "provider_account_id", name="uq_oauth_provider_account"),
        )
        op.create_index("ix_oauth_accounts_user_id", "oauth_accounts", ["user_id"])

    if "refresh_tokens" not in existing_tables:
        op.create_table(
            "refresh_tokens",
            sa.Column("id", sa.String(length=36), primary_key=True),
            sa.Column("user_id", sa.String(length=36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
            sa.Column("token_hash", sa.String(length=128), nullable=False),
            sa.Column("family_id", sa.String(length=64), nullable=False),
            sa.Column("platform", sa.String(length=32), nullable=False),
            sa.Column("device_info", sa.String(length=255), nullable=True),
            sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
        )
        op.create_index("ix_refresh_tokens_token_hash", "refresh_tokens", ["token_hash"], unique=True)
        op.create_index("ix_refresh_tokens_family_id", "refresh_tokens", ["family_id"])
        op.create_index("ix_refresh_tokens_user_id", "refresh_tokens", ["user_id"])

    if "authorization_codes" not in existing_tables:
        op.create_table(
            "authorization_codes",
            sa.Column("id", sa.String(length=36), primary_key=True),
            sa.Column("code_hash", sa.String(length=128), nullable=False),
            sa.Column("user_id", sa.String(length=36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
            sa.Column("client_id", sa.String(length=128), nullable=False),
            sa.Column("redirect_uri", sa.Text(), nullable=False),
            sa.Column("code_challenge", sa.String(length=255), nullable=False),
            sa.Column("code_challenge_method", sa.String(length=16), nullable=False),
            sa.Column("state", sa.String(length=255), nullable=False),
            sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("consumed_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
        )
        op.create_index("ix_authorization_codes_code_hash", "authorization_codes", ["code_hash"], unique=True)
        op.create_index("ix_authorization_codes_user_id", "authorization_codes", ["user_id"])

    if "email_verification_tokens" not in existing_tables:
        op.create_table(
            "email_verification_tokens",
            sa.Column("id", sa.String(length=36), primary_key=True),
            sa.Column("user_id", sa.String(length=36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
            sa.Column("token_hash", sa.String(length=128), nullable=False),
            sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("used_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
        )
        op.create_index("ix_email_verification_tokens_token_hash", "email_verification_tokens", ["token_hash"], unique=True)

    if "password_reset_tokens" not in existing_tables:
        op.create_table(
            "password_reset_tokens",
            sa.Column("id", sa.String(length=36), primary_key=True),
            sa.Column("user_id", sa.String(length=36), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
            sa.Column("token_hash", sa.String(length=128), nullable=False),
            sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("used_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
        )
        op.create_index("ix_password_reset_tokens_token_hash", "password_reset_tokens", ["token_hash"], unique=True)


def downgrade() -> None:
    for table in (
        "password_reset_tokens",
        "email_verification_tokens",
        "authorization_codes",
        "refresh_tokens",
        "oauth_accounts",
        "user_profiles",
    ):
        op.drop_table(table)
