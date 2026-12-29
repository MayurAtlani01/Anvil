"""PDF pages with formulas, and scanned pages, are read by the AI from the page itself.

The text layer of a PDF holds a formula as loose symbols: the parts of a fraction, a matrix or an
integral come out in the wrong order and away from their question. The AI sees the page as printed
and writes each formula as LaTeX between $ signs.
"""
import io
import logging
import re
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from fastapi import HTTPException
from pypdf import PdfReader
from sqlalchemy.orm import Session

from app.core.observability import request_id_ctx
from app.services.ai_quota_service import reconcile_ai_quota, reserve_ai_quota
from app.services.ai_service import ai_service, empty_usage
from app.services.pyq_parser import pages_from_scanned_questions

logger = logging.getLogger("anvil.formulas")

# The AI looks at every page, and real papers are short.
MAX_AI_PAGES = 12

# Fonts that programs use for formulas only. Symbol and CMSY are left out: they also draw list bullets.
_MATH_FONT_RE = re.compile(
    r"CMMI|CMEX|LMMath|LatinModernMath|KaTeX_(?:Math|Size)|MathJax_(?:Math|Size)|MJX|CambriaMath|"
    r"STIX\w*Math|XITSMath|MT-?Extra|EuclidExtra|AsanaMath|NewCMMath",
    re.IGNORECASE,
)
_MATH_SIGNS_RE = re.compile("[\u2200-\u220f\u2211\u221a-\u222e\u2248\u2260-\u2265\U0001d400-\U0001d7ff\uf0e5-\uf0fe]")
_MIN_MATH_SIGNS = 3


def _font_names(resources: Any, depth: int = 0) -> List[str]:
    resources = resources.get_object() if resources is not None else None
    if not resources:
        return []
    names: List[str] = []
    if resources.get("/Font"):
        names = [str(font.get_object().get("/BaseFont", "")) for font in resources["/Font"].get_object().values()]
    if depth < 2 and resources.get("/XObject"):
        for item in resources["/XObject"].get_object().values():
            item = item.get_object()
            if item.get("/Subtype") == "/Form":
                names += _font_names(item.get("/Resources"), depth + 1)
    return names


def has_formulas(pdf_bytes: bytes, pages: List[Dict[str, Any]]) -> bool:
    """Whether a PDF with readable text also has formulas, which that text would garble."""
    if sum(len(_MATH_SIGNS_RE.findall(p.get("text") or "")) for p in pages) >= _MIN_MATH_SIGNS:
        return True
    try:
        for page in PdfReader(io.BytesIO(pdf_bytes)).pages:
            if any(_MATH_FONT_RE.search(name.replace(" ", "")) for name in _font_names(page.get("/Resources"))):
                return True
    except Exception as exc:  # A broken font entry must not stop the upload.
        logger.info("Fonts could not be checked: %s", type(exc).__name__)
    return False


def _pages_from_notes(items: List[Any]) -> List[Dict[str, Any]]:
    pages = []
    for item in items[:MAX_AI_PAGES]:
        text = str(item.get("text") or "").strip() if isinstance(item, dict) else ""
        if text:
            number = item.get("pageNumber")
            pages.append({
                "pageNumber": number if isinstance(number, int) and number >= 1 else len(pages) + 1,
                "text": text[:12000],
            })
    return pages


async def read_pages_with_ai(
    pdf_bytes: bytes,
    db: Session,
    *,
    as_questions: bool = True,
    user_id: Optional[str] = None,
    workspace_id: Optional[str] = None,
    client_ip: Optional[str] = None,
) -> List[Dict[str, Any]]:
    """Page texts written by the AI, or [] when it could not read them. Raises only when the quota is used up."""
    if (ai_service.provider or "gemini").lower() != "gemini" or not (ai_service.api_key or "").strip():
        return []
    ledger = reserve_ai_quota(
        db=db,
        operation_type="ocr",
        provider=ai_service.provider,
        model=ai_service.model,
        user_id=user_id,
        workspace_id=workspace_id,
        client_ip_hash=client_ip,
        request_id=request_id_ctx.get("-"),
    )
    started = datetime.now(timezone.utc)
    pages: List[Dict[str, Any]] = []
    usage = empty_usage()
    try:
        if as_questions:
            items, usage = await ai_service.read_scanned_paper(pdf_bytes)
            pages = pages_from_scanned_questions(items)
        else:
            items, usage = await ai_service.read_pdf_pages(pdf_bytes)
            pages = _pages_from_notes(items)
    except HTTPException as exc:
        logger.warning("The AI could not read the pages: %s", exc.detail)
    finally:
        reconcile_ai_quota(
            db,
            ledger.id,
            success=bool(pages),
            processing_ms=int((datetime.now(timezone.utc) - started).total_seconds() * 1000),
            input_tokens=usage.get("input_tokens"),
            output_tokens=usage.get("output_tokens"),
            total_tokens=usage.get("total_tokens"),
        )
    return pages
