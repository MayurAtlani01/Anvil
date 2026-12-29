from app.db.models import (
    Annotation,
    Bookmark,
    Flashcard,
    Formula,
    InterviewSession,
    Note,
    ProgressEntry,
    Question,
    ResumeAnalysis,
    RevisionNote,
    User,
)
from tests.studio.helpers import make_user


def test_curated_library_mode_isolation_and_privacy(client, db_session):
    """Curated (user_id=None) items stay mode-isolated and never leak user-owned records."""
    if not db_session.query(User).filter(User.id == "usr_private_1").first():
        db_session.add(
            make_user(
                id="usr_private_1",
                anvil_id="ANV-MODEPRIV001",
                email="usr_private_1_modes@example.com",
                full_name="Private Mode User",
            )
        )
        db_session.flush()
    lib_exam_q = Question(
        user_id=None,
        title="Solve Recurrence Relation via Master Theorem",
        prompt="T(n) = 2T(n/2) + O(n). Find asymptotic complexity.",
        mode="exam",
        category="math",
        subject="Computer Science",
        topic="Algorithms",
        difficulty="medium",
        year=2024,
        tags=["dsa", "recurrence"],
    )
    private_exam_q = Question(
        user_id="usr_private_1",
        title="Private User Exam Question",
        prompt="Secret user PYQ",
        mode="exam",
        category="math",
        subject="PrivateSubject",
        topic="PrivateTopic",
        difficulty="hard",
    )
    lib_interview_q = Question(
        user_id=None,
        title="Design a Distributed Rate Limiter",
        prompt="Design a low-latency rate limiter handling 100k requests/sec across 5 regions.",
        mode="interview",
        category="system_design",
        difficulty="hard",
        tags=["system_design", "redis"],
    )
    private_interview_q = Question(
        user_id="usr_private_1",
        title="Private User Interview Question",
        prompt="Secret user interview prompt",
        mode="interview",
        category="system_design",
        difficulty="hard",
    )
    lib_formula = Formula(
        user_id=None,
        name="Bayes' Theorem",
        subject="Probability",
        topic="Bayesian Inference",
        formula="P(A|B) = [P(B|A) * P(A)] / P(B)",
        explanation="Calculates conditional probability of event A given event B.",
        variables=[{"symbol": "P(A|B)", "meaning": "Posterior probability"}],
        example="Medical diagnostic screening test accuracy calculation.",
        difficulty="medium",
    )
    private_formula = Formula(
        user_id="usr_private_1",
        name="Private User Formula",
        subject="SecretFormulaSubject",
        topic="SecretFormulaTopic",
        formula="x = y",
        explanation="Private",
        variables=[],
        example="Private",
    )
    db_session.add_all(
        [
            lib_exam_q,
            private_exam_q,
            lib_interview_q,
            private_interview_q,
            lib_formula,
            private_formula,
        ]
    )
    db_session.commit()

    # 1. Curated Exam PYQs exclude interview questions and private user PYQs
    exam_list = client.get("/api/exam/pyqs/library").json()
    exam_ids = [q["id"] for q in exam_list]
    assert lib_exam_q.id in exam_ids
    assert lib_interview_q.id not in exam_ids
    assert private_exam_q.id not in exam_ids
    assert all(q["isLibrary"] is True for q in exam_list)

    # 2. Private exam PYQ cannot be fetched by ID
    assert client.get(f"/api/exam/pyqs/{lib_exam_q.id}").status_code == 200
    assert client.get(f"/api/exam/pyqs/{private_exam_q.id}").status_code == 404

    # 3. Curated Formulas exclude private user formulas
    formula_list = client.get("/api/exam/formulas/library").json()
    formula_ids = [f["id"] for f in formula_list]
    assert lib_formula.id in formula_ids
    assert private_formula.id not in formula_ids

    # 4. Subjects and topics only reflect curated library items
    subjects = client.get("/api/exam/subjects").json()
    assert "Probability" in subjects
    assert "PrivateSubject" not in subjects
    assert "SecretFormulaSubject" not in subjects

    topics = client.get("/api/exam/topics").json()
    assert "Bayesian Inference" in topics
    assert "PrivateTopic" not in topics
    assert "SecretFormulaTopic" not in topics

    # 5. Curated Interview Questions exclude exam questions and private user questions
    interview_list = client.get("/api/interview/questions").json()
    interview_ids = [q["id"] for q in interview_list]
    assert lib_interview_q.id in interview_ids
    assert lib_exam_q.id not in interview_ids
    assert private_interview_q.id not in interview_ids

    # 6. Rounds count only curated questions
    rounds = client.get("/api/interview/rounds").json()
    sys_design_round = next(r for r in rounds if r["category"] == "system_design")
    assert sys_design_round["totalQuestions"] == 1


