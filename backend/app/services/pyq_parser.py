from collections import Counter
import io
import re
from typing import Any, Dict, List, Optional, Tuple

from pypdf import PdfReader
from pypdf.errors import PdfReadError

from app.core.config import settings

MAX_PDF_BYTES = settings.max_pdf_mb * 1024 * 1024
MAX_PDF_PAGES = 80
MAX_EXTRACTED_CHARS = max(50000, settings.MAX_EXTRACTED_TEXT_CHARS)
MIN_MEANINGFUL_CHARS_TOTAL = 40
MIN_MEANINGFUL_CHARS_PER_PAGE = 25

COMMAND_WORDS = [
    ("differentiate", "Differentiate"),
    ("distinguish", "Differentiate"),
    ("compare", "Compare"),
    ("contrast", "Compare"),
    ("construct", "Construct"),
    ("draw", "Construct"),
    ("build", "Construct"),
    ("design", "Construct"),
    ("derive", "Derive"),
    ("prove", "Prove"),
    ("show that", "Prove"),
    ("verify", "Prove"),
    ("analyse", "Analyse"),
    ("analyze", "Analyse"),
    ("evaluate", "Analyse"),
    ("justify", "Justify"),
    ("explain", "Explain"),
    ("describe", "Explain"),
    ("elaborate", "Explain"),
    ("illustrate", "Explain"),
    ("define", "Define"),
    ("state", "Define"),
    ("what is", "Define"),
    ("what are", "Define"),
    ("solve", "Solve"),
    ("compute", "Solve"),
    ("calculate", "Solve"),
    ("find", "Solve"),
    ("evaluate", "Solve"),
    ("discuss", "Discuss"),
]

QUESTION_START_RE = re.compile(
    r"^\s*(?:(?:Q(?:uestion)?\s*\.?\s*)(\d{1,2})[.)]?(?:\s*\(([a-z0-9ivx]+)\))?|(?:(\d{1,2})[.)]\s+(?:\(([a-z0-9ivx]+)\)\s*)?))(.*)$",
    re.IGNORECASE,
)
SUBQUESTION_START_RE = re.compile(
    r"^\s*(?:\(([a-z]|i{1,4}|iv|v)\)|([a-z])[.)])\s+(.+)$",
    re.IGNORECASE,
)
MARKS_PATTERNS = [
    re.compile(r"[\[\(]\s*(\d{1,2})\s*(?:marks?|pts?|m)\s*[\]\)]", re.IGNORECASE),
    re.compile(r"[\[\(]\s*\d{1,2}\s*(?:\+\s*\d{1,2})+\s*=\s*(\d{1,2})\s*(?:marks?|m)?\s*[\]\)]", re.IGNORECASE),
    re.compile(r"(?:max(?:imum)?\s+)?marks?\s*[:=-]\s*(\d{1,2})\b", re.IGNORECASE),
    re.compile(r"\[\s*(\d{1,2})\s*\]\s*$"),
    re.compile(r"\(\s*(\d{1,2})\s*\)\s*$"),
]
PAGE_NOISE_RE = re.compile(
    r"^\s*(?:page\s*\d+(?:\s*(?:of|/)\s*\d+)?|[-–—]?\s*\d{1,3}\s*[-–—]?|p\.?\s*\d+|p\.?\s*t\.?\s*o\.?)\s*$",
    re.IGNORECASE,
)
HEADER_BOILERPLATE_RE = re.compile(
    r"^(?:section\s*[-:]?\s*[a-d]|part\s*[-:]?\s*[a-d]|time\s*[:\-]|max(?:imum)?\s*marks|instructions?\s*:|note\s*:|attempt\s+any|all\s+questions)",
    re.IGNORECASE,
)


def _normalize_for_header_footer(line: str) -> str:
    # Collapse digits so "Page 1" / "Page 2" match as repeated headers/footers
    return re.sub(r"\d+", "#", re.sub(r"\s+", " ", line.strip().lower()))


