import asyncio
from datetime import datetime, timezone
import io
import os
from pathlib import Path
import time

from fastapi import status
import pytest
from sqlalchemy import create_engine, text
from sqlalchemy.orm import sessionmaker

from app.core.config import Settings, settings, validate_production_settings
from app.db.models import (
    ExamAttempt,
    ProgressEntry,
    StudioResource,
    StudioSubject,
    StudioUser,
    generate_id,
)
from app.services.ai_service import ai_service
from app.services.file_storage import LocalFileStorageBackend, get_file_storage


def _register(client, email: str, name: str = "Sprint Four"):
    res = client.post(
        "/api/studio/auth/register",
        json={"email": email, "fullName": name, "password": "StrongPassword123!"},
    )
    assert res.status_code == 201, res.text
    d = res.json()
    return d, {
        "Authorization": f"Bearer {d['accessToken']}",
        "X-Anvil-Workspace-Id": d["workspaceId"],
    }


def _minimal_pdf_bytes() -> bytes:
    from tests.test_pyq_patterns import _build_minimal_pdf

    return _build_minimal_pdf([["Unit 1: Operating Systems", "Q1: Define virtual memory paging (5 marks)"]])


# ==========================================
# BUG-020: FILENAME SANITIZATION & STREAMING BODY CAP
# ==========================================


def test_bug020_content_disposition_sanitization_and_unicode():
    from app.services.file_storage import build_content_disposition, sanitize_download_filename

    assert sanitize_download_filename('evil"\r\nX-Inject: 1.pdf') == "evilX-Inject_ 1.pdf".replace("_ ", "_") or (
        "\r" not in sanitize_download_filename('evil"\r\nX-Inject: 1.pdf')
        and "\n" not in sanitize_download_filename('evil"\r\nX-Inject: 1.pdf')
        and '"' not in sanitize_download_filename('evil"\r\nX-Inject: 1.pdf')
    )
    assert ".." not in sanitize_download_filename("../../secret/../../passwd.pdf")
    assert "/" not in sanitize_download_filename("../../secret/../../passwd.pdf")
    assert "\\" not in sanitize_download_filename("..\\..\\secret\\file.pdf")

    hdr = build_content_disposition('résumé "final"\r\n.pdf', disposition="inline")
    assert hdr.startswith("inline; ")
    assert "\r" not in hdr and "\n" not in hdr
    assert "filename*=" in hdr  # RFC 5987 UTF-8 encoding for non-ASCII


def test_bug020_download_headers_and_chunked_streaming_limit(client, db_session, monkeypatch, tmp_path):
    from starlette.requests import Request
    from app.core.observability import RequestHardeningMiddleware

    monkeypatch.setattr(settings, "LOCAL_STORAGE_DIR", str(tmp_path))
    _, headers = _register(client, "b20.user@example.com", "B20 User")

    # Malicious DB filename containing quotes + CRLF must produce safe HTTP download header
    st = get_file_storage()
    key = st.save_pdf(headers["X-Anvil-Workspace-Id"], "resources", _minimal_pdf_bytes())
    res = StudioResource(
        id=generate_id("resdoc_"),
        workspace_id=headers["X-Anvil-Workspace-Id"],
        filename='bad"\r\nSet-Cookie: pwn=1.pdf',
        storage_key=key,
        mime_type="application/pdf",
        file_size_bytes=128,
        resource_type="notes",
    )
    db_session.add(res)
    db_session.commit()

    dl = client.get(f"/api/studio/resources/{res.id}/file", headers=headers)
    assert dl.status_code == 200
    cd = dl.headers.get("content-disposition", "")
    assert "\r" not in cd and "\n" not in cd and "Set-Cookie" in cd and 'bad"' not in cd

    # Streaming body middleware must stop reading & return 413 when chunked (no Content-Length) exceeds cap
    monkeypatch.setattr(settings, "MAX_REQUEST_BODY_BYTES", 50)
    chunks_read = []

    async def run_chunked(chunks: list[bytes]):
        idx = 0

        async def receive():
            nonlocal idx
            if idx < len(chunks):
                body = chunks[idx]
                idx += 1
                chunks_read.append(body)
                return {"type": "http.request", "body": body, "more_body": idx < len(chunks)}
            return {"type": "http.request", "body": b"", "more_body": False}

        scope = {
            "type": "http",
            "asgi": {"version": "3.0"},
            "http_version": "1.1",
            "method": "POST",
            "scheme": "http",
            "path": "/api/health",
            "raw_path": b"/api/health",
            "query_string": b"",
            "headers": [],  # Intentionally omit Content-Length (chunked transfer)
            "client": ("127.0.0.1", 12345),
            "server": ("127.0.0.1", 8000),
        }
        req = Request(scope, receive)
        mw = RequestHardeningMiddleware(app=lambda s, r, se: None)

        async def ok_next(r):
            await r.body()
            from fastapi import Response as FastResponse

            return FastResponse(content=b"ok", status_code=200)

        return await mw.dispatch(req, ok_next)

    # Exact limit passes
    chunks_read.clear()
    exact_resp = asyncio.run(run_chunked([b"a" * 25, b"b" * 25]))
    assert exact_resp.status_code == 200

    # Oversized chunked request aborts before consuming tail chunks
    chunks_read.clear()
    over_resp = asyncio.run(run_chunked([b"a" * 30, b"b" * 30, b"c" * 500]))
    assert over_resp.status_code == 413
    assert len(chunks_read) == 2  # Aborted early without reading 3rd chunk into RAM


