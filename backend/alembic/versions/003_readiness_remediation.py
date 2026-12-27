"""Final database readiness remediation:
- Resolve missing FKs (annotations.note_id, studio_evaluation_audit_logs.actor_user_id,
  studio_background_jobs.workspace_id, studio_background_jobs.user_id)
- Align all 10 legacy user_id columns from String(36) to String(64) with real FKs to studio_users.id
- Enforce nullable=False on studio_users.anvil_id and on private legacy user_owned tables while
  preserving nullable=True on public curated repositories (questions, formulas, revision_notes).

Revision ID: 003_readiness_remediation
Revises: 002_central_architecture
Create Date: 2026-12-17
"""

import uuid
from alembic import op
import sqlalchemy as sa

revision = "003_readiness_remediation"
down_revision = "002_central_architecture"
branch_labels = None
depends_on = None

PRIVATE_LEGACY_USER_TABLES = (
    "bookmarks",
    "notes",
    "annotations",
    "flashcards",
    "interview_sessions",
    "resume_analyses",
    "progress_entries",
)

CURATED_CAPABLE_LEGACY_TABLES = (
    "questions",
    "formulas",
    "revision_notes",
)


def _find_fk_name(inspector: sa.Inspector, table_name: str, col_name: str) -> str | None:
    for fk in inspector.get_foreign_keys(table_name):
        if tuple(fk.get("constrained_columns") or ()) == (col_name,):
            return fk.get("name")
    return None


def _ensure_fk_and_index(
    inspector: sa.Inspector,
    table_name: str,
    col_name: str,
    ref_table: str,
    fk_name: str,
    ondelete: str,
    index_name: str | None = None,
) -> None:
    existing_fk = _find_fk_name(inspector, table_name, col_name)
    if not existing_fk:
        with op.batch_alter_table(table_name) as batch_op:
            batch_op.create_foreign_key(fk_name, ref_table, [col_name], ["id"], ondelete=ondelete)

    if index_name:
        idx_names = {ix["name"] for ix in inspector.get_indexes(table_name)}
        idx_cols = {tuple(ix.get("column_names") or ()) for ix in inspector.get_indexes(table_name)}
        if index_name not in idx_names and (col_name,) not in idx_cols:
            op.create_index(index_name, table_name, [col_name])


