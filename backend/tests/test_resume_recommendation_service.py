from datetime import datetime, timezone

from app.schemas.resume import ResumeAnalysisResponse, ResumeDocumentInfo
from app.schemas.resume_ai import ResumeAIAnalysisDraft
from app.services.resume_evidence_service import verify_analysis_draft
from app.services.resume_recommendation_service import (
    ResumeGuidanceBundle,
    ResumeRecommendationService,
)
from app.services.resume_scoring_service import ResumeScoringService
from tests.test_resume_analysis_service import _sample_draft_dict

SAMPLE_RESUME_TEXT = (
    "Summary\n"
    "Backend engineering student.\n\n"
    "Skills\n"
    "- Python, FastAPI, PostgreSQL, Docker, Git\n\n"
    "Projects\n"
    "- Order Service API: Built REST APIs using FastAPI and Python.\n"
    "- Implemented async request handlers.\n"
    "- Used PostgreSQL for persistent storage.\n\n"
    "Education\n"
    "B.Tech Computer Science, State University (2026)"
)


def _doc_info() -> ResumeDocumentInfo:
    return ResumeDocumentInfo(
        file_name="resume.pdf",
        file_type="PDF",
        page_count=1,
        extracted_characters=len(SAMPLE_RESUME_TEXT),
        extraction_status="success",
        warnings=[],
    )


def _build_verified_and_scored(
    *,
    with_jd: bool = True,
    target_role: str = "Backend Software Engineer",
    resume_text: str = SAMPLE_RESUME_TEXT,
    mutate=None,
):
    raw = _sample_draft_dict(with_jd=with_jd)
    if mutate:
        mutate(raw)
    draft = ResumeAIAnalysisDraft.model_validate(raw)
    verified, _ = verify_analysis_draft(draft, resume_text)
    assessment = ResumeScoringService().score(
        draft=verified,
        document_info=_doc_info(),
        extracted_text=resume_text,
        target_role=target_role,
        job_description_provided=with_jd,
    )
    return verified, assessment


def test_strong_vs_weak_dimensions_produce_different_recommendation_priorities():
    rec_service = ResumeRecommendationService()

    # Weak profile: unverified requirement matches + no projects -> high-priority recommendations
    def make_weak(raw):
        raw["candidateProfile"]["projects"] = []
        raw["requirementMatches"] = {
            "matched": [],
            "partial": [],
            "notDetected": [
                {"requirement": "Kubernetes", "status": "not_detected", "supportingEvidence": [], "explanation": "Not detected in resume."},
                {"requirement": "Redis", "status": "not_detected", "supportingEvidence": [], "explanation": "Not detected in resume."},
            ],
        }

    weak_draft, weak_assessment = _build_verified_and_scored(with_jd=True, mutate=make_weak)
    weak_guidance = rec_service.generate_guidance(draft=weak_draft, assessment=weak_assessment)
    assert any(r.priority == "high" for r in weak_guidance.recommendations)

    # Strong profile: verified requirements, verified skills, verified complete project
    def make_strong(raw):
        raw["candidateProfile"]["skills"] = [
            {
                "name": "Python",
                "category": "programming_language",
                "evidenceLevel": "demonstrated",
                "supportingEvidence": [{"quote": "Built REST APIs using FastAPI and Python.", "sourceSection": "Projects"}],
            },
            {
                "name": "FastAPI",
                "category": "framework",
                "evidenceLevel": "demonstrated",
                "supportingEvidence": [{"quote": "Built REST APIs using FastAPI and Python.", "sourceSection": "Projects"}],
            },
        ]
        raw["candidateProfile"]["projects"] = [
            {
                "name": "Order Service API",
                "descriptionSummary": "Built REST APIs using FastAPI and Python.",
                "technologiesUsed": ["Python", "FastAPI"],
                "contributions": ["Implemented async request handlers."],
                "outcomes": ["Used PostgreSQL for persistent storage."],
                "supportingEvidence": [
                    {"quote": "Built REST APIs using FastAPI and Python.", "sourceSection": "Projects"},
                    {"quote": "Implemented async request handlers.", "sourceSection": "Projects"},
                    {"quote": "Used PostgreSQL for persistent storage.", "sourceSection": "Projects"},
                ],
                "improvementObservations": [],
            }
        ]
        raw["requirementMatches"] = {
            "matched": [
                {
                    "requirement": "Python",
                    "status": "matched",
                    "supportingEvidence": [{"quote": "Built REST APIs using FastAPI and Python.", "sourceSection": "Projects"}],
                    "explanation": "Matched.",
                },
                {
                    "requirement": "FastAPI",
                    "status": "matched",
                    "supportingEvidence": [{"quote": "Built REST APIs using FastAPI and Python.", "sourceSection": "Projects"}],
                    "explanation": "Matched.",
                },
            ],
            "partial": [],
            "notDetected": [],
        }

    strong_draft, strong_assessment = _build_verified_and_scored(with_jd=True, mutate=make_strong)
    strong_guidance = rec_service.generate_guidance(draft=strong_draft, assessment=strong_assessment)
    assert strong_assessment.overall_score > weak_assessment.overall_score
    assert strong_guidance.recommendations[0].priority != "high" or len(
        [r for r in strong_guidance.recommendations if r.priority == "high"]
    ) < len([r for r in weak_guidance.recommendations if r.priority == "high"])


