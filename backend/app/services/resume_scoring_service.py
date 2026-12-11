import re
from typing import Iterable, List, Optional
from pydantic import ValidationError

from app.schemas.resume import (
    SCORE_DIMENSION_WEIGHTS,
    AssessmentType,
    CandidateProject,
    CandidateSkill,
    RequirementMatch,
    ResumeDocumentInfo,
    ResumeEvidence,
    RoleAssessment,
    ScoreDimension,
)
from app.schemas.resume_ai import ResumeAIAnalysisDraft
from app.services.resume_ai_service import ResumeAIServiceError
from app.services.resume_evidence_service import normalize_for_evidence_match

# ---------------------------------------------------------------------------
# Explicit Deterministic Scoring Constants
# ---------------------------------------------------------------------------

REQ_MATCHED_POINTS = 100
REQ_PARTIAL_POINTS = 50
REQ_NOT_DETECTED_POINTS = 0

READINESS_SKILL_DEMONSTRATED = 100
READINESS_SKILL_PARTIAL = 65
READINESS_SKILL_MENTIONED = 35

TECH_EVIDENCE_DEMONSTRATED_VERIFIED = 100
TECH_EVIDENCE_PARTIAL_VERIFIED = 60
TECH_EVIDENCE_MENTIONED_OR_UNVERIFIED = 25

_SECTION_HEADING_RE = re.compile(
    r"^\s*(?:technical\s+)?(?:skills|projects|experience|work\s+experience|education|summary|profile|certifications|achievements|internships)\b[:\s]*$",
    re.IGNORECASE | re.MULTILINE,
)
_BULLET_LINE_RE = re.compile(r"^\s*(?:[-*•]|\d+\.)\s+\S+", re.MULTILINE)
_DATE_TOKEN_RE = re.compile(r"\b(?:19|20)\d{2}\b")


class ResumeScoringDataError(ResumeAIServiceError):
    """Raised when verified analysis data is insufficient for deterministic scoring."""

    def __init__(self, message: str) -> None:
        super().__init__(message, status_code=422)


def _deduplicate_verified_evidence(items: Iterable[ResumeEvidence]) -> List[ResumeEvidence]:
    """Return unique verified ResumeEvidence items preserving order."""
    seen: set[tuple[str, str]] = set()
    unique: List[ResumeEvidence] = []
    for ev in items:
        if not ev.is_verified:
            continue
        key = (normalize_for_evidence_match(ev.quote), ev.source_section.strip().lower())
        if key not in seen:
            seen.add(key)
            unique.append(ev)
    return unique


def _has_verified_evidence(items: Iterable[ResumeEvidence]) -> bool:
    return any(ev.is_verified for ev in items)


def _requirement_is_supported(req: RequirementMatch) -> bool:
    """Return True only when a single verified quote on the requirement supports it."""
    verified_quotes = [
        ev.quote for ev in req.supporting_evidence if ev.is_verified and ev.quote.strip()
    ]
    return _claim_supported_by_quotes(req.requirement, verified_quotes)


def _verified_skill_evidence(skill: CandidateSkill) -> List[ResumeEvidence]:
    """Return only verified evidence items whose individual quote supports skill.name."""
    return [
        ev
        for ev in skill.supporting_evidence
        if ev.is_verified and ev.quote.strip() and _claim_supported_by_quotes(skill.name, [ev.quote])
    ]


def _skill_has_verified_evidence(skill: CandidateSkill) -> bool:
    return bool(_verified_skill_evidence(skill))


def _deduplicate_skills(skills: List[CandidateSkill]) -> List[CandidateSkill]:
    """Deduplicate skills by normalized name, keeping the strongest verified evidence level."""
    rank = {"demonstrated": 3, "partial": 2, "mentioned": 1}
    deduped: dict[str, CandidateSkill] = {}
    for skill in skills:
        key = normalize_for_evidence_match(skill.name)
        if not key:
            continue
        existing = deduped.get(key)
        if existing is None:
            deduped[key] = skill
            continue

        existing_score = (1 if _skill_has_verified_evidence(existing) else 0, rank.get(existing.evidence_level, 0))
        new_score = (1 if _skill_has_verified_evidence(skill) else 0, rank.get(skill.evidence_level, 0))
        merged_ev = [*existing.supporting_evidence, *skill.supporting_evidence]
        winner = skill if new_score > existing_score else existing
        deduped[key] = winner.model_copy(update={"supporting_evidence": merged_ev})
    return list(deduped.values())


