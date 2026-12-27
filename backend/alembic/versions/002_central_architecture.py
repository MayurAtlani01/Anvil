"""Central database architecture: shared ANVIL identity (anvil_id), preferences, audit logs,
Reading domain normalization, and Exam syllabus/pomodoro/ownership constraints.

Revision ID: 002_central_architecture
Revises: 001_exam_studio_hardening
Create Date: 2026-12-17
"""

from alembic import op
import sqlalchemy as sa

revision = "002_central_architecture"
down_revision = "001_exam_studio_hardening"
branch_labels = None
depends_on = None


def _ensure_fk_col_and_index(
    inspector: sa.Inspector,
    table_name: str,
    col_name: str,
    col_type: sa.types.TypeEngine,
    ref_table: str,
    fk_name: str,
    index_name: str,
    ondelete: str = "SET NULL",
) -> None:
    cols = {c["name"] for c in inspector.get_columns(table_name)}
    idx_names = {ix["name"] for ix in inspector.get_indexes(table_name)}
    idx_cols = {tuple(ix.get("column_names") or ()) for ix in inspector.get_indexes(table_name)}
    fk_cols = {tuple(fk.get("constrained_columns") or ()) for fk in inspector.get_foreign_keys(table_name)}

    need_col = col_name not in cols
    need_fk = (col_name,) not in fk_cols
    need_idx = index_name not in idx_names and (col_name,) not in idx_cols

    if need_col or need_fk:
        with op.batch_alter_table(table_name) as batch_op:
            if need_col:
                batch_op.add_column(sa.Column(col_name, col_type, nullable=True))
            if need_fk:
                batch_op.create_foreign_key(fk_name, ref_table, [col_name], ["id"], ondelete=ondelete)

    if need_idx:
        op.create_index(index_name, table_name, [col_name])