def test_recommendations_reference_target_role():
    draft, assessment = _build_verified_and_scored(with_jd=True, target_role="Platform Backend Engineer")
    guidance = ResumeRecommendationService().generate_guidance(draft=draft, assessment=assessment)
    combined_text = " ".join(
        f"{r.identified_issue} {r.recommended_action} {r.why_it_matters}"
        for r in guidance.recommendations
    )
    assert "Platform Backend Engineer" in combined_text


def test_unverified_strengths_not_treated_as_established_candidate_strengths():
    def add_unverified_strength(raw):
        raw["strengths"].append(
            {
                "title": "Built Global Distributed Database",
                "description": "Fabricated strength.",
                "supportingEvidence": [
                    {"quote": "Led 40-person database kernel team.", "sourceSection": "Experience"}
                ],
                "sourceSection": "Experience",
            }
        )

    draft, assessment = _build_verified_and_scored(with_jd=False, mutate=add_unverified_strength)
    guidance = ResumeRecommendationService().generate_guidance(draft=draft, assessment=assessment)
    titles = [s.title for s in guidance.strengths]
    assert "Built Global Distributed Database" not in titles
    assert "Built Global Distributed Database" not in guidance.final_conclusion.overall_summary


def test_missing_jd_requirements_generate_skill_development_and_roadmap_gaps():
    def with_missing(raw):
        raw["requirementMatches"]["notDetected"] = [
            {
                "requirement": "Kubernetes",
                "status": "not_detected",
                "supportingEvidence": [],
                "explanation": "Kubernetes was not detected in resume.",
            }
        ]

    draft, assessment = _build_verified_and_scored(with_jd=True, mutate=with_missing)
    guidance = ResumeRecommendationService().generate_guidance(draft=draft, assessment=assessment)

    skill_dev = [r for r in guidance.recommendations if r.category == "skill_development"]
    assert any("Kubernetes" in " ".join(r.suggested_concepts) for r in skill_dev)
    assert guidance.learning_roadmap.items[0].topic == "Kubernetes"
    assert guidance.learning_roadmap.items[0].priority == "high"
    # Never invent external courses or links
    roadmap_text = guidance.learning_roadmap.summary + " ".join(
        f"{i.reason} {i.practice_activity}" for i in guidance.learning_roadmap.items
    )
    assert "http://" not in roadmap_text and "https://" not in roadmap_text