_STOPWORDS = frozenset(
    {
        "a", "an", "the", "and", "or", "of", "in", "on", "for", "with", "to", "by",
        "at", "from", "as", "is", "are", "was", "were", "be", "that", "this", "it",
        "i",
    }
)
_SINGLE_CHAR_TECH_TOKENS = frozenset({"c", "r"})
_CONTENT_TOKEN_RE = re.compile(r"[$€£]?\d+(?:[.,]\d+)?%?(?:[A-Za-z]+)?|\.[A-Za-z0-9]+|[A-Za-z0-9][A-Za-z0-9+#._-]*")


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


def _proportional_points(max_points: int, supported_count: int, total_count: int) -> int:
    if total_count <= 0 or supported_count <= 0:
        return 0
    return round(max_points * supported_count / total_count)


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


def _score_label(overall_score: int, assessment_type: AssessmentType) -> str:
    if assessment_type == "job_match":
        if overall_score >= 85:
            return "Strong Match"
        if overall_score >= 70:
            return "Good Match"
        if overall_score >= 50:
            return "Moderate Match"
        return "Early Stage"

    if overall_score >= 85:
        return "Highly Ready"
    if overall_score >= 70:
        return "Ready"
    if overall_score >= 50:
        return "Developing Readiness"
    return "Needs Strengthening"


def _score_required_skill_coverage(
    draft: ResumeAIAnalysisDraft,
    job_description_provided: bool,
) -> ScoreDimension:
    weight = SCORE_DIMENSION_WEIGHTS["required_skill_coverage"]

    if job_description_provided:
        matches = draft.requirement_matches
        all_reqs: List[RequirementMatch] = [
            *matches.matched,
            *matches.partial,
            *matches.not_detected,
        ]
        if not all_reqs:
            raise ResumeScoringDataError(
                "A job description was provided, but no assessable requirements were identified."
            )

        source_verified_matched = sum(
            1 for req in matches.matched if _has_verified_evidence(req.supporting_evidence)
        )
        source_verified_partial = sum(
            1 for req in matches.partial if _has_verified_evidence(req.supporting_evidence)
        )
        verified_matched = sum(1 for req in matches.matched if _requirement_is_supported(req))
        verified_partial = sum(1 for req in matches.partial if _requirement_is_supported(req))

        unverified_claimed = (len(matches.matched) - source_verified_matched) + (
            len(matches.partial) - source_verified_partial
        )
        unrelated_verified_claimed = (source_verified_matched - verified_matched) + (
            source_verified_partial - verified_partial
        )
        unsupported_claimed = unverified_claimed + unrelated_verified_claimed

        total_points = (
            verified_matched * REQ_MATCHED_POINTS
            + verified_partial * REQ_PARTIAL_POINTS
        )
        score = round(total_points / len(all_reqs))

        evidence = _deduplicate_verified_evidence(
            ev
            for req in [*matches.matched, *matches.partial]
            if _requirement_is_supported(req)
            for ev in req.supporting_evidence
        )
        improvements: List[str] = []
        if unsupported_claimed > 0:
            improvements.append(
                f"Provide explicit, requirement-specific verifiable resume evidence for {unsupported_claimed} unsupported requirement match claim(s)."
            )
        if matches.partial:
            improvements.append(
                f"Strengthen project or experience evidence for {len(matches.partial)} partially matched requirement(s)."
            )
        if matches.not_detected:
            improvements.append(
                f"Review {len(matches.not_detected)} requirement(s) not detected in resume and add truthful evidence if you have them."
            )
        if not improvements:
            improvements.append("Keep requirement evidence concise and verifiable.")

        rationale = (
            f"Evaluated {len(all_reqs)} job requirement(s) "
            f"(AI-classified: {len(matches.matched)} matched, {len(matches.partial)} partial, "
            f"{len(matches.not_detected)} not detected; "
            f"source-verified evidence present: {source_verified_matched} matched, {source_verified_partial} partial). "
            f"Requirement-supported: {verified_matched} matched (100 pts), {verified_partial} partial (50 pts), "
            f"{unverified_claimed} unverified claimed match(es) (0 pts), "
            f"{unrelated_verified_claimed} unrelated verified quote claim(s) (0 pts), "
            f"and {len(matches.not_detected)} not detected in resume (0 pts). "
            "Items not detected in the resume do not prove inability; they indicate absent resume evidence."
        )
        return ScoreDimension(
            key="required_skill_coverage",
            label="Required Skill Coverage",
            score=score,
            weight=weight,
            rationale=rationale,
            evidence=evidence,
            improvements=improvements,
        )

    # Role-readiness mode (no job description provided)
    skills = _deduplicate_skills(draft.candidate_profile.skills)
    if not skills:
        raise ResumeScoringDataError(
            "Insufficient candidate skill information to compute role-readiness skill coverage."
        )

    points = 0
    for skill in skills:
        has_verified = _skill_has_verified_evidence(skill)
        if skill.evidence_level == "demonstrated" and has_verified:
            points += READINESS_SKILL_DEMONSTRATED
        elif skill.evidence_level == "partial" and has_verified:
            points += READINESS_SKILL_PARTIAL
        else:
            points += READINESS_SKILL_MENTIONED

    score = round(points / len(skills))
    evidence = _deduplicate_verified_evidence(
        ev for skill in skills for ev in _verified_skill_evidence(skill)
    )
    rationale = (
        f"Role-readiness skill-profile evidence coverage across {len(skills)} identified skill(s) "
        "(no job description was provided, so this is not a job-specific requirement match)."
    )
    improvements = [
        "Pair listed skills with concrete project or internship implementation bullets.",
        "Supply a target job description to measure job-specific requirement coverage.",
    ]
    return ScoreDimension(
        key="required_skill_coverage",
        label="Required Skill Coverage",
        score=score,
        weight=weight,
        rationale=rationale,
        evidence=evidence,
        improvements=improvements,
    )


