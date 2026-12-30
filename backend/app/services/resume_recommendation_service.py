import re
from typing import Iterable, List
from pydantic import Field

from app.schemas.resume import (
    CandidateSkill,
    ImprovementRecommendation,
    InterviewQuestionRecommendation,
    LearningRoadmap,
    LearningRoadmapItem,
    QuestionDifficulty,
    RecommendationPriority,
    ResumeBaseModel,
    ResumeConclusion,
    ResumeEvidence,
    ResumeObservation,
    RoleAssessment,
    ScoreDimension,
)
from app.schemas.resume_ai import ResumeAIAnalysisDraft
from app.services.resume_evidence_service import (
    _claim_supported_by_quotes,
    _content_tokens,
    _contains_term_with_boundary,
    _deduplicate_skills,
    _merge_hackathon_leadership_strengths,
    _quote_evidence_tier,
    _reconcile_skills_with_project_evidence,
    _skill_has_verified_evidence,
    _skill_has_verified_mention,
    _skill_quote_supports_name,
    _skills_equivalent,
    _verified_mention_evidence,
    _verified_skill_evidence,
    normalize_for_evidence_match,
)
from app.services.resume_scoring_service import (
    _has_verified_evidence,
    _project_evidence_pool,
    _project_supported_technologies,
    _requirement_is_supported,
)

_PRIORITY_ORDER = {"high": 0, "medium": 1, "low": 2}
_PRACTICAL_CLAIM_QUESTION_RE = re.compile(
    r"\b(?:your\s+work|you\s+used|you\s+built|you\s+implemented|you\s+designed|"
    r"you\s+deployed|you\s+managed|in\s+your\s+project|your\s+experience|"
    r"production|worked\s+on|worked\s+with|applied\s+it\s+in\s+practice)\b",
    re.IGNORECASE,
)
_QUANTIFIED_TOKEN_RE = re.compile(r"[$€£~]?\d+(?:[.,]\d+)?(?:%|[KMBkmb])?\+?")
_YEAR_ONLY_RE = re.compile(r"^(?:19|20)\d{2}$")
_METRIC_CONTEXT_RE = re.compile(
    r"(?:%|tests?|suites?|coverage|users?|requests?|rps|latency|ms|sec|seconds|minutes|"
    r"endpoints?|apis?|projects?|clients?|accuracy|reduction|faster|uptime|\d+x|\d+\+)",
    re.IGNORECASE,
)
_COMMON_TECH_ENTITIES = (
    "AWS", "Amazon Web Services", "Azure", "GCP", "Google Cloud", "Kubernetes", "Docker",
    "Terraform", "Ansible", "Kafka", "RabbitMQ", "Redis", "Elasticsearch", "GraphQL",
    "gRPC", "MongoDB", "PostgreSQL", "MySQL", "SQLite", "DynamoDB", "Snowflake", "BigQuery",
    "Spark", "Hadoop", "PyTorch", "TensorFlow", "React", "React.js", "Angular", "Vue",
    "Next.js", "Express", "Express.js", "Node.js", "Nest.js", "FastAPI", "Django", "Flask",
    "Spring", "Spring Boot", "Rust", "Golang", "Java", "C++", "C#", ".NET", "JWT",
    "OAuth", "OAuth2", "CI/CD", "Jenkins", "GitHub Actions", "Vercel", "Render", "Heroku",
    "Netlify", "Jest", "Supertest",
)


class ResumeGuidanceBundle(ResumeBaseModel):
    """Deterministic recommendations, roadmap, interview questions, and final conclusion."""

    strengths: List[ResumeObservation] = Field(default_factory=list)
    improvement_areas: List[ResumeObservation] = Field(default_factory=list)
    recommendations: List[ImprovementRecommendation] = Field(default_factory=list)
    learning_roadmap: LearningRoadmap
    interview_questions: List[InterviewQuestionRecommendation] = Field(default_factory=list)
    final_conclusion: ResumeConclusion


def _priority_for_score(score: int) -> RecommendationPriority:
    if score < 50:
        return "high"
    if score < 75:
        return "medium"
    return "low"


def _verified_only(items: Iterable[ResumeEvidence]) -> List[ResumeEvidence]:
    return [ev for ev in items if ev.is_verified]


def _supporting_verified_evidence(
    claim: str, items: Iterable[ResumeEvidence]
) -> List[ResumeEvidence]:
    """Return only verified evidence items whose individual quote supports claim."""
    return [
        ev
        for ev in items
        if ev.is_verified and ev.quote.strip() and _claim_supported_by_quotes(claim, [ev.quote])
    ]


def _skill_is_supported(skill: CandidateSkill, extracted_text: str = "") -> bool:
    """Return True only when a demonstrated/partial skill has tier-appropriate verified evidence."""
    return _skill_has_verified_evidence(skill, extracted_text)


def _project_guidance_evidence(
    project,
    extracted_text: str,
    all_projects: list,
) -> tuple[List[str], List[ResumeEvidence], bool]:
    """Return isolated (evidence_quotes, verified_evidence_items, has_proof) for a single project."""
    evidence_quotes, attributed_ev, has_proof = _project_evidence_pool(
        project, extracted_text, all_projects
    )
    if not has_proof:
        return [], [], False

    ev_items: List[ResumeEvidence] = list(attributed_ev)
    seen_q = {normalize_for_evidence_match(ev.quote) for ev in ev_items}
    for quote in evidence_quotes:
        key = normalize_for_evidence_match(quote)
        if key and key not in seen_q:
            seen_q.add(key)
            ev_items.append(
                ResumeEvidence(
                    quote=quote[:280],
                    source_section="Projects",
                    is_verified=True,
                )
            )
    return evidence_quotes, ev_items, True


def _is_demonstrated_skill(term: str, demonstrated_skills: List[str]) -> bool:
    """Return True when term matches any demonstrated skill canonically."""
    return any(_skills_equivalent(term, demo) for demo in demonstrated_skills)


