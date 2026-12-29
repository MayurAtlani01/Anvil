"""Preserve historical evaluation audit log records across re-evaluation or deletion.

Changes studio_evaluation_audit_logs.evaluation_id to nullable with ON DELETE SET NULL
instead of ON DELETE CASCADE so reviewer adjustments and student disputes survive re-evaluation.

Revision ID: 004_preserve_eval_audit_logs
Revises: 003_readiness_remediation
Create Date: 2026-12-27
"""

from alembic import op
import sqlalchemy as sa

revision = "004_preserve_eval_audit_logs"
down_revision = "003_readiness_remediation"
branch_labels = None
depends_on = None


def _find_fk_name(inspector: sa.Inspector, table_name: str, col_name: str) -> str | None:
    for fk in inspector.get_foreign_keys(table_name):
        if tuple(fk.get("constrained_columns") or ()) == (col_name,):
            return fk.get("name")
    return None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    existing_tables = set(inspector.get_table_names())

    if "studio_evaluation_audit_logs" not in existing_tables:
        return

    cols = {c["name"]: c for c in inspector.get_columns("studio_evaluation_audit_logs")}
    eval_col = cols.get("evaluation_id")
    if not eval_col:
        return

    fk_name = _find_fk_name(inspector, "studio_evaluation_audit_logs", "evaluation_id")
    fks = [
        fk
        for fk in inspector.get_foreign_keys("studio_evaluation_audit_logs")
        if tuple(fk.get("constrained_columns") or ()) == ("evaluation_id",)
    ]
    current_ondelete = ((fks[0].get("options") or {}).get("ondelete") or "").upper() if fks else ""
    currently_nullable = bool(eval_col.get("nullable", False))

    if currently_nullable and current_ondelete == "SET NULL" and fk_name:
        return

    naming_conv = {"fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s"}
    drop_target = fk_name or (
        "fk_studio_evaluation_audit_logs_evaluation_id_studio_evaluation_results" if fks else None
    )
    with op.batch_alter_table("studio_evaluation_audit_logs", naming_convention=naming_conv) as batch_op:
        if drop_target:
            batch_op.drop_constraint(drop_target, type_="foreignkey")
        batch_op.alter_column(
            "evaluation_id",
            existing_type=eval_col["type"],
            type_=sa.String(64),
            existing_nullable=currently_nullable,
            nullable=True,
        )
        batch_op.create_foreign_key(
            "fk_eval_audit_evaluation_id",
            "studio_evaluation_results",
            ["evaluation_id"],
            ["id"],
            ondelete="SET NULL",
        )


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    existing_tables = set(inspector.get_table_names())

    if "studio_evaluation_audit_logs" not in existing_tables:
        return

    # Refuse destructive downgrade if historical audit logs have NULL evaluation_id preserved
    null_count = bind.execute(
        sa.text("SELECT COUNT(*) FROM studio_evaluation_audit_logs WHERE evaluation_id IS NULL")
    ).scalar_one()
    if null_count:
        raise RuntimeError(
            f"Cannot downgrade migration 004: studio_evaluation_audit_logs contains {null_count} "
            "historical audit row(s) with NULL evaluation_id. Deleting or reassigning them automatically "
            "would destroy evaluation audit history."
        )

    cols = {c["name"]: c for c in inspector.get_columns("studio_evaluation_audit_logs")}
    eval_col = cols.get("evaluation_id")
    if not eval_col:
        return

    fk_name = _find_fk_name(inspector, "studio_evaluation_audit_logs", "evaluation_id")
    with op.batch_alter_table("studio_evaluation_audit_logs") as batch_op:
        if fk_name:
            batch_op.drop_constraint(fk_name, type_="foreignkey")
        batch_op.alter_column(
            "evaluation_id",
            existing_type=eval_col["type"],
            type_=sa.String(64),
            existing_nullable=bool(eval_col.get("nullable", True)),
            nullable=False,
        )
        batch_op.create_foreign_key(
            "fk_eval_audit_evaluation_id",
            "studio_evaluation_results",
            ["evaluation_id"],
            ["id"],
            ondelete="CASCADE",
        )