def _score_technical_evidence(draft: ResumeAIAnalysisDraft) -> ScoreDimension:
    weight = SCORE_DIMENSION_WEIGHTS["technical_evidence"]
    skills = _deduplicate_skills(draft.candidate_profile.skills)
    if not skills:
        raise ResumeScoringDataError(
            "Insufficient technical skill data to compute technical evidence score."
        )

    demonstrated_verified = 0
    partial_verified = 0
    mentioned_or_unverified = 0
    total_points = 0

    for skill in skills:
        has_verified = _skill_has_verified_evidence(skill)
        if skill.evidence_level == "demonstrated" and has_verified:
            demonstrated_verified += 1
            total_points += TECH_EVIDENCE_DEMONSTRATED_VERIFIED
        elif skill.evidence_level == "partial" and has_verified:
            partial_verified += 1
            total_points += TECH_EVIDENCE_PARTIAL_VERIFIED
        else:
            mentioned_or_unverified += 1
            total_points += TECH_EVIDENCE_MENTIONED_OR_UNVERIFIED

    score = round(total_points / len(skills))
    evidence = _deduplicate_verified_evidence(
        ev for skill in skills for ev in _verified_skill_evidence(skill)
    )

    rationale = (
        f"Evaluated {len(skills)} skill(s) using verified resume excerpts: "
        f"{demonstrated_verified} demonstrated (100 pts), {partial_verified} partial (60 pts), "
        f"and {mentioned_or_unverified} mentioned or lacking verified evidence (25 pts)."
    )
    improvements: List[str] = []
    if mentioned_or_unverified > 0:
        improvements.append(
            "Add concrete project or work-experience examples for skills currently only mentioned."
        )
    if partial_verified > 0:
        improvements.append(
            "Expand partially demonstrated skills with specific technical implementation details."
        )
    if not improvements:
        improvements.append("Maintain verifiable technical evidence across your primary skills.")

    return ScoreDimension(
        key="technical_evidence",
        label="Technical Evidence",
        score=score,
        weight=weight,
        rationale=rationale,
        evidence=evidence,
        improvements=improvements,
    )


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


def _project_supported_technologies(
    project: CandidateProject,
    verified_quotes: List[str],
) -> List[str]:
    return [
        tech
        for tech in _unique_non_empty_terms(project.technologies_used)
        if any(_contains_term_with_boundary(quote, tech) for quote in verified_quotes)
    ]