# ==========================================
# BUG-021: SUSPENSION, PRODUCTION SECRET & TRUSTED PROXY RATE LIMITER
# ==========================================


def test_bug021_suspended_user_blocked_on_auth_and_refresh(client, db_session):
    auth_data, headers = _register(client, "suspend.me@example.com", "Suspend User")
    assert client.get("/api/studio/auth/me", headers=headers).status_code == 200

    user = db_session.query(StudioUser).filter(StudioUser.id == auth_data["user"]["id"]).first()
    user.account_status = "suspended"
    db_session.commit()

    # Existing JWT must immediately fail on authenticated endpoints
    me_blocked = client.get("/api/studio/auth/me", headers=headers)
    assert me_blocked.status_code == 401

    # Refresh token rotation must also fail for suspended account
    ref_blocked = client.post(
        "/api/studio/auth/refresh",
        json={"refreshToken": auth_data["refreshToken"]},
    )
    assert ref_blocked.status_code == 401


def test_bug021_production_secret_compatibility_and_validation(monkeypatch):
    # Legacy SECRET_KEY compatibility when >= 32 chars and AUTH_SECRET_KEY omitted
    compat_settings = Settings(
        _env_file=None,
        ENVIRONMENT="production",
        DEBUG=False,
        SECRET_KEY="s" * 40,
        RATE_LIMIT_BACKEND="redis",
        REDIS_URL="redis://localhost:6379/0",
    )
    assert compat_settings.AUTH_SECRET_KEY == "s" * 40

    # Missing secret fails closed in production
    monkeypatch.setattr(settings, "ENVIRONMENT", "production")
    monkeypatch.setattr(settings, "DEBUG", False)
    monkeypatch.setattr(settings, "AUTH_SECRET_KEY", "short")
    with pytest.raises(RuntimeError):
        validate_production_settings()


def test_bug021_trusted_proxy_rate_limiter_and_bucket_pruning():
    from app.services.rate_limiter import InMemoryRateLimiter, extract_client_ip

    def _req(peer: str, xff: str = ""):
        hdrs = [("x-forwarded-for", xff)] if xff else []
        return type(
            "FakeReq",
            (),
            {
                "client": type("C", (), {"host": peer})(),
                "headers": dict(hdrs),
            },
        )()

    # Without trusted proxy config, arbitrary X-Forwarded-For is ignored
    assert extract_client_ip(_req("10.0.0.5", "203.0.113.9"), trusted_proxies=[]) == "10.0.0.5"
    # Spoofed forwarding header from untrusted peer is ignored
    assert extract_client_ip(_req("198.51.100.2", "203.0.113.9"), trusted_proxies=["10.0.0.5"]) == "198.51.100.2"
    # Trusted proxy forwards client IP safely (uses rightmost untrusted / first hop cleanly)
    assert extract_client_ip(_req("10.0.0.5", "203.0.113.9, 10.0.0.5"), trusted_proxies=["10.0.0.5"]) == "203.0.113.9"

    # Expired bucket pruning prevents unbounded memory growth
    limiter = InMemoryRateLimiter()
    asyncio.run(limiter.check("k-stale", limit=5, window_seconds=1))
    # Force timestamp old
    limiter._buckets["k-stale"][0] = time.time() - 10
    limiter.prune_expired(max_age_seconds=5)
    assert "k-stale" not in limiter._buckets


