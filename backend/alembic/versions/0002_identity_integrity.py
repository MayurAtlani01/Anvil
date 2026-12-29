"""Backfill ANVIL IDs and enforce identity and ownership rules.

No row is deleted. The migration stops with an explanation if existing data needs a human decision.

Revision ID: 0002_identity_integrity
Revises: 0001_anvil_id_auth
Create Date: 2026-12-29
"""
import secrets
import string

from alembic import op
import sqlalchemy as sa

revision = "0002_identity_integrity"
down_revision = "0001_anvil_id_auth"
branch_labels = None
depends_on = None

# Rows here always belong to one user.
PRIVATE_TABLES = (
    "bookmarks",
    "notes",
    "annotations",
    "flashcards",
    "revision_notes",
    "interview_sessions",
    "resume_analyses",
    "progress_entries",
)
# NULL user_id means "curated ANVIL Library content" here, so it must stay nullable.
LIBRARY_TABLES = ("questions", "formulas")

EXPECTED_INDEXES = (
    ("ix_oauth_accounts_provider", "oauth_accounts", "provider"),
    ("ix_email_verification_tokens_user_id", "email_verification_tokens", "user_id"),
    ("ix_password_reset_tokens_user_id", "password_reset_tokens", "user_id"),
)

# Lets SQLite's batch mode address foreign keys by PostgreSQL's default name.
NAMING = {"fk": "%(table_name)s_%(column_0_name)s_fkey"}


def _new_anvil_id() -> str:
    alphabet = string.ascii_uppercase + string.digits
    return "ANV-" + "".join(secrets.choice(alphabet) for _ in range(8))


def _count(bind, sql: str) -> int:
    return bind.execute(sa.text(sql)).scalar_one()


def _preflight(bind) -> None:
    problems = []
    duplicates = _count(
        bind,
        "SELECT count(*) FROM (SELECT lower(trim(email)) FROM users GROUP BY 1 HAVING count(*) > 1) d",
    )
    if duplicates:
        problems.append(f"users: {duplicates} email(s) collide once lower-cased and trimmed")
    for table in PRIVATE_TABLES:
        ownerless = _count(bind, f"SELECT count(*) FROM {table} WHERE user_id IS NULL")
        if ownerless:
            problems.append(f"{table}: {ownerless} private row(s) have no owner")
    if problems:
        raise RuntimeError("Migration stopped, nothing was changed. Resolve first: " + "; ".join(problems))


def _set_owner_ondelete(table: str, ondelete: str) -> None:
    with op.batch_alter_table(table, naming_convention=NAMING) as batch:
        batch.drop_constraint(f"{table}_user_id_fkey", type_="foreignkey")
        batch.create_foreign_key(f"{table}_user_id_fkey", "users", ["user_id"], ["id"], ondelete=ondelete)


def upgrade() -> None:
    bind = op.get_bind()
    _preflight(bind)

    # --- users: backfill ---------------------------------------------------------------
    bind.execute(sa.text("UPDATE users SET email = lower(trim(email)) WHERE email <> lower(trim(email))"))
    # A NULL is_active account could not sign in before, so it stays disabled.
    bind.execute(sa.text("UPDATE users SET is_active = :off WHERE is_active IS NULL"), {"off": False})
    bind.execute(sa.text("UPDATE users SET created_at = CURRENT_TIMESTAMP WHERE created_at IS NULL"))
    bind.execute(sa.text("UPDATE users SET updated_at = created_at WHERE updated_at IS NULL"))

    taken = set(bind.execute(sa.text("SELECT anvil_id FROM users WHERE anvil_id IS NOT NULL")).scalars())
    for user_id in bind.execute(sa.text("SELECT id FROM users WHERE anvil_id IS NULL")).scalars().all():
        anvil_id = _new_anvil_id()
        while anvil_id in taken:
            anvil_id = _new_anvil_id()
        taken.add(anvil_id)
        bind.execute(sa.text("UPDATE users SET anvil_id = :a WHERE id = :u"), {"a": anvil_id, "u": user_id})

    # Only a verification link that was actually used counts as evidence.
    bind.execute(
        sa.text(
            "UPDATE users SET email_verified = :yes WHERE EXISTS ("
            "SELECT 1 FROM email_verification_tokens t WHERE t.user_id = users.id AND t.used_at IS NOT NULL)"
        ),
        {"yes": True},
    )

    # --- users: constraints ------------------------------------------------------------
    with op.batch_alter_table("users") as batch:
        batch.alter_column("anvil_id", existing_type=sa.String(20), nullable=False)
        batch.alter_column("is_active", existing_type=sa.Boolean(), nullable=False, server_default=sa.true())
        batch.alter_column("created_at", existing_type=sa.DateTime(timezone=True), nullable=False)
        batch.alter_column("updated_at", existing_type=sa.DateTime(timezone=True), nullable=False)
        # Accounts created through a social provider have no password.
        batch.alter_column("hashed_password", existing_type=sa.String(255), nullable=True)
        batch.create_check_constraint("ck_users_email_normalized", "email = lower(trim(email))")

    # --- ownership ---------------------------------------------------------------------
    for table in PRIVATE_TABLES:
        with op.batch_alter_table(table) as batch:
            batch.alter_column("user_id", existing_type=sa.String(36), nullable=False)

    # ON DELETE SET NULL would turn a deleted user's private rows into public library content.
    for table in PRIVATE_TABLES + LIBRARY_TABLES:
        for fk in sa.inspect(bind).get_foreign_keys(table):
            if fk["constrained_columns"] == ["user_id"] and fk["options"].get("ondelete") != "CASCADE":
                _set_owner_ondelete(table, "CASCADE")

    # --- indexes -----------------------------------------------------------------------
    for name, table, column in EXPECTED_INDEXES:
        if name not in {i["name"] for i in sa.inspect(bind).get_indexes(table)}:
            op.create_index(name, table, [column])


def downgrade() -> None:
    """Relax the constraints. Backfilled values and the safer CASCADE rules are kept."""
    for table in PRIVATE_TABLES:
        with op.batch_alter_table(table) as batch:
            batch.alter_column("user_id", existing_type=sa.String(36), nullable=True)
    with op.batch_alter_table("users") as batch:
        batch.drop_constraint("ck_users_email_normalized", type_="check")
        batch.alter_column("is_active", existing_type=sa.Boolean(), nullable=True, server_default=None)
        batch.alter_column("created_at", existing_type=sa.DateTime(timezone=True), nullable=True)
        batch.alter_column("updated_at", existing_type=sa.DateTime(timezone=True), nullable=True)
        batch.alter_column("anvil_id", existing_type=sa.String(20), nullable=True)
