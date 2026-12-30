from collections import Counter
import re
from typing import Any, List, Literal, Optional, Tuple
import unicodedata
from pydantic import BaseModel, Field

from app.schemas.resume import (
    CandidateExperience,
    CandidateProject,
    CandidateSkill,
    ResumeBaseModel,
    ResumeEvidence,
    ResumeObservation,
    SkillCategory,
)
from app.schemas.resume_ai import ResumeAIAnalysisDraft

_WHITESPACE_RE = re.compile(r"\s+")
_HYPHEN_WRAP_SPACE_RE = re.compile(r"(?<=[A-Za-z0-9])-\s+(?=[a-z0-9])")
_UNICODE_HYPHENS = ("\u2010", "\u2011")
_STOPWORDS = frozenset(
    {
        "a", "an", "the", "and", "or", "of", "in", "on", "for", "with", "to", "by",
        "at", "from", "as", "is", "are", "was", "were", "be", "that", "this", "it",
        "i",
    }
)
_SINGLE_CHAR_TECH_TOKENS = frozenset({"c", "r"})
_CONTENT_TOKEN_RE = re.compile(
    r"[$€£]?\d+(?:[.,]\d+)?%?(?:[A-Za-z]+)?|\.[A-Za-z0-9]+|[A-Za-z0-9][A-Za-z0-9+#._-]*"
)
_CANONICAL_SKILL_ALIASES: dict[str, tuple[str, ...]] = {
    "express.js": ("express", "expressjs", "express.js"),
    "express": ("express", "expressjs", "express.js"),
    "expressjs": ("express", "expressjs", "express.js"),
    "react.js": ("react", "reactjs", "react.js"),
    "react": ("react", "reactjs", "react.js"),
    "reactjs": ("react", "reactjs", "react.js"),
    "vue.js": ("vue", "vuejs", "vue.js"),
    "vue": ("vue", "vuejs", "vue.js"),
    "vuejs": ("vue", "vuejs", "vue.js"),
    "angular.js": ("angular", "angularjs", "angular.js"),
    "angular": ("angular", "angularjs", "angular.js"),
    "angularjs": ("angular", "angularjs", "angular.js"),
    "node.js": ("node.js", "nodejs"),
    "nodejs": ("node.js", "nodejs"),
    "next.js": ("next.js", "nextjs"),
    "nextjs": ("next.js", "nextjs"),
    "nest.js": ("nest.js", "nestjs"),
    "nestjs": ("nest.js", "nestjs"),
    "three.js": ("three.js", "threejs"),
    "threejs": ("three.js", "threejs"),
    "jwt": ("jwt", "jwt authentication", "jwt auth", "json web token", "json web tokens"),
    "jwt auth": ("jwt", "jwt authentication", "jwt auth", "json web token", "json web tokens"),
    "jwt authentication": ("jwt", "jwt authentication", "jwt auth", "json web token", "json web tokens"),
    "json web token": ("jwt", "jwt authentication", "jwt auth", "json web token", "json web tokens"),
    "json web tokens": ("jwt", "jwt authentication", "jwt auth", "json web token", "json web tokens"),
    "oauth": ("oauth", "oauth2", "oauth authentication"),
    "oauth2": ("oauth2", "oauth", "oauth authentication"),
    "oauth authentication": ("oauth2", "oauth", "oauth authentication"),
    "rest api": ("rest api", "rest apis", "restful api", "restful apis"),
    "rest apis": ("rest api", "rest apis", "restful api", "restful apis"),
    "restful api": ("rest api", "rest apis", "restful api", "restful apis"),
    "restful apis": ("rest api", "rest apis", "restful api", "restful apis"),
    "javascript": (
        "javascript",
        "javascript (es6+)",
        "javascript es6+",
        "javascript (es6)",
        "javascript es6",
        "ecmascript",
    ),
    "javascript (es6+)": (
        "javascript",
        "javascript (es6+)",
        "javascript es6+",
        "javascript (es6)",
        "javascript es6",
        "ecmascript",
        "es6+",
    ),
    "javascript es6+": (
        "javascript",
        "javascript (es6+)",
        "javascript es6+",
        "javascript (es6)",
        "javascript es6",
        "ecmascript",
        "es6+",
    ),
    "javascript (es6)": (
        "javascript",
        "javascript (es6+)",
        "javascript es6+",
        "javascript (es6)",
        "javascript es6",
        "ecmascript",
    ),
    "javascript es6": (
        "javascript",
        "javascript (es6+)",
        "javascript es6+",
        "javascript (es6)",
        "javascript es6",
        "ecmascript",
    ),
    "ecmascript": (
        "javascript",
        "javascript (es6+)",
        "javascript es6+",
        "javascript (es6)",
        "javascript es6",
        "ecmascript",
    ),
}
_CANONICAL_SKILL_KEY_MAP: dict[str, str] = {
    "express": "express.js",
    "expressjs": "express.js",
    "express.js": "express.js",
    "react": "react.js",
    "reactjs": "react.js",
    "react.js": "react.js",
    "vue": "vue.js",
    "vuejs": "vue.js",
    "vue.js": "vue.js",
    "angular": "angular",
    "angularjs": "angular",
    "angular.js": "angular",
    "node.js": "node.js",
    "nodejs": "node.js",
    "next.js": "next.js",
    "nextjs": "next.js",
    "nest.js": "nest.js",
    "nestjs": "nest.js",
    "three.js": "three.js",
    "threejs": "three.js",
    "jwt": "jwt authentication",
    "jwt auth": "jwt authentication",
    "jwt authentication": "jwt authentication",
    "json web token": "jwt authentication",
    "json web tokens": "jwt authentication",
    "oauth": "oauth2",
    "oauth2": "oauth2",
    "oauth authentication": "oauth2",
    "rest api": "rest apis",
    "rest apis": "rest apis",
    "restful api": "rest apis",
    "restful apis": "rest apis",
    "javascript": "javascript",
    "javascript (es6+)": "javascript",
    "javascript es6+": "javascript",
    "javascript (es6)": "javascript",
    "javascript es6": "javascript",
    "ecmascript": "javascript",
}
_SKILLS_HEADING_RE = re.compile(
    r"^\s*(?:(?:technical|core|key)\s+)?(?:skills(?:\s*(?:&|and)\s*tools)?|programming\s+languages|"
    r"languages|frameworks|technologies|tools(?:\s*(?:&|and)\s*technologies)?|tech\s+stack|core\s+competencies)\b[:\s]*$",
    re.IGNORECASE,
)
_PROJECTS_HEADING_RE = re.compile(
    r"^\s*(?:(?:technical|academic|personal|key|selected|featured)\s+)?projects?\b[:\s]*$",
    re.IGNORECASE,
)
_EXPERIENCE_HEADING_RE = re.compile(
    r"^\s*(?:(?:work|professional|relevant|internship)\s+experience|experience|employment|"
    r"internships?|open\s+source|research|cloud)\b[:\s]*$",
    re.IGNORECASE,
)
_HACKATHONS_HEADING_RE = re.compile(
    r"^\s*(?:hackathons(?:\s*(?:&|and)\s*leadership)?|leadership|"
    r"extracurricular(?:\s+activities)?|activities|volunteer(?:\s+experience)?|volunteering)\b[:\s]*$",
    re.IGNORECASE,
)
_PRACTICAL_HEADING_RE = re.compile(
    r"^\s*(?:(?:technical|academic|personal|key|selected|featured)\s+projects?|projects?|"
    r"(?:work|professional|relevant|internship)\s+experience|experience|employment|internships?|"
    r"hackathons(?:\s*(?:&|and)\s*leadership)?|leadership|achievements|open\s+source|research|cloud)\b[:\s]*$",
    re.IGNORECASE,
)
_COURSEWORK_HEADING_RE = re.compile(
    r"^\s*(?:relevant\s+)?coursework\b[:\s]*$",
    re.IGNORECASE,
)
_OTHER_SECTION_HEADING_RE = re.compile(
    r"^\s*(?:(?:professional\s+)?summary|profile|objective|education|certifications?|"
    r"awards|honors(?:\s*(?:&|and)\s*awards)?|achievements|publications)\b[:\s]*$",
    re.IGNORECASE,
)
_SECTION_BOUNDARY_HEADING_RE = re.compile(
    r"^\s*(?:(?:technical|core|key)\s+)?(?:skills|projects?|work\s+experience|professional\s+experience|"
    r"relevant\s+experience|internship\s+experience|experience|employment|education|"
    r"(?:professional\s+)?summary|profile|objective|certifications?|achievements|internships?|"
    r"hackathons(?:\s*(?:&|and)\s*leadership)?|leadership|honors(?:\s*(?:&|and)\s*awards)?|"
    r"awards|publications|coursework|relevant\s+coursework|extracurricular(?:\s+activities)?|activities)\b[:\s]*$",
    re.IGNORECASE,
)
_BULLET_LINE_RE = re.compile(
    r"^\s*(?:[-*•\x7f\u25a0\u25aa\u25cf\u25e6\u2023\u2043\uf0b7\uf0a7]|\d+\.)\s+\S+|^\s*\x7f+\S+",
    re.MULTILINE,
)
_BULLET_PREFIX_STRIP_RE = re.compile(
    r"^\s*(?:[-*•\x7f\u25a0\u25aa\u25cf\u25e6\u2023\u2043\uf0b7\uf0a7]+|\d+\.)\s*"
)
_BULLETED_NAMED_ENTRY_RE = re.compile(
    r"^\s*(?:[-*•\x7f\u25a0\u25aa\u25cf\u25e6\u2023\u2043\uf0b7\uf0a7]|\d+\.)\s+([A-Za-z][A-Za-z0-9._ -]{1,50}):\s+\S"
)
_PROJECT_SUBFIELD_LABELS = frozenset(
    {
        "tech stack", "stack", "technologies", "tools", "role", "contribution",
        "contributions", "outcome", "outcomes", "result", "results", "impact",
        "highlights", "features", "architecture", "deployment", "testing",
        "overview", "summary", "description", "github", "live", "demo", "link", "links",
    }
)
_DATE_TOKEN_RE = re.compile(r"\b(?:19|20)\d{2}\b")
_INLINE_SKILL_PREFIX_RE = re.compile(
    r"^\s*(?:[-*•]\s*)?(?:skills|technical\s+skills|core\s+skills|programming\s+languages|"
    r"languages|frameworks|technologies|tools|tech\s+stack|libraries|databases)\s*:\s*",
    re.IGNORECASE,
)
_EXPLICIT_LEARNING_LINE_RE = re.compile(
    r"^\s*(?:[-*•\x7f\u25a0\u25aa\u25cf\u25e6]\s*)?(?:currently\s+learning|learning)\s*:\s*(.+)$",
    re.IGNORECASE,
)
_IMPLEMENTATION_CONTEXT_RE = re.compile(
    r"\b(?:built|build|developed|develop|implemented|implement|created|create|designed|design|"
    r"architected|architect|deployed|deploy|engineered|maintained|wrote|authored|integrated|"
    r"configured|tested|optimized|using|used|with|via|project|app|api|apis|backend|frontend|"
    r"service|services|system|pipeline|module|endpoint|endpoints|database|authentication|middleware)\b",
    re.IGNORECASE,
)
_LEARNING_CONTEXT_RE = re.compile(
    r"\b(?:learning|currently\s+learning|studying|exploring|coursework|basics|beginner|introductory|foundation)\b",
    re.IGNORECASE,
)
_SKILL_CATEGORY_HINTS: dict[str, SkillCategory] = {
    "next.js": "framework",
    "nextjs": "framework",
    "react": "framework",
    "react.js": "framework",
    "express": "framework",
    "express.js": "framework",
    "fastapi": "framework",
    "storybook": "tool",
    "vitest": "tool",
    "cypress": "tool",
    "docker": "tool",
    "kubernetes": "tool",
    "typescript": "programming_language",
    "javascript": "programming_language",
    "javascript (es6+)": "programming_language",
    "python": "programming_language",
    "postgresql": "database",
    "mongodb": "database",
}

