import hmac
from pathlib import Path
from typing import Any, Dict, Optional
from fastapi import APIRouter, Depends, Header, HTTPException, Response, status
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.observability import metrics
from app.db.database import get_db
from app.db.schema_state import get_schema_state
from app.services.email_service import email_status
from app.services.rate_limiter import get_rate_limiter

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
    return {"status": "ok"}


@router.get("/health/live")
def health_live():
    return {"status": "alive"}


@router.get("/health/ready")
async def health_ready(db: Session = Depends(get_db)):
    checks: Dict[str, Any] = {}
    ready = True

    try:
        db.execute(text("SELECT 1"))
        checks["database"] = "ok"
        checks["engine"] = db.get_bind().dialect.name
        checks["schema"] = "up_to_date" if get_schema_state(db.connection()).up_to_date else "out_of_date"
        ready = checks["schema"] == "up_to_date"
    except Exception:
        checks["database"] = "error"
        ready = False

    if (settings.RATE_LIMIT_BACKEND or "").lower() == "redis" or settings.REDIS_URL.strip():
        try:
            limiter = get_rate_limiter()
            redis_ok = await limiter.ping()
            checks["redis"] = "ok" if redis_ok else "unreachable"
            if not redis_ok and settings.is_production:
                ready = False
        except Exception:
            checks["redis"] = "error"
            if settings.is_production:
                ready = False
    else:
        checks["redis"] = "not_configured"

    if settings.STORAGE_BACKEND == "cloudinary":
        checks["storage"] = "cloudinary"
    else:
        try:
            storage_dir = Path(settings.LOCAL_STORAGE_DIR).resolve()
            storage_dir.mkdir(parents=True, exist_ok=True)
            checks["storage"] = "ok" if storage_dir.exists() else "error"
        except Exception:
            checks["storage"] = "error"
            ready = False

    checks["email"] = email_status()  # Informational: the app works without it.

    payload = {"status": "ready" if ready else "degraded", "checks": checks}
    if not ready:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=payload)
    return payload


@router.get("/metrics")
def get_metrics(authorization: Optional[str] = Header(None, alias="Authorization")):
    if not settings.METRICS_ENABLED:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Metrics disabled.")
    expected = (settings.METRICS_TOKEN or "").strip()
    if expected or settings.is_production:
        provided = ""
        if authorization and authorization.lower().startswith("bearer "):
            provided = authorization.split(" ", 1)[1].strip()
        if not expected or not hmac.compare_digest(provided.encode(), expected.encode()):
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Unauthorized metrics access.")
    return Response(content=metrics.render_prometheus(), media_type="text/plain; version=0.0.4")