def test_demonstrated_skills_not_recommended_as_missing():
    def with_python_demo_and_ai_rec(raw):
        raw["recommendations"].append(
            {
                "priority": "high",
                "category": "skill_development",
                "identifiedIssue": "Candidate should learn Python.",
                "recommendedAction": "Learn Python basics.",
                "whyItMatters": "Important.",
                "suggestedConcepts": ["Python"],
            }
        )

    draft, assessment = _build_verified_and_scored(with_jd=False, mutate=with_python_demo_and_ai_rec)
    guidance = ResumeRecommendationService().generate_guidance(draft=draft, assessment=assessment)

    assert all(normalize_topic != "python" for normalize_topic in [i.topic.casefold() for i in guidance.learning_roadmap.items])
    assert all(
        "python" not in [c.casefold() for c in r.suggested_concepts]
        for r in guidance.recommendations
        if r.category == "skill_development"
    )


def test_interview_questions_grounded_only_in_verified_projects_and_skills():
    def mutate(raw):
        raw["candidateProfile"]["projects"][0]["technologiesUsed"] = ["FastAPI", "Python", "QuantumRust"]
        raw["interviewQuestions"].append(
            {
                "question": "Explain QuantumRust memory model?",
                "category": "Systems",
                "difficulty": "hard",
                "supportingEvidence": [
                    {"quote": "Built QuantumRust hypervisor.", "sourceSection": "Projects"}
                ],
                "rationale": "Fabricated.",
            }
        )

    draft, assessment = _build_verified_and_scored(with_jd=False, mutate=mutate)
    guidance = ResumeRecommendationService().generate_guidance(draft=draft, assessment=assessment)

    assert len(guidance.interview_questions) >= 2
    for q in guidance.interview_questions:
        assert all(ev.is_verified for ev in q.supporting_evidence)
        assert "QuantumRust" not in q.question


def test_fresher_and_mode_distinctions_in_conclusion():
    draft_jm, assessment_jm = _build_verified_and_scored(with_jd=True)
    guidance_jm = ResumeRecommendationService().generate_guidance(draft=draft_jm, assessment=assessment_jm)

    draft_rr, assessment_rr = _build_verified_and_scored(with_jd=False)
    guidance_rr = ResumeRecommendationService().generate_guidance(draft=draft_rr, assessment=assessment_rr)

    assert "Job Match Assessment" in guidance_jm.final_conclusion.overall_summary
    assert "Role Readiness Assessment" in guidance_rr.final_conclusion.overall_summary
    assert str(assessment_jm.overall_score) in guidance_jm.final_conclusion.overall_summary
    assert "without penalizing the absence of prior employment" in guidance_rr.final_conclusion.overall_summary
    assert "guarantee" in guidance_jm.final_conclusion.final_recommendation.lower()


def test_no_duplicates_deterministic_and_validates_against_canonical_response():
    def with_duplicates(raw):
        raw["recommendations"].append(dict(raw["recommendations"][0]))
        raw["interviewQuestions"].append(dict(raw["interviewQuestions"][0]))

    draft, assessment = _build_verified_and_scored(with_jd=True, mutate=with_duplicates)
    service = ResumeRecommendationService()

    g1 = service.generate_guidance(draft=draft, assessment=assessment)
    g2 = service.generate_guidance(draft=draft, assessment=assessment)

    assert isinstance(g1, ResumeGuidanceBundle)
    assert g1.model_dump() == g2.model_dump()

    q_texts = [q.question.strip().casefold() for q in g1.interview_questions]
    assert len(q_texts) == len(set(q_texts))

    rec_actions = [r.recommended_action.strip().casefold() for r in g1.recommendations]
    assert len(rec_actions) == len(set(rec_actions))

    # Validates cleanly inside canonical ResumeAnalysisResponse
    canonical = ResumeAnalysisResponse(
        analysis_id="analysis-guidance-001",
        generated_at=datetime(2026, 12, 11, 23, 55, tzinfo=timezone.utc),
        document=_doc_info(),
        candidate_profile=draft.candidate_profile,
        role_assessment=assessment,
        strengths=g1.strengths,
        improvement_areas=g1.improvement_areas,
        recommendations=g1.recommendations,
        learning_roadmap=g1.learning_roadmap,
        interview_questions=g1.interview_questions,
        final_conclusion=g1.final_conclusion,
    )
    assert canonical.final_conclusion == g1.final_conclusion


