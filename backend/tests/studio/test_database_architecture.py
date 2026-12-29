from datetime import datetime, timezone
import re
from alembic import command
import pytest
from sqlalchemy import create_engine, event, inspect
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import sessionmaker

from app.db.database import Base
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
    StudioWorkspace,
    SyllabusChapter,
    SyllabusTopic,
    UserPreference,
    WorkspaceMember,
)
from tests.conftest import migrate
from tests.studio.helpers import make_user, open_studio


def _sqlite_fk_engine():
    engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False})

    @event.listens_for(engine, "connect")
    def _enable_sqlite_fk(dbapi_connection, _):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    return engine


def test_central_schema_migrations_and_table_inventory(tmp_path):
    url = f"sqlite:///{(tmp_path / 'inventory.db').as_posix()}"
    migrate(url)
    engine = create_engine(url)
    inspector = inspect(engine)
    tables = set(inspector.get_table_names())
    expected_core = {
        "users",
        "user_preferences",
        "refresh_tokens",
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

    # Studio has no accounts of its own
    assert not {"studio_users", "studio_refresh_tokens"} & tables
    migrate(url)  # nothing left to do
    engine.dispose()


def test_shared_user_anvil_id_created_on_registration(client, db_session):
    data, _ = open_studio(client, "anvilid.tester@example.com", "Anvil Scholar")
    anvil_id = data["user"]["anvilId"]
    assert re.match(r"^ANV-[A-Z0-9]{8}$", anvil_id)

    # UserPreference and ApplicationAuditLog initialized automatically
    uid = data["user"]["id"]
    pref = db_session.query(UserPreference).filter(UserPreference.user_id == uid).first()
    assert pref is not None
    audit = db_session.query(ApplicationAuditLog).filter(ApplicationAuditLog.actor_user_id == uid).first()
    assert audit is not None and audit.event_type == "studio_workspace_created"


def test_relational_foreign_keys_cascades_and_unique_constraints():
    engine = _sqlite_fk_engine()
    Base.metadata.create_all(engine)
    Session = sessionmaker(bind=engine, autoflush=False, autocommit=False)
    db = Session()

    try:
        user = make_user(
            email="rel.test@example.com",
            full_name="Relational Tester",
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


def test_every_record_belongs_to_an_anvil_id(tmp_path):
    url = f"sqlite:///{(tmp_path / 'owners.db').as_posix()}"
    migrate(url)
    engine = create_engine(url)
    insp = inspect(engine)
    for table, nullable in (
        ("bookmarks", False),
        ("notes", False),
        ("annotations", False),
        ("flashcards", False),
        ("interview_sessions", False),
        ("resume_analyses", False),
        ("progress_entries", False),
        ("revision_notes", False),
        ("questions", True),  # NULL means the public ANVIL Library
        ("formulas", True),
        ("studio_exam_attempts", True),
        ("studio_background_jobs", True),
    ):
        cols = {c["name"]: c for c in insp.get_columns(table)}
        assert bool(cols["user_id"]["nullable"]) is nullable, table
        fks = [fk for fk in insp.get_foreign_keys(table) if fk["constrained_columns"] == ["user_id"]]
        assert len(fks) == 1 and fks[0]["referred_table"] == "users", table

    def target(table, column):
        return {fk["constrained_columns"][0]: fk["referred_table"] for fk in insp.get_foreign_keys(table)}[column]

    assert target("annotations", "note_id") == "notes"
    assert target("studio_evaluation_audit_logs", "actor_user_id") == "users"
    assert target("studio_background_jobs", "workspace_id") == "studio_workspaces"
    tables = set(insp.get_table_names())
    engine.dispose()

    migrate(url, "0002_identity_integrity", command.downgrade)
    migrate(url)
    engine = create_engine(url)
    assert set(inspect(engine).get_table_names()) == tables
    engine.dispose()


def test_two_first_requests_share_one_workspace(client, db_session):
    data, headers = open_studio(client, "twice@example.com")
    again = client.get("/api/studio/auth/me", headers={"Authorization": headers["Authorization"]}).json()
    assert again["workspaceId"] == data["workspaceId"] and len(again["workspaces"]) == 1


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
    )

    engine = _sqlite_fk_engine()
    Base.metadata.create_all(engine)
    Session = sessionmaker(bind=engine, autoflush=False, autocommit=False)
    db = Session()
    try:
        u = make_user(email="audit.fk@example.com", full_name="Audit User")
        db.add(u)
        db.flush()
        ws = StudioWorkspace(id="ws_audit_fk", name="Audit WS", owner_user_id=u.id)
        db.add(ws)
        db.flush()

        # Public curated NULL records allowed
        pub_q = Question(user_id=None, title="Pub Q", prompt="Prompt", mode="exam", category="cs")
        pub_f = Formula(user_id=None, name="Pub F", subject="Math", topic="Alg", formula="a=b", explanation="exp", variables=[], example="ex")
        # Private user Question -> must CASCADE on user delete, NEVER leak as user_id=None
        priv_q = Question(user_id=u.id, title="Priv Q", prompt="Secret", mode="exam", category="cs")
        note = Note(user_id=u.id, url="https://example.com", content="Note body")
        db.add_all([pub_q, pub_f, priv_q, note])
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

        actor = make_user(email="reviewer.fk@example.com", full_name="Reviewer")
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
    import app.db.database as db_mod

    db_file = tmp_path / "startup_guard.db"
    db_url = f"sqlite:///{db_file.as_posix()}"
    migrate(db_url)

    temp_engine = create_engine(db_url, connect_args={"check_same_thread": False})
    monkeypatch.setattr(db_mod, "engine", temp_engine)
    monkeypatch.setattr(db_mod, "db_url", db_url)
    db_mod.init_db()

    tables = set(inspect(temp_engine).get_table_names())
    assert "alembic_version" in tables
    assert "anvil_schema_migrations" not in tables
    temp_engine.dispose()
