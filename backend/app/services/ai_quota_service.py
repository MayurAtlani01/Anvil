from datetime import datetime, timedelta, timezone
from typing import Optional
from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.core.config import settings
from app.db.models import AIUsageLedger


def get_operation_quota_limit(operation_type: str) -> int:
    mapping = {
        "quiz": settings.AI_QUOTA_QUIZ_LIMIT,
        "revision_note": settings.AI_QUOTA_REVISION_NOTE_LIMIT,
        "pyq_analyze": settings.AI_QUOTA_PYQ_ANALYZE_LIMIT,
        "mock_exam": settings.AI_QUOTA_MOCK_EXAM_LIMIT,
        "ocr": settings.AI_QUOTA_OCR_LIMIT,
        "evaluation": settings.AI_QUOTA_EVALUATION_LIMIT,
    }
    return max(1, int(mapping.get(operation_type, 20)))


def reserve_ai_quota(
    db: Session,
    operation_type: str,
    provider: str,
    model: str,
    user_id: Optional[str] = None,
    workspace_id: Optional[str] = None,
    client_ip_hash: Optional[str] = None,
    request_id: Optional[str] = None,
) -> AIUsageLedger:
    """Atomically reserve an AI operation slot before calling the upstream provider."""
    limit = get_operation_quota_limit(operation_type)
    cutoff = datetime.now(timezone.utc) - timedelta(hours=max(1, settings.AI_QUOTA_WINDOW_HOURS))

    query = db.query(AIUsageLedger).filter(
        AIUsageLedger.operation_type == operation_type,
        AIUsageLedger.status.in_(["reserved", "completed"]),
        AIUsageLedger.created_at >= cutoff,
    )
    if user_id:
        query = query.filter(AIUsageLedger.user_id == user_id)
    elif workspace_id:
        query = query.filter(AIUsageLedger.workspace_id == workspace_id)
    elif client_ip_hash:
        query = query.filter(AIUsageLedger.client_ip_hash == client_ip_hash)

    # Row lock on PostgreSQL prevents concurrent race over quota boundary; SQLite serializes writes
    if db.bind and db.bind.dialect.name != "sqlite":
        query = query.with_for_update()

    used_count = query.count()
    if settings.AI_QUOTA_ENABLED and used_count >= limit:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=(
                f"AI usage quota reached for '{operation_type}' "
                f"({used_count}/{limit} in {settings.AI_QUOTA_WINDOW_HOURS}h window)."
            ),
        )

    ledger = AIUsageLedger(
        user_id=user_id,
        workspace_id=workspace_id,
        client_ip_hash=client_ip_hash,
        operation_type=operation_type,
        provider=provider,
        model=model,
        request_id=request_id,
        status="reserved",
    )
    db.add(ledger)
    db.commit()
    db.refresh(ledger)
    return ledger


def reconcile_ai_quota(
    db: Session,
    ledger_id: Optional[str],
    success: bool,
    processing_ms: int,
    input_tokens: Optional[int] = None,
    output_tokens: Optional[int] = None,
    total_tokens: Optional[int] = None,
) -> None:
    """Reconcile actual provider token metadata or release quota reservation on failure."""
    if not ledger_id:
        return
    ledger = db.query(AIUsageLedger).filter(AIUsageLedger.id == ledger_id).first()
    if not ledger:
        return

    ledger.processing_ms = max(0, int(processing_ms))
    if success:
        ledger.status = "completed"
        ledger.input_tokens = input_tokens
        ledger.output_tokens = output_tokens
        ledger.total_tokens = total_tokens
    else:
        # Release reservation on failed AI call so transient upstream faults do not burn student quota
        ledger.status = "released"

    db.commit()
