from datetime import datetime, timezone
import re
import pytest
from sqlalchemy import create_engine, event, inspect
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import sessionmaker

from app.db.migrations import run_idempotent_migrations
from app.db.models import (
    ApplicationAuditLog,
    Flashcard,
    FlashcardDeck,
    FlashcardReview,
    GeneratedExam,
    GeneratedExamQuestion,
    PomodoroSession,
    Question,
    ReadingSource,
    StudioResource,
    StudioSubject,
    StudioUser,
    StudioWorkspace,
    SyllabusChapter,
    SyllabusTopic,
    UserPreference,
    WorkspaceMember,
)


def _sqlite_fk_engine():
    engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False})

    @event.listens_for(engine, "connect")
    def _enable_sqlite_fk(dbapi_connection, _):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    return engine


def test_central_schema_migrations_and_table_inventory():
    engine = _sqlite_fk_engine()
    applied = run_idempotent_migrations(engine)
    assert any("002_central_architecture" in item for item in applied)

    inspector = inspect(engine)
    tables = set(inspector.get_table_names())
    expected_core = {
        "studio_users",
        "user_preferences",
        "studio_refresh_tokens",
        "studio_workspaces",
        "studio_workspace_members",
        "application_audit_logs",
    }
    expected_reading = {"reading_sources", "flashcard_decks", "flashcard_reviews", "flashcards", "notes", "annotations", "bookmarks"}
    expected_exam = {
        "studio_subjects",
        "syllabus_chapters",
        "syllabus_topics",
        "pomodoro_sessions",
        "studio_resources",
        "studio_generated_exams",
        "studio_exam_questions",
        "studio_exam_attempts",
        "studio_submitted_answers",
        "studio_evaluation_results",
        "studio_evaluation_audit_logs",
    }
    assert expected_core.issubset(tables)
    assert expected_reading.issubset(tables)
    assert expected_exam.issubset(tables)

    # Re-running migrations is cleanly idempotent
    second_run = run_idempotent_migrations(engine)
    assert second_run == []
    engine.dispose()


def test_shared_user_anvil_id_created_on_registration(client, db_session):
    res = client.post(
        "/api/studio/auth/register",
        json={
            "email": "anvilid.tester@example.com",
            "fullName": "Anvil Scholar",
            "password": "StrongPassword123!",
        },
    )
    assert res.status_code == 201
    data = res.json()
    anvil_id = data["user"]["anvilId"]
    assert re.match(r"^ANV-[A-F0-9]{12}$", anvil_id)

    # UserPreference and ApplicationAuditLog initialized automatically
    uid = data["user"]["id"]
    pref = db_session.query(UserPreference).filter(UserPreference.user_id == uid).first()
    assert pref is not None
    audit = db_session.query(ApplicationAuditLog).filter(ApplicationAuditLog.actor_user_id == uid).first()
    assert audit is not None and audit.event_type == "user_registered"