VerificationOutcome = Literal[
    "all_verified",
    "partially_verified",
    "none_verified",
    "no_evidence",
]


class EvidenceVerificationSummary(ResumeBaseModel):
    """Aggregate verification counts without exposing raw resume excerpts or PII."""

    total_evidence: int = Field(..., ge=0)
    verified_evidence: int = Field(..., ge=0)
    unverified_evidence: int = Field(..., ge=0)
    outcome: VerificationOutcome


class VerifiedAnalysisDraft(ResumeBaseModel):
    """Validated AI analysis draft paired with deterministic verification summary."""

    draft: ResumeAIAnalysisDraft
    verification_summary: EvidenceVerificationSummary


def normalize_for_evidence_match(text: str) -> str:
    """Normalize text with Unicode NFC, hyphen-wrap repair, collapsed whitespace, and casefolding.

    Preserves meaningful punctuation so paraphrased or altered syntax is not matched.
    """
    if not text:
        return ""
    nfc = unicodedata.normalize("NFC", text)
    for hyphen in _UNICODE_HYPHENS:
        nfc = nfc.replace(hyphen, "-")
    nfc = nfc.replace("\u00ad", "-")
    collapsed = _WHITESPACE_RE.sub(" ", nfc).strip()
    collapsed = _HYPHEN_WRAP_SPACE_RE.sub("-", collapsed)
    return collapsed.casefold()


def verify_quote(quote: str, normalized_resume_text: str) -> bool:
    """Return True only when the normalized quote is an exact substring of normalized resume text."""
    if not normalized_resume_text:
        return False
    normalized_quote = normalize_for_evidence_match(quote)
    if not normalized_quote:
        return False
    return normalized_quote in normalized_resume_text