def test_user_scoped_exam_and_interview_endpoints_restricted(client, db_session):
    """User-scoped exam/interview persistence endpoints require sign-in and leak no private data."""
    if not db_session.query(User).filter(User.id == "usr_private_1").first():
        db_session.add(
            make_user(
                id="usr_private_1",
                anvil_id="ANV-MODEPRIV001",
                email="usr_private_1_modes@example.com",
                full_name="Private Mode User",
            )
        )
        db_session.flush()
    db_session.add(
        RevisionNote(
            user_id="usr_private_1",
            title="Private Revision Note",
            subject="Distributed Systems",
            topic="CAP",
            summary="Secret revision summary",
            key_points=["Secret point"],
        )
    )
    db_session.add(
        InterviewSession(
            user_id="usr_private_1",
            round_id="dsa",
            round_title="Private Session",
            status="completed",
            questions=[],
            answers=[],
        )
    )
    db_session.add(
        ResumeAnalysis(
            user_id="usr_private_1",
            file_name="private_resume.pdf",
            overall_fit_score=90,
            target_role="Staff Engineer",
        )
    )
    db_session.commit()

    restricted_calls = [
        ("GET", "/api/exam/pyqs/my"),
        ("POST", "/api/exam/pyqs"),
        ("GET", "/api/exam/formulas/my"),
        ("POST", "/api/exam/formulas"),
        ("GET", "/api/exam/revision-notes"),
        ("POST", "/api/exam/revision-notes"),
        ("GET", "/api/exam/bookmarks"),
        ("POST", "/api/interview/generate-questions"),
        ("POST", "/api/interview/questions"),
        ("PUT", "/api/interview/questions/q_1"),
        ("DELETE", "/api/interview/questions/q_1"),
        ("POST", "/api/interview/sessions"),
        ("GET", "/api/interview/sessions"),
        ("GET", "/api/interview/sessions/sess_1"),
        ("POST", "/api/interview/sessions/sess_1/answer"),
        ("POST", "/api/interview/sessions/sess_1/finish"),
        ("DELETE", "/api/interview/sessions/sess_1"),
        ("POST", "/api/interview/resume/analyze"),
        ("GET", "/api/interview/resume/latest"),
        ("GET", "/api/interview/resume/history"),
        ("GET", "/api/interview/stats"),
        ("GET", "/api/interview/bookmarks"),
    ]

    for method, path in restricted_calls:
        res = client.request(method, path)
        assert res.status_code == 401, f"Expected 401 for {method} {path}, got {res.status_code}"
        assert "Secret" not in res.text
        assert "Private" not in res.text
        assert "private_resume.pdf" not in res.text


def test_user_scoped_crud_endpoints_restricted_without_auth(client, db_session):
    """Verify user-scoped persistence endpoints require sign-in and never leak private data."""
    # Seed private user identity & records directly in DB
    db_session.add(
        make_user(
            id="usr_private_1",
            anvil_id="ANV-CRUDPRIV001",
            email="usr_private_1_crud@example.com",
            full_name="Private Crud User",
        )
    )
    db_session.flush()
    db_session.add(
        Bookmark(
            user_id="usr_private_1",
            title="Private Bookmark",
            url="https://private.example.com/bm",
            content_type="article",
        )
    )
    db_session.add(
        Note(
            user_id="usr_private_1",
            url="https://private.example.com/note",
            content="Confidential study note",
        )
    )
    db_session.add(
        Annotation(
            user_id="usr_private_1",
            url="https://private.example.com/ann",
            text="Private highlight",
        )
    )
    db_session.add(
        Flashcard(
            user_id="usr_private_1",
            front="Private front",
            back="Private back",
        )
    )
    db_session.add(
        ProgressEntry(
            user_id="usr_private_1",
            mode="reading",
            activity_type="read_article",
            duration_sec=120,
        )
    )
    db_session.commit()

    restricted_calls = [
        ("GET", "/api/bookmarks"),
        ("POST", "/api/bookmarks"),
        ("GET", "/api/bookmarks/check?target=https://private.example.com/bm"),
        ("POST", "/api/bookmarks/toggle"),
        ("GET", "/api/notes"),
        ("GET", "/api/notes/search?q=Confidential"),
        ("POST", "/api/notes"),
        ("GET", "/api/annotations"),
        ("POST", "/api/annotations"),
        ("DELETE", "/api/annotations/clear?url=https://private.example.com/ann"),
        ("GET", "/api/flashcards"),
        ("GET", "/api/flashcards/review-queue"),
        ("POST", "/api/flashcards"),
        ("GET", "/api/progress/stats"),
        ("POST", "/api/progress/activity"),
        ("POST", "/api/progress/reset"),
    ]

    for method, path in restricted_calls:
        res = client.request(method, path)
        assert res.status_code == 401, f"Expected 401 for {method} {path}, got {res.status_code}"
        assert "Confidential" not in res.text
        assert "Private" not in res.text