def _known_profile_subjects(draft: ResumeAIAnalysisDraft) -> List[str]:
    raw: List[str] = [s.name for s in draft.candidate_profile.skills]
    for p in draft.candidate_profile.projects:
        raw.append(p.name)
        raw.extend(p.technologies_used)
    for exp in draft.candidate_profile.experience:
        raw.append(exp.role_title)
        if exp.organization:
            raw.append(exp.organization)
    for r in [
        *draft.requirement_matches.matched,
        *draft.requirement_matches.partial,
        *draft.requirement_matches.not_detected,
    ]:
        raw.append(r.requirement)

    seen: set[str] = set()
    unique: List[str] = []
    for item in raw:
        cleaned = item.strip()
        key = normalize_for_evidence_match(cleaned)
        if cleaned and key and key not in seen:
            seen.add(key)
            unique.append(cleaned)
    return unique


def _observation_supported_by_quotes(
    obs: ResumeObservation,
    verified_quotes: List[str],
    known_subjects: List[str],
    verified_project_quotes: dict[str, set[str]] | None = None,
) -> bool:
    """Validate all metrics and technical subjects across both title and description before acceptance."""
    if not verified_quotes:
        return False

    combined_obs = f"{obs.title} {obs.description}".strip()
    if not combined_obs:
        return False

    # 1. Every quantified number/metric in EITHER title or description must appear in verified quotes.
    numeric_tokens = _QUANTIFIED_TOKEN_RE.findall(combined_obs)
    norm_quotes = [normalize_for_evidence_match(q) for q in verified_quotes if q.strip()]
    for num_tok in numeric_tokens:
        clean_num = num_tok.lstrip("~")
        if not any(_contains_term_with_boundary(nq, clean_num) for nq in norm_quotes):
            return False

    # 2. Every technical/cloud/project/requirement subject in EITHER title or description
    # must be supported by this observation's own verified quotes (or be its verified parent project).
    check_subjects: List[str] = []
    seen_subj: set[str] = set()
    for term in [*known_subjects, *_COMMON_TECH_ENTITIES]:
        key = normalize_for_evidence_match(term)
        if key and key not in seen_subj:
            seen_subj.add(key)
            check_subjects.append(term)

    norm_quote_set = set(norm_quotes)
    mentioned_subjects = [
        subj for subj in check_subjects if _contains_term_with_boundary(combined_obs, subj)
    ]
    for subj in mentioned_subjects:
        if any(_skill_quote_supports_name(subj, q) for q in verified_quotes):
            continue
        proj_quotes = (verified_project_quotes or {}).get(normalize_for_evidence_match(subj), set())
        if proj_quotes & norm_quote_set:
            continue
        return False

    # 3. Ensure substantive lexical grounding (not merely a matching title paired with fabricated prose).
    title_exact = bool(obs.title.strip()) and _claim_supported_by_quotes(obs.title, verified_quotes)
    desc_text = obs.description.strip()
    if not desc_text:
        return title_exact

    desc_exact = _claim_supported_by_quotes(desc_text, verified_quotes)
    if title_exact and desc_exact:
        return True

    desc_tokens = [
        tok
        for tok in _content_tokens(normalize_for_evidence_match(desc_text))
        if len(tok) >= 3 or tok in ("c", "r")
    ]
    for nq in norm_quotes:
        quote_tokens = set(_content_tokens(nq))
        matched_tokens = {tok for tok in desc_tokens if tok in quote_tokens}
        has_supported_metric = bool(numeric_tokens) and len(matched_tokens) >= 2
        has_supported_subject_and_context = bool(mentioned_subjects) and len(matched_tokens) >= 2
        has_strong_lexical_overlap = len({t for t in matched_tokens if len(t) >= 4}) >= 3
        if desc_exact or (title_exact and len(matched_tokens) >= 2) or has_supported_metric or has_supported_subject_and_context or has_strong_lexical_overlap:
            return True

    return False


def _filter_verified_strengths(
    draft: ResumeAIAnalysisDraft,
    known_subjects: List[str],
    extracted_text: str = "",
) -> List[ResumeObservation]:
    """Retain only strength observations grounded across both title and description."""
    verified_project_quotes: dict[str, set[str]] = {}
    all_projects = draft.candidate_profile.projects
    for proj in all_projects:
        proj_quotes, _, has_proof = _project_guidance_evidence(
            proj, extracted_text, all_projects
        )
        if has_proof and proj_quotes:
            verified_project_quotes[normalize_for_evidence_match(proj.name)] = {
                normalize_for_evidence_match(q) for q in proj_quotes if q.strip()
            }

    verified_strengths: List[ResumeObservation] = []
    seen: set[str] = set()
    for obs in draft.strengths:
        verified_ev = _verified_only(obs.supporting_evidence)
        verified_quotes = [ev.quote for ev in verified_ev if ev.quote.strip()]
        if not _observation_supported_by_quotes(
            obs, verified_quotes, known_subjects, verified_project_quotes
        ):
            continue
        key = normalize_for_evidence_match(obs.title)
        if key in seen:
            continue
        seen.add(key)
        verified_strengths.append(obs.model_copy(update={"supporting_evidence": verified_ev}))
    return verified_strengths