class _VerificationTracker:
    def __init__(self, normalized_resume: str) -> None:
        self.normalized_resume = normalized_resume
        self.total = 0
        self.verified = 0
        self.unverified = 0

    def verify_value(self, value: Any) -> Any:
        if isinstance(value, ResumeEvidence):
            matched = verify_quote(value.quote, self.normalized_resume)
            self.total += 1
            if matched:
                self.verified += 1
            else:
                self.unverified += 1
            return value.model_copy(update={"is_verified": matched})

        if isinstance(value, BaseModel):
            updates: dict[str, Any] = {}
            for field_name in type(value).model_fields:
                current_val = getattr(value, field_name)
                next_val = self.verify_value(current_val)
                if next_val is not current_val:
                    updates[field_name] = next_val
            return value.model_copy(update=updates) if updates else value

        if isinstance(value, list):
            return [self.verify_value(item) for item in value]

        if isinstance(value, tuple):
            return tuple(self.verify_value(item) for item in value)

        if isinstance(value, dict):
            return {k: self.verify_value(v) for k, v in value.items()}

        return value

    def build_summary(self) -> EvidenceVerificationSummary:
        if self.total == 0:
            outcome: VerificationOutcome = "no_evidence"
        elif self.verified == self.total:
            outcome = "all_verified"
        elif self.verified > 0:
            outcome = "partially_verified"
        else:
            outcome = "none_verified"

        return EvidenceVerificationSummary(
            total_evidence=self.total,
            verified_evidence=self.verified,
            unverified_evidence=self.unverified,
            outcome=outcome,
        )


def _contains_term_with_boundary(text: str, term: str) -> bool:
    """Match a technology, claim phrase, or requirement name with token boundaries.

    Avoids substring false positives (e.g. 'Go' in 'Google', 'SQL' in 'NoSQL',
    'Python' in 'Pythonic', 'C' in 'Scala', 'R' in 'REST') while preserving
    special-character names such as 'C++', 'C#', 'Node.js', and '.NET'.
    """
    cleaned = term.strip()
    if not cleaned or not text:
        return False
    prefix = r"(?<![A-Za-z0-9_])" if re.match(r"^[A-Za-z0-9_]", cleaned) else r"(?<![A-Za-z0-9_.])"
    suffix = r"(?![A-Za-z0-9_+#])" if re.search(r"[A-Za-z0-9_+#]$", cleaned) else r"(?![A-Za-z0-9_])"
    pattern = rf"{prefix}{re.escape(cleaned)}{suffix}"
    return bool(re.search(pattern, text, re.IGNORECASE))


def _content_tokens(text: str) -> List[str]:
    """Extract ordered meaningful whole tokens including single-char tech IDs (C, R) and numbers."""
    tokens: List[str] = []
    for raw_tok in _CONTENT_TOKEN_RE.findall(text):
        tok = raw_tok.rstrip(".,;:!?").casefold()
        if not tok or tok in _STOPWORDS:
            continue
        if len(tok) >= 2 or tok.isdigit() or tok in _SINGLE_CHAR_TECH_TOKENS:
            tokens.append(tok)
    return tokens


def _is_ordered_token_subsequence(claim_tokens: List[str], quote_tokens: List[str]) -> bool:
    """Return True if all claim_tokens appear in quote_tokens in order (respecting multiplicity)."""
    if not claim_tokens or len(claim_tokens) > len(quote_tokens):
        return False
    idx = 0
    for q_tok in quote_tokens:
        if q_tok == claim_tokens[idx]:
            idx += 1
            if idx == len(claim_tokens):
                return True
    return False


def _claim_supported_by_quotes(claim: str, verified_quotes: List[str]) -> bool:
    """Deterministically check whether a claim is fully supported by a single verified quote.

    Requires token boundaries on phrase matches and ordered whole-token matching
    for fallbacks; never uses unrestricted substrings or combines multiple quotes.
    """
    cleaned_claim = claim.strip()
    if not cleaned_claim or not verified_quotes:
        return False

    norm_claim = normalize_for_evidence_match(cleaned_claim)
    if not norm_claim:
        return False

    claim_tokens = _content_tokens(norm_claim)

    for quote in verified_quotes:
        norm_quote = normalize_for_evidence_match(quote)
        if not norm_quote:
            continue
        if _contains_term_with_boundary(norm_quote, norm_claim):
            return True

        if not claim_tokens:
            continue
        quote_tokens = _content_tokens(norm_quote)
        if _is_ordered_token_subsequence(claim_tokens, quote_tokens):
            return True

    return False


def _canonical_skill_variants(skill_name: str) -> List[str]:
    """Return deterministic canonical variants for a technical skill name."""
    cleaned = unicodedata.normalize("NFC", skill_name).strip()
    if not cleaned:
        return []
    key = normalize_for_evidence_match(cleaned)
    variants: List[str] = [cleaned]
    for alias in _CANONICAL_SKILL_ALIASES.get(key, ()):
        if alias not in [v.casefold() for v in variants]:
            variants.append(alias)
    return variants


def _skills_equivalent(skill_a: str, skill_b: str) -> bool:
    """Return True if two skill/topic strings refer to the same canonical technical skill."""
    key_a = normalize_for_evidence_match(skill_a)
    key_b = normalize_for_evidence_match(skill_b)
    if not key_a or not key_b:
        return False
    if key_a == key_b:
        return True
    variants_a = {normalize_for_evidence_match(v) for v in _canonical_skill_variants(skill_a)}
    variants_b = {normalize_for_evidence_match(v) for v in _canonical_skill_variants(skill_b)}
    return bool(variants_a & variants_b)


def _skill_quote_supports_name(skill_name: str, quote: str) -> bool:
    """Check whether a single verified quote genuinely supports a technical skill name.

    Preserves boundary integrity while allowing unambiguous technical aliases
    (e.g., Express.js <-> Express, React.js <-> React, JWT Authentication <-> JWT)
    and full unordered token coverage for multi-word skill names.
    """
    if not skill_name.strip() or not quote.strip():
        return False
    if _claim_supported_by_quotes(skill_name, [quote]):
        return True

    norm_quote = normalize_for_evidence_match(quote)
    if not norm_quote:
        return False

    for variant in _canonical_skill_variants(skill_name):
        if _claim_supported_by_quotes(variant, [quote]):
            return True

    claim_tokens = _content_tokens(normalize_for_evidence_match(skill_name))
    if len(claim_tokens) >= 2:
        quote_counts = Counter(_content_tokens(norm_quote))
        claim_counts = Counter(claim_tokens)
        if all(quote_counts[tok] >= count for tok, count in claim_counts.items()):
            return True

    return False


def _canonical_skill_key(skill_name: str) -> str:
    """Return canonical deduplication key uniting known technical aliases."""
    norm = normalize_for_evidence_match(skill_name)
    if not norm:
        return ""
    return _CANONICAL_SKILL_KEY_MAP.get(norm, norm)


def _segment_resume_sections(resume_text: str) -> List[tuple[str, str]]:
    """Segment extracted resume text into (section_category, normalized_text) blocks."""
    if not resume_text or not resume_text.strip():
        return []
    blocks: List[tuple[str, str]] = []
    current_category = "other"
    current_lines: List[str] = []
    saw_heading = False

    def flush() -> None:
        if current_lines:
            norm = normalize_for_evidence_match(" ".join(current_lines))
            if norm:
                blocks.append((current_category, norm))

    for line in resume_text.splitlines():
        if _SKILLS_HEADING_RE.match(line):
            flush()
            current_category = "skills"
            current_lines = []
            saw_heading = True
        elif _PROJECTS_HEADING_RE.match(line):
            flush()
            current_category = "projects"
            current_lines = []
            saw_heading = True
        elif _EXPERIENCE_HEADING_RE.match(line):
            flush()
            current_category = "experience"
            current_lines = []
            saw_heading = True
        elif _HACKATHONS_HEADING_RE.match(line):
            flush()
            current_category = "hackathons"
            current_lines = []
            saw_heading = True
        elif _COURSEWORK_HEADING_RE.match(line):
            flush()
            current_category = "coursework"
            current_lines = []
            saw_heading = True
        elif _OTHER_SECTION_HEADING_RE.match(line):
            flush()
            current_category = "other"
            current_lines = []
            saw_heading = True
        elif line.strip():
            current_lines.append(line.strip())

    flush()
    return blocks if saw_heading else []


