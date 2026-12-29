"""Migration tests. The PostgreSQL ones start from the structure of the live Neon database."""
from pathlib import Path
import re

from alembic.autogenerate import compare_metadata
from alembic import command
from alembic.runtime.migration import MigrationContext
import pytest
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.exc import IntegrityError, ProgrammingError

from app.db.database import Base, normalize_database_url
from app.db.schema_state import get_schema_state
from tests.conftest import IS_POSTGRES, TEST_DATABASE_URL, migrate

LEGACY_SQL = Path(__file__).parent / "fixtures" / "legacy_neon_schema.sql"
postgres_only = pytest.mark.skipif(not IS_POSTGRES, reason="set TEST_DATABASE_URL to a local PostgreSQL")


def _drift(conn) -> list:
    owned = set(Base.metadata.tables)

    def include(obj, name, type_, reflected, compare_to):
        return type_ != "table" or name in owned

    ctx = MigrationContext.configure(conn, opts={"include_object": include, "compare_type": True})
    return compare_metadata(ctx, Base.metadata)


@pytest.fixture
def legacy():
    """A separate database holding the pre-Alembic production structure plus sample rows."""
    from sqlalchemy.engine import make_url

    admin = create_engine(normalize_database_url(TEST_DATABASE_URL), isolation_level="AUTOCOMMIT")
    with admin.connect() as c:
        c.execute(text("DROP DATABASE IF EXISTS anvil_legacy_test WITH (FORCE)"))
        c.execute(text("CREATE DATABASE anvil_legacy_test"))
    url = make_url(TEST_DATABASE_URL).set(database="anvil_legacy_test").render_as_string(hide_password=False)
    eng = create_engine(normalize_database_url(url))
    with eng.begin() as c:
        for statement in LEGACY_SQL.read_text(encoding="utf-8").split(";\n"):
            if statement.strip():
                c.exec_driver_sql(statement)
        c.execute(text(
            "INSERT INTO users (id, email, hashed_password, full_name, is_active, created_at, updated_at) "
            "VALUES ('u1', 'existing@anvil.test', '$2b$12$legacyhash', 'Existing', true, now(), now())"
        ))
        for n in range(6):
            c.execute(text(
                "INSERT INTO annotations (id, user_id, url, text) VALUES (:i, 'u1', 'https://example.com', 'kept')"
            ), {"i": f"ann{n}"})
        c.execute(text("INSERT INTO flashcards (id, user_id, front, back) VALUES ('fc1', 'u1', 'Q', 'A')"))
    yield url, eng
    eng.dispose()
    with admin.connect() as c:
        c.execute(text("DROP DATABASE IF EXISTS anvil_legacy_test WITH (FORCE)"))
    admin.dispose()


def test_empty_database_migrates_to_the_orm_schema():
    eng = create_engine(normalize_database_url(TEST_DATABASE_URL))
    with eng.connect() as conn:
        assert get_schema_state(conn).up_to_date
        assert set(Base.metadata.tables) <= set(inspect(conn).get_table_names())
        if IS_POSTGRES:
            assert _drift(conn) == []
    eng.dispose()


@postgres_only
def test_legacy_schema_reproduces_the_registration_failure(legacy):
    _, eng = legacy
    with eng.connect() as conn, pytest.raises(ProgrammingError) as exc:
        conn.execute(text("SELECT users.anvil_id FROM users"))
    assert exc.value.orig.sqlstate == "42703"  # UndefinedColumn


@postgres_only
def test_legacy_upgrade_preserves_data_and_backfills_identity(legacy):
    url, eng = legacy
    with eng.connect() as c:
        before = {t: c.execute(text(f'SELECT count(*) FROM "{t}"')).scalar() for t in inspect(c).get_table_names()}

    migrate(url)

    with eng.connect() as c:
        user = c.execute(text("SELECT * FROM users")).mappings().one()
        assert user["id"] == "u1" and user["hashed_password"] == "$2b$12$legacyhash"
        assert re.fullmatch(r"ANV-[A-Z0-9]{8}", user["anvil_id"])
        assert user["email_verified"] is False  # no used verification link, so not verified

        after = {t: c.execute(text(f'SELECT count(*) FROM "{t}"')).scalar() for t in before}
        assert after == before  # includes the studio_* tables this backend does not own
        assert c.execute(text("SELECT count(*) FROM annotations WHERE user_id = 'u1'")).scalar() == 6

        assert _drift(c) == []
        # Deleting an account must delete what it owns. Only "who did this" references are blanked,
        # on rows that belong to a workspace, and a workspace goes with its owner.
        for table, columns in Base.metadata.tables.items():
            for fk in inspect(c).get_foreign_keys(table):
                assert fk["options"].get("ondelete") in ("CASCADE", "SET NULL"), (table, fk["name"])
                if fk["referred_table"] == "users" and fk["options"]["ondelete"] == "SET NULL":
                    assert "workspace_id" in columns.c or "attempt_id" in columns.c, (table, fk["name"])