def _build_strengths(
    draft: ResumeAIAnalysisDraft,
    demonstrated_skill_names: List[str],
    extracted_text: str = "",
) -> List[ResumeObservation]:
    """Combine verified AI strengths with deterministic verified highlights when needed."""
    known_subjects = _known_profile_subjects(draft)
    strengths = _filter_verified_strengths(draft, known_subjects, extracted_text)
    strengths = _merge_hackathon_leadership_strengths(strengths, extracted_text)
    seen_titles = {normalize_for_evidence_match(s.title) for s in strengths}
    seen_quotes = {
        normalize_for_evidence_match(ev.quote)
        for s in strengths
        for ev in s.supporting_evidence
    }

    def add_strength(obs: ResumeObservation) -> None:
        title_key = normalize_for_evidence_match(obs.title)
        if not title_key or title_key in seen_titles:
            return
        verified_ev = _verified_only(obs.supporting_evidence)
        if not verified_ev:
            return
        seen_titles.add(title_key)
        for ev in verified_ev:
            seen_quotes.add(normalize_for_evidence_match(ev.quote))
        strengths.append(obs.model_copy(update={"supporting_evidence": verified_ev}))

    # 1. Surface verified quantified metrics from isolated projects & experience.
    all_projects = draft.candidate_profile.projects
    for proj in all_projects:
        _, proj_ev, has_proof = _project_guidance_evidence(proj, extracted_text, all_projects)
        if not has_proof:
            continue
        for ev in proj_ev:
            q_key = normalize_for_evidence_match(ev.quote)
            if q_key in seen_quotes:
                continue
            nums = [n.lstrip("~") for n in _QUANTIFIED_TOKEN_RE.findall(ev.quote) if not _YEAR_ONLY_RE.match(n)]
            if nums and _METRIC_CONTEXT_RE.search(ev.quote):
                add_strength(
                    ResumeObservation(
                        title=f"Quantified Achievement in {proj.name}",
                        description=f'Verified resume evidence reports: "{ev.quote}"',
                        supporting_evidence=[ev],
                        source_section=ev.source_section or "Projects",
                    )
                )
                break

    for exp in draft.candidate_profile.experience:
        for ev in _verified_only(exp.evidence):
            q_key = normalize_for_evidence_match(ev.quote)
            if q_key in seen_quotes:
                continue
            nums = [n.lstrip("~") for n in _QUANTIFIED_TOKEN_RE.findall(ev.quote) if not _YEAR_ONLY_RE.match(n)]
            if nums and _METRIC_CONTEXT_RE.search(ev.quote):
                add_strength(
                    ResumeObservation(
                        title=f"Quantified Impact as {exp.role_title}",
                        description=f'Verified resume evidence reports: "{ev.quote}"',
                        supporting_evidence=[ev],
                        source_section=ev.source_section or "Experience",
                    )
                )
                break

    # 2. If fewer than 2 strengths, highlight verified project implementation & demonstrated core stack.
    if len(strengths) < 2:
        for proj in all_projects:
            proj_quotes, proj_ev, has_proof = _project_guidance_evidence(
                proj, extracted_text, all_projects
            )
            if not has_proof or not proj_quotes:
                continue
            supported_techs = _project_supported_technologies(proj, proj_quotes)
            if supported_techs or _claim_supported_by_quotes(proj.description_summary, proj_quotes):
                tech_note = f" using {', '.join(supported_techs[:4])}" if supported_techs else ""
                add_strength(
                    ResumeObservation(
                        title=f"Verified Project Delivery: {proj.name}",
                        description=f"Demonstrated practical engineering work in {proj.name}{tech_note}.",
                        supporting_evidence=proj_ev[:2],
                        source_section="Projects",
                    )
                )
            if len(strengths) >= 3:
                break

    if len(strengths) < 2:
        demo_ev: List[ResumeEvidence] = []
        demo_names: List[str] = []
        reconciled_skills = _reconcile_skills_with_project_evidence(
            _deduplicate_skills(draft.candidate_profile.skills, extracted_text),
            all_projects,
            extracted_text,
        )
        for s in reconciled_skills:
            if s.evidence_level == "demonstrated" and _skill_is_supported(s, extracted_text):
                demo_names.append(s.name)
                demo_ev.extend(_verified_skill_evidence(s, extracted_text)[:1])
        if len(demo_names) >= 2 and demo_ev:
            add_strength(
                ResumeObservation(
                    title=f"Demonstrated Technical Stack ({', '.join(demo_names[:4])})",
                    description=(
                        f"Verified implementation excerpts support hands-on usage across {', '.join(demo_names[:5])}."
                    ),
                    supporting_evidence=demo_ev[:2],
                    source_section="Projects",
                )
            )

    _ = demonstrated_skill_names
    return strengths[:6]


_DIMENSION_SECTION_MAP = {
    "required_skill_coverage": "Skills",
    "technical_evidence": "Skills",
    "project_relevance": "Projects",
    "education_experience_relevance": "Education & Experience",
    "resume_readability": "Structure",
}


def _build_improvement_areas(
    draft: ResumeAIAnalysisDraft,
    assessment: RoleAssessment,
) -> List[ResumeObservation]:
    """Build improvement observations from verified AI observations and deterministic dimensions."""
    areas: List[ResumeObservation] = []
    seen: set[str] = set()

    def add_area(obs: ResumeObservation) -> None:
        key = normalize_for_evidence_match(obs.title)
        if not key or key in seen:
            return
        seen.add(key)
        areas.append(obs)

    for obs in draft.improvement_areas:
        verified_ev = _verified_only(obs.supporting_evidence)
        verified_quotes = [ev.quote for ev in verified_ev if ev.quote.strip()]
        if verified_quotes and (
            _claim_supported_by_quotes(obs.title, verified_quotes)
            or _claim_supported_by_quotes(obs.description, verified_quotes)
        ):
            add_area(obs.model_copy(update={"supporting_evidence": verified_ev}))

    for dim in sorted(assessment.dimensions, key=lambda d: (d.score, -d.weight)):
        if dim.score >= 85:
            continue
        description = dim.improvements[0] if dim.improvements else dim.rationale
        add_area(
            ResumeObservation(
                title=f"{dim.label} Needs Strengthening ({dim.score}/100)",
                description=description,
                supporting_evidence=_verified_only(dim.evidence)[:2],
                source_section=_DIMENSION_SECTION_MAP.get(dim.key, "Resume"),
            )
        )

    return areas[:6]