def test_relational_foreign_keys_cascades_and_unique_constraints():
    engine = _sqlite_fk_engine()
    run_idempotent_migrations(engine)
    Session = sessionmaker(bind=engine, autoflush=False, autocommit=False)
    db = Session()

    try:
        user = StudioUser(
            email="rel.test@example.com",
            full_name="Relational Tester",
            password_hash="scrypt$test",
        )
        db.add(user)
        db.flush()

        ws = StudioWorkspace(id="ws_rel_001", name="Main", owner_user_id=user.id)
        db.add(ws)
        db.flush()
        db.add(WorkspaceMember(workspace_id=ws.id, user_id=user.id, role="owner"))

        # Reading Mode normalized chain: ReadingSource + FlashcardDeck + Flashcard + FlashcardReview
        rsrc = ReadingSource(user_id=user.id, canonical_url="https://example.com/os", domain="example.com", title="OS")
        deck = FlashcardDeck(user_id=user.id, title="Operating Systems", is_default=True)
        db.add_all([rsrc, deck])
        db.flush()

        card = Flashcard(
            user_id=user.id,
            deck_id=deck.id,
            deck_ref_id=deck.id,
            front="What is thrashing?",
            back="Excessive paging activity.",
        )
        db.add(card)
        db.flush()
        db.add(
            FlashcardReview(
                flashcard_id=card.id,
                user_id=user.id,
                rating=4,
                previous_interval=1,
                new_interval=6,
                previous_ease=2.5,
                new_ease=2.5,
                next_review_date=datetime.now(timezone.utc),
            )
        )

        # Exam syllabus & pomodoro chain + snapshot preservation when source Question deleted
        subj = StudioSubject(workspace_id=ws.id, name="OS")
        db.add(subj)
        db.flush()
        chap = SyllabusChapter(subject_id=subj.id, workspace_id=ws.id, title="Memory", order_index=1)
        db.add(chap)
        db.flush()
        top = SyllabusTopic(chapter_id=chap.id, workspace_id=ws.id, title="Paging", completed=True)
        pomo = PomodoroSession(
            workspace_id=ws.id,
            user_id=user.id,
            subject_id=subj.id,
            chapter_id=chap.id,
            planned_minutes=25,
            actual_seconds=1500,
            started_at=datetime.now(timezone.utc),
        )
        src_q = Question(user_id=None, title="Paging Q", prompt="Explain paging.", mode="exam", category="cs")
        exam = GeneratedExam(workspace_id=ws.id, subject_id=subj.id, created_by_user_id=user.id, title="Midterm", total_marks=10, duration_minutes=30, question_count=1)
        db.add_all([top, pomo, src_q, exam])
        db.flush()

        snap_q = GeneratedExamQuestion(
            exam_id=exam.id,
            source_question_id=src_q.id,
            question_number="1",
            question_text="Explain paging.",
            marks=10,
        )
        db.add(snap_q)
        db.commit()

        # Deleting source Question sets source_question_id = NULL without destroying exam question snapshot
        db.delete(src_q)
        db.commit()
        db.refresh(snap_q)
        assert snap_q.source_question_id is None
        assert snap_q.question_text == "Explain paging."

        # Unique constraint check: duplicate FlashcardDeck title for same user fails
        db.add(FlashcardDeck(user_id=user.id, title="Operating Systems"))
        with pytest.raises(IntegrityError):
            db.commit()
        db.rollback()

        # FK enforcement check: orphan StudioSubject with non-existent workspace_id fails
        db.add(StudioSubject(workspace_id="ws_does_not_exist", name="Invalid"))
        with pytest.raises(IntegrityError):
            db.commit()
        db.rollback()

        # StudioResource upload_status / scan_status defaults & storage_key uniqueness
        r1 = StudioResource(
            workspace_id=ws.id,
            uploaded_by_user_id=user.id,
            filename="notes.pdf",
            storage_key="ws_rel_001/resources/abc.pdf",
        )
        db.add(r1)
        db.commit()
        assert r1.upload_status == "uploaded"
        assert r1.scan_status == "not_scanned"

        db.add(
            StudioResource(
                workspace_id=ws.id,
                uploaded_by_user_id=user.id,
                filename="dup.pdf",
                storage_key="ws_rel_001/resources/abc.pdf",
            )
        )
        with pytest.raises(IntegrityError):
            db.commit()
        db.rollback()

        # Deleting workspace cascades cleanly to subjects, chapters, topics, exams, resources
        db.delete(ws)
        db.commit()
        assert db.query(SyllabusTopic).count() == 0
        assert db.query(GeneratedExam).count() == 0
    finally:
        db.close()
        engine.dispose()


