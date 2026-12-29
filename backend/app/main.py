from contextlib import asynccontextmanager
import logging
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.core.config import settings, validate_production_settings
from app.core.observability import RequestHardeningMiddleware, configure_logging, request_id_ctx
from app.db.database import init_db
from app.routers import (
    health,
    bookmarks,
    notes,
    annotations,
    flashcards,
    exam,
    interview,
    progress,
    ai,
    studio,
    studio_auth,
)

configure_logging()
logger = logging.getLogger("anvil")


@asynccontextmanager
async def lifespan(app: FastAPI):
    validate_production_settings()
    try:
        init_db()
        logger.info("Database schema initialized successfully.")
    except Exception as e:
        logger.warning(
            "Could not connect to database during startup (%s). Server running; check DATABASE_URL.",
            type(e).__name__,
        )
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

# Strict CORS policy: explicit allowlist in production; extension origins + localhost in non-production
cors_kwargs = {
    "allow_origins": list(settings.CORS_ORIGINS),
    "allow_credentials": True,
    "allow_methods": ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    "allow_headers": [
        "Authorization",
        "Content-Type",
        "X-API-Key",
        "X-Anvil-Workspace-Id",
        "X-CSRF-Token",
        "Idempotency-Key",
        "X-Request-ID",
        "If-Match",
    ],
}
if not settings.is_production:
    cors_kwargs["allow_origin_regex"] = r"^chrome-extension://[a-z]{32}$"

app.add_middleware(CORSMiddleware, **cors_kwargs)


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
app.include_router(bookmarks.router)
app.include_router(notes.router)
app.include_router(annotations.router)
app.include_router(flashcards.router)
app.include_router(exam.router)
app.include_router(interview.router)
app.include_router(progress.router)
app.include_router(ai.router)
app.include_router(studio_auth.router)
app.include_router(studio.router)
