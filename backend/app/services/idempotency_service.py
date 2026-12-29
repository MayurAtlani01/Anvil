from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
import hashlib
import json
from typing import Any, Dict, Optional
from fastapi import HTTPException, status
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.db.models import IdempotencyRecord


@dataclass
class IdempotencyCheckResult:
    replayed: bool
    record_id: Optional[str] = None
    response_status: int = 200
    response_body: Optional[Dict[str, Any]] = None


def compute_request_hash(payload: Any) -> str:
    canonical = json.dumps(payload, sort_keys=True, separators=(",", ":"), default=str)
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def purge_expired_idempotency_records(db: Session) -> int:
    now = datetime.now(timezone.utc)
    deleted = (
        db.query(IdempotencyRecord)
        .filter(IdempotencyRecord.expires_at <= now)
        .delete(synchronize_session=False)
    )
    if deleted:
        db.commit()
    return int(deleted or 0)


def begin_idempotent_operation(
    db: Session,
    scope_key: str,
    operation: str,
    idempotency_key: Optional[str],
    request_payload: Any,
    ttl_hours: int = 24,
) -> IdempotencyCheckResult:
    """Acquire or replay an idempotency record bound to scope_key + operation + key."""
    clean_key = (idempotency_key or "").strip()
    if not clean_key:
        return IdempotencyCheckResult(replayed=False, record_id=None)
    if len(clean_key) > 160:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Idempotency-Key exceeds maximum length of 160 characters.",
        )

    req_hash = compute_request_hash(request_payload)
    now = datetime.now(timezone.utc)
    expires_at = now + timedelta(hours=max(1, ttl_hours))

    rec = IdempotencyRecord(
        scope_key=scope_key,
        operation=operation,
        idempotency_key=clean_key,
        request_hash=req_hash,
        status="in_progress",
        expires_at=expires_at,
    )
    db.add(rec)
    try:
        db.commit()
        db.refresh(rec)
        return IdempotencyCheckResult(replayed=False, record_id=rec.id)
    except IntegrityError:
        db.rollback()

    existing = (
        db.query(IdempotencyRecord)
        .filter(
            IdempotencyRecord.scope_key == scope_key,
            IdempotencyRecord.operation == operation,
            IdempotencyRecord.idempotency_key == clean_key,
        )
        .first()
    )
    if not existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Concurrent idempotency conflict; please retry.",
        )

    exp = existing.expires_at
    if exp.tzinfo is None:
        exp = exp.replace(tzinfo=timezone.utc)
    if exp <= now:
        existing.request_hash = req_hash
        existing.status = "in_progress"
        existing.response_status = None
        existing.response_body = None
        existing.expires_at = expires_at
        db.commit()
        return IdempotencyCheckResult(replayed=False, record_id=existing.id)

    if existing.request_hash != req_hash:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Idempotency-Key cannot be reused with a different request payload.",
        )

    if existing.status == "in_progress":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A request with this Idempotency-Key is still processing.",
        )

    if existing.status == "completed":
        return IdempotencyCheckResult(
            replayed=True,
            record_id=existing.id,
            response_status=existing.response_status or 200,
            response_body=existing.response_body or {},
        )

    # Prior attempt with status == "failed" -> permit clean retry
    existing.status = "in_progress"
    existing.response_status = None
    existing.response_body = None
    db.commit()
    return IdempotencyCheckResult(replayed=False, record_id=existing.id)


def complete_idempotent_operation(
    db: Session,
    record_id: Optional[str],
    status_code: int,
    response_body: Dict[str, Any],
) -> None:
    if not record_id:
        return
    rec = db.query(IdempotencyRecord).filter(IdempotencyRecord.id == record_id).first()
    if not rec:
        return
    rec.status = "completed"
    rec.response_status = status_code
    rec.response_body = json.loads(json.dumps(response_body, default=str))
    db.commit()


def fail_idempotent_operation(db: Session, record_id: Optional[str]) -> None:
    """Mark an idempotency record as failed without masking the caller's original exception."""
    if not record_id:
        return
    try:
        db.rollback()
    except Exception:
        pass
    try:
        rec = db.query(IdempotencyRecord).filter(IdempotencyRecord.id == record_id).first()
        if not rec:
            return
        if rec.status != "completed":
            rec.status = "failed"
            db.commit()
    except Exception:
        try:
            db.rollback()
        except Exception:
            pass
