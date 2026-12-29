"""One user must never read, change or delete another user's data."""
import uuid

import pytest

from app.db.models import Formula, InterviewSession, Question, ResumeAnalysis

URL = "https://example.com/article"


@pytest.fixture
def alice(make_account):
    return make_account()


@pytest.fixture
def bob(make_account):
    return make_account()


PRIVATE = {
    "/api/notes": {"url": URL, "content": "secret"},
    "/api/annotations": {"url": URL, "text": "secret"},
    "/api/bookmarks": {"title": "secret", "url": URL, "contentType": "article"},
    "/api/flashcards": {"front": "secret", "back": "secret"},
}


@pytest.mark.parametrize("path", PRIVATE)
def test_private_crud_is_scoped_to_the_token_owner(client, alice, bob, path):
    # user_id in the payload must be ignored
    created = client.post(path, headers=bob.headers, json={**PRIVATE[path], "user_id": alice.id, "userId": alice.id})
    assert created.status_code == 201
    item = f"{path}/{created.json()['id']}"

    assert client.get(path).status_code == 401
    assert client.get(path, headers=alice.headers).json() == []
    assert len(client.get(path, headers=bob.headers).json()) == 1

    assert client.delete(item, headers=alice.headers).status_code == 404
    if path != "/api/annotations":  # has no single-item GET
        assert client.get(item, headers=alice.headers).status_code == 404
    if path in ("/api/notes", "/api/flashcards"):
        assert client.put(item, headers=alice.headers, json={"content": "x", "front": "x"}).status_code == 404

    assert len(client.get(path, headers=bob.headers).json()) == 1
    assert client.delete(item, headers=bob.headers).status_code == 204


def test_annotation_filter_and_clear_only_touch_own_rows(client, alice, bob):
    for user in (alice, bob):
        client.post("/api/annotations", headers=user.headers, json={"url": URL, "text": "t"})
    assert len(client.get("/api/annotations", params={"url": URL}, headers=alice.headers).json()) == 1
    assert client.delete("/api/annotations/clear", params={"url": URL}, headers=alice.headers).status_code == 204
    assert client.get("/api/annotations", headers=alice.headers).json() == []
    assert len(client.get("/api/annotations", headers=bob.headers).json()) == 1


def test_progress_is_private(client, alice, bob):
    activity = {"mode": "reading", "activityType": "read_article", "durationSec": 600}
    client.post("/api/progress/activity", headers=bob.headers, json=activity)
    assert client.get("/api/progress/stats", headers=alice.headers).json()["totalStudyTimeMinutes"] == 0
    client.post("/api/progress/reset", headers=alice.headers)
    assert client.get("/api/progress/stats", headers=bob.headers).json()["totalStudyTimeMinutes"] == 10


def test_interview_sessions_and_resumes_are_private(client, db_session, alice, bob):
    session = InterviewSession(user_id=bob.id, round_id="dsa", round_title="t", questions=[], answers=[])
    db_session.add_all([session, ResumeAnalysis(user_id=bob.id, file_name="cv.pdf", target_role="dev")])
    db_session.commit()
    path = f"/api/interview/sessions/{session.id}"

    assert client.get(path, headers=alice.headers).status_code == 404
    assert client.delete(path, headers=alice.headers).status_code == 404
    assert client.post(f"{path}/finish", headers=alice.headers).status_code == 404
    answer = {"questionId": "q", "answerText": "a"}
    assert client.post(f"{path}/answer", headers=alice.headers, json=answer).status_code == 404
    assert client.get("/api/interview/sessions", headers=alice.headers).json() == []
    assert client.get("/api/interview/resume/latest", headers=alice.headers).json() is None
    assert client.get("/api/interview/resume/history", headers=alice.headers).json() == []
    assert len(client.get("/api/interview/resume/history", headers=bob.headers).json()) == 1


def test_interview_questions_are_private_unless_curated(client, db_session, alice, bob):
    category = "system_design"
    payload = {"title": "bob's", "prompt": "secret", "category": category}
    mine = client.post("/api/interview/questions", headers=bob.headers, json=payload).json()["id"]
    curated = Question(title="curated", prompt="p", mode="interview", category=category)
    db_session.add(curated)
    db_session.commit()

    def visible(headers=None):
        res = client.get("/api/interview/questions", params={"category": category}, headers=headers)
        return {q["id"] for q in res.json()}

    assert {mine, curated.id} <= visible(bob.headers)
    for headers in (alice.headers, None):
        assert curated.id in visible(headers) and mine not in visible(headers)

    for target in (mine, curated.id):  # not the owner / curated content is read-only
        item = f"/api/interview/questions/{target}"
        assert client.put(item, headers=alice.headers, json=payload).status_code == 404
        assert client.delete(item, headers=alice.headers).status_code == 404

    # Another user's question cannot be pulled in through a session snapshot either.
    start = client.post("/api/interview/sessions", headers=alice.headers, json={"questionIds": [mine]})
    assert start.status_code == 400


def test_exam_content_is_private_unless_curated(client, db_session, alice, bob):
    subject = f"Subject {uuid.uuid4().hex[:8]}"
    library = Question(title="curated", prompt="p", mode="exam", category="c", subject=subject + " L", topic="t")
    formula = Formula(name="f", subject=subject + " L", topic="t", formula="x", explanation="x", example="x")
    db_session.add_all([library, formula])
    db_session.commit()
    pyq = client.post(
        "/api/exam/pyqs", headers=bob.headers, json={"title": "bob", "prompt": "secret", "subject": subject, "topic": "T"}
    ).json()["id"]
    client.post(
        "/api/exam/revision-notes",
        headers=bob.headers,
        json={"title": "bob", "subject": subject + " R", "topic": "T", "summary": "secret"},
    )

    for headers in (None, alice.headers):
        ids = {q["id"] for q in client.get("/api/exam/pyqs", headers=headers).json()}
        assert pyq not in ids and library.id in ids
        assert client.get(f"/api/exam/pyqs/{pyq}", headers=headers).status_code == 404
        subjects = client.get("/api/exam/subjects", headers=headers).json()
        assert subject not in subjects and subject + " R" not in subjects and subject + " L" in subjects

    # Previously returned every user's private rows to anonymous callers.
    for path in ("/api/exam/pyqs", "/api/exam/formulas"):
        assert client.get(path, params={"scope": "my"}).status_code == 401
    assert client.get("/api/exam/revision-notes", headers=alice.headers).json() == []


def test_initial_sync_is_idempotent_and_owned(client, alice, bob):
    note = {"id": f"local-{uuid.uuid4().hex[:8]}", "url": URL, "content": "synced", "user_id": alice.id}
    first = client.post("/api/sync/initial", headers=bob.headers, json={"notes": [note]})
    second = client.post("/api/sync/initial", headers=bob.headers, json={"notes": [note]})
    assert (first.json()["synced"]["notes"], second.json()["synced"]["notes"]) == (1, 0)
    assert client.get("/api/notes", headers=alice.headers).json() == []
