"""Standalone durable background worker for AI Exam Studio jobs.

Run locally or in production with:
    python -m app.workers.studio_worker
"""

import asyncio
import logging
import signal
from typing import Optional

from app.core.config import settings
from app.core.observability import configure_logging
from app.db.database import SessionLocal
from app.services.job_service import WORKER_ALIVE_KEY, execute_background_job

configure_logging()
logger = logging.getLogger("anvil.worker")


async def worker_loop(stop_event: Optional[asyncio.Event] = None) -> None:
    if not settings.REDIS_URL.strip():
        raise RuntimeError("REDIS_URL must be configured to run the Redis studio worker.")

    import redis.asyncio as aioredis  # type: ignore[import-not-found]

    client = aioredis.from_url(settings.REDIS_URL, decode_responses=True, socket_timeout=5.0)
    logger.info("Studio background worker connected to Redis queue 'anvil:studio:jobs'.")

    async def announce() -> None:
        # Jobs are only queued while this is fresh; otherwise the web server does them itself.
        while True:
            try:
                await client.set(WORKER_ALIVE_KEY, "1", ex=30)
            except Exception as exc:
                logger.warning("Worker could not announce itself (%s)", type(exc).__name__)
            await asyncio.sleep(10)

    alive = asyncio.create_task(announce())
    try:
        while stop_event is None or not stop_event.is_set():
            item = await client.blpop("anvil:studio:jobs", timeout=2)
            if not item:
                continue
            _, job_id = item
            db = SessionLocal()
            try:
                await execute_background_job(db, job_id=str(job_id), request_id=f"wrk_{job_id}")
                logger.info("Completed background job %s", job_id)
            except Exception as exc:
                logger.warning("Background job %s failed (%s)", job_id, type(exc).__name__)
            finally:
                db.close()
    finally:
        alive.cancel()
        await client.delete(WORKER_ALIVE_KEY)
        await client.aclose()


def main() -> None:
    stop = asyncio.Event()
    loop = asyncio.new_event_loop()
    for sig in (signal.SIGINT, signal.SIGTERM):
        try:
            loop.add_signal_handler(sig, stop.set)
        except NotImplementedError:
            pass
    try:
        loop.run_until_complete(worker_loop(stop))
    finally:
        loop.close()


if __name__ == "__main__":
    main()