def _quote_evidence_tier(quote: str, resume_text: str = "") -> str:
    """Classify a verified quote's actual evidence tier: 'practical', 'learning', or 'mention'.

    Inspects resume section context rather than trusting AI-supplied sourceSection labels.
    """
    cleaned = quote.strip()
    if not cleaned:
        return "mention"
    norm_quote = normalize_for_evidence_match(cleaned)
    if not norm_quote:
        return "mention"

    section_blocks = _segment_resume_sections(resume_text) if resume_text else []
    if section_blocks:
        matched_categories = {cat for cat, text in section_blocks if norm_quote in text}
        if matched_categories & {"projects", "experience", "hackathons"}:
            return (
                "mention"
                if _INLINE_SKILL_PREFIX_RE.match(cleaned)
                and not _IMPLEMENTATION_CONTEXT_RE.search(_INLINE_SKILL_PREFIX_RE.sub("", cleaned))
                else "practical"
            )
        if "coursework" in matched_categories:
            return "practical" if _IMPLEMENTATION_CONTEXT_RE.search(cleaned) else "learning"
        if "skills" in matched_categories:
            return "learning" if _LEARNING_CONTEXT_RE.search(cleaned) else "mention"
        if "other" in matched_categories:
            if _INLINE_SKILL_PREFIX_RE.match(cleaned):
                return "learning" if _LEARNING_CONTEXT_RE.search(cleaned) else "mention"
            if _LEARNING_CONTEXT_RE.search(cleaned):
                return "learning"
            if _IMPLEMENTATION_CONTEXT_RE.search(cleaned):
                return "practical"
            return "mention"

    if _INLINE_SKILL_PREFIX_RE.match(cleaned):
        return "learning" if _LEARNING_CONTEXT_RE.search(cleaned) else "mention"
    is_plain_list = cleaned.count(",") >= 1 and not _IMPLEMENTATION_CONTEXT_RE.search(cleaned)
    if is_plain_list:
        return "learning" if _LEARNING_CONTEXT_RE.search(cleaned) else "mention"
    if _LEARNING_CONTEXT_RE.search(cleaned) and not _IMPLEMENTATION_CONTEXT_RE.search(cleaned):
        return "learning"
    return "practical"


def _verified_skill_evidence(
    skill: CandidateSkill,
    resume_text: str = "",
) -> List[ResumeEvidence]:
    """Return verified evidence items whose quote supports skill.name for its claimed evidence tier."""
    allowed_tiers = (
        {"practical"}
        if skill.evidence_level == "demonstrated"
        else {"practical", "learning"}
        if skill.evidence_level == "partial"
        else {"practical", "learning", "mention"}
    )
    matched: List[ResumeEvidence] = []
    for ev in skill.supporting_evidence:
        if not ev.is_verified or not ev.quote.strip():
            continue
        if not _skill_quote_supports_name(skill.name, ev.quote):
            continue
        if skill.evidence_level in ("demonstrated", "partial"):
            if _quote_evidence_tier(ev.quote, resume_text) not in allowed_tiers:
                continue
        matched.append(ev)
    return matched


def _skill_has_verified_evidence(
    skill: CandidateSkill,
    resume_text: str = "",
) -> bool:
    """Return True only when a demonstrated/partial skill has tier-appropriate verified evidence.

    Skills listed at the 'mentioned' tier are never reported as having practical/learning
    usage evidence solely from a Skills-section listing.
    """
    if skill.evidence_level not in ("demonstrated", "partial"):
        return False
    return bool(_verified_skill_evidence(skill, resume_text))


def _verified_mention_evidence(skill: CandidateSkill) -> List[ResumeEvidence]:
    """Return verified quotes confirming the skill is explicitly listed/mentioned in the resume."""
    return [
        ev
        for ev in skill.supporting_evidence
        if ev.is_verified and ev.quote.strip() and _skill_quote_supports_name(skill.name, ev.quote)
    ]


def _skill_has_verified_mention(skill: CandidateSkill) -> bool:
    """Return True when the resume contains a verified excerpt explicitly naming the skill."""
    return bool(_verified_mention_evidence(skill))


def _deduplicate_evidence_items(items: List[ResumeEvidence]) -> List[ResumeEvidence]:
    seen: set[tuple[str, str, bool]] = set()
    unique: List[ResumeEvidence] = []
    for ev in items:
        key = (normalize_for_evidence_match(ev.quote), ev.source_section.strip().lower(), ev.is_verified)
        if key not in seen:
            seen.add(key)
            unique.append(ev)
    return unique


def _effective_skill_level(skill: CandidateSkill, resume_text: str = "") -> str:
    """Return effective skill level gated by verified, tier-appropriate resume evidence."""
    has_fabricated = any(not ev.is_verified for ev in skill.supporting_evidence)
    if skill.evidence_level == "demonstrated":
        if _verified_skill_evidence(skill, resume_text):
            return "demonstrated"
        partial_probe = skill.model_copy(update={"evidence_level": "partial"})
        if _verified_skill_evidence(partial_probe, resume_text):
            return "partial"
        return "mentioned"
    if skill.evidence_level == "partial":
        if _verified_skill_evidence(skill, resume_text):
            return "partial"
        return "mentioned"
    if not has_fabricated:
        for ev in skill.supporting_evidence:
            if (
                ev.is_verified
                and ev.quote.strip()
                and _skill_quote_supports_name(skill.name, ev.quote)
                and _quote_evidence_tier(ev.quote, resume_text) == "learning"
            ):
                return "partial"
    return "mentioned"


def _deduplicate_skills(
    skills: List[CandidateSkill],
    resume_text: str = "",
) -> List[CandidateSkill]:
    """Deduplicate skills by canonical equivalence, keeping strongest genuinely supported tier."""
    rank = {"demonstrated": 3, "partial": 2, "mentioned": 1}
    deduped: dict[str, CandidateSkill] = {}
    for skill in skills:
        key = _canonical_skill_key(skill.name)
        if not key:
            continue
        effective_level = _effective_skill_level(skill, resume_text)
        normalized_skill = skill.model_copy(update={"evidence_level": effective_level})
        has_supported_tier = (
            1
            if (
                effective_level in ("demonstrated", "partial")
                and bool(_verified_skill_evidence(normalized_skill, resume_text))
            )
            else 0
        )

        existing = deduped.get(key)
        if existing is None:
            deduped[key] = normalized_skill
            continue

        existing_supported = (
            1
            if (
                existing.evidence_level in ("demonstrated", "partial")
                and bool(_verified_skill_evidence(existing, resume_text))
            )
            else 0
        )
        existing_score = (
            existing_supported,
            rank.get(existing.evidence_level, 0),
            1 if normalize_for_evidence_match(existing.name) == key else 0,
            len(existing.name),
        )
        new_score = (
            has_supported_tier,
            rank.get(normalized_skill.evidence_level, 0),
            1 if normalize_for_evidence_match(normalized_skill.name) == key else 0,
            len(normalized_skill.name),
        )
        merged_ev = _deduplicate_evidence_items(
            [*existing.supporting_evidence, *normalized_skill.supporting_evidence]
        )
        winner = normalized_skill if new_score > existing_score else existing
        candidate = winner.model_copy(update={"supporting_evidence": merged_ev})
        final_level = _effective_skill_level(candidate, resume_text)
        deduped[key] = candidate.model_copy(update={"evidence_level": final_level})
    return list(deduped.values())


