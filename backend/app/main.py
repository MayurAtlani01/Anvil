from contextlib import asynccontextmanager
import logging
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.core.config import settings
from app.core.origins import allowed_origins, extension_origin_regex
from app.db.database import engine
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
    progress,
    ai,
    sync,
)

logger = logging.getLogger("anvil")
logging.basicConfig(level=logging.INFO)


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Report the effective database. Tables are created and changed only by Alembic.
    logger.info("Database engine: %s", engine.dialect.name)
    try:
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
    description="High-density learning assistant backend supporting Reading, Exam, and Interview modes.",
    lifespan=lifespan,
    docs_url="/docs",
    openapi_url="/openapi.json",
)

# CORS: exact website origins, plus Chrome extension origins (see app/core/origins.py)
app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins(),
    allow_origin_regex=extension_origin_regex(),
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
    allow_headers=["Authorization", "Content-Type"],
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
app.include_router(progress.router)
app.include_router(ai.router)
app.include_router(sync.router)