# ==========================================
# BUG-022D (BACKEND) & BUG-023 (PROGRESS AGGREGATION)
# ==========================================


def test_bug022_patch_resource_allows_explicit_null_clearing(client, db_session, monkeypatch, tmp_path):
    monkeypatch.setattr(settings, "LOCAL_STORAGE_DIR", str(tmp_path))
    _, headers = _register(client, "b22.clear@example.com", "Clear Meta")
    up = client.post(
        "/api/studio/resources/upload",
        headers=headers,
        data={"resource_type": "pyq", "university": "GTU", "exam_year": "2024"},
        files={"file": ("meta.pdf", _minimal_pdf_bytes(), "application/pdf")},
    )
    assert up.status_code == 201, up.text
    rid = up.json()["id"]

    cleared = client.patch(
        f"/api/studio/resources/{rid}",
        headers=headers,
        json={"examYear": None, "university": None},
    )
    assert cleared.status_code == 200, cleared.text
    data = cleared.json()
    assert data["examYear"] is None
    assert data["university"] is None


def test_bug023_progress_aggregates_sub_30s_durations_before_rounding(db_session):
    from app.routers.progress import compute_progress_stats_for_user

    u = StudioUser(id="usr_b23_p", email="b23@example.com", full_name="B23 User", password_hash="x")
    db_session.add(u)
    db_session.commit()

    # Three 22-second activities = 66 seconds total -> 1 minute (previously 0+0+0 = 0)
    for idx in range(3):
        db_session.add(
            ProgressEntry(
                id=f"act_b23_{idx}",
                user_id=u.id,
                mode="exam",
                activity_type="pyq_solved",
                duration_sec=22,
                score=80,
                date=datetime.now(timezone.utc),
            )
        )
    db_session.commit()

    stats = compute_progress_stats_for_user(db_session, user_id=u.id)
    assert stats.totalStudyTimeMinutes == 1


# ==========================================
# BUG-026 & BUG-027: RESOURCE VALIDATION, ORPHAN CLEANUP & STARTUP LOGS
# ==========================================


def test_bug026_strict_resource_type_subject_cleanup_and_job_validation(client, db_session, monkeypatch, tmp_path):
    monkeypatch.setattr(settings, "LOCAL_STORAGE_DIR", str(tmp_path))
    monkeypatch.setattr(ai_service, "api_key", "s4-key")
    _, headers_a = _register(client, "b26.a@example.com", "B26 A")
    _, headers_b = _register(client, "b26.b@example.com", "B26 B")

    # 1. Invalid resource_type must fail 422, not coerce to study_material
    bad_type = client.post(
        "/api/studio/resources/upload",
        headers=headers_a,
        data={"resource_type": "invalid_type"},
        files={"file": ("bad.pdf", _minimal_pdf_bytes(), "application/pdf")},
    )
    assert bad_type.status_code == 422

    # 2. Enqueue job with foreign/missing subjectId or resourceIds rejected 404 before enqueue
    bad_job = client.post(
        "/api/studio/jobs/exams/generate",
        headers=headers_b,
        json={"subjectId": "subj_nonexistent", "resourceIds": []},
    )
    assert bad_job.status_code == 404

    # 3. Deleting subject cleans ONLY unreferenced/orphan disk files in workspace storage
    subj = client.post("/api/studio/subjects", headers=headers_a, json={"name": "Networks"}).json()
    up = client.post(
        "/api/studio/resources/upload",
        headers=headers_a,
        data={"subject_id": subj["id"], "resource_type": "notes"},
        files={"file": ("net.pdf", _minimal_pdf_bytes(), "application/pdf")},
    )
    assert up.status_code == 201
    res_obj = up.json()

    st = LocalFileStorageBackend(str(tmp_path))
    referenced_key = db_session.query(StudioResource).filter(StudioResource.id == res_obj["id"]).first().storage_key
    orphan_key = st.save_pdf(headers_a["X-Anvil-Workspace-Id"], "resources", _minimal_pdf_bytes())
    assert st.exists(referenced_key) is True
    assert st.exists(orphan_key) is True

    del_res = client.delete(f"/api/studio/subjects/{subj['id']}", headers=headers_a)
    assert del_res.status_code == 204
    # Orphan disk file cleaned; DB-referenced file still preserved because resource exists (SET NULL)
    assert st.exists(orphan_key) is False
    assert st.exists(referenced_key) is True