def _unique_non_empty_terms(items: List[str]) -> List[str]:
    seen: set[str] = set()
    unique: List[str] = []
    for item in items:
        cleaned = item.strip()
        key = cleaned.casefold()
        if cleaned and key not in seen:
            seen.add(key)
            unique.append(cleaned)
    return unique


def _project_name_anchors(name: str) -> List[str]:
    """Return candidate exact/primary project name anchors ordered from most specific to shortest."""
    cleaned = name.strip()
    if not cleaned:
        return []
    anchors = [cleaned]
    for sep in ("|", "—", "–", " - ", ":", "("):
        if sep in cleaned:
            prefix = cleaned.split(sep, 1)[0].strip()
            if len(prefix) >= 3 and prefix.casefold() not in [a.casefold() for a in anchors]:
                anchors.append(prefix)
    return anchors


def _extract_projects_section_lines(extracted_text: str) -> List[str]:
    """Extract raw lines belonging to the Projects section of the resume text."""
    if not extracted_text:
        return []
    lines = extracted_text.splitlines()
    start_idx: Optional[int] = None
    for idx, line in enumerate(lines):
        if _PROJECTS_HEADING_RE.match(line):
            start_idx = idx + 1
            break
    if start_idx is None:
        return []

    section_lines: List[str] = []
    for line in lines[start_idx:]:
        if _SECTION_BOUNDARY_HEADING_RE.match(line) and not _PROJECTS_HEADING_RE.match(line):
            break
        section_lines.append(line)
    return section_lines


def _is_header_like_project_line(line: str, prev_was_blank: bool) -> bool:
    stripped = line.strip()
    if not stripped or _BULLET_LINE_RE.match(line) or _BULLET_PREFIX_STRIP_RE.match(stripped):
        return False
    if len(stripped) > 100:
        return False
    if "|" in stripped or "—" in stripped or "–" in stripped or _DATE_TOKEN_RE.search(stripped):
        return True
    return prev_was_blank and not stripped.endswith(".") and stripped[0].isupper()


def _extract_project_block_raw_lines(
    project: CandidateProject,
    extracted_text: str,
    all_projects: Optional[List[CandidateProject]] = None,
) -> List[str]:
    """Extract raw lines belonging exclusively to project.name inside the Projects section."""
    section_lines = _extract_projects_section_lines(extracted_text)
    if not section_lines:
        return []

    target_anchors = _project_name_anchors(project.name)
    other_anchors: List[str] = []
    target_key = normalize_for_evidence_match(project.name)
    for other in all_projects or []:
        if normalize_for_evidence_match(other.name) != target_key:
            other_anchors.extend(_project_name_anchors(other.name))

    start_idx: Optional[int] = None
    fallback_idx: Optional[int] = None
    for idx, line in enumerate(section_lines):
        if not line.strip():
            continue
        matched_anchor = any(_contains_term_with_boundary(line, anchor) for anchor in target_anchors)
        if not matched_anchor:
            continue
        is_bullet_named = bool(_BULLETED_NAMED_ENTRY_RE.match(line))
        if not _BULLET_LINE_RE.match(line) or is_bullet_named:
            start_idx = idx
            break
        if fallback_idx is None:
            fallback_idx = idx
    if start_idx is None:
        start_idx = fallback_idx

    if start_idx is None:
        return []

    start_line = section_lines[start_idx]
    start_is_bullet_named = bool(_BULLETED_NAMED_ENTRY_RE.match(start_line))
    collected: List[str] = [start_line]
    prev_blank = False

    for line in section_lines[start_idx + 1 :]:
        if not line.strip():
            collected.append("")
            prev_blank = True
            continue

        if other_anchors and (
            _BULLETED_NAMED_ENTRY_RE.match(line) or not _BULLET_LINE_RE.match(line)
        ):
            if any(_contains_term_with_boundary(line, anchor) for anchor in other_anchors):
                if not any(_contains_term_with_boundary(line, anchor) for anchor in target_anchors):
                    break

        bullet_named = _BULLETED_NAMED_ENTRY_RE.match(line)
        if start_is_bullet_named and bullet_named:
            label = bullet_named.group(1).strip().casefold()
            if label not in _PROJECT_SUBFIELD_LABELS:
                break

        if not _BULLET_LINE_RE.match(start_line) and _is_header_like_project_line(line, prev_blank):
            if not any(_contains_term_with_boundary(line, anchor) for anchor in target_anchors):
                break

        collected.append(line)
        prev_blank = False

    return collected


def _group_project_coherent_units(raw_lines: List[str]) -> List[str]:
    """Group continuation lines with their own bullet or header without merging separate bullets."""
    units: List[str] = []
    current_parts: List[str] = []
    current_kind: Optional[str] = None
    prev_blank = False
    _standalone_bullet_sym = re.compile(r"^\s*[-*•\x7f\u25a0\u25aa\u25cf\u25e6\u2023\u2043\uf0b7\uf0a7]+\s*$")

    def flush() -> None:
        if current_parts:
            unit = " ".join(current_parts).strip()
            if unit:
                units.append(unit)

    for raw_line in raw_lines:
        stripped = raw_line.strip()
        if not stripped:
            prev_blank = True
            continue

        is_bullet_line = bool(_BULLET_LINE_RE.match(raw_line) or _standalone_bullet_sym.match(stripped))
        if is_bullet_line:
            flush()
            content = _BULLET_PREFIX_STRIP_RE.sub("", stripped).strip()
            current_parts = [content] if content else []
            current_kind = "bullet"
            prev_blank = False
            continue

        if not current_parts:
            current_parts = [stripped]
            current_kind = (
                "header"
                if ("|" in stripped or "—" in stripped or "–" in stripped or _DATE_TOKEN_RE.search(stripped))
                else "paragraph"
            )
            prev_blank = False
            continue

        if prev_blank:
            flush()
            current_parts = [stripped]
            current_kind = (
                "header"
                if ("|" in stripped or "—" in stripped or "–" in stripped or _DATE_TOKEN_RE.search(stripped))
                else "paragraph"
            )
            prev_blank = False
            continue

        if current_kind == "header":
            prev_tail = current_parts[-1][-1] if current_parts[-1] else ""
            if prev_tail in (",", "|", "/", "&", "-", ":"):
                current_parts.append(stripped)
            else:
                flush()
                current_parts = [stripped]
                current_kind = "paragraph"
        else:
            current_parts.append(stripped)
        prev_blank = False

    flush()
    return _unique_non_empty_terms(units)


