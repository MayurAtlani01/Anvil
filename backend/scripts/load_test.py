"""Repeatable concurrency & load-testing suite against disposable SQLite DB via ASGITransport.

Does NOT issue real external AI API calls (uses deterministic synthetic data / mocked AI where exercised).
Run with:
    .\\venv\\Scripts\\python.exe scripts\\load_test.py
"""

import asyncio
from datetime import datetime, timezone
import os
import statistics
import sys
import time

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

os.environ["ENVIRONMENT"] = "test"
os.environ["DATABASE_URL"] = "sqlite:///./load_test_anvil.db"
os.environ["AI_API_KEY"] = ""
os.environ["RATE_LIMIT_ENABLED"] = "true"
os.environ["RATE_LIMIT_READ_PER_MIN"] = "10000"

import httpx
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.core.config import settings
settings.DATABASE_URL = "sqlite:///./load_test_anvil.db"
settings.RATE_LIMIT_READ_PER_MIN = 10000

from app.db.database import Base, get_db
from app.db.models import ExamAttempt, GeneratedExam, GeneratedExamQuestion, Question
from app.main import app


def _percentile(sorted_vals: list[float], pct: float) -> float:
    if not sorted_vals:
        return 0.0
    idx = min(len(sorted_vals) - 1, int(round((pct / 100.0) * (len(sorted_vals) - 1))))
    return sorted_vals[idx]


async def run_load_suite() -> None:
    engine = create_engine("sqlite:///./load_test_anvil.db", connect_args={"check_same_thread": False})
    SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)

    # Seed public PYQs cleanly
    db = SessionLocal()
    for i in range(25):
        db.add(
            Question(
                user_id=None,
                title=f"Synthetic Algorithm Q{i}",
                prompt=f"Analyze complexity for variant {i}.",
                mode="exam",
                category="cs",
                subject="Algorithms",
                topic="Complexity",
                year=2024,
                difficulty="medium",
            )
        )
    db.commit()
    db.close()

    def override_get_db():
        s = SessionLocal()
        try:
            yield s
        finally:
            s.close()

    app.dependency_overrides[get_db] = override_get_db

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://loadtest") as client:
        # 1. Register user + seed synthetic exam + attempt
        reg = await client.post(
            "/api/auth/register",
            json={
                "email": "loaduser@example.com",
                "full_name": "Load Tester",
                "password": "StrongPassword123!",
            },
        )
        assert reg.status_code == 201, reg.text
        login = await client.post(
            "/api/auth/login",
            json={"email": "loaduser@example.com", "password": "StrongPassword123!", "platform": "extension"},
        )
        assert login.status_code == 200, login.text
        headers = {"Authorization": f"Bearer {login.json()['access_token']}"}
        client.cookies.clear()
        auth_data = (await client.get("/api/studio/auth/me", headers=headers)).json()
        headers["X-Anvil-Workspace-Id"] = auth_data["workspaceId"]

        subj = await client.post("/api/studio/subjects", headers=headers, json={"name": "Algorithms"})
        assert subj.status_code == 201

        db = SessionLocal()
        ex = GeneratedExam(
            workspace_id=auth_data["workspaceId"],
            subject_id=subj.json()["id"],
            title="Synthetic Load Exam",
            mode="custom_practice",
            total_marks=10,
            duration_minutes=60,
            difficulty="medium",
            question_count=1,
        )
        db.add(ex)
        db.flush()
        eq = GeneratedExamQuestion(
            exam_id=ex.id,
            order_index=0,
            question_number="1",
            question_text="Explain merge sort.",
            question_type="explain",
            marks=10,
            topic="Sorting",
        )
        db.add(eq)
        db.commit()
        exam_id, q_id = ex.id, eq.id
        db.close()

        att_res = await client.post(
            "/api/studio/attempts/start",
            headers=headers,
            json={"examId": exam_id, "submissionMode": "typed"},
        )
        assert att_res.status_code == 201
        attempt_id = att_res.json()["id"]

        # 2. Concurrent public PYQ library reads (N=100)
        latencies_read: list[float] = []
        read_errors = 0

        async def do_read():
            nonlocal read_errors
            t0 = time.perf_counter()
            r = await client.get("/api/exam/pyqs/library?subject=Algorithms")
            latencies_read.append((time.perf_counter() - t0) * 1000.0)
            if r.status_code != 200:
                read_errors += 1

        t_start = time.perf_counter()
        await asyncio.gather(*[do_read() for _ in range(100)])
        read_wall = time.perf_counter() - t_start

        # 3. Concurrent Studio autosave race with same version -> verify clean 409 conflicts without 500s
        autosave_statuses: list[int] = []
        latencies_save: list[float] = []

        async def do_autosave(idx: int):
            t0 = time.perf_counter()
            r = await client.put(
                f"/api/studio/attempts/{attempt_id}/answers",
                headers=headers,
                json={
                    "expectedVersion": 1,
                    "answers": [{"questionId": q_id, "typedAnswer": f"Draft {idx}", "isMarkedForReview": False}],
                },
            )
            latencies_save.append((time.perf_counter() - t0) * 1000.0)
            autosave_statuses.append(r.status_code)

        await asyncio.gather(*[do_autosave(i) for i in range(15)])

        # 4. Concurrent duplicate exam submission with same Idempotency-Key
        submit_statuses: list[int] = []

        async def do_submit():
            r = await client.post(
                f"/api/studio/attempts/{attempt_id}/submit",
                headers={**headers, "Idempotency-Key": "submit-once-load-1"},
                json={"answers": [{"questionId": q_id, "typedAnswer": "Final answer", "isMarkedForReview": False}]},
            )
            submit_statuses.append(r.status_code)

        await asyncio.gather(*[do_submit() for _ in range(10)])

        latencies_read.sort()
        latencies_save.sort()
        print("=== ANVIL LOAD & CONCURRENCY REPORT (Disposable SQLite) ===")
        print(
            f"Public PYQ Library Reads (100 concurrent): errors={read_errors}, "
            f"throughput={100 / read_wall:.1f} req/s, p50={statistics.median(latencies_read):.2f}ms, "
            f"p95={_percentile(latencies_read, 95):.2f}ms"
        )
        print(
            f"Autosave Race (15 concurrent w/ expectedVersion=1): statuses={dict((s, autosave_statuses.count(s)) for s in set(autosave_statuses))}, "
            f"p95={_percentile(latencies_save, 95):.2f}ms"
        )
        print(
            f"Concurrent Idempotent Submit (10 concurrent): statuses={dict((s, submit_statuses.count(s)) for s in set(submit_statuses))}"
        )

    app.dependency_overrides.clear()
    engine.dispose()
    if os.path.exists("./load_test_anvil.db"):
        os.remove("./load_test_anvil.db")


if __name__ == "__main__":
    asyncio.run(run_load_suite())