def _build_recommendations(
    draft: ResumeAIAnalysisDraft,
    assessment: RoleAssessment,
    demonstrated_skills: List[str],
    extracted_text: str = "",
) -> List[ImprovementRecommendation]:
    recommendations: List[ImprovementRecommendation] = []
    seen_keys: set[str] = set()

    def add_rec(rec: ImprovementRecommendation) -> None:
        key = normalize_for_evidence_match(f"{rec.category}:{rec.identified_issue}")
        action_key = normalize_for_evidence_match(rec.recommended_action)
        if key in seen_keys or action_key in seen_keys:
            return
        seen_keys.add(key)
        seen_keys.add(action_key)
        recommendations.append(rec)

    sorted_dims = sorted(assessment.dimensions, key=lambda d: (d.score, -d.weight))
    target_role = assessment.target_role
    matches = assessment.requirement_matches

    not_detected_names = [r.requirement for r in matches.not_detected]
    unsupported_req_names = [
        r.requirement
        for r in [*matches.matched, *matches.partial]
        if not _requirement_is_supported(r)
        and not _is_demonstrated_skill(r.requirement, demonstrated_skills)
    ]

    skills = _reconcile_skills_with_project_evidence(
        _deduplicate_skills(draft.candidate_profile.skills, extracted_text),
        draft.candidate_profile.projects,
        extracted_text,
    )
    learning_skills = [
        s.name
        for s in skills
        if s.evidence_level == "partial"
        and _skill_is_supported(s, extracted_text)
        and not _is_demonstrated_skill(s.name, demonstrated_skills)
    ]
    mentioned_skills = [
        s.name
        for s in skills
        if s.evidence_level == "mentioned"
        and not _is_demonstrated_skill(s.name, demonstrated_skills)
    ]

    for dim in sorted_dims:
        priority = _priority_for_score(dim.score)
        if dim.key == "required_skill_coverage":
            if assessment.job_description_provided:
                if unsupported_req_names:
                    add_rec(
                        ImprovementRecommendation(
                            priority=priority,
                            category="resume_presentation",
                            identified_issue=(
                                f"{len(unsupported_req_names)} job requirement match claim(s) lacked "
                                "requirement-specific verified resume evidence."
                            ),
                            recommended_action=(
                                "If you have direct experience with these requirements, revise your project or "
                                f"experience bullets to state them explicitly for {target_role}."
                            ),
                            why_it_matters=(
                                "Unverified or indirect references do not earn requirement coverage credit "
                                "under evidence-based screening."
                            ),
                            suggested_concepts=unsupported_req_names[:4],
                        )
                    )
                missing_non_demo = [
                    name
                    for name in not_detected_names
                    if not _is_demonstrated_skill(name, demonstrated_skills)
                ]
                if missing_non_demo:
                    add_rec(
                        ImprovementRecommendation(
                            priority=priority,
                            category="skill_development",
                            identified_issue=(
                                f"Key target requirements were not detected in the resume for {target_role}: "
                                f"{', '.join(missing_non_demo[:4])}."
                            ),
                            recommended_action=(
                                f"Build hands-on familiarity with {', '.join(missing_non_demo[:3])} and apply "
                                "them in a focused project before adding them truthfully to your resume."
                            ),
                            why_it_matters=(
                                f"Required Skill Coverage carries 35% of the {target_role} assessment weight."
                            ),
                            suggested_concepts=missing_non_demo[:4],
                        )
                    )
            elif dim.score < 75 and mentioned_skills:
                add_rec(
                    ImprovementRecommendation(
                        priority=priority,
                        category="resume_presentation",
                        identified_issue=(
                            f"Several listed skills for {target_role} show usage gaps in project or experience bullets."
                        ),
                        recommended_action=(
                            "Where you have applied listed skills, connect them directly to concrete implementation "
                            "bullets in your projects or coursework."
                        ),
                        why_it_matters=(
                            "Role-readiness scoring rewards skills backed by verified practical usage over standalone "
                            "skill listings; listing alone does not indicate lack of knowledge."
                        ),
                        suggested_concepts=mentioned_skills[:4],
                    )
                )

        elif dim.key == "technical_evidence" and dim.score < 85:
            if learning_skills:
                add_rec(
                    ImprovementRecommendation(
                        priority=priority,
                        category="project_improvement",
                        identified_issue=(
                            f"Skills marked as currently learning ({', '.join(learning_skills[:4])}) lack "
                            "completed project implementation proof yet."
                        ),
                        recommended_action=(
                            f"Complete a small deliverable or extend an existing project with {', '.join(learning_skills[:3])} "
                            "to transition active study into demonstrated evidence."
                        ),
                        why_it_matters=(
                            "Partially evidenced / currently learning skills score 60/100 compared to 100/100 for project-demonstrated skills."
                        ),
                        suggested_concepts=learning_skills[:4],
                    )
                )
            if mentioned_skills:
                add_rec(
                    ImprovementRecommendation(
                        priority=priority,
                        category="resume_presentation",
                        identified_issue=(
                            f"Skills listed without demonstrated project or experience usage ({', '.join(mentioned_skills[:4])}) "
                            "scored at the baseline tier."
                        ),
                        recommended_action=(
                            f"Where you have already applied {', '.join(mentioned_skills[:3])} in real tasks or coursework, "
                            "add a concise bullet showing how it was used (listed-only does not assume lack of knowledge)."
                        ),
                        why_it_matters=(
                            "Demonstrated skills with verified resume quotes carry 4x the weight of standalone skill lists."
                        ),
                        suggested_concepts=mentioned_skills[:4],
                    )
                )

        elif dim.key == "project_relevance" and dim.score < 85:
            action = (
                dim.improvements[0]
                if dim.improvements
                else f"Add 1–2 technical projects aligned with {target_role} detailing architecture, stack, and outcomes."
            )
            add_rec(
                ImprovementRecommendation(
                    priority=priority,
                    category="project_improvement",
                    identified_issue=(
                        f"Project Relevance scored {dim.score}/100 for {target_role} due to missing "
                        "projects, outcomes, or project-verified stack details."
                    ),
                    recommended_action=action,
                    why_it_matters=(
                        "Projects provide primary technical proof for students and early-career candidates."
                    ),
                    suggested_concepts=[
                        r.requirement for r in matches.partial if _requirement_is_supported(r)
                    ][:3],
                )
            )

        elif dim.key == "education_experience_relevance" and dim.score < 85:
            action = (
                dim.improvements[0]
                if dim.improvements
                else "Ensure qualification, institution, field of study, and verified contributions are clearly written."
            )
            add_rec(
                ImprovementRecommendation(
                    priority=priority,
                    category="resume_presentation",
                    identified_issue=f"Education & Experience Relevance scored {dim.score}/100.",
                    recommended_action=action,
                    why_it_matters=(
                        "Clear academic and role details make your background easy to verify without guesswork."
                    ),
                    suggested_concepts=[],
                )
            )

        elif dim.key == "resume_readability" and dim.score < 85:
            action = (
                dim.improvements[0]
                if dim.improvements
                else "Use standard section headings and consistent bullet formatting across all sections."
            )
            add_rec(
                ImprovementRecommendation(
                    priority=priority,
                    category="resume_presentation",
                    identified_issue=f"Text-structure readability scored {dim.score}/100.",
                    recommended_action=action,
                    why_it_matters=(
                        "Clear section headings and bullet points improve reliable text extraction and review."
                    ),
                    suggested_concepts=[],
                )
            )

    # Always include a targeted interview-preparation recommendation grounded in isolated project/skill claims.
    all_projects = draft.candidate_profile.projects
    verified_projects: List[str] = []
    for p in all_projects:
        proj_quotes, _, has_proof = _project_guidance_evidence(p, extracted_text, all_projects)
        if has_proof and (
            _claim_supported_by_quotes(p.description_summary, proj_quotes)
            or bool(_project_supported_technologies(p, proj_quotes))
        ):
            verified_projects.append(p.name)
    prep_focus = verified_projects[:2] or demonstrated_skills[:3]
    if prep_focus:
        add_rec(
            ImprovementRecommendation(
                priority="medium" if assessment.overall_score < 75 else "low",
                category="interview_preparation",
                identified_issue=(
                    f"Interviewers for {target_role} will probe the technical depth behind your verified resume claims."
                ),
                recommended_action=(
                    f"Prepare architecture walkthroughs, design trade-offs, and debugging examples for: {', '.join(prep_focus)}."
                ),
                why_it_matters=(
                    "Defending verified projects and technology choices demonstrates practical engineering ownership."
                ),
                suggested_concepts=prep_focus,
            )
        )

    # Merge compatible AI recommendations without contradicting demonstrated verified skills.
    _contradiction_cues = (
        "lack", "lacks", "without", "missing", "no verified", "unverified", "build a sample", "learn"
    )
    for ai_rec in draft.recommendations:
        if ai_rec.category != "interview_preparation":
            filtered_concepts = [
                c for c in ai_rec.suggested_concepts
                if not _is_demonstrated_skill(c, demonstrated_skills)
            ]
            if ai_rec.suggested_concepts and not filtered_concepts:
                continue
            combined_text = f"{ai_rec.identified_issue} {ai_rec.recommended_action}".casefold()
            if any(cue in combined_text for cue in _contradiction_cues) and any(
                _contains_term_with_boundary(combined_text, demo) for demo in demonstrated_skills
            ):
                continue
            if filtered_concepts != ai_rec.suggested_concepts:
                ai_rec = ai_rec.model_copy(update={"suggested_concepts": filtered_concepts})
        add_rec(ai_rec)

    recommendations.sort(key=lambda r: _PRIORITY_ORDER[r.priority])
    return recommendations[:8]