@postgres_only
def test_studio_accounts_stop_the_migration_until_someone_decides(legacy):
    url, eng = legacy
    with eng.begin() as c:
        c.execute(text(
            "INSERT INTO studio_users (id, email, full_name, password_hash, role, is_active) "
            "VALUES ('s1', 'studio@anvil.test', 'S', 'h', 'student', true)"
        ))
    with pytest.raises(RuntimeError, match="studio_users: 1 separate"):
        migrate(url)
    with eng.connect() as c:
        assert c.execute(text("SELECT count(*) FROM studio_users")).scalar() == 1
        assert "role" not in {col["name"] for col in inspect(c).get_columns("users")}


@postgres_only
def test_studio_rows_without_a_workspace_stop_the_migration(legacy):
    url, eng = legacy
    with eng.begin() as c:
        c.execute(text("INSERT INTO studio_subjects (id, workspace_id, name) VALUES ('x', 'ws_gone', 'N')"))
    with pytest.raises(RuntimeError, match="studio_subjects: 1 row"):
        migrate(url)


@postgres_only
def test_a_dead_note_link_does_not_cost_the_highlight(legacy):
    url, eng = legacy
    with eng.begin() as c:
        c.execute(text("UPDATE annotations SET note_id = 'deleted-long-ago' WHERE id = 'ann0'"))
    migrate(url)
    with eng.connect() as c:
        assert c.execute(text("SELECT count(*), count(note_id) FROM annotations")).one() == (6, 0)


@postgres_only
def test_verified_status_requires_a_used_token(legacy):
    url, eng = legacy
    with eng.begin() as c:
        c.execute(text(
            "INSERT INTO email_verification_tokens (id, user_id, token_hash, expires_at, used_at) "
            "VALUES ('t1', 'u1', 'h', now(), now())"
        ))
    migrate(url)
    with eng.connect() as c:
        assert c.execute(text("SELECT email_verified FROM users")).scalar() is True


@postgres_only
def test_deleting_a_user_never_publishes_private_rows(legacy):
    url, eng = legacy
    with eng.begin() as c:
        c.execute(text(
            "INSERT INTO questions (id, user_id, title, prompt, mode, category) VALUES "
            "('mine', 'u1', 't', 'private', 'exam', 'math'), ('library', NULL, 't', 'curated', 'exam', 'math')"
        ))
    migrate(url)
    with eng.begin() as c:
        c.execute(text("DELETE FROM users WHERE id = 'u1'"))
        assert c.execute(text("SELECT id FROM questions")).scalars().all() == ["library"]


@postgres_only
def test_ownerless_private_rows_stop_the_migration_untouched(legacy):
    url, eng = legacy
    with eng.begin() as c:
        c.execute(text("INSERT INTO notes (id, url, content) VALUES ('orphan', 'u', 'c')"))
    with pytest.raises(RuntimeError, match="notes: 1 private row"):
        migrate(url)
    with eng.connect() as c:
        assert "anvil_id" not in {col["name"] for col in inspect(c).get_columns("users")}  # fully rolled back
        assert "alembic_version" not in inspect(c).get_table_names()


@postgres_only
def test_constraints_after_upgrade(legacy):
    url, eng = legacy
    migrate(url)
    insert = "INSERT INTO users (id, anvil_id, email, created_at, updated_at) VALUES (:i, :a, :e, now(), now())"
    bad = (
        {"i": "u2", "a": "ANV-00000001", "e": "Upper@anvil.test"},  # not normalized
        {"i": "u3", "a": "ANV-00000002", "e": "existing@anvil.test"},  # duplicate email
        {"i": "u4", "a": None, "e": "x@anvil.test"},  # no ANVIL ID
    )
    for row in bad:
        with pytest.raises(IntegrityError), eng.begin() as c:
            c.execute(text(insert), row)


@postgres_only
def test_downgrade_then_upgrade_keeps_the_anvil_id(legacy):
    url, eng = legacy
    migrate(url)
    with eng.connect() as c:
        anvil_id = c.execute(text("SELECT anvil_id FROM users")).scalar()
    migrate(url, "0001_anvil_id_auth", command.downgrade)
    migrate(url)
    with eng.connect() as c:
        assert c.execute(text("SELECT anvil_id FROM users")).scalar() == anvil_id
        assert _drift(c) == []
