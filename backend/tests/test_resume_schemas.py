from datetime import datetime, timezone
import json
import pytest
from pydantic import ValidationError

from app.schemas.resume import (
    SCORE_DIMENSION_WEIGHTS,
    CandidateEducation,
    CandidateExperience,
    CandidateProfile,
    CandidateProject,
    CandidateSkill,
    ImprovementRecommendation,
    InterviewQuestionRecommendation,
    LearningRoadmap,
    LearningRoadmapItem,
    RequirementMatch,
    RequirementMatchSummary,
    ResumeAnalysisResponse,
    ResumeAnalyzeOptions,
    ResumeConclusion,
    ResumeDocumentInfo,
    ResumeEvidence,
    ResumeObservation,
    ResumeReportRequest,
    RoleAssessment,
    ScoreDimension,
)


def _sample_evidence(section: str = "Projects") -> ResumeEvidence:
    return ResumeEvidence(
        quote="Built a FastAPI microservice handling 200 req/s with PostgreSQL caching.",
        source_section=section,
    )


def _sample_dimensions() -> list[ScoreDimension]:
    labels = {
        "required_skill_coverage": "Required Skill Coverage",
        "technical_evidence": "Technical Evidence",
        "project_relevance": "Project Relevance",
        "education_experience_relevance": "Education & Experience Relevance",
        "resume_readability": "Resume Readability",
    }
    return [
        ScoreDimension(
            key=key,
            label=labels[key],
            score=78,
            weight=weight,
            rationale=f"Evaluated {labels[key].lower()} from resume excerpts.",
            evidence=[_sample_evidence()],
            improvements=["Add measurable latency benchmarks where available."],
        )
        for key, weight in SCORE_DIMENSION_WEIGHTS.items()
    ]


def _sample_analysis_payload() -> dict:
    return {
        "analysis_id": "res-analysis-001",
        "generated_at": datetime(2026, 12, 11, 17, 0, tzinfo=timezone.utc),
        "document": ResumeDocumentInfo(
            file_name="student_resume.pdf",
            file_type="PDF",
            page_count=1,
            extracted_characters=2450,
            extraction_status="success",
            warnings=[],
        ),
        "candidate_profile": CandidateProfile(
            skills=[
                CandidateSkill(
                    name="Python",
                    category="programming_language",
                    evidence_level="demonstrated",
                    supporting_evidence=[_sample_evidence("Skills")],
                )
            ],
            projects=[
                CandidateProject(
                    name="Distributed Task Queue",
                    description_summary="Async worker queue built with Python and Redis.",
                    technologies_used=["Python", "FastAPI", "Redis"],
                    contributions=["Implemented retry backoff and dead-letter queue."],
                    outcomes=["Reduced failed job retries in local load testing."],
                    supporting_evidence=[_sample_evidence("Projects")],
                    improvement_observations=["Clarify benchmark dataset size."],
                )
            ],
            experience=[
                CandidateExperience(
                    role_title="Backend Intern",
                    organization="Acme Labs",
                    duration="May 2025 - Aug 2025",
                    responsibilities=["Maintained REST endpoints in FastAPI."],
                    achievements=["Added request validation tests."],
                    evidence=[_sample_evidence("Experience")],
                )
            ],
            education=[
                CandidateEducation(
                    qualification="B.Tech Computer Science",
                    institution="State University",
                    field_of_study="Computer Science",
                    graduation_year="2026",
                    supporting_evidence=[_sample_evidence("Education")],
                )
            ],
        ),
        "role_assessment": RoleAssessment(
            target_role="Backend Software Engineer",
            assessment_type="job_match",
            overall_score=78,
            score_label="Strong Foundation",
            job_description_provided=True,
            dimensions=_sample_dimensions(),
            requirement_matches=RequirementMatchSummary(
                matched=[
                    RequirementMatch(
                        requirement="Python & FastAPI",
                        status="matched",
                        supporting_evidence=[_sample_evidence()],
                        explanation="Demonstrated in internship and project work.",
                    )
                ],
                partial=[
                    RequirementMatch(
                        requirement="PostgreSQL query tuning",
                        status="partial",
                        supporting_evidence=[_sample_evidence()],
                        explanation="PostgreSQL is used, but indexing/tuning details are limited.",
                    )
                ],
                not_detected=[
                    RequirementMatch(
                        requirement="Kubernetes",
                        status="not_detected",
                        supporting_evidence=[],
                        explanation="Kubernetes was not detected in resume.",
                    )
                ],
            ),
        ),
        "strengths": [
            ResumeObservation(
                title="Clear Backend Project Evidence",
                description="Projects demonstrate API design and async worker patterns.",
                supporting_evidence=[_sample_evidence("Projects")],
                source_section="Projects",
            )
        ],
        "improvement_areas": [
            ResumeObservation(
                title="Container Orchestration Exposure",
                description="Container deployment details were not detected in resume.",
                supporting_evidence=[],
                source_section="Skills",
            )
        ],
        "recommendations": [
            ImprovementRecommendation(
                priority="high",
                category="skill_development",
                identified_issue="Container orchestration is not detected in resume.",
                recommended_action="Build and document a containerized deployment for an existing service.",
                why_it_matters="Backend roles frequently expect deployment familiarity.",
                suggested_concepts=["Docker Compose", "Kubernetes Pods & Services"],
            )
        ],
        "learning_roadmap": LearningRoadmap(
            summary="Focus on database tuning and containerization next.",
            items=[
                LearningRoadmapItem(
                    topic="PostgreSQL Indexing & Query Plans",
                    priority="high",
                    reason="Database is used but optimization depth is not shown.",
                    expected_outcome="Ability to diagnose slow queries with EXPLAIN ANALYZE.",
                    practice_activity="Benchmark B-tree vs composite indexes on sample queries.",
                )
            ],
        ),
        "interview_questions": [
            InterviewQuestionRecommendation(
                question="How did you handle idempotency and retries in your Redis task queue?",
                category="System Design",
                difficulty="medium",
                supporting_evidence=[_sample_evidence("Projects")],
                rationale="Directly probes the candidate's task queue implementation.",
            )
        ],
        "final_conclusion": ResumeConclusion(
            overall_summary="Solid backend fundamentals with clear Python/FastAPI project evidence.",
            highest_priority_improvements=["Add database optimization details to project bullets."],
            skills_to_learn=["Container orchestration", "SQL query profiling"],
            interview_prep_focus=["Async worker reliability", "REST API error handling"],
            final_recommendation="Strengthen deployment and database depth before targeting backend roles.",
        ),
    }