# ---------------------------------------------------------------------------
# Prompt 9.1: Guidance Evidence Integrity Regression Tests
# ---------------------------------------------------------------------------

def test_unrelated_python_quote_does_not_validate_aws_strength():
    def mutate(raw):
        raw["strengths"] = [
            {
                "title": "Deployed AWS infrastructure",
                "description": "Managed production AWS clusters.",
                "supportingEvidence": [
                    {"quote": "Built REST APIs using FastAPI and Python.", "sourceSection": "Projects"}
                ],
                "sourceSection": "Projects",
            },
            {
                "title": "Built REST APIs using FastAPI and Python",
                "description": "Implemented REST endpoints in FastAPI and Python.",
                "supportingEvidence": [
                    {"quote": "Built REST APIs using FastAPI and Python.", "sourceSection": "Projects"}
                ],
                "sourceSection": "Projects",
            },
        ]

    draft, assessment = _build_verified_and_scored(with_jd=False, mutate=mutate)
    guidance = ResumeRecommendationService().generate_guidance(draft=draft, assessment=assessment)

    titles = [s.title for s in guidance.strengths]
    assert "Deployed AWS infrastructure" not in titles
    assert "Built REST APIs using FastAPI and Python" in titles
    assert "Deployed AWS infrastructure" not in guidance.final_conclusion.overall_summary


def test_demonstrated_aws_skill_with_unrelated_python_quote_not_treated_as_established():
    def mutate(raw):
        raw["candidateProfile"]["skills"] = [
            {
                "name": "AWS",
                "category": "cloud",
                "evidenceLevel": "demonstrated",
                "supportingEvidence": [
                    {"quote": "Built REST APIs using FastAPI and Python.", "sourceSection": "Projects"}
                ],
            }
        ]
        raw["requirementMatches"] = {
            "matched": [],
            "partial": [],
            "notDetected": [
                {
                    "requirement": "AWS",
                    "status": "not_detected",
                    "supportingEvidence": [],
                    "explanation": "AWS was not detected in resume.",
                }
            ],
        }

    draft, assessment = _build_verified_and_scored(with_jd=True, mutate=mutate)
    guidance = ResumeRecommendationService().generate_guidance(draft=draft, assessment=assessment)

    # AWS must NOT be excluded from skill_development or learning roadmap
    roadmap_topics = [i.topic.casefold() for i in guidance.learning_roadmap.items]
    assert "aws" in roadmap_topics
    skill_dev = [r for r in guidance.recommendations if r.category == "skill_development"]
    assert any("AWS" in " ".join(r.suggested_concepts) for r in skill_dev)
    # AWS must NOT produce a skill-specific interview question claiming verified AWS usage
    assert all("work with AWS" not in q.question for q in guidance.interview_questions)


def test_unsupported_improvement_areas_not_blindly_returned():
    def mutate(raw):
        raw["improvementAreas"] = [
            {
                "title": "Fabricated Terraform Migration Claim",
                "description": "Candidate struggled with Terraform state locking.",
                "supportingEvidence": [
                    {"quote": "Built REST APIs using FastAPI and Python.", "sourceSection": "Projects"}
                ],
                "sourceSection": "Projects",
            }
        ]

    draft, assessment = _build_verified_and_scored(with_jd=False, mutate=mutate)
    guidance = ResumeRecommendationService().generate_guidance(draft=draft, assessment=assessment)

    titles = [a.title for a in guidance.improvement_areas]
    assert "Fabricated Terraform Migration Claim" not in titles
    assert len(guidance.improvement_areas) >= 1  # deterministic dimension areas still included