def test_alembic_upgrade_downgrade_and_reupgrade_cycle(tmp_path, monkeypatch):
    from pathlib import Path
    from alembic import command
    from alembic.config import Config

    db_file = tmp_path / "alembic_cycle.db"
    db_url = f"sqlite:///{db_file.as_posix()}"
    monkeypatch.setenv("DATABASE_URL", db_url)

    backend_dir = Path(__file__).resolve().parents[1]
    cfg = Config(str(backend_dir / "alembic.ini"))
    cfg.set_main_option("script_location", str(backend_dir / "alembic"))
    cfg.set_main_option("sqlalchemy.url", db_url)

    # 1. Step-by-step deterministic progression: 001 -> 002 -> 003
    command.upgrade(cfg, "001_exam_studio_hardening")
    engine = create_engine(db_url, connect_args={"check_same_thread": False})
    insp = inspect(engine)
    assert len(set(insp.get_table_names())) == 27  # 26 baseline tables + alembic_version
    assert "anvil_id" not in {c["name"] for c in insp.get_columns("studio_users")}
    assert "user_preferences" not in set(insp.get_table_names())
    engine.dispose()

    command.upgrade(cfg, "002_central_architecture")
    engine = create_engine(db_url, connect_args={"check_same_thread": False})
    insp = inspect(engine)
    assert len(set(insp.get_table_names())) == 35  # 34 app tables + alembic_version
    assert "anvil_id" in {c["name"] for c in insp.get_columns("studio_users")}
    assert not any(fk["constrained_columns"] == ["user_id"] for fk in insp.get_foreign_keys("bookmarks"))
    engine.dispose()

    command.upgrade(cfg, "head")
    engine = create_engine(db_url, connect_args={"check_same_thread": False})
    insp = inspect(engine)
    tables = set(insp.get_table_names())
    assert len(tables) == 35

    # Verify resolved FKs & String(64) user_id on all 10 legacy tables + 4 studio/annotation FKs
    for tbl, expect_nullable in (
        ("bookmarks", False),
        ("notes", False),
        ("annotations", False),
        ("flashcards", False),
        ("interview_sessions", False),
        ("resume_analyses", False),
        ("progress_entries", False),
        ("questions", True),
        ("formulas", True),
        ("revision_notes", True),
    ):
        cols = {c["name"]: c for c in insp.get_columns(tbl)}
        assert cols["user_id"]["type"].length == 64, tbl
        assert bool(cols["user_id"]["nullable"]) is expect_nullable, tbl
        fks = [fk for fk in insp.get_foreign_keys(tbl) if fk["constrained_columns"] == ["user_id"]]
        assert len(fks) == 1 and fks[0]["referred_table"] == "studio_users", tbl

    assert any(
        fk["constrained_columns"] == ["note_id"] and fk["referred_table"] == "notes"
        for fk in insp.get_foreign_keys("annotations")
    )
    assert any(
        fk["constrained_columns"] == ["actor_user_id"] and fk["referred_table"] == "studio_users"
        for fk in insp.get_foreign_keys("studio_evaluation_audit_logs")
    )
    bg_fks = {tuple(fk["constrained_columns"]): fk["referred_table"] for fk in insp.get_foreign_keys("studio_background_jobs")}
    assert bg_fks.get(("workspace_id",)) == "studio_workspaces"
    assert bg_fks.get(("user_id",)) == "studio_users"
    engine.dispose()

    # 2. Downgrade 003 -> 002 -> upgrade head
    command.downgrade(cfg, "002_central_architecture")
    command.upgrade(cfg, "head")

    # 3. Downgrade to 001 -> upgrade head
    command.downgrade(cfg, "001_exam_studio_hardening")
    command.upgrade(cfg, "head")

    # 4. Full downgrade to base leaves only alembic_version
    command.downgrade(cfg, "base")
    engine = create_engine(db_url, connect_args={"check_same_thread": False})
    assert set(inspect(engine).get_table_names()) == {"alembic_version"}
    engine.dispose()

    # 5. Direct clean empty upgrade to head
    command.upgrade(cfg, "head")
    engine = create_engine(db_url, connect_args={"check_same_thread": False})
    assert len(inspect(engine).get_table_names()) == 35
    engine.dispose()