def test_valid_resume_analyze_options():
    opts = ResumeAnalyzeOptions(
        target_role="  Backend Engineer  ",
        job_description="  Looking for Python and FastAPI experience.  ",
    )
    assert opts.target_role == "Backend Engineer"
    assert opts.job_description == "Looking for Python and FastAPI experience."


def test_missing_or_blank_target_role_rejected():
    with pytest.raises(ValidationError):
        ResumeAnalyzeOptions(target_role="   ")

    with pytest.raises(ValidationError):
        ResumeAnalyzeOptions()  # type: ignore[call-arg]


def test_optional_job_description():
    opts_none = ResumeAnalyzeOptions(target_role="ML Engineer")
    assert opts_none.job_description is None

    opts_blank = ResumeAnalyzeOptions(target_role="ML Engineer", job_description="   ")
    assert opts_blank.job_description is None

    with pytest.raises(ValidationError):
        ResumeAnalyzeOptions(target_role="ML Engineer", job_description="x" * 10001)


def test_valid_document_metadata():
    doc = ResumeDocumentInfo(
        file_name="resume.docx",
        file_type="docx",  # normalized to DOCX
        page_count=2,
        extracted_characters=1800,
        extraction_status="success",
        warnings=[],
    )
    assert doc.file_type == "DOCX"
    assert doc.page_count == 2


def test_invalid_document_metadata_rejected():
    with pytest.raises(ValidationError):
        ResumeDocumentInfo(
            file_name="/tmp/uploads/resume.pdf",
            file_type="PDF",
            page_count=1,
            extracted_characters=100,
            extraction_status="success",
        )

    with pytest.raises(ValidationError):
        ResumeDocumentInfo(
            file_name="resume.exe",
            file_type="EXE",  # type: ignore[arg-type]
            extracted_characters=100,
            extraction_status="success",
        )

    with pytest.raises(ValidationError):
        ResumeDocumentInfo(
            file_name="resume.pdf",
            file_type="PDF",
            page_count=0,
            extracted_characters=-5,
            extraction_status="partial",
        )


def test_valid_candidate_profile():
    profile = CandidateProfile(
        skills=[
            CandidateSkill(
                name="PostgreSQL",
                category="database",
                evidence_level="mentioned",
                supporting_evidence=[],
            )
        ]
    )
    assert profile.skills[0].name == "PostgreSQL"
    assert profile.projects == []

    # Contact info fields are forbidden
    with pytest.raises(ValidationError):
        CandidateProfile(email="student@example.com")  # type: ignore[call-arg]


def test_valid_evidence_structure():
    ev = _sample_evidence("Experience")
    assert ev.source_section == "Experience"
    with pytest.raises(ValidationError):
        ResumeEvidence(quote="   ", source_section="Projects")