def _build_learning_roadmap(
    draft: ResumeAIAnalysisDraft,
    assessment: RoleAssessment,
    demonstrated_skills: List[str],
    extracted_text: str = "",
) -> LearningRoadmap:
    items: List[LearningRoadmapItem] = []
    seen_topics: List[str] = []
    target_role = assessment.target_role
    matches = assessment.requirement_matches

    def add_item(item: LearningRoadmapItem) -> None:
        key = normalize_for_evidence_match(item.topic)
        if not key:
            return
        if _is_demonstrated_skill(item.topic, demonstrated_skills):
            return
        if any(_skills_equivalent(item.topic, existing) for existing in seen_topics):
            return
        seen_topics.append(item.topic)
        items.append(item)

    skills = _reconcile_skills_with_project_evidence(
        _deduplicate_skills(draft.candidate_profile.skills, extracted_text),
        draft.candidate_profile.projects,
        extracted_text,
    )
    partial_or_mentioned = [
        s for s in skills
        if not _is_demonstrated_skill(s.name, demonstrated_skills)
    ]

    # 1. Address foundational / JD gaps
    for req in matches.not_detected:
        add_item(
            LearningRoadmapItem(
                topic=req.requirement,
                priority="high",
                reason=f"Listed as a target requirement for {target_role}, but not detected in your resume.",
                expected_outcome=f"Build working competence in {req.requirement} suitable for {target_role} tasks.",
                practice_activity=(
                    f"Implement a small, testable module using {req.requirement} and document the design decisions."
                ),
            )
        )

    # 2. Develop relevant technical skills (partial / mentioned skills & partial JD requirements)
    for req in matches.partial:
        if _requirement_is_supported(req):
            add_item(
                LearningRoadmapItem(
                    topic=req.requirement,
                    priority="high",
                    reason=(
                        f"{req.requirement} is partially demonstrated in your resume for {target_role}; "
                        "deeper implementation proof is recommended."
                    ),
                    expected_outcome=f"Explain and apply {req.requirement} trade-offs beyond surface-level usage.",
                    practice_activity=(
                        f"Extend an existing project to exercise edge cases, testing, or performance tuning in {req.requirement}."
                    ),
                )
            )
        else:
            add_item(
                LearningRoadmapItem(
                    topic=req.requirement,
                    priority="medium",
                    reason=(
                        f"Classified as partial for {target_role}, but your verified resume quotes do not "
                        f"establish {req.requirement} (evidence gap)."
                    ),
                    expected_outcome=f"Build and document explicit, verifiable experience with {req.requirement}.",
                    practice_activity=(
                        f"Implement a focused module using {req.requirement} and document your verifiable contributions."
                    ),
                )
            )

    for skill in partial_or_mentioned:
        if skill.evidence_level == "partial" and _skill_is_supported(skill, extracted_text):
            reason = (
                f"{skill.name} is marked as currently learning / partially evidenced on your resume; "
                "completed implementation proof will strengthen your profile."
            )
            outcome = f"Turn active study in {skill.name} into verified project implementation evidence."
            practice = (
                f"Extend an existing project or build a tested module using {skill.name} "
                "and document the concrete outcome."
            )
        else:
            reason = (
                f"{skill.name} is listed under skills / familiarity without demonstrated project usage "
                "(knowledge is not established as absent)."
            )
            outcome = f"Validate {skill.name} with clear, verifiable usage evidence on your resume."
            practice = (
                f"If you have already applied {skill.name}, add a concrete project/coursework bullet showing how it was used; "
                f"otherwise build a small verifiable example with {skill.name}."
            )
        add_item(
            LearningRoadmapItem(
                topic=skill.name,
                priority="medium",
                reason=reason,
                expected_outcome=outcome,
                practice_activity=practice,
            )
        )

    # 3. Apply learning through practical projects
    proj_dim = next((d for d in assessment.dimensions if d.key == "project_relevance"), None)
    if proj_dim and proj_dim.score < 75:
        items.append(
            LearningRoadmapItem(
                topic=f"{target_role} Applied Project Evidence",
                priority="medium" if proj_dim.score >= 40 else "high",
                reason=f"Project Relevance scored {proj_dim.score}/100; stronger project outcomes and verified stack evidence are needed.",
                expected_outcome="Clear, verifiable project descriptions covering problem, stack, contribution, and result.",
                practice_activity=(
                    f"Refine one {target_role} project with reproducible tests, clear individual contributions, and measured local benchmarks."
                ),
            )
        )

    # 4. Strengthen evidence & interview readiness
    items.append(
        LearningRoadmapItem(
            topic=f"{target_role} Architecture & Evidence Readiness",
            priority="low",
            reason="Ensures every claim on your resume can be defended clearly in technical interviews.",
            expected_outcome="Concise, verifiable resume bullets paired with confident technical explanations.",
            practice_activity=(
                "Write a 2-minute architecture summary and key trade-off notes for each verified project on your resume."
            ),
        )
    )

    items = items[:6]
    mode_label = "job-match" if assessment.job_description_provided else "role-readiness"
    if assessment.job_description_provided and matches.not_detected:
        summary = (
            f"Prioritized {mode_label} plan for {target_role} (estimated 2–6 weeks self-paced): "
            "close target requirement gaps not yet shown in your resume, deepen skills currently being learned, "
            "validate listed familiarity, and strengthen interview evidence."
        )
    else:
        summary = (
            f"Prioritized {mode_label} evidence & skill-validation plan for {target_role} (estimated 2–6 weeks self-paced): "
            "advance skills currently being learned, validate listed familiarity with practical proof (not assumed unlearned), "
            "strengthen project outcomes, and prepare interview walkthroughs."
        )
    return LearningRoadmap(summary=summary, items=items)


