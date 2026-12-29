from datetime import datetime, timezone
from typing import Awaitable, Callable, List, Optional, Tuple, TypeVar
from fastapi import APIRouter, Depends, Header, Request
from fastapi.responses import JSONResponse
from sqlalchemy.orm import Session

from app.core.observability import request_id_ctx
from app.core.security import hash_client_ip
from app.db.database import get_db
from app.dependencies.studio_auth import get_optional_studio_user_id
from app.schemas.ai import (
    SummarizeRequest,
    SummarizeResponse,
    ExplainRequest,
    ExplainResponse,
    TranslateRequest,
    TranslateResponse,
    FlashcardGenerateRequest,
    GeneratedFlashcardItem,
    EvaluateAnswerRequest,
    AnswerFeedbackResponse,
)
from app.services.ai_quota_service import reconcile_ai_quota, reserve_ai_quota
from app.services.ai_service import ai_service
from app.services.idempotency_service import (
    begin_idempotent_operation,
    complete_idempotent_operation,
    fail_idempotent_operation,
)
from app.services.rate_limiter import extract_client_ip, rate_limit

router = APIRouter(prefix="/api", tags=["AI Integration"])

T = TypeVar("T")


async def _run_guarded_ai_route(
    *,
    operation_type: str,
    idemp_op: str,
    request_payload: dict,
    request: Request,
    idempotency_key: Optional[str],
    user_id: Optional[str],
    db: Session,
    runner: Callable[[], Awaitable[Tuple[T, dict]]],
    serialize_fn: Callable[[T], object],
):
    """Enforce configuration, idempotency, quota reservation, and accurate token reconciliation."""
    ai_service._ensure_configured()

    client_ip = hash_client_ip(extract_client_ip(request) if request else "unknown")
    scope_key = f"{user_id or client_ip}:{idemp_op}"
    idemp = begin_idempotent_operation(
        db=db,
        scope_key=scope_key,
        operation=idemp_op,
        idempotency_key=idempotency_key,
        request_payload=request_payload,
    )
    if idemp.replayed and idemp.response_body is not None:
        return JSONResponse(status_code=idemp.response_status, content=idemp.response_body)

    ledger = None
    started = datetime.now(timezone.utc)
    try:
        ledger = reserve_ai_quota(
            db=db,
            operation_type=operation_type,
            provider=ai_service.provider,
            model=ai_service.model,
            user_id=user_id,
            client_ip_hash=client_ip,
            request_id=request_id_ctx.get("-"),
        )
        result, usage = await runner()
        reconcile_ai_quota(
            db,
            ledger.id,
            success=True,
            processing_ms=int((datetime.now(timezone.utc) - started).total_seconds() * 1000),
            input_tokens=usage.get("input_tokens"),
            output_tokens=usage.get("output_tokens"),
            total_tokens=usage.get("total_tokens"),
        )
        complete_idempotent_operation(db, idemp.record_id, 200, serialize_fn(result))
        return result
    except Exception:
        if ledger is not None:
            reconcile_ai_quota(
                db,
                ledger.id,
                success=False,
                processing_ms=int((datetime.now(timezone.utc) - started).total_seconds() * 1000),
            )
        fail_idempotent_operation(db, idemp.record_id)
        raise


@router.post("/summarize", response_model=SummarizeResponse, dependencies=[Depends(rate_limit("ai"))])
async def summarize_content(
    body: SummarizeRequest,
    request: Request,
    idempotency_key: Optional[str] = Header(None, alias="Idempotency-Key"),
    user_id: Optional[str] = Depends(get_optional_studio_user_id),
    db: Session = Depends(get_db),
):
    """Summarize text content with key takeaways and read time estimation.
    Returns 503 if AI is not configured.
    """
    return await _run_guarded_ai_route(
        operation_type="summarize",
        idemp_op="ai_summarize",
        request_payload=body.model_dump(),
        request=request,
        idempotency_key=idempotency_key,
        user_id=user_id,
        db=db,
        runner=lambda: ai_service.summarize(text=body.text, title=body.title, return_usage=True),
        serialize_fn=lambda r: r.model_dump(mode="json"),
    )