def test_003_rejects_orphaned_legacy_records_without_silent_deletion(tmp_path, monkeypatch):
    from pathlib import Path
    from alembic import command
    from alembic.config import Config
    from sqlalchemy import text

    db_file = tmp_path / "orphan_guard.db"
    db_url = f"sqlite:///{db_file.as_posix()}"
    monkeypatch.setenv("DATABASE_URL", db_url)

    backend_dir = Path(__file__).resolve().parents[1]
    cfg = Config(str(backend_dir / "alembic.ini"))
    cfg.set_main_option("script_location", str(backend_dir / "alembic"))
    cfg.set_main_option("sqlalchemy.url", db_url)

    command.upgrade(cfg, "002_central_architecture")

    engine = create_engine(db_url, connect_args={"check_same_thread": False})
    with engine.begin() as conn:
        conn.execute(
            text(
                "INSERT INTO bookmarks (id, user_id, title, url, content_type) "
                "VALUES ('bm_orphan_1', NULL, 'Legacy BM', 'https://example.com', 'article')"
            )
        )
    engine.dispose()

    # Upgrading to 003 MUST fail loudly without deleting/orphaning the existing bookmark
    with pytest.raises(RuntimeError, match="bookmarks"):
        command.upgrade(cfg, "head")

    # Backfill valid user ownership -> 003 now succeeds and preserves the record
    engine = create_engine(db_url, connect_args={"check_same_thread": False})
    with engine.begin() as conn:
        assert conn.execute(text("SELECT COUNT(*) FROM bookmarks WHERE id = 'bm_orphan_1'")).scalar_one() == 1
        conn.execute(
            text(
                "INSERT INTO studio_users (id, anvil_id, email, full_name, password_hash, role, account_status, is_active) "
                "VALUES ('susr_backfill_1', 'ANV-BACKFILL001', 'bf@example.com', 'Backfill', 'x', 'student', 'active', 1)"
            )
        )
        conn.execute(text("UPDATE bookmarks SET user_id = 'susr_backfill_1' WHERE id = 'bm_orphan_1'"))
    engine.dispose()

    command.upgrade(cfg, "head")
    engine = create_engine(db_url, connect_args={"check_same_thread": False})
    with engine.connect() as conn:
        uid = conn.execute(text("SELECT user_id FROM bookmarks WHERE id = 'bm_orphan_1'")).scalar_one()
        assert uid == "susr_backfill_1"
    engine.dispose()


