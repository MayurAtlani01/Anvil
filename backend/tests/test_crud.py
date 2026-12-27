from app.db.models import Annotation, Bookmark, Flashcard, Note, ProgressEntry, StudioUser


def test_removed_auth_endpoints_not_available(client):
    """Verify removed authentication routes are no longer exposed."""
    assert client.post("/api/auth/register", json={}).status_code == 404
    assert client.post("/api/auth/login", json={}).status_code == 404
    assert client.get("/api/auth/me").status_code == 404


def test_user_scoped_crud_endpoints_restricted_without_auth(client, db_session):
    """Verify user-scoped persistence endpoints are disabled (503) and never leak private data."""
    # Seed private user identity & records directly in DB
    db_session.add(
        StudioUser(
            id="usr_private_1",
            anvil_id="ANV-CRUDPRIV001",
            email="usr_private_1_crud@example.com",
            full_name="Private Crud User",
            password_hash="scrypt$test",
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
        assert res.status_code == 503, f"Expected 503 for {method} {path}, got {res.status_code}"
        assert "Confidential" not in res.text
        assert "Private" not in res.text