@router.post("/explain", response_model=ExplainResponse, dependencies=[Depends(rate_limit("ai"))])
async def explain_concept(
    body: ExplainRequest,
    request: Request,
    idempotency_key: Optional[str] = Header(None, alias="Idempotency-Key"),
    user_id: Optional[str] = Depends(get_optional_studio_user_id),
    db: Session = Depends(get_db),
):
    """Generate technical explanation, ELI5 simplification, practical examples, and related concepts.
    Returns 503 if AI is not configured.
    """
    return await _run_guarded_ai_route(
        operation_type="explain",
        idemp_op="ai_explain",
        request_payload=body.model_dump(),
        request=request,
        idempotency_key=idempotency_key,
        user_id=user_id,
        db=db,
        runner=lambda: ai_service.explain(text=body.text, context=body.context, return_usage=True),
        serialize_fn=lambda r: r.model_dump(mode="json"),
    )


@router.post("/translate", response_model=TranslateResponse, dependencies=[Depends(rate_limit("ai"))])
async def translate_text(
    body: TranslateRequest,
    request: Request,
    idempotency_key: Optional[str] = Header(None, alias="Idempotency-Key"),
    user_id: Optional[str] = Depends(get_optional_studio_user_id),
    db: Session = Depends(get_db),
):
    """Translate text to target language.
    Returns 503 if AI is not configured.
    """
    return await _run_guarded_ai_route(
        operation_type="translate",
        idemp_op="ai_translate",
        request_payload=body.model_dump(),
        request=request,
        idempotency_key=idempotency_key,
        user_id=user_id,
        db=db,
        runner=lambda: ai_service.translate(text=body.text, target_lang=body.targetLang, return_usage=True),
        serialize_fn=lambda r: r.model_dump(mode="json"),
    )


@router.post("/flashcards/generate", response_model=List[GeneratedFlashcardItem], dependencies=[Depends(rate_limit("ai"))])
async def generate_flashcards(
    body: FlashcardGenerateRequest,
    request: Request,
    idempotency_key: Optional[str] = Header(None, alias="Idempotency-Key"),
    user_id: Optional[str] = Depends(get_optional_studio_user_id),
    db: Session = Depends(get_db),
):
    """Extract key flashcards from text.
    Returns 503 if AI is not configured.
    """
    return await _run_guarded_ai_route(
        operation_type="flashcards",
        idemp_op="ai_flashcards",
        request_payload=body.model_dump(),
        request=request,
        idempotency_key=idempotency_key,
        user_id=user_id,
        db=db,
        runner=lambda: ai_service.generate_flashcards(text=body.text, count=body.count, return_usage=True),
        serialize_fn=lambda items: [item.model_dump(mode="json") for item in items],
    )


@router.post("/interview/evaluate", response_model=AnswerFeedbackResponse, dependencies=[Depends(rate_limit("ai"))])
async def evaluate_interview_answer(
    body: EvaluateAnswerRequest,
    request: Request,
    idempotency_key: Optional[str] = Header(None, alias="Idempotency-Key"),
    user_id: Optional[str] = Depends(get_optional_studio_user_id),
    db: Session = Depends(get_db),
):
    """Evaluate candidate interview answer against rubrics.
    Returns 503 if AI is not configured.
    """
    return await _run_guarded_ai_route(
        operation_type="interview_evaluate",
        idemp_op="ai_interview_evaluate",
        request_payload=body.model_dump(),
        request=request,
        idempotency_key=idempotency_key,
        user_id=user_id,
        db=db,
        runner=lambda: ai_service.evaluate_answer(
            question_title=body.questionTitle,
            question_prompt=body.questionPrompt,
            answer_text=body.answerText,
            rubrics=body.rubrics,
            return_usage=True,
        ),
        serialize_fn=lambda r: r.model_dump(mode="json"),
    )