def test_bug026_me_does_not_expose_dev_bypass_when_disabled(client, monkeypatch):
    monkeypatch.setattr(settings, "AUTH_DEV_ALLOW_HEADER_BYPASS", False)
    anon_me = client.get("/api/studio/auth/me", headers={"X-Anvil-Workspace-Id": "ws_forged_1234"})
    assert anon_me.status_code == 401


def test_bug027_init_db_handles_stamped_vs_legacy_unstamped_cleanly(tmp_path, caplog):
    from app.db.database import check_or_init_engine

    fresh_db = tmp_path / "fresh.db"
    fresh_engine = create_engine(f"sqlite:///{fresh_db}", connect_args={"check_same_thread": False})
    mode = check_or_init_engine(fresh_engine, f"sqlite:///{fresh_db}", alembic_dir=Path(__file__).resolve().parents[1])
    assert mode == "bootstrapped_alembic"
    fresh_engine.dispose()

    legacy_db = tmp_path / "legacy_unstamped.db"
    legacy_engine = create_engine(f"sqlite:///{legacy_db}", connect_args={"check_same_thread": False})
    with legacy_engine.begin() as conn:
        conn.execute(text("CREATE TABLE notes (id TEXT PRIMARY KEY)"))
    with caplog.at_level("WARNING"):
        mode2 = check_or_init_engine(legacy_engine, f"sqlite:///{legacy_db}", alembic_dir=Path(__file__).resolve().parents[1])
    assert mode2 == "unstamped_warning"
    legacy_engine.dispose()


# ==========================================
# LIVE POSTGRESQL 19.0 SPRINT 4 INTEGRATION CHECK
# ==========================================


@pytest.mark.skipif(
    not os.environ.get("ANVIL_TEST_PG_URL"),
    reason="Live PostgreSQL instance not supplied via ANVIL_TEST_PG_URL.",
)
def test_live_postgresql_sprint4_suspension_metadata_and_resources(monkeypatch, tmp_path):
    from fastapi.testclient import TestClient
    from alembic import command
    from alembic.config import Config
    from app.db.database import get_db
    from app.main import app

    pg_url = os.environ["ANVIL_TEST_PG_URL"]
    pg_engine = create_engine(pg_url, pool_size=4, max_overflow=2)
    backend_dir = Path(__file__).resolve().parents[1]
    cfg = Config(str(backend_dir / "alembic.ini"))
    cfg.set_main_option("script_location", str(backend_dir / "alembic"))
    cfg.set_main_option("sqlalchemy.url", pg_url.replace("%", "%%"))
    command.downgrade(cfg, "base")
    command.upgrade(cfg, "head")

    PgSession = sessionmaker(bind=pg_engine, autoflush=False, autocommit=False)

    def _override_pg():
        s = PgSession()
        try:
            yield s
        finally:
            s.close()

    app.dependency_overrides[get_db] = _override_pg
    monkeypatch.setattr(settings, "LOCAL_STORAGE_DIR", str(tmp_path))

    try:
        with TestClient(app) as c:
            u, h = _register(c, "pg.s4@example.com", "PG S4")
            up = c.post(
                "/api/studio/resources/upload",
                headers=h,
                data={"resource_type": "notes", "university": "Stanford", "exam_year": "2023"},
                files={"file": ('pg "doc".pdf', _minimal_pdf_bytes(), "application/pdf")},
            )
            assert up.status_code == 201, up.text
            rid = up.json()["id"]

            dl = c.get(f"/api/studio/resources/{rid}/file", headers=h)
            assert dl.status_code == 200
            assert 'pg "' not in dl.headers.get("content-disposition", "")

            clr = c.patch(
                f"/api/studio/resources/{rid}",
                headers=h,
                json={"examYear": None, "university": None},
            )
            assert clr.status_code == 200
            assert clr.json()["examYear"] is None
            assert clr.json()["university"] is None

            # Suspend user directly in PostgreSQL
            with PgSession() as s:
                user_row = s.query(StudioUser).filter(StudioUser.id == u["user"]["id"]).first()
                user_row.account_status = "suspended"
                s.commit()

            assert c.get("/api/studio/auth/me", headers=h).status_code == 401
            assert c.post("/api/studio/auth/refresh", json={"refreshToken": u["refreshToken"]}).status_code == 401
    finally:
        app.dependency_overrides.clear()
        pg_engine.dispose()