def _project_doc_quality_points(project: CandidateProject) -> tuple[int, int, int]:
    """100-point proportional claim-verified rubric for a single project (no JD).

    Returns (points, supported_claim_count, total_claim_count).
    """
    verified_quotes = [
        ev.quote for ev in project.supporting_evidence if ev.is_verified and ev.quote.strip()
    ]
    listed_techs = _unique_non_empty_terms(project.technologies_used)
    total_claims = (
        (1 if project.description_summary.strip() else 0)
        + len(listed_techs)
        + len(project.contributions)
        + len(project.outcomes)
    )
    if not verified_quotes:
        return 0, 0, total_claims

    pts = 20  # verified supporting evidence present
    supported_claims = 0

    if project.description_summary.strip() and _claim_supported_by_quotes(
        project.description_summary, verified_quotes
    ):
        pts += 20
        supported_claims += 1

    supported_techs = _project_supported_technologies(project, verified_quotes)
    supported_claims += len(supported_techs)
    pts += _proportional_points(20, len(supported_techs), len(listed_techs))

    supported_contribs = sum(
        1 for c in project.contributions if _claim_supported_by_quotes(c, verified_quotes)
    )
    supported_claims += supported_contribs
    pts += _proportional_points(25, supported_contribs, len(project.contributions))

    supported_outcomes = sum(
        1 for o in project.outcomes if _claim_supported_by_quotes(o, verified_quotes)
    )
    supported_claims += supported_outcomes
    pts += _proportional_points(15, supported_outcomes, len(project.outcomes))

    return pts, supported_claims, total_claims


def _project_jd_overlap_points(
    project: CandidateProject,
    jd_requirements: List[RequirementMatch],
) -> tuple[int, int, int]:
    """100-point rubric combining 50 pts proportional claim-verified docs + 50 pts JD tech overlap.

    Returns (points, supported_claim_count, total_claim_count).
    """
    verified_quotes = [
        ev.quote for ev in project.supporting_evidence if ev.is_verified and ev.quote.strip()
    ]
    listed_techs = _unique_non_empty_terms(project.technologies_used)
    total_claims = (
        (1 if project.description_summary.strip() else 0)
        + len(listed_techs)
        + len(project.contributions)
    )
    if not verified_quotes:
        return 0, 0, total_claims

    doc_pts = 25  # verified supporting evidence present
    supported_claims = 0

    if project.description_summary.strip() and _claim_supported_by_quotes(
        project.description_summary, verified_quotes
    ):
        doc_pts += 10
        supported_claims += 1

    supported_contribs = sum(
        1 for c in project.contributions if _claim_supported_by_quotes(c, verified_quotes)
    )
    supported_claims += supported_contribs
    doc_pts += _proportional_points(15, supported_contribs, len(project.contributions))

    supported_techs = _project_supported_technologies(project, verified_quotes)
    supported_claims += len(supported_techs)

    if not jd_requirements or not supported_techs:
        return doc_pts, supported_claims, total_claims

    aligned_reqs = 0
    for req in jd_requirements:
        if any(
            _contains_term_with_boundary(req.requirement, tech)
            or _contains_term_with_boundary(tech, req.requirement)
            for tech in supported_techs
        ):
            aligned_reqs += 1

    target_denominator = max(1, min(len(jd_requirements), 4))
    overlap_pts = round(50 * min(1.0, aligned_reqs / target_denominator))
    return min(100, doc_pts + overlap_pts), supported_claims, total_claims