def _extract_project_block_lines(
    project: CandidateProject,
    extracted_text: str,
    all_projects: Optional[List[CandidateProject]] = None,
) -> List[str]:
    """Extract coherent per-bullet/per-header evidence units for a specific project."""
    raw_lines = _extract_project_block_raw_lines(project, extracted_text, all_projects)
    return _group_project_coherent_units(raw_lines)


def _quote_matches_coherent_unit(
    raw_quote: str,
    norm_quote: str,
    unbulleted_quote: str,
    unit: str,
) -> bool:
    """Return True only when an AI quote is supported by a single coherent project unit."""
    norm_unit = normalize_for_evidence_match(unit)
    if not norm_unit:
        return False
    if norm_quote and norm_quote in norm_unit:
        return True
    if unbulleted_quote and unbulleted_quote in norm_unit:
        return True
    return _claim_supported_by_quotes(raw_quote, [unit])


def _project_evidence_pool(
    project: CandidateProject,
    extracted_text: str = "",
    all_projects: Optional[List[CandidateProject]] = None,
) -> tuple[List[str], List[ResumeEvidence], bool]:
    """Return (evidence_quotes, attributed_ai_evidence, has_verified_project_proof).

    Verifies AI-selected quotes against single coherent units inside the specific project's
    extracted block (when a Projects section exists) so cross-unit or cross-project quotes never leak.
    """
    verified_ev = [
        ev for ev in project.supporting_evidence if ev.is_verified and ev.quote.strip()
    ]
    projects_section_lines = _extract_projects_section_lines(extracted_text)

    if projects_section_lines:
        raw_block = _extract_project_block_raw_lines(project, extracted_text, all_projects)
        block_units = _group_project_coherent_units(raw_block)
        if not block_units:
            return [], [], False
        attributed_ev: List[ResumeEvidence] = []
        for ev in verified_ev:
            norm_q = normalize_for_evidence_match(ev.quote)
            unbulleted_q = normalize_for_evidence_match(
                _BULLET_PREFIX_STRIP_RE.sub("", ev.quote.strip())
            )
            if any(
                _quote_matches_coherent_unit(ev.quote, norm_q, unbulleted_q, unit)
                for unit in block_units
            ):
                attributed_ev.append(ev)

        pool = _unique_non_empty_terms([*(ev.quote for ev in attributed_ev), *block_units])
        return pool, attributed_ev, True

    target_anchors = _project_name_anchors(project.name)
    other_anchors: List[str] = []
    target_key = normalize_for_evidence_match(project.name)
    for other in all_projects or []:
        if normalize_for_evidence_match(other.name) != target_key:
            other_anchors.extend(_project_name_anchors(other.name))

    attributed_ev = []
    for ev in verified_ev:
        if extracted_text and _quote_evidence_tier(ev.quote, extracted_text) != "practical":
            continue
        if other_anchors:
            mentions_other = any(_contains_term_with_boundary(ev.quote, oa) for oa in other_anchors)
            mentions_self = any(_contains_term_with_boundary(ev.quote, ta) for ta in target_anchors)
            if mentions_other and not mentions_self:
                continue
        attributed_ev.append(ev)

    pool = _unique_non_empty_terms([ev.quote for ev in attributed_ev])
    return pool, attributed_ev, bool(attributed_ev)


def _extract_explicit_learning_skills(resume_text: str) -> List[CandidateSkill]:
    """Extract skills explicitly declared under 'Currently Learning:' lines as partial."""
    if not resume_text or not resume_text.strip():
        return []
    extracted: List[CandidateSkill] = []
    current_section = "Skills"
    for raw_line in resume_text.splitlines():
        stripped = raw_line.strip()
        if not stripped:
            continue
        if _SKILLS_HEADING_RE.match(raw_line) or _OTHER_SECTION_HEADING_RE.match(raw_line) or _PROJECTS_HEADING_RE.match(raw_line) or _EXPERIENCE_HEADING_RE.match(raw_line) or _HACKATHONS_HEADING_RE.match(raw_line):
            current_section = stripped.rstrip(":")
            continue
        match = _EXPLICIT_LEARNING_LINE_RE.match(stripped)
        if not match:
            continue
        items_text = match.group(1).strip()
        parts = re.split(r"\s*(?:,|/|&|\band\b)\s*", items_text, flags=re.IGNORECASE)
        for part in parts:
            term = part.strip(" .;:-")
            if not term or len(term) > 60:
                continue
            key = normalize_for_evidence_match(term)
            category = _SKILL_CATEGORY_HINTS.get(key, "other")
            extracted.append(
                CandidateSkill(
                    name=term,
                    category=category,
                    evidence_level="partial",
                    supporting_evidence=[
                        ResumeEvidence(
                            quote=stripped[:280],
                            source_section=current_section or "Skills",
                            is_verified=True,
                        )
                    ],
                )
            )
    return extracted


def _project_has_practical_work(
    pool: List[str],
    project: CandidateProject,
    attributed_ev: List[ResumeEvidence],
    resume_text: str,
) -> bool:
    """Return True when the isolated project block contains actual implementation evidence."""
    if not pool:
        return False
    for quote in pool:
        if _quote_evidence_tier(quote, resume_text) == "practical" and _IMPLEMENTATION_CONTEXT_RE.search(quote):
            return True
    if attributed_ev and any(
        _claim_supported_by_quotes(claim, pool)
        for claim in [*project.contributions, *project.outcomes]
    ):
        return True
    return False


def _reconcile_skills_with_project_evidence(
    skills: List[CandidateSkill],
    projects: List[CandidateProject],
    resume_text: str,
) -> List[CandidateSkill]:
    """Promote listed skills when verified project-scoped quotes canonically support them.

    Never overrides fabricated (is_verified=False) skill quotes and preserves Skills-only listings
    that do not appear inside any verified project block with practical evidence.
    """
    if not skills or not projects or not resume_text.strip():
        return skills

    project_evidence_cache: List[List[str]] = []
    for proj in projects:
        pool, attributed_ev, has_proof = _project_evidence_pool(proj, resume_text, projects)
        if has_proof and pool and _project_has_practical_work(pool, proj, attributed_ev, resume_text):
            project_evidence_cache.append(pool)

    if not project_evidence_cache:
        return skills

    updated: List[CandidateSkill] = []
    for skill in skills:
        if any(not ev.is_verified for ev in skill.supporting_evidence):
            updated.append(skill)
            continue
        if skill.evidence_level != "mentioned":
            updated.append(skill)
            continue

        matched_quotes: List[str] = []
        for pool in project_evidence_cache:
            for quote in pool:
                if (
                    _skill_quote_supports_name(skill.name, quote)
                    and _quote_evidence_tier(quote, resume_text) == "practical"
                ):
                    matched_quotes.append(quote)
                    break

        if matched_quotes:
            extra_ev = [
                ResumeEvidence(quote=q[:1000], source_section="Projects", is_verified=True)
                for q in _unique_non_empty_terms(matched_quotes)[:2]
            ]
            merged_ev = _deduplicate_evidence_items([*extra_ev, *skill.supporting_evidence])
            updated.append(
                skill.model_copy(
                    update={"evidence_level": "demonstrated", "supporting_evidence": merged_ev}
                )
            )
        else:
            updated.append(skill)

    return _deduplicate_skills(updated, resume_text)