def _build_interview_questions(
    draft: ResumeAIAnalysisDraft,
    assessment: RoleAssessment,
    extracted_text: str = "",
) -> List[InterviewQuestionRecommendation]:
    questions: List[InterviewQuestionRecommendation] = []
    seen_questions: set[str] = set()
    target_role = assessment.target_role

    def add_question(q: InterviewQuestionRecommendation) -> None:
        verified_ev = _verified_only(q.supporting_evidence)
        if not verified_ev:
            return
        key = normalize_for_evidence_match(q.question)
        if key in seen_questions:
            return
        seen_questions.add(key)
        questions.append(q.model_copy(update={"supporting_evidence": verified_ev}))

    # 1. Grounded project questions (isolated per project block & coherent source units)
    all_projects = draft.candidate_profile.projects
    attributed_proj_quotes_map: dict[str, set[str]] = {}
    for proj in all_projects:
        proj_quotes, proj_ev, has_proof = _project_guidance_evidence(
            proj, extracted_text, all_projects
        )
        if not has_proof or not proj_quotes:
            continue
        attributed_proj_quotes_map[normalize_for_evidence_match(proj.name)] = {
            normalize_for_evidence_match(q) for q in proj_quotes if q.strip()
        }
        supported_techs = _project_supported_technologies(proj, proj_quotes)
        arch_ev = [
            ev
            for ev in proj_ev
            if ev.quote.strip()
            and (
                _claim_supported_by_quotes(proj.description_summary, [ev.quote])
                or any(_claim_supported_by_quotes(c, [ev.quote]) for c in proj.contributions)
                or any(_claim_supported_by_quotes(o, [ev.quote]) for o in proj.outcomes)
                or any(_skill_quote_supports_name(t, ev.quote) for t in supported_techs)
            )
        ]
        if not arch_ev:
            continue
        tech_phrase = f" using {', '.join(supported_techs[:3])}" if supported_techs else ""
        add_question(
            InterviewQuestionRecommendation(
                question=(
                    f"Walk through the architecture of '{proj.name}'{tech_phrase}. "
                    "What key design trade-offs did you make and how would you handle failures or edge cases?"
                ),
                category="Project Architecture",
                difficulty="medium",
                supporting_evidence=arch_ev[:2],
                rationale=(
                    f"Probes verified implementation claims in '{proj.name}' relevant to {target_role}."
                ),
            )
        )
        for tech in supported_techs:
            tech_ev = [
                ev
                for ev in proj_ev
                if ev.quote.strip() and _skill_quote_supports_name(tech, ev.quote)
            ]
            if not tech_ev:
                continue
            add_question(
                InterviewQuestionRecommendation(
                    question=(
                        f"Why did you choose {tech} for '{proj.name}', and what limitations or bottlenecks "
                        "did you observe during development or testing?"
                    ),
                    category="Technology Trade-offs",
                    difficulty="medium",
                    supporting_evidence=tech_ev[:2],
                    rationale=f"Evaluates depth of understanding for verified project technology {tech}.",
                )
            )
            break

    # 2. Grounded experience questions (only verified role/org claims)
    for exp in draft.candidate_profile.experience:
        exp_ev = _supporting_verified_evidence(exp.role_title, exp.evidence)
        if exp.organization:
            exp_ev = [
                ev for ev in exp_ev if _claim_supported_by_quotes(exp.organization, [ev.quote])
            ]
        if not exp_ev:
            continue
        org_note = f" at {exp.organization}" if exp.organization else ""
        add_question(
            InterviewQuestionRecommendation(
                question=(
                    f"During your time as {exp.role_title}{org_note}, what was your most technically challenging "
                    "contribution and how did you validate that your changes worked reliably?"
                ),
                category="Experience Deep-Dive",
                difficulty="medium",
                supporting_evidence=exp_ev[:2],
                rationale=f"Directly follows up on verified experience as {exp.role_title}.",
            )
        )

    # 3. Verified skill questions (separate practical usage from Skills-section listings)
    skills = _reconcile_skills_with_project_evidence(
        _deduplicate_skills(draft.candidate_profile.skills, extracted_text),
        draft.candidate_profile.projects,
        extracted_text,
    )
    verified_skills = [s for s in skills if _skill_is_supported(s, extracted_text)]
    for skill in verified_skills[:3]:
        skill_ev = _verified_skill_evidence(skill, extracted_text)
        if not skill_ev:
            continue
        if skill.evidence_level == "demonstrated":
            diff: QuestionDifficulty = "hard"
            question_text = (
                f"Based on your practical work with {skill.name}, explain a core internal concept or common pitfall "
                f"in {skill.name} and how it applies to {target_role} systems."
            )
            rationale_text = f"Verifies practical depth behind verified {skill.name} implementation evidence."
        else:
            diff = "easy"
            question_text = (
                f"As you deepen your familiarity with {skill.name}, explain a core concept or pitfall "
                f"in {skill.name} and how it relates to {target_role} workflows."
            )
            rationale_text = f"Probes foundational understanding behind partially evidenced {skill.name}."
        add_question(
            InterviewQuestionRecommendation(
                question=question_text,
                category="Technical Fundamentals",
                difficulty=diff,
                supporting_evidence=skill_ev[:2],
                rationale=rationale_text,
            )
        )

    listed_only_skills = [
        s for s in skills
        if s.evidence_level == "mentioned" and _skill_has_verified_mention(s)
    ]
    for skill in listed_only_skills[:2]:
        mention_ev = _verified_mention_evidence(skill)
        if not mention_ev:
            continue
        add_question(
            InterviewQuestionRecommendation(
                question=(
                    f"Your resume lists {skill.name} without detailing a project where it was used; "
                    f"explain its core concepts and how you would evaluate using it in a {target_role} system."
                ),
                category="Concept Validation",
                difficulty="medium",
                supporting_evidence=mention_ev[:2],
                rationale=(
                    f"Validates conceptual familiarity for listed skill {skill.name} without assuming prior project usage."
                ),
            )
        )

    # 4. Retain AI-generated questions only when every known subject mentioned is supported appropriately
    def _dedup_terms(terms: Iterable[str]) -> List[str]:
        out: List[str] = []
        seen: set[str] = set()
        for t in terms:
            cleaned = t.strip()
            key = normalize_for_evidence_match(cleaned)
            if cleaned and key and key not in seen:
                seen.add(key)
                out.append(cleaned)
        return out

    demonstrated_skills = [
        s for s in verified_skills
        if s.evidence_level == "demonstrated" and _verified_skill_evidence(s, extracted_text)
    ]
    partial_skills = [
        s for s in verified_skills
        if s.evidence_level == "partial" and _verified_skill_evidence(s, extracted_text)
    ]

    verified_practical_subjects_raw: List[str] = [s.name for s in demonstrated_skills]
    partial_skill_subjects_raw: List[str] = [s.name for s in partial_skills]
    listed_skill_subjects_raw: List[str] = [s.name for s in listed_only_skills]
    known_subjects_raw: List[str] = [s.name for s in draft.candidate_profile.skills]

    for proj in all_projects:
        known_subjects_raw.append(proj.name)
        known_subjects_raw.extend(proj.technologies_used)
        pq, _, has_proof = _project_guidance_evidence(proj, extracted_text, all_projects)
        if has_proof and pq:
            verified_practical_subjects_raw.extend(_project_supported_technologies(proj, pq))
            if _claim_supported_by_quotes(proj.name, pq):
                verified_practical_subjects_raw.append(proj.name)

    for exp in draft.candidate_profile.experience:
        eq = [ev.quote for ev in exp.evidence if ev.is_verified and ev.quote.strip()]
        if eq and _claim_supported_by_quotes(exp.role_title, eq):
            verified_practical_subjects_raw.append(exp.role_title)
            known_subjects_raw.append(exp.role_title)

    for req in [
        *draft.requirement_matches.matched,
        *draft.requirement_matches.partial,
        *draft.requirement_matches.not_detected,
    ]:
        known_subjects_raw.append(req.requirement)

    verified_practical_list = _dedup_terms(verified_practical_subjects_raw)
    verified_practical_keys = {normalize_for_evidence_match(s) for s in verified_practical_list}
    partial_skill_keys = {
        normalize_for_evidence_match(s)
        for s in _dedup_terms(partial_skill_subjects_raw)
        if normalize_for_evidence_match(s) not in verified_practical_keys
        and not _is_demonstrated_skill(s, verified_practical_list)
    }
    listed_skill_keys = {
        normalize_for_evidence_match(s)
        for s in _dedup_terms(listed_skill_subjects_raw)
        if normalize_for_evidence_match(s) not in verified_practical_keys
        and normalize_for_evidence_match(s) not in partial_skill_keys
        and not _is_demonstrated_skill(s, verified_practical_list)
    }
    known_subjects = _dedup_terms(known_subjects_raw)

    for ai_q in draft.interview_questions:
        verified_ev = _verified_only(ai_q.supporting_evidence)
        q_quotes = [ev.quote for ev in verified_ev if ev.quote.strip()]
        if not q_quotes:
            continue
        mentioned_subjects = [
            subj for subj in known_subjects if _contains_term_with_boundary(ai_q.question, subj)
        ]
        if not mentioned_subjects:
            continue
        all_mentioned_supported = all(
            any(_skill_quote_supports_name(subj, q) for q in q_quotes)
            for subj in mentioned_subjects
        )
        if not all_mentioned_supported:
            continue

        # If question names a project, ensure quotes actually belong to that isolated project block.
        project_ownership_ok = True
        for subj in mentioned_subjects:
            subj_key = normalize_for_evidence_match(subj)
            if any(normalize_for_evidence_match(p.name) == subj_key for p in all_projects):
                proj_quote_set = attributed_proj_quotes_map.get(subj_key, set())
                if not any(normalize_for_evidence_match(q) in proj_quote_set for q in q_quotes):
                    project_ownership_ok = False
                    break
        if not project_ownership_ok:
            continue

        # Practical-work AI questions require EVERY mentioned technical subject to have verified
        # practical (demonstrated) evidence AND a practical-tier quote supporting that subject.
        if _PRACTICAL_CLAIM_QUESTION_RE.search(ai_q.question):
            all_subjects_practical = all(
                (
                    normalize_for_evidence_match(subj) in verified_practical_keys
                    or _is_demonstrated_skill(subj, verified_practical_list)
                )
                and any(
                    _skill_quote_supports_name(subj, q)
                    and _quote_evidence_tier(q, extracted_text) == "practical"
                    for q in q_quotes
                )
                for subj in mentioned_subjects
            )
            if not all_subjects_practical:
                continue
        else:
            all_subjects_known_tier = all(
                normalize_for_evidence_match(subj)
                in (verified_practical_keys | partial_skill_keys | listed_skill_keys)
                or _is_demonstrated_skill(subj, verified_practical_list)
                for subj in mentioned_subjects
            )
            if not all_subjects_known_tier:
                continue

        relevant_ev = [
            ev
            for ev in verified_ev
            if any(_skill_quote_supports_name(subj, ev.quote) for subj in mentioned_subjects)
        ]
        if relevant_ev:
            add_question(ai_q.model_copy(update={"supporting_evidence": relevant_ev}))

    return questions[:8]