def _score_project_relevance(
    draft: ResumeAIAnalysisDraft,
    job_description_provided: bool,
) -> ScoreDimension:
    weight = SCORE_DIMENSION_WEIGHTS["project_relevance"]
    projects = draft.candidate_profile.projects

    if not projects:
        return ScoreDimension(
            key="project_relevance",
            label="Project Relevance",
            score=0,
            weight=weight,
            rationale="No documented projects were identified in the resume.",
            evidence=[],
            improvements=[
                "Add 1–3 technical projects describing the problem, stack, your contributions, and observable outcomes."
            ],
        )

    jd_reqs = (
        [
            *draft.requirement_matches.matched,
            *draft.requirement_matches.partial,
            *draft.requirement_matches.not_detected,
        ]
        if job_description_provided
        else []
    )

    if job_description_provided:
        results = [_project_jd_overlap_points(p, jd_reqs) for p in projects]
        scores = [r[0] for r in results]
        total_supported_claims = sum(r[1] for r in results)
        total_claims = sum(r[2] for r in results)
        rationale = (
            f"Evaluated {len(projects)} documented project(s) on proportional claim-verified documentation/evidence (50 pts) "
            f"and alignment between project-verified technologies and job requirements (50 pts) "
            f"({total_supported_claims}/{total_claims} project claims/technologies verified)."
        )
    else:
        results = [_project_doc_quality_points(p) for p in projects]
        scores = [r[0] for r in results]
        total_supported_claims = sum(r[1] for r in results)
        total_claims = sum(r[2] for r in results)
        rationale = (
            f"Evaluated {len(projects)} documented project(s) using proportional claim-verified documentation quality: "
            "description (20), technologies (20), contributions (25), outcomes (15), and verified evidence (20) "
            f"({total_supported_claims}/{total_claims} project claims/technologies verified)."
        )

    if total_supported_claims < total_claims:
        unsupported_count = total_claims - total_supported_claims
        rationale += (
            f" {unsupported_count} unsupported project claim(s) or technology listing(s) "
            "could not be verified from project evidence and received no credit."
        )

    score = round(sum(scores) / len(scores))
    evidence = _deduplicate_verified_evidence(
        ev for p in projects for ev in p.supporting_evidence
    )
    improvements: List[str] = []
    if any(not p.outcomes for p in projects):
        improvements.append("Document concrete outcomes or results where supported by your project work.")
    if any(not any(ev.is_verified for ev in p.supporting_evidence) for p in projects):
        improvements.append("Ensure project claims include clear, verifiable technical implementation details.")
    if not improvements:
        improvements.append("Highlight architectural tradeoffs and individual ownership in project bullets.")

    return ScoreDimension(
        key="project_relevance",
        label="Project Relevance",
        score=score,
        weight=weight,
        rationale=rationale,
        evidence=evidence,
        improvements=improvements,
    )