def test_audit_retention_curated_null_and_fk_deletes_enforced():
    from app.db.models import (
        Annotation,
        BackgroundJob,
        Bookmark,
        EvaluationAuditLog,
        EvaluationResult,
        ExamAttempt,
        Formula,
        Note,
        RevisionNote,
    )

    engine = _sqlite_fk_engine()
    Base_metadata_create = __import__("app.db.database", fromlist=["Base"]).Base.metadata.create_all
    Base_metadata_create(bind=engine)
    Session = sessionmaker(bind=engine, autoflush=False, autocommit=False)
    db = Session()
    try:
        u = StudioUser(email="audit.fk@example.com", full_name="Audit User", password_hash="scrypt$abc")
        db.add(u)
        db.flush()
        ws = StudioWorkspace(id="ws_audit_fk", name="Audit WS", owner_user_id=u.id)
        db.add(ws)
        db.flush()

        # Public curated NULL records allowed
        pub_q = Question(user_id=None, title="Pub Q", prompt="Prompt", mode="exam", category="cs")
        pub_f = Formula(user_id=None, name="Pub F", subject="Math", topic="Alg", formula="a=b", explanation="exp", variables=[], example="ex")
        pub_r = RevisionNote(user_id=None, title="Pub R", subject="CS", topic="OS", summary="sum", key_points=[])
        # Private user Question -> must CASCADE on user delete, NEVER leak as user_id=None
        priv_q = Question(user_id=u.id, title="Priv Q", prompt="Secret", mode="exam", category="cs")
        note = Note(user_id=u.id, url="https://example.com", content="Note body")
        db.add_all([pub_q, pub_f, pub_r, priv_q, note])
        db.flush()

        ann = Annotation(user_id=u.id, url="https://example.com", text="Highlight", note_id=note.id)
        exam = GeneratedExam(workspace_id=ws.id, created_by_user_id=u.id, title="Exam", total_marks=10, duration_minutes=30, question_count=1)
        db.add_all([ann, exam])
        db.flush()
        exq = GeneratedExamQuestion(exam_id=exam.id, question_number="1", question_text="Q1", marks=10)
        att = ExamAttempt(workspace_id=ws.id, user_id=u.id, exam_id=exam.id)
        db.add_all([exq, att])
        db.flush()
        ev = EvaluationResult(attempt_id=att.id, question_id=exq.id, max_marks=10, awarded_marks=8)
        db.add(ev)
        db.flush()

        actor = StudioUser(email="reviewer.fk@example.com", full_name="Reviewer", password_hash="scrypt$def")
        db.add(actor)
        db.flush()
        aud = EvaluationAuditLog(evaluation_id=ev.id, attempt_id=att.id, actor_user_id=actor.id, actor_role="instructor", action="reviewer_adjustment", previous_marks=8, new_marks=9)
        job = BackgroundJob(workspace_id=ws.id, user_id=actor.id, job_type="evaluate", status="completed")
        db.add_all([aud, job])
        db.commit()

        # Deleting Note clears Annotation.note_id (SET NULL) while retaining highlight
        db.delete(note)
        db.commit()
        db.refresh(ann)
        assert ann.note_id is None

        # Deleting actor preserves EvaluationAuditLog & BackgroundJob with SET NULL
        db.delete(actor)
        db.commit()
        db.refresh(aud)
        db.refresh(job)
        assert aud.actor_user_id is None and aud.new_marks == 9
        assert job.user_id is None

        # Reject private Bookmark without valid user_id
        db.add(Bookmark(user_id=None, title="Invalid", url="https://x.com", content_type="article"))
        with pytest.raises(IntegrityError):
            db.commit()
        db.rollback()

        # Deleting user u deletes private priv_q (not converted to NULL public) while retaining pub_q
        priv_q_id = priv_q.id
        pub_q_id = pub_q.id
        db.delete(u)
        db.commit()
        assert db.query(Question).filter(Question.id == priv_q_id).first() is None
        assert db.query(Question).filter(Question.id == pub_q_id).first() is not None
        assert db.query(BackgroundJob).count() == 0  # ws deleted via CASCADE on owner delete -> job cascaded
    finally:
        db.close()
        engine.dispose()


def test_startup_init_db_skips_competing_runner_when_alembic_present(tmp_path, monkeypatch):
    from pathlib import Path
    from alembic import command
    from alembic.config import Config
    import app.db.database as db_mod

    db_file = tmp_path / "startup_guard.db"
    db_url = f"sqlite:///{db_file.as_posix()}"
    backend_dir = Path(__file__).resolve().parents[1]
    cfg = Config(str(backend_dir / "alembic.ini"))
    cfg.set_main_option("script_location", str(backend_dir / "alembic"))
    cfg.set_main_option("sqlalchemy.url", db_url)
    command.upgrade(cfg, "head")

    temp_engine = create_engine(db_url, connect_args={"check_same_thread": False})
    monkeypatch.setattr(db_mod, "engine", temp_engine)
    monkeypatch.setattr(db_mod, "db_url", db_url)
    db_mod.init_db()

    tables = set(inspect(temp_engine).get_table_names())
    assert "alembic_version" in tables
    assert "anvil_schema_migrations" not in tables
    temp_engine.dispose()