def _format_conclusion_skill_item(
    topic: str,
    partial_keys: set[str],
    mentioned_keys: set[str],
) -> str:
    key = normalize_for_evidence_match(topic)
    if key in partial_keys:
        return f"{topic} (Currently Learning — build project proof)"
    if key in mentioned_keys:
        return f"{topic} (Skills to Validate — add practical evidence)"
    return topic


def _build_final_conclusion(
    draft: ResumeAIAnalysisDraft,
    assessment: RoleAssessment,
    verified_strengths: List[ResumeObservation],
    recommendations: List[ImprovementRecommendation],
    roadmap: LearningRoadmap,
    questions: List[InterviewQuestionRecommendation],
    skills: List[CandidateSkill] | None = None,
) -> ResumeConclusion:
    mode_desc = (
        "Job Match Assessment (evaluated against your supplied job description)"
        if assessment.job_description_provided
        else "Role Readiness Assessment (evaluated against general target-role expectations; no job description supplied)"
    )

    is_fresher = not any(
        _has_verified_evidence(exp.evidence)
        and _claim_supported_by_quotes(
            exp.role_title, [ev.quote for ev in exp.evidence if ev.is_verified and ev.quote.strip()]
        )
        for exp in draft.candidate_profile.experience
    )

    strength_titles = [s.title for s in verified_strengths[:2]]
    if not strength_titles:
        top_dim = max(assessment.dimensions, key=lambda d: d.score)
        strength_titles = [f"{top_dim.label} ({top_dim.score}/100)"]

    fresher_note = (
        " Your profile was evaluated on academic and project evidence without penalizing the absence of prior employment."
        if is_fresher
        else ""
    )

    overall_summary = (
        f"{mode_desc} for {assessment.target_role}: {assessment.overall_score}/100 ({assessment.score_label}). "
        f"Verified highlights include {', '.join(strength_titles)}.{fresher_note}"
    )

    weak_dims = sorted(assessment.dimensions, key=lambda d: (d.score, -d.weight))
    highest_priority_improvements = [
        rec.recommended_action for rec in recommendations if rec.priority == "high"
    ][:3]
    if not highest_priority_improvements:
        highest_priority_improvements = [
            f"Strengthen {d.label} ({d.score}/100): {d.improvements[0]}"
            for d in weak_dims[:2]
            if d.improvements
        ]

    skill_source = skills if skills is not None else draft.candidate_profile.skills
    partial_keys = {
        normalize_for_evidence_match(s.name)
        for s in skill_source
        if s.evidence_level == "partial"
    }
    mentioned_keys = {
        normalize_for_evidence_match(s.name)
        for s in skill_source
        if s.evidence_level == "mentioned"
    }
    skills_to_learn = [
        _format_conclusion_skill_item(item.topic, partial_keys, mentioned_keys)
        for item in roadmap.items[:4]
    ]
    interview_prep_focus = [
        f"{q.category}: {q.question}" for q in questions[:3]
    ] or [f"Prepare clear walkthroughs of your verified {assessment.target_role} work."]

    if assessment.job_description_provided:
        next_step = (
            f"Focus first on closing verified requirement gaps and clarifying project evidence for {assessment.target_role}. "
            "Use this score as a diagnostic guide rather than a guarantee of shortlisting or interview outcomes."
        )
    else:
        next_step = (
            f"Continue strengthening project depth and verifiable skill evidence for {assessment.target_role}, "
            "and re-run with a specific job description when targeting an application. "
            "Scores reflect current resume evidence rather than guaranteed hiring outcomes."
        )

    return ResumeConclusion(
        overall_summary=overall_summary,
        highest_priority_improvements=highest_priority_improvements,
        skills_to_learn=skills_to_learn,
        interview_prep_focus=interview_prep_focus,
        final_recommendation=next_step,
    )