def strip_headers_and_footers(pages: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """Remove bare page numbers and lines repeated across >= 40% of pages (headers/footers)."""
    if not pages:
        return pages

    line_doc_freq: Counter[str] = Counter()
    page_count = len(pages)

    for page in pages:
        lines = [ln.strip() for ln in page["text"].splitlines() if ln.strip()]
        # Headers/footers typically sit in top 3 or bottom 3 lines
        edge_lines = lines[:3] + (lines[-3:] if len(lines) > 3 else [])
        unique_norms = {_normalize_for_header_footer(ln) for ln in edge_lines if len(ln) <= 120}
        for norm in unique_norms:
            line_doc_freq[norm] += 1

    repeated_threshold = max(2, int(page_count * 0.4 + 0.5)) if page_count >= 3 else 999
    repeated_norms = {norm for norm, cnt in line_doc_freq.items() if cnt >= repeated_threshold}

    cleaned_pages: List[Dict[str, Any]] = []
    for page in pages:
        kept: List[str] = []
        raw_lines = page["text"].splitlines()
        for raw_line in raw_lines:
            stripped = raw_line.strip()
            if not stripped:
                continue
            if PAGE_NOISE_RE.match(stripped):
                continue
            if len(stripped) <= 120 and _normalize_for_header_footer(stripped) in repeated_norms:
                continue
            kept.append(stripped)
        joined = "\n".join(kept)
        cleaned_pages.append({
            "pageNumber": page["pageNumber"],
            "text": joined,
            "charCount": len(re.sub(r"\s+", "", joined)),
        })
    return cleaned_pages


def extract_metadata_hints(text: str, filename: str) -> Dict[str, Any]:
    """Extract only evidence-backed metadata hints (year, paperCode, examType)."""
    combined = f"{filename}\n{text[:2000]}"

    year_match = re.search(r"(?<!\d)(199\d|20[0-3]\d)(?!\d)", filename)
    if not year_match:
        # Look for explicit year labels in header text
        labeled = re.search(
            r"(?:exam(?:ination)?|nov|dec|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|summer|winter)\s*[-/,:\s]*(?<!\d)(199\d|20[0-3]\d)(?!\d)",
            text[:2000],
            re.IGNORECASE,
        )
        year_match = labeled

    exam_year = int(year_match.group(1)) if year_match else None

    code_match = re.search(
        r"(?<![A-Za-z0-9])([A-Z]{2,5}[-\s]?\d{3,5}[A-Z]?)(?![A-Za-z0-9])",
        combined,
    )
    paper_code = code_match.group(1).strip() if code_match else None

    lower_header = combined.lower()
    exam_type: Optional[str] = None
    if "supplementary" in lower_header or "backlog" in lower_header or "reappear" in lower_header:
        exam_type = "Supplementary"
    elif "regular" in lower_header:
        exam_type = "Regular"

    return {
        "examYear": exam_year,
        "paperCode": paper_code,
        "examType": exam_type,
    }


def extract_pdf_pages_pypdf(file_bytes: bytes, filename: str) -> Dict[str, Any]:
    """Transiently extract text from PDF bytes using pypdf without touching disk or DB."""
    if len(file_bytes) > MAX_PDF_BYTES:
        raise ValueError(f"PDF '{filename}' exceeds maximum file size limit of {settings.max_pdf_mb} MB.")
    if not file_bytes.lstrip().startswith(b"%PDF-"):
        raise ValueError(f"File '{filename}' does not have a valid PDF signature.")

    try:
        reader = PdfReader(io.BytesIO(file_bytes))
    except PdfReadError as exc:
        raise ValueError(f"Could not read PDF '{filename}': {exc}") from exc
    except Exception as exc:
        raise ValueError(f"Invalid or corrupted PDF '{filename}'.") from exc

    if reader.is_encrypted:
        try:
            # Attempt empty-password decrypt; otherwise flag cleanly
            res = reader.decrypt("")
            if res == 0:
                return {
                    "status": "encrypted",
                    "error": f"'{filename}' is password-protected. Unlock the PDF before uploading.",
                    "pageCount": len(reader.pages),
                    "pages": [],
                    "metadataHints": extract_metadata_hints("", filename),
                }
        except Exception:
            return {
                "status": "encrypted",
                "error": f"'{filename}' is encrypted or password-protected.",
                "pageCount": 0,
                "pages": [],
                "metadataHints": extract_metadata_hints("", filename),
            }

    total_pages = len(reader.pages)
    if total_pages == 0:
        return {
            "status": "error",
            "error": f"'{filename}' contains zero pages.",
            "pageCount": 0,
            "pages": [],
            "metadataHints": extract_metadata_hints("", filename),
        }
    if total_pages > MAX_PDF_PAGES:
        raise ValueError(
            f"'{filename}' has {total_pages} pages, exceeding the per-file limit of {MAX_PDF_PAGES} pages."
        )

    raw_pages: List[Dict[str, Any]] = []
    running_chars = 0
    for idx, page in enumerate(reader.pages, start=1):
        try:
            txt = page.extract_text() or ""
        except Exception:
            txt = ""
        running_chars += len(txt)
        if running_chars > MAX_EXTRACTED_CHARS:
            raise ValueError(
                f"'{filename}' extracted text exceeds safe processing cap ({MAX_EXTRACTED_CHARS} chars)."
            )
        raw_pages.append({
            "pageNumber": idx,
            "text": txt,
        })

    cleaned_pages = strip_headers_and_footers(raw_pages)
    total_meaningful = sum(
        len(re.findall(r"[A-Za-z0-9]", p["text"])) for p in cleaned_pages
    )

    if total_meaningful < MIN_MEANINGFUL_CHARS_TOTAL or (
        total_pages > 0 and (total_meaningful / total_pages) < MIN_MEANINGFUL_CHARS_PER_PAGE
    ):
        return {
            "status": "scanned",
            "error": (
                f"'{filename}' appears to be a scanned or image-based PDF (insufficient selectable text extracted). "
                "Automatic text extraction is unavailable without OCR; other digital PDFs can still be analysed."
            ),
            "pageCount": total_pages,
            "pages": cleaned_pages,
            "metadataHints": extract_metadata_hints("", filename),
        }

    first_text = "\n".join(p["text"] for p in cleaned_pages[:2])
    return {
        "status": "extracted",
        "error": None,
        "pageCount": total_pages,
        "pages": cleaned_pages,
        "metadataHints": extract_metadata_hints(first_text, filename),
    }


def _detect_marks(text: str) -> Tuple[Optional[int], str]:
    for pat in MARKS_PATTERNS:
        m = pat.search(text)
        if m:
            try:
                val = int(m.group(1))
                if 1 <= val <= 50:
                    cleaned = pat.sub("", text).strip()
                    return val, cleaned
            except (TypeError, ValueError):
                continue
    return None, text


def _detect_command_word(text: str) -> Optional[str]:
    lower = text.lower().strip()
    opening = " ".join(lower.split()[:8])
    for needle, canonical in COMMAND_WORDS:
        if re.search(rf"^(?:to\s+|please\s+)?{re.escape(needle)}\b", opening):
            return canonical
    for needle, canonical in COMMAND_WORDS:
        if re.search(rf"\b{re.escape(needle)}\b", opening):
            return canonical
    for needle, canonical in COMMAND_WORDS:
        if re.search(rf"\b{re.escape(needle)}\b", lower):
            return canonical
    return None


def _detect_question_type(text: str, marks: Optional[int], has_sub: bool) -> str:
    lower = text.lower()
    if re.search(r"\(\s*[a-d]\s*\).*?\(\s*[b-d]\s*\)", lower, re.DOTALL) and marks in (None, 1, 2):
        return "MCQ"
    if any(w in lower for w in ("derive ", "derivation", "obtain an expression", "prove that", "show that")):
        return "Derivation"
    if any(w in lower for w in ("compare", "differentiate", "distinguish", "contrast", "vs ", "versus")):
        return "Comparison"
    if any(w in lower for w in ("construct", "draw ", "avl tree", "b-tree", "b+ tree", "trace ", "build a ")):
        return "Construction"
    if any(w in lower for w in ("algorithm", "pseudocode", "write a program", "write a function", "complexity")):
        return "Algorithm"
    if any(w in lower for w in ("calculate", "compute", "solve", "find the value", "numerical", "evaluate the")):
        return "Numerical"
    if marks is not None and marks <= 3 and len(text) < 220 and not has_sub:
        return "Short answer"
    if marks is not None and marks >= 6:
        return "Long answer"
    if any(w in lower for w in ("explain", "define", "what is", "discuss", "describe", "short note")):
        return "Theory"
    return "Other"


def _normalise_question_text(raw: str) -> str:
    txt = re.sub(r"\s+", " ", raw).strip()
    txt = re.sub(r"^(?:Q(?:uestion)?\s*\.?\s*\d{1,2}\s*(?:\([a-z0-9]+\))?[.):]?|\d{1,2}[.)]\s*)", "", txt, flags=re.IGNORECASE).strip()
    return txt


def has_real_question(questions: List[Dict[str, Any]]) -> bool:
    """False when the text layer is only a watermark or stray marks, as in many scanned papers."""
    return any(len(re.findall(r"\b[A-Za-z][a-z]{2,}\b", q["normalisedText"])) >= 2 for q in questions)


def pages_from_scanned_questions(items: List[Any]) -> List[Dict[str, Any]]:
    """Turn questions the AI read from page images into page text for parse_questions_from_pages."""
    pages: Dict[int, List[str]] = {}
    for idx, item in enumerate(items[:200], start=1):
        if not isinstance(item, dict):
            continue
        text = re.sub(r"\s+", " ", str(item.get("text") or "")).strip()[:3000]
        if len(text) < 5:
            continue
        number = re.search(r"\d{1,2}", str(item.get("questionNumber") or ""))
        part = re.search(r"[a-z]{1,4}", str(item.get("part") or "").lower())
        marks = item.get("marks")
        page = item.get("pageNumber")
        line = f"Q{number.group() if number else min(idx, 99)}" + (f"({part.group()})" if part else ".") + f" {text}"
        if isinstance(marks, int) and 1 <= marks <= 50:
            line += f" [{marks} marks]"
        pages.setdefault(page if isinstance(page, int) and page >= 1 else 1, []).append(line)
    return [{"pageNumber": n, "text": "\n".join(pages[n])} for n in sorted(pages)]


def parse_questions_from_pages(
    pages: List[Dict[str, Any]],
    source_doc_id: str,
    filename: str,
    exam_year: Optional[int] = None,
) -> List[Dict[str, Any]]:
    """Identify individual questions & multi-page continuations while preserving original wording."""
    blocks: List[Dict[str, Any]] = []
    current: Optional[Dict[str, Any]] = None

    for page in pages:
        page_num = page["pageNumber"]
        lines = [ln.strip() for ln in page.get("text", "").splitlines() if ln.strip()]
        for line in lines:
            if HEADER_BOILERPLATE_RE.match(line):
                continue
            if re.match(r"^(?:OR|or)$", line):
                continue

            q_match = QUESTION_START_RE.match(line)
            if q_match:
                if current and len(current["lines"]) > 0:
                    blocks.append(current)
                q_num = q_match.group(1) or q_match.group(3)
                sub_lbl = q_match.group(2) or q_match.group(4)
                rest = (q_match.group(5) or "").strip()
                current = {
                    "questionNumber": f"Q{q_num}" + (f"({sub_lbl})" if sub_lbl else ""),
                    "pageNumber": page_num,
                    "lines": [line],
                    "hasSubQuestions": bool(sub_lbl),
                    "subLabels": [sub_lbl] if sub_lbl else [],
                }
                if not rest:
                    continue
                continue

            sub_match = SUBQUESTION_START_RE.match(line)
            if sub_match and current:
                lbl = sub_match.group(1) or sub_match.group(2)
                current["hasSubQuestions"] = True
                if lbl:
                    current["subLabels"].append(lbl)
                current["lines"].append(line)
                continue

            # Continuation line across same page OR next page belongs to active question
            if current:
                current["lines"].append(line)

    if current and len(current["lines"]) > 0:
        blocks.append(current)

    questions: List[Dict[str, Any]] = []
    for idx, blk in enumerate(blocks):
        original_text = "\n".join(blk["lines"]).strip()
        if len(original_text) < 12:
            continue

        inline_sub = bool(re.search(r"\(\s*[a-d]\s*\)\s+[\s\S]+\(\s*[b-d]\s*\)\s+", original_text, re.IGNORECASE))
        has_sub = blk["hasSubQuestions"] or inline_sub

        marks, text_without_marks = _detect_marks(original_text)
        normalised = _normalise_question_text(text_without_marks)
        cmd = _detect_command_word(normalised)
        q_type = _detect_question_type(normalised, marks, has_sub)

        confidence = "high"
        if len(normalised) < 25:
            confidence = "low"
        elif marks is None and cmd is None:
            confidence = "medium"

        questions.append({
            # The id field holds 120 characters, and a document id alone can fill that.
            "id": f"pyq_q_{source_doc_id[-100:]}_{idx + 1}",
            "sourceDocId": source_doc_id,
            "sourceFilename": filename,
            "pageNumber": blk["pageNumber"],
            "questionNumber": blk["questionNumber"],
            "originalText": original_text,
            "normalisedText": normalised or original_text,
            "examYear": exam_year,
            "marks": marks,
            "questionType": q_type,
            "commandWord": cmd,
            "hasSubQuestions": has_sub,
            "extractionConfidence": confidence,
            "topicConfidence": "low",
        })

    return questions