def _validate_legacy_integrity(bind: sa.engine.Connection, existing_tables: set[str]) -> None:
    if "studio_users" not in existing_tables:
        return

    # 1. Private legacy user-owned tables: disallow NULL or unlinked user_id (never silently orphan rows)
    for tbl in PRIVATE_LEGACY_USER_TABLES:
        if tbl not in existing_tables:
            continue
        orphan_count = bind.execute(
            sa.text(
                f"SELECT COUNT(*) FROM {tbl} t "
                "WHERE t.user_id IS NULL OR NOT EXISTS (SELECT 1 FROM studio_users u WHERE u.id = t.user_id)"
            )
        ).scalar_one()
        if orphan_count:
            raise RuntimeError(
                f"Migration 003 aborted: table '{tbl}' contains {orphan_count} row(s) with NULL or unlinked "
                "user_id not present in 'studio_users'. Backfill user ownership or run a clean development reset first."
            )

    # 2. Curated-capable tables: preserve NULL (public library), reject non-NULL dangling user_ids
    for tbl in CURATED_CAPABLE_LEGACY_TABLES:
        if tbl not in existing_tables:
            continue
        orphan_count = bind.execute(
            sa.text(
                f"SELECT COUNT(*) FROM {tbl} t "
                "WHERE t.user_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM studio_users u WHERE u.id = t.user_id)"
            )
        ).scalar_one()
        if orphan_count:
            raise RuntimeError(
                f"Migration 003 aborted: table '{tbl}' contains {orphan_count} non-curated row(s) whose "
                "user_id does not exist in 'studio_users'."
            )

    # 3. Remaining FK columns resolved in 003
    if "annotations" in existing_tables and "notes" in existing_tables:
        bad_ann = bind.execute(
            sa.text(
                "SELECT COUNT(*) FROM annotations a "
                "WHERE a.note_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM notes n WHERE n.id = a.note_id)"
            )
        ).scalar_one()
        if bad_ann:
            raise RuntimeError(f"Migration 003 aborted: 'annotations.note_id' has {bad_ann} dangling note reference(s).")

    if "studio_evaluation_audit_logs" in existing_tables:
        bad_aud = bind.execute(
            sa.text(
                "SELECT COUNT(*) FROM studio_evaluation_audit_logs e "
                "WHERE e.actor_user_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM studio_users u WHERE u.id = e.actor_user_id)"
            )
        ).scalar_one()
        if bad_aud:
            raise RuntimeError(
                f"Migration 003 aborted: 'studio_evaluation_audit_logs.actor_user_id' has {bad_aud} dangling user reference(s)."
            )

    if "studio_background_jobs" in existing_tables and "studio_workspaces" in existing_tables:
        bad_job_ws = bind.execute(
            sa.text(
                "SELECT COUNT(*) FROM studio_background_jobs j "
                "WHERE NOT EXISTS (SELECT 1 FROM studio_workspaces w WHERE w.id = j.workspace_id)"
            )
        ).scalar_one()
        if bad_job_ws:
            raise RuntimeError(
                f"Migration 003 aborted: 'studio_background_jobs.workspace_id' has {bad_job_ws} dangling workspace reference(s)."
            )
        bad_job_user = bind.execute(
            sa.text(
                "SELECT COUNT(*) FROM studio_background_jobs j "
                "WHERE j.user_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM studio_users u WHERE u.id = j.user_id)"
            )
        ).scalar_one()
        if bad_job_user:
            raise RuntimeError(
                f"Migration 003 aborted: 'studio_background_jobs.user_id' has {bad_job_user} dangling user reference(s)."
            )


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    existing_tables = set(inspector.get_table_names())

    _validate_legacy_integrity(bind, existing_tables)

    # 1. Guarantee non-null unique anvil_id on studio_users
    if "studio_users" in existing_tables:
        null_users = bind.execute(sa.text("SELECT id FROM studio_users WHERE anvil_id IS NULL")).fetchall()
        for (uid,) in null_users:
            bind.execute(
                sa.text("UPDATE studio_users SET anvil_id = :anv WHERE id = :uid"),
                {"anv": f"ANV-{uuid.uuid4().hex[:12].upper()}", "uid": uid},
            )
        cols = {c["name"]: c for c in inspector.get_columns("studio_users")}
        if "anvil_id" in cols and cols["anvil_id"].get("nullable", True):
            with op.batch_alter_table("studio_users") as batch_op:
                batch_op.alter_column(
                    "anvil_id",
                    existing_type=sa.String(32),
                    nullable=False,
                )

    # 2. Resolve missing FKs on annotations, audit logs, and background jobs
    if "annotations" in existing_tables:
        _ensure_fk_and_index(
            inspector,
            table_name="annotations",
            col_name="note_id",
            ref_table="notes",
            fk_name="fk_annotations_note_id",
            ondelete="SET NULL",
            index_name="ix_annotations_note_id",
        )

    if "studio_evaluation_audit_logs" in existing_tables:
        _ensure_fk_and_index(
            inspector,
            table_name="studio_evaluation_audit_logs",
            col_name="actor_user_id",
            ref_table="studio_users",
            fk_name="fk_eval_audit_actor_user_id",
            ondelete="SET NULL",
            index_name="ix_studio_evaluation_audit_logs_actor_user_id",
        )

    if "studio_background_jobs" in existing_tables:
        _ensure_fk_and_index(
            inspector,
            table_name="studio_background_jobs",
            col_name="workspace_id",
            ref_table="studio_workspaces",
            fk_name="fk_bg_jobs_workspace_id",
            ondelete="CASCADE",
        )
        _ensure_fk_and_index(
            inspector,
            table_name="studio_background_jobs",
            col_name="user_id",
            ref_table="studio_users",
            fk_name="fk_bg_jobs_user_id",
            ondelete="SET NULL",
        )

    # 3. Align all 10 legacy user_id columns from String(36) -> String(64) + FK to studio_users.id
    for tbl, target_nullable in (
        *((t, False) for t in PRIVATE_LEGACY_USER_TABLES),
        *((t, True) for t in CURATED_CAPABLE_LEGACY_TABLES),
    ):
        if tbl not in existing_tables:
            continue
        cols = {c["name"]: c for c in inspector.get_columns(tbl)}
        col_info = cols.get("user_id")
        if not col_info:
            continue
        existing_len = getattr(col_info["type"], "length", None)
        existing_nullable = bool(col_info.get("nullable", True))
        existing_fk = _find_fk_name(inspector, tbl, "user_id")

        need_alter = (existing_len != 64) or (existing_nullable != target_nullable)
        need_fk = not existing_fk
        if need_alter or need_fk:
            with op.batch_alter_table(tbl) as batch_op:
                if need_alter:
                    batch_op.alter_column(
                        "user_id",
                        existing_type=col_info["type"],
                        type_=sa.String(64),
                        existing_nullable=existing_nullable,
                        nullable=target_nullable,
                    )
                if need_fk:
                    batch_op.create_foreign_key(
                        f"fk_{tbl}_user_id",
                        "studio_users",
                        ["user_id"],
                        ["id"],
                        ondelete="CASCADE",
                    )


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    existing_tables = set(inspector.get_table_names())

    # 1. Revert all 10 legacy user_id columns back to unlinked nullable String(36)
    for tbl in reversed(PRIVATE_LEGACY_USER_TABLES + CURATED_CAPABLE_LEGACY_TABLES):
        if tbl not in existing_tables:
            continue
        cols = {c["name"]: c for c in inspector.get_columns(tbl)}
        col_info = cols.get("user_id")
        if not col_info:
            continue
        fk_name = _find_fk_name(inspector, tbl, "user_id")
        existing_len = getattr(col_info["type"], "length", None)
        existing_nullable = bool(col_info.get("nullable", True))
        if fk_name or existing_len != 36 or not existing_nullable:
            with op.batch_alter_table(tbl) as batch_op:
                if fk_name:
                    batch_op.drop_constraint(fk_name, type_="foreignkey")
                if existing_len != 36 or not existing_nullable:
                    batch_op.alter_column(
                        "user_id",
                        existing_type=col_info["type"],
                        type_=sa.String(36),
                        existing_nullable=existing_nullable,
                        nullable=True,
                    )

    # 2. Drop added FKs & indexes on background jobs, audit logs, and annotations
    if "studio_background_jobs" in existing_tables:
        fk_ws = _find_fk_name(inspector, "studio_background_jobs", "workspace_id")
        fk_user = _find_fk_name(inspector, "studio_background_jobs", "user_id")
        if fk_ws or fk_user:
            with op.batch_alter_table("studio_background_jobs") as batch_op:
                if fk_user:
                    batch_op.drop_constraint(fk_user, type_="foreignkey")
                if fk_ws:
                    batch_op.drop_constraint(fk_ws, type_="foreignkey")

    if "studio_evaluation_audit_logs" in existing_tables:
        fk_actor = _find_fk_name(inspector, "studio_evaluation_audit_logs", "actor_user_id")
        if fk_actor:
            with op.batch_alter_table("studio_evaluation_audit_logs") as batch_op:
                batch_op.drop_constraint(fk_actor, type_="foreignkey")
        idxs = {ix["name"] for ix in inspector.get_indexes("studio_evaluation_audit_logs")}
        if "ix_studio_evaluation_audit_logs_actor_user_id" in idxs:
            op.drop_index("ix_studio_evaluation_audit_logs_actor_user_id", table_name="studio_evaluation_audit_logs")

    if "annotations" in existing_tables:
        fk_note = _find_fk_name(inspector, "annotations", "note_id")
        if fk_note:
            with op.batch_alter_table("annotations") as batch_op:
                batch_op.drop_constraint(fk_note, type_="foreignkey")
        idxs = {ix["name"] for ix in inspector.get_indexes("annotations")}
        if "ix_annotations_note_id" in idxs:
            op.drop_index("ix_annotations_note_id", table_name="annotations")

    # 3. Revert studio_users.anvil_id nullable=True (matching 002)
    if "studio_users" in existing_tables:
        cols = {c["name"]: c for c in inspector.get_columns("studio_users")}
        if "anvil_id" in cols and not cols["anvil_id"].get("nullable", True):
            with op.batch_alter_table("studio_users") as batch_op:
                batch_op.alter_column(
                    "anvil_id",
                    existing_type=sa.String(32),
                    nullable=True,
                )