class ResumeRecommendationService:
    """Deterministic guidance engine transforming verified analysis + scores into actionable advice."""

    def generate_guidance(
        self,
        *,
        draft: ResumeAIAnalysisDraft,
        assessment: RoleAssessment,
        extracted_text: str = "",
    ) -> ResumeGuidanceBundle:
        skills = _reconcile_skills_with_project_evidence(
            _deduplicate_skills(draft.candidate_profile.skills, extracted_text),
            draft.candidate_profile.projects,
            extracted_text,
        )
        demonstrated_skills = [
            s.name
            for s in skills
            if s.evidence_level == "demonstrated" and _skill_is_supported(s, extracted_text)
        ]

        verified_strengths = _build_strengths(draft, demonstrated_skills, extracted_text)
        improvement_areas = _build_improvement_areas(draft, assessment)
        recommendations = _build_recommendations(
            draft, assessment, demonstrated_skills, extracted_text
        )
        roadmap = _build_learning_roadmap(
            draft, assessment, demonstrated_skills, extracted_text
        )
        questions = _build_interview_questions(draft, assessment, extracted_text)
        conclusion = _build_final_conclusion(
            draft=draft,
            assessment=assessment,
            verified_strengths=verified_strengths,
            recommendations=recommendations,
            roadmap=roadmap,
            questions=questions,
            skills=skills,
        )

        return ResumeGuidanceBundle(
            strengths=verified_strengths,
            improvement_areas=improvement_areas,
            recommendations=recommendations,
            learning_roadmap=roadmap,
            interview_questions=questions,
            final_conclusion=conclusion,
        )