def test_all_five_required_scoring_dimensions():
    dims = _sample_dimensions()
    assessment = RoleAssessment(
        target_role="Backend Engineer",
        assessment_type="role_readiness",
        overall_score=78,
        score_label="Ready",
        job_description_provided=False,
        dimensions=dims,
        requirement_matches=RequirementMatchSummary(),
    )
    assert len(assessment.dimensions) == 5
    assert sum(d.weight for d in assessment.dimensions) == 100


def test_duplicate_scoring_dimensions_rejected():
    dims = _sample_dimensions()
    dims[-1] = dims[0]  # duplicate key
    with pytest.raises(ValidationError, match="Duplicate"):
        RoleAssessment(
            target_role="Backend Engineer",
            assessment_type="role_readiness",
            overall_score=78,
            score_label="Ready",
            job_description_provided=False,
            dimensions=dims,
            requirement_matches=RequirementMatchSummary(),
        )


def test_incorrect_scoring_weights_rejected():
    with pytest.raises(ValidationError, match="weight 35"):
        ScoreDimension(
            key="required_skill_coverage",
            label="Required Skill Coverage",
            score=80,
            weight=30,
            rationale="Invalid weight test.",
        )


def test_scores_outside_0_to_100_rejected():
    with pytest.raises(ValidationError):
        ScoreDimension(
            key="resume_readability",
            label="Resume Readability",
            score=101,
            weight=10,
            rationale="Out of range.",
        )
    with pytest.raises(ValidationError):
        ScoreDimension(
            key="resume_readability",
            label="Resume Readability",
            score=-1,
            weight=10,
            rationale="Negative score.",
        )


def test_invalid_assessment_type_rejected():
    with pytest.raises(ValidationError):
        RoleAssessment(
            target_role="Backend Engineer",
            assessment_type="guaranteed_hire",  # type: ignore[arg-type]
            overall_score=80,
            score_label="Strong",
            job_description_provided=False,
            dimensions=_sample_dimensions(),
            requirement_matches=RequirementMatchSummary(),
        )

    # job_match requires job_description_provided=True
    with pytest.raises(ValidationError):
        RoleAssessment(
            target_role="Backend Engineer",
            assessment_type="job_match",
            overall_score=80,
            score_label="Strong",
            job_description_provided=False,
            dimensions=_sample_dimensions(),
            requirement_matches=RequirementMatchSummary(),
        )


def test_invalid_recommendation_priority_rejected():
    with pytest.raises(ValidationError):
        ImprovementRecommendation(
            priority="urgent",  # type: ignore[arg-type]
            category="resume_presentation",
            identified_issue="Missing summary",
            recommended_action="Add concise summary",
            why_it_matters="Helps recruiters scan quickly",
        )


def test_valid_final_analysis_response():
    response = ResumeAnalysisResponse(**_sample_analysis_payload())
    assert response.analysis_id == "res-analysis-001"
    assert response.role_assessment.overall_score == 78
    assert len(response.interview_questions) == 1


def test_invalid_or_incomplete_nested_responses_rejected():
    payload = _sample_analysis_payload()
    del payload["final_conclusion"]
    with pytest.raises(ValidationError):
        ResumeAnalysisResponse(**payload)

    # Interview question without supporting evidence must be rejected
    bad_payload = _sample_analysis_payload()
    bad_payload["interview_questions"] = [
        {
            "question": "Explain microservices.",
            "category": "System Design",
            "difficulty": "medium",
            "supporting_evidence": [],
            "rationale": "Generic question without evidence.",
        }
    ]
    with pytest.raises(ValidationError):
        ResumeAnalysisResponse(**bad_payload)


def test_camelcase_json_serialization():
    response = ResumeAnalysisResponse(**_sample_analysis_payload())
    serialized = json.loads(response.model_dump_json(by_alias=True))

    assert "analysisId" in serialized
    assert "generatedAt" in serialized
    assert "candidateProfile" in serialized
    assert "roleAssessment" in serialized
    assert "finalConclusion" in serialized
    assert serialized["document"]["fileName"] == "student_resume.pdf"
    assert serialized["roleAssessment"]["jobDescriptionProvided"] is True

    # Round-trip from camelCase JSON back into Pydantic model
    rehydrated = ResumeAnalysisResponse.model_validate(serialized)
    assert rehydrated.analysis_id == response.analysis_id
    assert rehydrated.role_assessment.target_role == response.role_assessment.target_role


def test_resume_report_request_validation():
    response = ResumeAnalysisResponse(**_sample_analysis_payload())
    req = ResumeReportRequest(analysis=response)
    assert req.analysis.analysis_id == "res-analysis-001"

    with pytest.raises(ValidationError):
        ResumeReportRequest(analysis={"analysisId": "incomplete"})  # type: ignore[arg-type]
