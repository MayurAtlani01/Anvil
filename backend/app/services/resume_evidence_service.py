import re
from typing import Any, Literal, Tuple
import unicodedata
from pydantic import BaseModel, Field

from app.schemas.resume import CandidateSkill, ResumeBaseModel, ResumeEvidence
from app.schemas.resume_ai import ResumeAIAnalysisDraft

_WHITESPACE_RE = re.compile(r"\s+")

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
    """Normalize text with Unicode NFC, collapsed whitespace, and casefolding.

    Preserves meaningful punctuation so paraphrased or altered syntax is not matched.
    """
    if not text:
        return ""
    nfc = unicodedata.normalize("NFC", text)
    collapsed = _WHITESPACE_RE.sub(" ", nfc).strip()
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


def _downgrade_unverified_skills(skills: list[CandidateSkill]) -> list[CandidateSkill]:
    """Downgrade skills marked 'demonstrated' when they have zero verified evidence."""
    updated_skills: list[CandidateSkill] = []
    for skill in skills:
        has_verified = any(ev.is_verified for ev in skill.supporting_evidence)
        if skill.evidence_level == "demonstrated" and not has_verified:
            updated_skills.append(skill.model_copy(update={"evidence_level": "mentioned"}))
        else:
            updated_skills.append(skill)
    return updated_skills


def verify_analysis_draft(
    draft: ResumeAIAnalysisDraft,
    resume_text: str,
) -> Tuple[ResumeAIAnalysisDraft, EvidenceVerificationSummary]:
    """Deterministically verify all nested ResumeEvidence items in an analysis draft."""
    normalized_resume = normalize_for_evidence_match(resume_text)
    tracker = _VerificationTracker(normalized_resume)

    verified_draft: ResumeAIAnalysisDraft = tracker.verify_value(draft)
    downgraded_skills = _downgrade_unverified_skills(verified_draft.candidate_profile.skills)

    if downgraded_skills != verified_draft.candidate_profile.skills:
        updated_profile = verified_draft.candidate_profile.model_copy(
            update={"skills": downgraded_skills}
        )
        verified_draft = verified_draft.model_copy(update={"candidate_profile": updated_profile})

    return verified_draft, tracker.build_summary()