def _skill_name_present_in_resume(skill_name: str, resume_text: str) -> bool:
    """Return True if skill_name or a canonical variant appears in resume_text with token boundaries."""
    variants = _canonical_skill_variants(skill_name)
    if not variants or not resume_text:
        return False
    normalized_source = _WHITESPACE_RE.sub(" ", unicodedata.normalize("NFC", resume_text)).strip()
    return any(_contains_term_with_boundary(normalized_source, v) for v in variants)


def _downgrade_unverified_skills(
    skills: list[CandidateSkill],
    resume_text: str,
) -> list[CandidateSkill]:
    """Remove absent skills, canonically deduplicate, and downgrade Skills-only or unrelated skills."""
    present_skills = [
        skill for skill in skills if _skill_name_present_in_resume(skill.name, resume_text)
    ]
    return _deduplicate_skills(present_skills, resume_text)


_HACKATHON_CANONICAL_SECTION = "HACKATHONS & LEADERSHIP"
_NAMED_HACKATHON_ENTRY_RE = re.compile(r"^[A-Z0-9][^:]{2,110}:\s+\S")


def _extract_hackathons_section_blocks(resume_text: str) -> List[tuple[str, List[str]]]:
    """Extract raw line blocks belonging to Hackathons & Leadership sections."""
    if not resume_text or not resume_text.strip():
        return []
    blocks: List[tuple[str, List[str]]] = []
    collecting = False
    current_label = _HACKATHON_CANONICAL_SECTION
    current_lines: List[str] = []

    for line in resume_text.splitlines():
        if _HACKATHONS_HEADING_RE.match(line):
            if collecting and current_lines:
                blocks.append((current_label, current_lines))
            raw_heading = line.strip().rstrip(":")
            current_label = (
                _HACKATHON_CANONICAL_SECTION
                if raw_heading.casefold() in ("hackathons & leadership", "hackathons and leadership")
                else (raw_heading or _HACKATHON_CANONICAL_SECTION)
            )
            current_lines = []
            collecting = True
            continue
        if collecting and _SECTION_BOUNDARY_HEADING_RE.match(line):
            blocks.append((current_label, current_lines))
            current_lines = []
            collecting = False
            continue
        if collecting:
            current_lines.append(line)

    if collecting and current_lines:
        blocks.append((current_label, current_lines))
    return blocks


def _join_wrapped_text(existing: str, addition: str) -> str:
    """Join continuation line onto existing unit while repairing hyphen line wraps."""
    if not existing:
        return addition
    if existing.endswith("-") and addition and (addition[0].islower() or addition[0].isdigit()):
        return f"{existing}{addition}"
    if existing.endswith("\u00ad") and addition and (addition[0].islower() or addition[0].isdigit()):
        return f"{existing[:-1]}{addition}"
    return f"{existing} {addition}"


def _looks_like_named_hackathon_entry(line: str) -> bool:
    """Return True if an unbulleted line begins a distinct named achievement entry."""
    stripped = line.strip()
    if not stripped or not stripped[0].isalnum():
        return False
    m = _NAMED_HACKATHON_ENTRY_RE.match(stripped)
    if m:
        prefix = stripped.split(":", 1)[0].strip().casefold()
        if not prefix.endswith(("http", "https")):
            return True
    return (
        stripped[0].isupper()
        and any(sep in stripped for sep in ("—", "–", "|"))
        and bool(_DATE_TOKEN_RE.search(stripped))
    )


def _group_hackathon_coherent_units(raw_lines: List[str]) -> List[str]:
    """Group continuation lines within a Hackathons & Leadership block without merging entries."""
    units: List[str] = []
    current = ""
    prev_blank = False

    def flush() -> None:
        nonlocal current
        if current.strip():
            units.append(current.strip())
        current = ""

    for raw_line in raw_lines:
        stripped = raw_line.strip()
        if not stripped:
            prev_blank = True
            continue

        if _BULLET_LINE_RE.match(raw_line):
            flush()
            content = _BULLET_PREFIX_STRIP_RE.sub("", stripped).strip()
            current = content
            prev_blank = False
            continue

        if not current:
            current = stripped
            prev_blank = False
            continue

        if prev_blank:
            flush()
            current = stripped
            prev_blank = False
            continue

        prev_ended_sentence = current.rstrip().endswith((".", "!", "?"))
        if _looks_like_named_hackathon_entry(stripped) and (
            prev_ended_sentence or not current.rstrip().endswith(("-", "\u00ad", ","))
        ):
            flush()
            current = stripped
        else:
            current = _join_wrapped_text(current, stripped)
        prev_blank = False

    flush()
    return _unique_non_empty_terms(units)


def _build_hackathon_observation(
    unit_quote: str,
    source_section: str = _HACKATHON_CANONICAL_SECTION,
) -> ResumeObservation:
    """Create a verified, non-fabricated strength observation from a source-backed entry."""
    clean_quote = _WHITESPACE_RE.sub(" ", unit_quote).strip()
    colon_idx = clean_quote.find(": ")
    if 4 <= colon_idx <= 120 and not clean_quote[:colon_idx].strip().casefold().endswith(
        ("http", "https")
    ):
        title = clean_quote[:colon_idx].strip()[:200]
        detail = clean_quote[colon_idx + 2 :].strip()
        description = (
            detail
            if len(detail) >= 5
            else f'Verified highlight from {source_section}: "{clean_quote}"'
        )
    else:
        first_sentence = clean_quote.split(". ", 1)[0].strip()
        title = (first_sentence or clean_quote)[:160]
        description = f'Verified highlight from {source_section}: "{clean_quote}"'

    evidence = ResumeEvidence(
        quote=clean_quote[:1000],
        source_section=source_section,
        is_verified=True,
    )
    return ResumeObservation(
        title=title,
        description=description,
        supporting_evidence=[evidence],
        source_section=source_section,
    )


def _extract_hackathon_leadership_strengths(resume_text: str) -> List[ResumeObservation]:
    """Deterministically extract verified Hackathons & Leadership entries from resume text."""
    if not resume_text or not resume_text.strip():
        return []
    normalized_resume = normalize_for_evidence_match(resume_text)
    if not normalized_resume:
        return []

    observations: List[ResumeObservation] = []
    for section_label, raw_lines in _extract_hackathons_section_blocks(resume_text):
        for unit in _group_hackathon_coherent_units(raw_lines):
            if verify_quote(unit, normalized_resume):
                observations.append(_build_hackathon_observation(unit, section_label))
    return observations