def _score_education_experience_relevance(
    draft: ResumeAIAnalysisDraft,
    job_description_provided: bool,
) -> ScoreDimension:
    weight = SCORE_DIMENSION_WEIGHTS["education_experience_relevance"]
    education = draft.candidate_profile.education
    experience = draft.candidate_profile.experience
    projects = draft.candidate_profile.projects

    evidence = _deduplicate_verified_evidence(
        [
            *(ev for edu in education for ev in edu.supporting_evidence),
            *(ev for exp in experience for ev in exp.evidence),
        ]
    )

    verified_edu_entries = []
    best_edu_bonus_pts = 0
    total_edu_bonus_fields = 0
    verified_edu_bonus_fields = 0
    for edu in education:
        edu_quotes = [ev.quote for ev in edu.supporting_evidence if ev.is_verified and ev.quote.strip()]
        if not edu_quotes:
            continue
        qual_ok = _claim_supported_by_quotes(edu.qualification, edu_quotes)
        inst_ok = _claim_supported_by_quotes(edu.institution, edu_quotes)
        if qual_ok and inst_ok:
            verified_edu_entries.append(edu)
            present_count = (1 if edu.field_of_study else 0) + (1 if edu.graduation_year else 0)
            field_ok = bool(edu.field_of_study) and _claim_supported_by_quotes(edu.field_of_study, edu_quotes)
            year_ok = bool(edu.graduation_year) and any(
                _contains_term_with_boundary(q, edu.graduation_year) for q in edu_quotes
            )
            verified_count = (1 if field_ok else 0) + (1 if year_ok else 0)
            total_edu_bonus_fields += present_count
            verified_edu_bonus_fields += verified_count
            best_edu_bonus_pts = max(
                best_edu_bonus_pts,
                _proportional_points(15, verified_count, present_count),
            )

    verified_exp_entries: list[tuple] = []
    for exp in experience:
        exp_quotes = [ev.quote for ev in exp.evidence if ev.is_verified and ev.quote.strip()]
        if not exp_quotes:
            continue
        role_ok = _claim_supported_by_quotes(exp.role_title, exp_quotes)
        org_ok = True if not exp.organization else _claim_supported_by_quotes(exp.organization, exp_quotes)
        if role_ok and org_ok:
            verified_exp_entries.append((exp, exp_quotes))

    unverified_edu_count = len(education) - len(verified_edu_entries)
    unverified_exp_count = len(experience) - len(verified_exp_entries)

    if verified_exp_entries:
        # Candidate with verified employment or internship experience
        pts = 20  # verified role/organization
        if verified_edu_entries:
            pts += 35

        total_resps = sum(len(exp.responsibilities) for exp, _ in verified_exp_entries)
        supported_resps = sum(
            1
            for exp, exp_quotes in verified_exp_entries
            for resp in exp.responsibilities
            if _claim_supported_by_quotes(resp, exp_quotes)
        )
        pts += _proportional_points(25, supported_resps, total_resps)

        total_achs = sum(len(exp.achievements) for exp, _ in verified_exp_entries)
        supported_achs = sum(
            1
            for exp, exp_quotes in verified_exp_entries
            for ach in exp.achievements
            if _claim_supported_by_quotes(ach, exp_quotes)
        )
        pts += _proportional_points(10, supported_achs, total_achs)

        if job_description_provided:
            all_reqs = [
                *draft.requirement_matches.matched,
                *draft.requirement_matches.partial,
                *draft.requirement_matches.not_detected,
            ]
            verified_matched = sum(
                1 for req in draft.requirement_matches.matched if _requirement_is_supported(req)
            )
            if all_reqs:
                pts += round(10 * (verified_matched / len(all_reqs)))
        else:
            has_verified_skill_or_project = any(
                _skill_has_verified_evidence(s) for s in draft.candidate_profile.skills
            ) or any(_has_verified_evidence(p.supporting_evidence) for p in projects)
            if has_verified_skill_or_project:
                pts += 10

        score = min(100, pts)
        claim_notes: List[str] = []
        if total_resps:
            claim_notes.append(f"{supported_resps}/{total_resps} responsibility claim(s) verified")
        if total_achs:
            claim_notes.append(f"{supported_achs}/{total_achs} achievement claim(s) verified")
        if unverified_edu_count or unverified_exp_count:
            claim_notes.append(
                f"{unverified_exp_count} experience and {unverified_edu_count} education entry/entries unverified"
            )
        unsupported_claims_present = (
            supported_resps < total_resps
            or supported_achs < total_achs
            or unverified_edu_count > 0
            or unverified_exp_count > 0
        )
        claim_summary = f" ({'; '.join(claim_notes)})." if claim_notes else "."
        unsupported_note = (
            " Unsupported claims received no credit."
            if unsupported_claims_present
            else ""
        )
        rationale = (
            f"Evaluated {len(verified_exp_entries)}/{len(experience)} verified experience entry/entries and "
            f"{len(verified_edu_entries)}/{len(education)} verified education entry/entries "
            "based on proportional claim-verified responsibilities, achievements, and role alignment"
            f"{claim_summary}{unsupported_note}"
        )
        improvements = [
            "Ensure education, responsibility, and achievement claims include clear, verifiable details matching your resume."
            if unsupported_claims_present
            else "Quantify or clarify individual technical contributions in experience bullets where supported."
        ]
    elif education:
        # Fresher / student profile (also used if experience entries were entirely unverified)
        pts = 0
        if verified_edu_entries:
            pts += 55 + best_edu_bonus_pts
        if any(_has_verified_evidence(p.supporting_evidence) for p in projects):
            pts += 30

        score = min(100, pts)
        notes: List[str] = []
        if total_edu_bonus_fields:
            notes.append(
                f"{verified_edu_bonus_fields}/{total_edu_bonus_fields} education field/year detail(s) verified."
            )
        if unverified_edu_count:
            notes.append(f"{unverified_edu_count} education entry/entries could not be verified and received no credit.")
        if unverified_exp_count:
            notes.append(f"{unverified_exp_count} unverified experience entry/entries were excluded.")
        if verified_edu_bonus_fields < total_edu_bonus_fields:
            notes.append("Unsupported education details received no credit.")
        unverified_note = (" " + " ".join(notes)) if notes else ""
        rationale = (
            f"Evaluated as a fresher/academic profile with {len(verified_edu_entries)}/{len(education)} verified education entry/entries "
            f"and {len(projects)} documented project(s); absence of verified employment is not penalized."
            f"{unverified_note}"
        )
        improvements = [
            "Ensure your Education section (including field of study and graduation year) is clearly stated so it can be verified."
            if (unverified_edu_count or verified_edu_bonus_fields < total_edu_bonus_fields)
            else "Include relevant coursework, capstone projects, or internships as you gain experience."
        ]
    else:
        score = 30 if any(_has_verified_evidence(p.supporting_evidence) for p in projects) else 0
        rationale = "Neither verified education nor verified work/internship experience details were documented in the resume."
        improvements = [
            "Add an Education section (qualification, institution, field of study) and any internships or experience."
        ]

    return ScoreDimension(
        key="education_experience_relevance",
        label="Education & Experience Relevance",
        score=score,
        weight=weight,
        rationale=rationale,
        evidence=evidence,
        improvements=improvements,
    )