def test_fabricated_ai_question_with_unrelated_verified_quote_rejected():
    def mutate(raw):
        raw["interviewQuestions"] = [
            {
                "question": "How did you architect Kubernetes multi-region ingress?",
                "category": "Infrastructure",
                "difficulty": "hard",
                "supportingEvidence": [
                    {"quote": "Built REST APIs using FastAPI and Python.", "sourceSection": "Projects"}
                ],
                "rationale": "Unrelated quote attached to Kubernetes question.",
            },
            {
                "question": "How did you structure FastAPI endpoints in your project?",
                "category": "Backend Engineering",
                "difficulty": "medium",
                "supportingEvidence": [
                    {"quote": "Built REST APIs using FastAPI and Python.", "sourceSection": "Projects"}
                ],
                "rationale": "Grounded in FastAPI quote.",
            },
        ]

    draft, assessment = _build_verified_and_scored(with_jd=False, mutate=mutate)
    guidance = ResumeRecommendationService().generate_guidance(draft=draft, assessment=assessment)

    questions_text = [q.question for q in guidance.interview_questions]
    assert not any("Kubernetes multi-region ingress" in qt for qt in questions_text)
    assert any("FastAPI" in qt for qt in questions_text)


def test_genuine_verified_experience_and_skill_questions_generated():
    resume_exp = SAMPLE_RESUME_TEXT + "\n\nExperience\nBackend Intern at Acme: Built REST APIs using FastAPI."

    def mutate(raw):
        raw["candidateProfile"]["experience"] = [
            {
                "roleTitle": "Backend Intern",
                "organization": "Acme",
                "duration": "2025",
                "responsibilities": ["Built REST APIs using FastAPI."],
                "achievements": [],
                "evidence": [
                    {"quote": "Backend Intern at Acme: Built REST APIs using FastAPI.", "sourceSection": "Experience"}
                ],
            }
        ]

    draft, assessment = _build_verified_and_scored(with_jd=False, resume_text=resume_exp, mutate=mutate)
    guidance = ResumeRecommendationService().generate_guidance(draft=draft, assessment=assessment)

    categories = {q.category for q in guidance.interview_questions}
    assert "Project Architecture" in categories
    assert "Experience Deep-Dive" in categories
    assert "Technical Fundamentals" in categories


def test_partial_jd_requirement_with_unrelated_evidence_described_as_evidence_gap():
    def mutate(raw):
        raw["requirementMatches"] = {
            "matched": [],
            "partial": [
                {
                    "requirement": "AWS Lambda",
                    "status": "partial",
                    "supportingEvidence": [
                        {"quote": "Built REST APIs using FastAPI and Python.", "sourceSection": "Projects"}
                    ],
                    "explanation": "Unrelated quote.",
                },
                {
                    "requirement": "PostgreSQL",
                    "status": "partial",
                    "supportingEvidence": [
                        {"quote": "Used PostgreSQL for persistent storage.", "sourceSection": "Projects"}
                    ],
                    "explanation": "Supported partial.",
                },
            ],
            "notDetected": [],
        }

    draft, assessment = _build_verified_and_scored(with_jd=True, mutate=mutate)
    guidance = ResumeRecommendationService().generate_guidance(draft=draft, assessment=assessment)

    by_topic = {item.topic: item for item in guidance.learning_roadmap.items}
    assert "AWS Lambda" in by_topic
    assert "evidence gap" in by_topic["AWS Lambda"].reason.lower()
    assert "partially demonstrated" not in by_topic["AWS Lambda"].reason.lower()
    assert by_topic["AWS Lambda"].priority == "medium"

    assert "PostgreSQL" in by_topic
    assert "partially demonstrated" in by_topic["PostgreSQL"].reason.lower()
    assert by_topic["PostgreSQL"].priority == "high"


