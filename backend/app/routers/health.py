from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.config import settings
from app.db.database import get_db
from app.db.schema_state import get_schema_state

router = APIRouter(tags=["Health"])


@router.get("/")
def root():
    return {
        "name": settings.PROJECT_NAME,
        "version": settings.VERSION,
        "status": "ok",
        "docs_url": "/docs",
    }


@router.get("/health")
def health():
    """Application liveness probe."""
    return {"status": "ok"}


@router.get("/health/ready")
def readiness(db: Session = Depends(get_db)):
    """Ready only if the database is reachable and its schema matches this code."""
    try:
        db.execute(text("SELECT 1"))
        state = get_schema_state(db.connection())
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Database is not reachable.",
        )
    if not state.up_to_date:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Database schema is out of date. Run the Alembic migrations.",
        )
    return {
        "status": "ready",
        "database": "connected",
        "engine": db.get_bind().dialect.name,
        "schema": "up_to_date",
    }
