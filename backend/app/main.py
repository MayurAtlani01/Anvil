from contextlib import asynccontextmanager
import logging
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.core.config import settings, validate_production_settings
from app.core.origins import allowed_origins, extension_origin_regex
from app.core.observability import RequestHardeningMiddleware, configure_logging, request_id_ctx
from app.db.database import engine, init_db
from app.db.schema_state import get_schema_state
from app.routers import (
    health,
    auth,
    bookmarks,
    notes,
    annotations,
    flashcards,
    exam,
    interview,
    live_interview,
    progress,
    ai,
    sync,
    studio,
    studio_auth,
    uploads,
)

configure_logging()
logger = logging.getLogger("anvil")


@asynccontextmanager
async def lifespan(app: FastAPI):
    validate_production_settings()
    # Report the effective database. Tables are created and changed only by Alembic.
    logger.info("Database engine: %s", engine.dialect.name)
    try:
        init_db()
        with engine.connect() as conn:
            state = get_schema_state(conn)
        if state.up_to_date:
            logger.info("Database schema is up to date (%s).", state.current)
        else:
            logger.error(
                "Database schema is at %s but the code needs %s. Run: python -m alembic upgrade head",
                state.current or "no migration",
                state.head,
            )
    except Exception as exc:
        # The exception text can contain connection details, so log only its type.
        logger.error("Database is not reachable at startup (%s). Check DATABASE_URL.", type(exc).__name__)
    yield


app = FastAPI(
    title=settings.PROJECT_NAME,
    version=settings.VERSION,
    description="High-density learning assistant backend supporting Reading, Exam, Interview modes, and AI Exam Studio.",
    lifespan=lifespan,
    docs_url=None if settings.is_production else "/docs",
    openapi_url=None if settings.is_production else "/openapi.json",
)

app.add_middleware(RequestHardeningMiddleware)

# CORS: exact website origins, plus Chrome extension origins (see app/core/origins.py)
app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins(),
    allow_origin_regex=extension_origin_regex(),
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
    allow_headers=[
        "Authorization",
        "Content-Type",
        "Idempotency-Key",
        "If-Match",
        "X-API-Key",
        "X-Anvil-Workspace-Id",
        "X-Request-ID",
    ],
)


@app.exception_handler(Exception)
async def safe_global_exception_handler(request: Request, exc: Exception):
    logger.error("Unhandled exception type=%s path=%s", type(exc).__name__, request.url.path)
    return JSONResponse(
        status_code=500,
        content={
            "detail": "An internal server error occurred.",
            "requestId": request_id_ctx.get("-"),
        },
    )


# Include Routers
app.include_router(health.router)
app.include_router(auth.router)
app.include_router(bookmarks.router)
app.include_router(notes.router)
app.include_router(annotations.router)
app.include_router(flashcards.router)
app.include_router(exam.router)
app.include_router(interview.router)
app.include_router(live_interview.router)
app.include_router(progress.router)
app.include_router(ai.router)
app.include_router(sync.router)
app.include_router(studio_auth.router)
app.include_router(studio.router)
app.include_router(uploads.router)
