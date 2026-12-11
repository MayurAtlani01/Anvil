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
from app.services.resume_evidence_service import normalize_for_evidence_match
from app.services.resume_scoring_service import (
    _claim_supported_by_quotes,
    _contains_term_with_boundary,
    _deduplicate_skills,
    _has_verified_evidence,
    _project_supported_technologies,
    _requirement_is_supported,
)

_PRIORITY_ORDER = {"high": 0, "medium": 1, "low": 2}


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


def _skill_is_supported(skill: CandidateSkill) -> bool:
    """Return True only when a verified quote on the skill supports the skill name."""
    return bool(_supporting_verified_evidence(skill.name, skill.supporting_evidence))


def _filter_verified_strengths(draft: ResumeAIAnalysisDraft) -> List[ResumeObservation]:
    """Retain only strength observations whose claim is supported by their own verified quotes."""
    verified_strengths: List[ResumeObservation] = []
    seen: set[str] = set()
    for obs in draft.strengths:
        verified_ev = _verified_only(obs.supporting_evidence)
        verified_quotes = [ev.quote for ev in verified_ev if ev.quote.strip()]
        if not verified_quotes:
            continue
        if not (
            _claim_supported_by_quotes(obs.title, verified_quotes)
            or _claim_supported_by_quotes(obs.description, verified_quotes)
        ):
            continue
        key = normalize_for_evidence_match(obs.title)
        if key in seen:
            continue
        seen.add(key)
        verified_strengths.append(obs.model_copy(update={"supporting_evidence": verified_ev}))
    return verified_strengths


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
    demonstrated_skill_names: set[str],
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
    ]

    skills = _deduplicate_skills(draft.candidate_profile.skills)
    mentioned_skills = [
        s.name
        for s in skills
        if s.evidence_level == "mentioned" or not _skill_is_supported(s)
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
                    if normalize_for_evidence_match(name) not in demonstrated_skill_names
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
            elif dim.score < 75:
                add_rec(
                    ImprovementRecommendation(
                        priority=priority,
                        category="resume_presentation",
                        identified_issue=(
                            f"Several skills listed for {target_role} lack demonstrated project or experience evidence."
                        ),
                        recommended_action=(
                            "Connect listed skills directly to concrete implementation bullets in your projects or coursework."
                        ),
                        why_it_matters=(
                            "Role-readiness scoring rewards skills backed by verified practical usage over standalone skill lists."
                        ),
                        suggested_concepts=mentioned_skills[:4],
                    )
                )

        elif dim.key == "technical_evidence" and dim.score < 85:
            if mentioned_skills:
                add_rec(
                    ImprovementRecommendation(
                        priority=priority,
                        category="resume_presentation",
                        identified_issue=(
                            f"Skills without verified implementation evidence ({', '.join(mentioned_skills[:4])}) "
                            "scored at the baseline mentioned tier."
                        ),
                        recommended_action=(
                            f"Document where and how you used {', '.join(mentioned_skills[:3])} in real tasks, "
                            "only where you actually applied them."
                        ),
                        why_it_matters=(
                            "Demonstrated skills with verified resume quotes carry 4x the weight of unsubstantiated listings."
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

    # Always include a targeted interview-preparation recommendation grounded in verified claims.
    verified_projects = [
        p.name
        for p in draft.candidate_profile.projects
        if _has_verified_evidence(p.supporting_evidence)
        and (
            _claim_supported_by_quotes(
                p.description_summary,
                [ev.quote for ev in p.supporting_evidence if ev.is_verified and ev.quote.strip()],
            )
            or bool(
                _project_supported_technologies(
                    p, [ev.quote for ev in p.supporting_evidence if ev.is_verified and ev.quote.strip()]
                )
            )
        )
    ]
    prep_focus = verified_projects[:2] or sorted(demonstrated_skill_names)[:3]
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
    for ai_rec in draft.recommendations:
        if ai_rec.category == "skill_development":
            filtered_concepts = [
                c for c in ai_rec.suggested_concepts
                if normalize_for_evidence_match(c) not in demonstrated_skill_names
            ]
            if ai_rec.suggested_concepts and not filtered_concepts:
                continue
            ai_rec = ai_rec.model_copy(update={"suggested_concepts": filtered_concepts})
        add_rec(ai_rec)

    recommendations.sort(key=lambda r: _PRIORITY_ORDER[r.priority])
    return recommendations[:8]


def _build_learning_roadmap(
    draft: ResumeAIAnalysisDraft,
    assessment: RoleAssessment,
    demonstrated_skill_names: set[str],
) -> LearningRoadmap:
    items: List[LearningRoadmapItem] = []
    seen_topics: set[str] = set()
    target_role = assessment.target_role
    matches = assessment.requirement_matches

    def add_item(item: LearningRoadmapItem) -> None:
        key = normalize_for_evidence_match(item.topic)
        if not key or key in seen_topics or key in demonstrated_skill_names:
            return
        seen_topics.add(key)
        items.append(item)

    skills = _deduplicate_skills(draft.candidate_profile.skills)
    partial_or_mentioned = [
        s for s in skills
        if normalize_for_evidence_match(s.name) not in demonstrated_skill_names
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
        add_item(
            LearningRoadmapItem(
                topic=skill.name,
                priority="medium",
                reason=(
                    f"{skill.name} appears in your profile without verified project or experience demonstration."
                ),
                expected_outcome=f"Demonstrate practical problem-solving using {skill.name}.",
                practice_activity=(
                    f"Build a focused sample feature with {skill.name} and record concrete implementation notes."
                ),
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
    summary = (
        f"Prioritized {mode_label} learning progression for {target_role} (estimated 2–6 weeks self-paced): "
        "close foundational gaps, deepen partially evidenced skills, apply them in projects, and strengthen interview evidence."
    )
    return LearningRoadmap(summary=summary, items=items)


def _build_interview_questions(
    draft: ResumeAIAnalysisDraft,
    assessment: RoleAssessment,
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

    # 1. Grounded project questions (require verified project content & attach actual supporting quotes)
    for proj in draft.candidate_profile.projects:
        verified_quotes = [ev.quote for ev in proj.supporting_evidence if ev.is_verified and ev.quote.strip()]
        if not verified_quotes:
            continue
        supported_techs = _project_supported_technologies(proj, verified_quotes)
        arch_ev = [
            ev
            for ev in proj.supporting_evidence
            if ev.is_verified
            and ev.quote.strip()
            and (
                _claim_supported_by_quotes(proj.description_summary, [ev.quote])
                or any(_claim_supported_by_quotes(c, [ev.quote]) for c in proj.contributions)
                or any(_claim_supported_by_quotes(o, [ev.quote]) for o in proj.outcomes)
                or any(_claim_supported_by_quotes(t, [ev.quote]) for t in supported_techs)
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
            tech_ev = _supporting_verified_evidence(tech, proj.supporting_evidence)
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

    # 3. Verified skill questions (attach only quotes supporting that exact skill)
    skills = _deduplicate_skills(draft.candidate_profile.skills)
    verified_skills = [s for s in skills if _skill_is_supported(s)]
    for skill in verified_skills[:3]:
        skill_ev = _supporting_verified_evidence(skill.name, skill.supporting_evidence)
        if not skill_ev:
            continue
        diff: QuestionDifficulty = "hard" if skill.evidence_level == "demonstrated" else "easy"
        add_question(
            InterviewQuestionRecommendation(
                question=(
                    f"Based on your work with {skill.name}, explain a core internal concept or common pitfall "
                    f"in {skill.name} and how it applies to {target_role} systems."
                ),
                category="Technical Fundamentals",
                difficulty=diff,
                supporting_evidence=skill_ev[:2],
                rationale=f"Verifies practical depth behind verified {skill.name} evidence.",
            )
        )

    # 4. Retain AI-generated questions only when every known subject mentioned is verified in its quotes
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

    verified_subjects_raw: List[str] = [s.name for s in verified_skills]
    known_subjects_raw: List[str] = [s.name for s in draft.candidate_profile.skills]

    for proj in draft.candidate_profile.projects:
        known_subjects_raw.append(proj.name)
        known_subjects_raw.extend(proj.technologies_used)
        pq = [ev.quote for ev in proj.supporting_evidence if ev.is_verified and ev.quote.strip()]
        if pq:
            verified_subjects_raw.extend(_project_supported_technologies(proj, pq))
            if _claim_supported_by_quotes(proj.name, pq):
                verified_subjects_raw.append(proj.name)

    for exp in draft.candidate_profile.experience:
        eq = [ev.quote for ev in exp.evidence if ev.is_verified and ev.quote.strip()]
        if eq and _claim_supported_by_quotes(exp.role_title, eq):
            verified_subjects_raw.append(exp.role_title)
            known_subjects_raw.append(exp.role_title)

    for req in [
        *draft.requirement_matches.matched,
        *draft.requirement_matches.partial,
        *draft.requirement_matches.not_detected,
    ]:
        known_subjects_raw.append(req.requirement)

    verified_subject_keys = {
        normalize_for_evidence_match(s) for s in _dedup_terms(verified_subjects_raw)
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
        # Every mentioned known subject must be supported by this question's own verified quotes,
        # and at least one must belong to the candidate's verified profile subjects.
        all_mentioned_supported = all(
            _claim_supported_by_quotes(subj, q_quotes) for subj in mentioned_subjects
        )
        has_verified_candidate_subject = any(
            normalize_for_evidence_match(subj) in verified_subject_keys
            for subj in mentioned_subjects
        )
        if not (all_mentioned_supported and has_verified_candidate_subject):
            continue

        relevant_ev = [
            ev
            for ev in verified_ev
            if any(_claim_supported_by_quotes(subj, [ev.quote]) for subj in mentioned_subjects)
        ]
        if relevant_ev:
            add_question(ai_q.model_copy(update={"supporting_evidence": relevant_ev}))

    return questions[:8]


def _build_final_conclusion(
    draft: ResumeAIAnalysisDraft,
    assessment: RoleAssessment,
    verified_strengths: List[ResumeObservation],
    recommendations: List[ImprovementRecommendation],
    roadmap: LearningRoadmap,
    questions: List[InterviewQuestionRecommendation],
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

    skills_to_learn = [item.topic for item in roadmap.items[:4]]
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
    ) -> ResumeGuidanceBundle:
        skills = _deduplicate_skills(draft.candidate_profile.skills)
        demonstrated_skill_names = {
            normalize_for_evidence_match(s.name)
            for s in skills
            if s.evidence_level == "demonstrated" and _skill_is_supported(s)
        }

        verified_strengths = _filter_verified_strengths(draft)
        improvement_areas = _build_improvement_areas(draft, assessment)
        recommendations = _build_recommendations(draft, assessment, demonstrated_skill_names)
        roadmap = _build_learning_roadmap(draft, assessment, demonstrated_skill_names)
        questions = _build_interview_questions(draft, assessment)
        conclusion = _build_final_conclusion(
            draft=draft,
            assessment=assessment,
            verified_strengths=verified_strengths,
            recommendations=recommendations,
            roadmap=roadmap,
            questions=questions,
        )

        return ResumeGuidanceBundle(
            strengths=verified_strengths,
            improvement_areas=improvement_areas,
            recommendations=recommendations,
            learning_roadmap=roadmap,
            interview_questions=questions,
            final_conclusion=conclusion,
        )