def _merge_hackathon_leadership_strengths(
    existing_strengths: List[ResumeObservation],
    resume_text: str,
) -> List[ResumeObservation]:
    """Ensure verified Hackathons & Leadership achievements are present, labeled, and deduplicated."""
    if not resume_text or not resume_text.strip():
        return existing_strengths

    section_blocks = _segment_resume_sections(resume_text)
    hackathon_texts = [text for cat, text in section_blocks if cat == "hackathons"]
    if not hackathon_texts:
        return existing_strengths
    experience_texts = [text for cat, text in section_blocks if cat == "experience"]

    normalized_strengths: List[ResumeObservation] = []
    for obs in existing_strengths:
        verified_quotes = [
            normalize_for_evidence_match(ev.quote)
            for ev in obs.supporting_evidence
            if ev.is_verified and ev.quote.strip()
        ]
        in_hack = bool(verified_quotes) and all(
            any(q in h_text for h_text in hackathon_texts) for q in verified_quotes
        )
        in_exp = bool(verified_quotes) and any(
            any(q in e_text for e_text in experience_texts) for q in verified_quotes
        )
        if in_hack and not in_exp:
            updated_ev = [
                ev.model_copy(update={"source_section": _HACKATHON_CANONICAL_SECTION})
                if ev.is_verified
                else ev
                for ev in obs.supporting_evidence
            ]
            normalized_strengths.append(
                obs.model_copy(
                    update={
                        "source_section": _HACKATHON_CANONICAL_SECTION,
                        "supporting_evidence": updated_ev,
                    }
                )
            )
        else:
            normalized_strengths.append(obs)

    verified_existing_quotes = [
        normalize_for_evidence_match(ev.quote)
        for obs in normalized_strengths
        for ev in obs.supporting_evidence
        if ev.is_verified and ev.quote.strip()
    ]
    existing_titles = {
        normalize_for_evidence_match(obs.title)
        for obs in normalized_strengths
        if any(ev.is_verified for ev in obs.supporting_evidence)
    }

    for extracted_obs in _extract_hackathon_leadership_strengths(resume_text):
        cand_quote = normalize_for_evidence_match(extracted_obs.supporting_evidence[0].quote)
        cand_title = normalize_for_evidence_match(extracted_obs.title)
        already_covered = cand_title in existing_titles or any(
            eq == cand_quote
            or cand_quote in eq
            or (len(eq) >= 20 and eq in cand_quote)
            or _claim_supported_by_quotes(extracted_obs.title, [eq])
            for eq in verified_existing_quotes
        )
        if already_covered:
            continue
        normalized_strengths.append(extracted_obs)
        verified_existing_quotes.append(cand_quote)
        existing_titles.add(cand_title)

    return normalized_strengths


def _reconcile_hackathon_leadership_experience(
    draft: ResumeAIAnalysisDraft,
    resume_text: str,
) -> ResumeAIAnalysisDraft:
    """Separate Hackathons & Leadership entries from Experience and surface verified entries.

    Removes non-employment hackathon entries from candidate_profile.experience while
    preserving all verified Hackathons & Leadership achievements in strengths even when
    candidate_profile.experience is empty or Gemini omitted them from strengths.
    """
    if not resume_text.strip():
        return draft

    section_blocks = _segment_resume_sections(resume_text)
    hackathon_texts = [text for cat, text in section_blocks if cat == "hackathons"]
    if not hackathon_texts:
        return draft
    experience_texts = [text for cat, text in section_blocks if cat == "experience"]

    remaining_exp: List[CandidateExperience] = []
    fallback_observations: List[ResumeObservation] = []
    exp_changed = False

    for exp in draft.candidate_profile.experience:
        verified_ev = [ev for ev in exp.evidence if ev.is_verified and ev.quote.strip()]
        probe_terms = [
            *(normalize_for_evidence_match(ev.quote) for ev in verified_ev),
            *(
                [normalize_for_evidence_match(exp.role_title)]
                if exp.role_title.strip()
                else []
            ),
        ]
        in_hackathons = any(
            term and any(term in h_text for h_text in hackathon_texts) for term in probe_terms
        )
        in_experience = any(
            term and any(term in e_text for e_text in experience_texts) for term in probe_terms
        )
        if in_hackathons and not in_experience:
            exp_changed = True
            if verified_ev:
                primary_ev = verified_ev[0]
                raw_section = primary_ev.source_section.strip()
                preserved_section = (
                    _HACKATHON_CANONICAL_SECTION
                    if raw_section.casefold()
                    in ("experience", "work experience", "hackathons & leadership", "hackathons and leadership")
                    else raw_section
                )
                normalized_ev = [
                    ev.model_copy(
                        update={
                            "source_section": (
                                _HACKATHON_CANONICAL_SECTION
                                if ev.source_section.strip().casefold()
                                in ("experience", "work experience", "hackathons & leadership", "hackathons and leadership")
                                else ev.source_section.strip()
                            )
                        }
                    )
                    for ev in verified_ev
                ]
                org_suffix = f" ({exp.organization})" if exp.organization else ""
                fallback_observations.append(
                    ResumeObservation(
                        title=f"Leadership & Team Workflow: {exp.role_title}{org_suffix}",
                        description=f'Verified leadership evidence from {preserved_section}: "{primary_ev.quote}"',
                        supporting_evidence=normalized_ev[:2],
                        source_section=preserved_section,
                    )
                )
        else:
            remaining_exp.append(exp)

    # Prefer full, clean source-extracted entries first, keeping any extra unique fallback entries.
    merged_strengths = _merge_hackathon_leadership_strengths(list(draft.strengths), resume_text)
    if fallback_observations:
        existing_norm = [
            normalize_for_evidence_match(ev.quote)
            for obs in merged_strengths
            for ev in obs.supporting_evidence
            if ev.is_verified and ev.quote.strip()
        ]
        for fb in fallback_observations:
            fb_quote = normalize_for_evidence_match(fb.supporting_evidence[0].quote)
            if not any(
                eq == fb_quote or fb_quote in eq or (len(eq) >= 20 and eq in fb_quote)
                for eq in existing_norm
            ):
                merged_strengths.append(fb)
                existing_norm.append(fb_quote)

    strengths_changed = merged_strengths != draft.strengths
    if not exp_changed and not strengths_changed:
        return draft

    updated_profile = (
        draft.candidate_profile.model_copy(update={"experience": remaining_exp})
        if exp_changed
        else draft.candidate_profile
    )
    return draft.model_copy(
        update={"candidate_profile": updated_profile, "strengths": merged_strengths}
    )


def verify_analysis_draft(
    draft: ResumeAIAnalysisDraft,
    resume_text: str,
) -> Tuple[ResumeAIAnalysisDraft, EvidenceVerificationSummary]:
    """Deterministically verify all nested ResumeEvidence items in an analysis draft."""
    normalized_resume = normalize_for_evidence_match(resume_text)
    tracker = _VerificationTracker(normalized_resume)

    verified_draft: ResumeAIAnalysisDraft = tracker.verify_value(draft)
    summary = tracker.build_summary()

    # Reconcile Hackathons & Leadership misclassified as formal Experience.
    verified_draft = _reconcile_hackathon_leadership_experience(verified_draft, resume_text)

    # Downgrade absent/unverified skills, merge explicit Currently Learning declarations,
    # and resolve canonical project-backed aliases (e.g., React <-> React.js).
    learning_skills = _extract_explicit_learning_skills(resume_text)
    downgraded_skills = _downgrade_unverified_skills(
        verified_draft.candidate_profile.skills, resume_text
    )
    if learning_skills:
        downgraded_skills = _deduplicate_skills([*downgraded_skills, *learning_skills], resume_text)
    reconciled_skills = _reconcile_skills_with_project_evidence(
        downgraded_skills, verified_draft.candidate_profile.projects, resume_text
    )

    if reconciled_skills != verified_draft.candidate_profile.skills:
        updated_profile = verified_draft.candidate_profile.model_copy(
            update={"skills": reconciled_skills}
        )
        verified_draft = verified_draft.model_copy(update={"candidate_profile": updated_profile})

    return verified_draft, summary