def _drop_cols_safely(inspector: sa.Inspector, table_name: str, col_names: tuple[str, ...], idx_names: tuple[str, ...] = ()) -> None:
    existing_tables = set(inspector.get_table_names())
    if table_name not in existing_tables:
        return
    existing_idxs = {ix["name"] for ix in inspector.get_indexes(table_name)}
    for idx in idx_names:
        if idx in existing_idxs:
            op.drop_index(idx, table_name=table_name)
    cols = {c["name"] for c in inspector.get_columns(table_name)}
    to_drop = [c for c in col_names if c in cols]
    if to_drop:
        with op.batch_alter_table(table_name) as batch_op:
            for c in to_drop:
                batch_op.drop_column(c)


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    existing_tables = set(inspector.get_table_names())

    # 1. Core shared identity & user preferences
    if "studio_users" in existing_tables:
        cols = {c["name"] for c in inspector.get_columns("studio_users")}
        idx_names = {ix["name"] for ix in inspector.get_indexes("studio_users")}
        idx_cols = {tuple(ix.get("column_names") or ()) for ix in inspector.get_indexes("studio_users")}
        if "anvil_id" not in cols or "account_status" not in cols:
            with op.batch_alter_table("studio_users") as batch_op:
                if "anvil_id" not in cols:
                    batch_op.add_column(sa.Column("anvil_id", sa.String(32), nullable=True))
                if "account_status" not in cols:
                    batch_op.add_column(
                        sa.Column("account_status", sa.String(32), nullable=False, server_default="active")
                    )
        if "ix_studio_users_anvil_id" not in idx_names and ("anvil_id",) not in idx_cols:
            op.create_index("ix_studio_users_anvil_id", "studio_users", ["anvil_id"], unique=True)

    if "user_preferences" not in existing_tables:
        op.create_table(
            "user_preferences",
            sa.Column("id", sa.String(64), primary_key=True),
            sa.Column("user_id", sa.String(64), sa.ForeignKey("studio_users.id", ondelete="CASCADE"), nullable=False, unique=True),
            sa.Column("default_mode", sa.String(32), nullable=False, server_default="exam"),
            sa.Column("theme", sa.String(16), nullable=False, server_default="dark"),
            sa.Column("accent_color", sa.String(32), nullable=False, server_default="#34D399"),
            sa.Column("default_pomodoro_focus_min", sa.Integer(), nullable=False, server_default="25"),
            sa.Column("default_pomodoro_break_min", sa.Integer(), nullable=False, server_default="5"),
            sa.Column("preferences_json", sa.JSON(), nullable=True),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
        )
        op.create_index("ix_user_preferences_user_id", "user_preferences", ["user_id"], unique=True)

    if "application_audit_logs" not in existing_tables:
        op.create_table(
            "application_audit_logs",
            sa.Column("id", sa.String(64), primary_key=True),
            sa.Column("actor_user_id", sa.String(64), sa.ForeignKey("studio_users.id", ondelete="SET NULL"), nullable=True),
            sa.Column("workspace_id", sa.String(80), nullable=True),
            sa.Column("event_type", sa.String(64), nullable=False),
            sa.Column("target_type", sa.String(64), nullable=True),
            sa.Column("target_id", sa.String(80), nullable=True),
            sa.Column("ip_hash", sa.String(64), nullable=True),
            sa.Column("details_json", sa.JSON(), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
        )
        op.create_index("ix_app_audit_actor_created", "application_audit_logs", ["actor_user_id", "created_at"])
        op.create_index("ix_app_audit_event_created", "application_audit_logs", ["event_type", "created_at"])

    # 2. Reading Mode domain tables
    if "reading_sources" not in existing_tables:
        op.create_table(
            "reading_sources",
            sa.Column("id", sa.String(64), primary_key=True),
            sa.Column("user_id", sa.String(64), sa.ForeignKey("studio_users.id", ondelete="CASCADE"), nullable=False),
            sa.Column("canonical_url", sa.String(1000), nullable=False),
            sa.Column("domain", sa.String(255), nullable=True),
            sa.Column("title", sa.String(500), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("last_visited_at", sa.DateTime(timezone=True), nullable=True),
            sa.UniqueConstraint("user_id", "canonical_url", name="uq_reading_source_user_url"),
        )
        op.create_index("ix_reading_sources_user_id", "reading_sources", ["user_id"])

    if "flashcard_decks" not in existing_tables:
        op.create_table(
            "flashcard_decks",
            sa.Column("id", sa.String(64), primary_key=True),
            sa.Column("user_id", sa.String(64), sa.ForeignKey("studio_users.id", ondelete="CASCADE"), nullable=False),
            sa.Column("title", sa.String(200), nullable=False),
            sa.Column("description", sa.Text(), nullable=True),
            sa.Column("source_mode", sa.String(32), nullable=False, server_default="reading"),
            sa.Column("is_default", sa.Boolean(), nullable=False, server_default=sa.false()),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
            sa.UniqueConstraint("user_id", "title", name="uq_flashcard_deck_user_title"),
        )
        op.create_index("ix_flashcard_decks_user_id", "flashcard_decks", ["user_id"])

    if "flashcard_reviews" not in existing_tables:
        op.create_table(
            "flashcard_reviews",
            sa.Column("id", sa.String(64), primary_key=True),
            sa.Column("flashcard_id", sa.String(64), sa.ForeignKey("flashcards.id", ondelete="CASCADE"), nullable=False),
            sa.Column("user_id", sa.String(64), sa.ForeignKey("studio_users.id", ondelete="CASCADE"), nullable=False),
            sa.Column("rating", sa.Integer(), nullable=False),
            sa.Column("previous_interval", sa.Integer(), nullable=True),
            sa.Column("new_interval", sa.Integer(), nullable=False),
            sa.Column("previous_ease", sa.Float(), nullable=True),
            sa.Column("new_ease", sa.Float(), nullable=False),
            sa.Column("next_review_date", sa.DateTime(timezone=True), nullable=False),
            sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
        )
        op.create_index("ix_fc_review_user_reviewed", "flashcard_reviews", ["user_id", "reviewed_at"])

    if "notes" in existing_tables:
        _ensure_fk_col_and_index(
            inspector,
            table_name="notes",
            col_name="source_id",
            col_type=sa.String(64),
            ref_table="reading_sources",
            fk_name="fk_notes_source_id",
            index_name="ix_notes_source_id",
        )

    if "flashcards" in existing_tables:
        _ensure_fk_col_and_index(
            inspector,
            table_name="flashcards",
            col_name="deck_ref_id",
            col_type=sa.String(64),
            ref_table="flashcard_decks",
            fk_name="fk_flashcards_deck_ref_id",
            index_name="ix_flashcards_deck_ref_id",
        )

    # 3. Exam syllabus, pomodoro & file/attempt metadata
    if "syllabus_chapters" not in existing_tables:
        op.create_table(
            "syllabus_chapters",
            sa.Column("id", sa.String(64), primary_key=True),
            sa.Column("subject_id", sa.String(64), sa.ForeignKey("studio_subjects.id", ondelete="CASCADE"), nullable=False),
            sa.Column("workspace_id", sa.String(80), sa.ForeignKey("studio_workspaces.id", ondelete="CASCADE"), nullable=False),
            sa.Column("title", sa.String(255), nullable=False),
            sa.Column("description", sa.Text(), nullable=True),
            sa.Column("order_index", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
        )
        op.create_index("ix_syl_chap_subj_order", "syllabus_chapters", ["subject_id", "order_index"])

    if "syllabus_topics" not in existing_tables:
        op.create_table(
            "syllabus_topics",
            sa.Column("id", sa.String(64), primary_key=True),
            sa.Column("chapter_id", sa.String(64), sa.ForeignKey("syllabus_chapters.id", ondelete="CASCADE"), nullable=False),
            sa.Column("workspace_id", sa.String(80), sa.ForeignKey("studio_workspaces.id", ondelete="CASCADE"), nullable=False),
            sa.Column("title", sa.String(255), nullable=False),
            sa.Column("completed", sa.Boolean(), nullable=False, server_default=sa.false()),
            sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("order_index", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("notes", sa.Text(), nullable=True),
        )
        op.create_index("ix_syl_top_chap_order", "syllabus_topics", ["chapter_id", "order_index"])

    if "pomodoro_sessions" not in existing_tables:
        op.create_table(
            "pomodoro_sessions",
            sa.Column("id", sa.String(64), primary_key=True),
            sa.Column("workspace_id", sa.String(80), sa.ForeignKey("studio_workspaces.id", ondelete="CASCADE"), nullable=False),
            sa.Column("user_id", sa.String(64), sa.ForeignKey("studio_users.id", ondelete="CASCADE"), nullable=False),
            sa.Column("subject_id", sa.String(64), sa.ForeignKey("studio_subjects.id", ondelete="SET NULL"), nullable=True),
            sa.Column("chapter_id", sa.String(64), sa.ForeignKey("syllabus_chapters.id", ondelete="SET NULL"), nullable=True),
            sa.Column("focus_title", sa.String(255), nullable=True),
            sa.Column("preset", sa.String(32), nullable=False, server_default="25_5"),
            sa.Column("planned_minutes", sa.Integer(), nullable=False, server_default="25"),
            sa.Column("actual_seconds", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("started_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("ended_at", sa.DateTime(timezone=True), nullable=True),
        )
        op.create_index("ix_pomodoro_ws_ended", "pomodoro_sessions", ["workspace_id", "ended_at"])

    if "studio_resources" in existing_tables:
        _ensure_fk_col_and_index(
            inspector,
            table_name="studio_resources",
            col_name="uploaded_by_user_id",
            col_type=sa.String(64),
            ref_table="studio_users",
            fk_name="fk_studio_resources_uploaded_by_user_id",
            index_name="ix_studio_resources_uploaded_by_user_id",
        )
        cols = {c["name"] for c in inspector.get_columns("studio_resources")}
        if "upload_status" not in cols or "scan_status" not in cols:
            with op.batch_alter_table("studio_resources") as batch_op:
                if "upload_status" not in cols:
                    batch_op.add_column(sa.Column("upload_status", sa.String(32), nullable=False, server_default="uploaded"))
                if "scan_status" not in cols:
                    batch_op.add_column(sa.Column("scan_status", sa.String(32), nullable=False, server_default="not_scanned"))

    if "studio_generated_exams" in existing_tables:
        _ensure_fk_col_and_index(
            inspector,
            table_name="studio_generated_exams",
            col_name="created_by_user_id",
            col_type=sa.String(64),
            ref_table="studio_users",
            fk_name="fk_studio_generated_exams_created_by_user_id",
            index_name="ix_studio_generated_exams_created_by_user_id",
        )

    if "studio_exam_questions" in existing_tables:
        _ensure_fk_col_and_index(
            inspector,
            table_name="studio_exam_questions",
            col_name="source_question_id",
            col_type=sa.String(64),
            ref_table="questions",
            fk_name="fk_studio_exam_questions_source_question_id",
            index_name="ix_studio_exam_questions_source_question_id",
        )

    if "studio_exam_attempts" in existing_tables:
        _ensure_fk_col_and_index(
            inspector,
            table_name="studio_exam_attempts",
            col_name="user_id",
            col_type=sa.String(64),
            ref_table="studio_users",
            fk_name="fk_studio_exam_attempts_user_id",
            index_name="ix_studio_exam_attempts_user_id",
        )


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    existing_tables = set(inspector.get_table_names())

    _drop_cols_safely(
        inspector,
        "studio_exam_attempts",
        ("user_id",),
        ("ix_studio_exam_attempts_user_id",),
    )
    _drop_cols_safely(
        inspector,
        "studio_exam_questions",
        ("source_question_id",),
        ("ix_studio_exam_questions_source_question_id",),
    )
    _drop_cols_safely(
        inspector,
        "studio_generated_exams",
        ("created_by_user_id",),
        ("ix_studio_generated_exams_created_by_user_id",),
    )
    _drop_cols_safely(
        inspector,
        "studio_resources",
        ("uploaded_by_user_id", "upload_status", "scan_status"),
        ("ix_studio_resources_uploaded_by_user_id",),
    )
    _drop_cols_safely(
        inspector,
        "flashcards",
        ("deck_ref_id",),
        ("ix_flashcards_deck_ref_id",),
    )
    _drop_cols_safely(
        inspector,
        "notes",
        ("source_id",),
        ("ix_notes_source_id",),
    )

    for tbl in (
        "pomodoro_sessions",
        "syllabus_topics",
        "syllabus_chapters",
        "flashcard_reviews",
        "flashcard_decks",
        "reading_sources",
        "application_audit_logs",
        "user_preferences",
    ):
        if tbl in existing_tables:
            op.drop_table(tbl)

    _drop_cols_safely(
        inspector,
        "studio_users",
        ("anvil_id", "account_status"),
        ("ix_studio_users_anvil_id",),
    )