# ---------------------------------------------------------------------------
# Prompt 9.2: Question Evidence & Mixed-Subject Filtering Regression Tests
# ---------------------------------------------------------------------------

def test_skill_and_project_tech_questions_attach_actual_supporting_quotes_not_first_quote():
    resume_txt = (
        SAMPLE_RESUME_TEXT
        + "\n- Unrelated note about documentation."
        + "\n- Deployed AWS ECS containers."
    )

    def mutate(raw):
        raw["candidateProfile"]["skills"] = [
            {
                "name": "AWS",
                "category": "cloud",
                "evidenceLevel": "demonstrated",
                "supportingEvidence": [
                    {"quote": "Built REST APIs using FastAPI and Python.", "sourceSection": "Projects"},
                    {"quote": "Deployed AWS ECS containers.", "sourceSection": "Projects"},
                ],
            }
        ]
        raw["candidateProfile"]["projects"] = [
            {
                "name": "Cloud API",
                "descriptionSummary": "Unrelated note about documentation.",
                "technologiesUsed": ["AWS"],
                "contributions": ["Deployed AWS ECS containers."],
                "outcomes": [],
                "supportingEvidence": [
                    {"quote": "Unrelated note about documentation.", "sourceSection": "Projects"},
                    {"quote": "Deployed AWS ECS containers.", "sourceSection": "Projects"},
                ],
                "improvementObservations": [],
            }
        ]
        raw["interviewQuestions"] = []

    draft, assessment = _build_verified_and_scored(with_jd=False, resume_text=resume_txt, mutate=mutate)
    guidance = ResumeRecommendationService().generate_guidance(draft=draft, assessment=assessment)

    skill_qs = [q for q in guidance.interview_questions if q.category == "Technical Fundamentals"]
    assert len(skill_qs) == 1
    assert [ev.quote for ev in skill_qs[0].supporting_evidence] == ["Deployed AWS ECS containers."]

    tech_qs = [q for q in guidance.interview_questions if q.category == "Technology Trade-offs"]
    assert len(tech_qs) == 1
    assert [ev.quote for ev in tech_qs[0].supporting_evidence] == ["Deployed AWS ECS containers."]


def test_mixed_subject_ai_question_rejected_while_single_verified_subject_accepted():
    def mutate(raw):
        raw["requirementMatches"] = {
            "matched": [],
            "partial": [],
            "notDetected": [
                {
                    "requirement": "Kubernetes",
                    "status": "not_detected",
                    "supportingEvidence": [],
                    "explanation": "Kubernetes was not detected in resume.",
                }
            ],
        }
        raw["interviewQuestions"] = [
            {
                "question": "How did you integrate FastAPI with Kubernetes autoscaling?",
                "category": "Architecture",
                "difficulty": "hard",
                "supportingEvidence": [
                    {"quote": "Built REST APIs using FastAPI and Python.", "sourceSection": "Projects"}
                ],
                "rationale": "Mixes verified FastAPI with unsupported Kubernetes.",
            },
            {
                "question": "How did you structure FastAPI dependency injection?",
                "category": "Backend Engineering",
                "difficulty": "medium",
                "supportingEvidence": [
                    {"quote": "Built REST APIs using FastAPI and Python.", "sourceSection": "Projects"}
                ],
                "rationale": "Exclusively about verified FastAPI.",
            },
        ]

    draft, assessment = _build_verified_and_scored(with_jd=True, mutate=mutate)
    guidance = ResumeRecommendationService().generate_guidance(draft=draft, assessment=assessment)

    q_texts = [q.question for q in guidance.interview_questions]
    assert not any("Kubernetes" in q for q in q_texts)
    assert any("FastAPI dependency injection" in q for q in q_texts)