def _score_resume_readability(
    extracted_text: str,
    document_info: ResumeDocumentInfo,
) -> ScoreDimension:
    weight = SCORE_DIMENSION_WEIGHTS["resume_readability"]
    pts = 0
    observations: List[str] = []
    improvements: List[str] = []

    if document_info.extraction_status == "success":
        pts += 25
        observations.append("text extracted cleanly")
    else:
        pts += 10
        observations.append("partial text extraction with parser warnings")
        improvements.append("Review parser warnings; some pages or sections could not be extracted cleanly.")

    headings_count = len(_SECTION_HEADING_RE.findall(extracted_text))
    if headings_count >= 3:
        pts += 25
    elif headings_count >= 1:
        pts += 15
        improvements.append("Use clear, standard section headings (Skills, Projects, Experience, Education).")
    else:
        improvements.append("Add recognizable section headings so automated parsers can segment your resume.")

    bullet_count = len(_BULLET_LINE_RE.findall(extracted_text))
    if bullet_count >= 3:
        pts += 20
    elif bullet_count >= 1:
        pts += 10
        improvements.append("Use concise bullet points consistently for project and experience details.")
    else:
        improvements.append("Format responsibilities and project details as structured bullet points.")

    paragraph_breaks = extracted_text.count("\n\n")
    if paragraph_breaks >= 2 and document_info.extracted_characters >= 300:
        pts += 15
    elif document_info.extracted_characters >= 150:
        pts += 8
        improvements.append("Organize content into distinct sections with clear spacing.")
    else:
        improvements.append("Expand resume sections with sufficient technical detail.")

    if _DATE_TOKEN_RE.search(extracted_text):
        pts += 15
    else:
        pts += 5
        improvements.append("Include consistent date ranges or graduation years where applicable.")

    score = min(100, max(0, pts))
    warning_note = (
        f" Parser reported {len(document_info.warnings)} warning(s)."
        if document_info.warnings
        else ""
    )
    rationale = (
        "Scored solely on observable text-structure and extraction-quality indicators "
        f"({', '.join(observations)}; {headings_count} section heading(s), {bullet_count} bullet line(s)). "
        "Visual layout, margins, fonts, and colors are not inspected in this text-based version."
        f"{warning_note}"
    )
    if not improvements:
        improvements.append("Maintain clear section headings and consistent bullet formatting.")

    return ScoreDimension(
        key="resume_readability",
        label="Resume Readability",
        score=score,
        weight=weight,
        rationale=rationale,
        evidence=[],
        improvements=improvements,
    )


class ResumeScoringService:
    """Deterministic, evidence-aware 5-dimensional Resume ATS scoring engine."""

    def score(
        self,
        *,
        draft: ResumeAIAnalysisDraft,
        document_info: ResumeDocumentInfo,
        extracted_text: str,
        target_role: str,
        job_description_provided: bool,
    ) -> RoleAssessment:
        """Compute five deterministic dimension scores and weighted overall RoleAssessment."""
        cleaned_role = target_role.strip()
        if not cleaned_role:
            raise ResumeScoringDataError("Target role must not be empty.")
        if not extracted_text or not extracted_text.strip():
            raise ResumeScoringDataError("Extracted resume text must not be empty.")

        dimensions = [
            _score_required_skill_coverage(draft, job_description_provided),
            _score_technical_evidence(draft),
            _score_project_relevance(draft, job_description_provided),
            _score_education_experience_relevance(draft, job_description_provided),
            _score_resume_readability(extracted_text, document_info),
        ]

        overall_score = round(sum(d.score * d.weight for d in dimensions) / 100)
        assessment_type: AssessmentType = "job_match" if job_description_provided else "role_readiness"

        try:
            return RoleAssessment(
                target_role=cleaned_role,
                assessment_type=assessment_type,
                overall_score=overall_score,
                score_label=_score_label(overall_score, assessment_type),
                job_description_provided=job_description_provided,
                dimensions=dimensions,
                requirement_matches=draft.requirement_matches,
            )
        except ValidationError as exc:
            raise ResumeScoringDataError(f"Invalid scoring output: {exc}") from exc
