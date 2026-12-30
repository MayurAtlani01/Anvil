import pytest
from pydantic import ValidationError

from app.schemas.resume import (
    SCORE_DIMENSION_WEIGHTS,
    ResumeDocumentInfo,
    RoleAssessment,
    ScoreDimension,
)
from app.schemas.resume_ai import ResumeAIAnalysisDraft
from app.services.resume_evidence_service import verify_analysis_draft
from app.services.resume_scoring_service import (
    ResumeScoringDataError,
    ResumeScoringService,
    _claim_supported_by_quotes,
)
from tests.test_resume_analysis_service import _sample_draft_dict

SAMPLE_RESUME_TEXT = (
    "Summary\n"
    "Backend Computer Science student.\n\n"
    "Skills\n"
    "- Python, FastAPI, PostgreSQL, Git, Docker\n\n"
    "Projects\n"
    "- Order Service API: Built REST APIs using FastAPI and Python.\n"
    "- Used PostgreSQL for persistent storage.\n"
    "- Implemented async request handlers.\n\n"
    "Education\n"
    "B.Tech Computer Science, State University (2026)"
)


def _doc_info(status: str = "success", warnings: list[str] | None = None) -> ResumeDocumentInfo:
    return ResumeDocumentInfo(
        file_name="resume.pdf",
        file_type="PDF",
        page_count=1,
        extracted_characters=len(SAMPLE_RESUME_TEXT),
        extraction_status=status,  # type: ignore[arg-type]
        warnings=warnings or [],
    )


def _verified_draft(with_jd: bool = True, mutate=None) -> ResumeAIAnalysisDraft:
    raw = _sample_draft_dict(with_jd=with_jd)
    if mutate:
        mutate(raw)
    draft = ResumeAIAnalysisDraft.model_validate(raw)
    verified, _ = verify_analysis_draft(draft, SAMPLE_RESUME_TEXT)
    return verified


def test_five_dimension_construction_and_weights_sum_to_100():
    service = ResumeScoringService()
    draft = _verified_draft(with_jd=True)
    assessment = service.score(
        draft=draft,
        document_info=_doc_info(),
        extracted_text=SAMPLE_RESUME_TEXT,
        target_role="Backend Engineer",
        job_description_provided=True,
    )

    assert isinstance(assessment, RoleAssessment)
    assert len(assessment.dimensions) == 5
    assert {d.key: d.weight for d in assessment.dimensions} == SCORE_DIMENSION_WEIGHTS
    assert sum(d.weight for d in assessment.dimensions) == 100
    assert 0 <= assessment.overall_score <= 100


def test_correct_weighted_overall_score():
    service = ResumeScoringService()
    draft = _verified_draft(with_jd=True)
    assessment = service.score(
        draft=draft,
        document_info=_doc_info(),
        extracted_text=SAMPLE_RESUME_TEXT,
        target_role="Backend Engineer",
        job_description_provided=True,
    )

    expected = round(sum(d.score * d.weight for d in assessment.dimensions) / 100)
    assert assessment.overall_score == expected


def test_matched_partial_and_not_detected_requirement_contributions():
    service = ResumeScoringService()

    # 1 matched ("Python", 100), 1 partial ("PostgreSQL", 50), 1 not_detected ("Kubernetes", 0) -> round(150/3) = 50
    def align_reqs(raw):
        raw["requirementMatches"]["matched"][0]["requirement"] = "Python"
        raw["requirementMatches"]["partial"][0]["requirement"] = "PostgreSQL"

    draft = _verified_draft(with_jd=True, mutate=align_reqs)
    assessment = service.score(
        draft=draft,
        document_info=_doc_info(),
        extracted_text=SAMPLE_RESUME_TEXT,
        target_role="Backend Engineer",
        job_description_provided=True,
    )
    req_dim = next(d for d in assessment.dimensions if d.key == "required_skill_coverage")
    assert req_dim.score == 50
    assert "not detected in the resume do not prove inability" in req_dim.rationale


def test_no_jd_role_readiness_assessment():
    service = ResumeScoringService()
    draft = _verified_draft(with_jd=False)
    assessment = service.score(
        draft=draft,
        document_info=_doc_info(),
        extracted_text=SAMPLE_RESUME_TEXT,
        target_role="Backend Engineer",
        job_description_provided=False,
    )

    assert assessment.assessment_type == "role_readiness"
    assert assessment.job_description_provided is False
    req_dim = next(d for d in assessment.dimensions if d.key == "required_skill_coverage")
    assert "not a job-specific requirement match" in req_dim.rationale


def test_missing_jd_requirements_raises_controlled_error():
    service = ResumeScoringService()
    draft = _verified_draft(with_jd=False)  # empty requirement_matches

    with pytest.raises(ResumeScoringDataError) as exc:
        service.score(
            draft=draft,
            document_info=_doc_info(),
            extracted_text=SAMPLE_RESUME_TEXT,
            target_role="Backend Engineer",
            job_description_provided=True,
        )
    assert exc.value.status_code == 422


def test_verified_vs_unverified_demonstrated_and_partial_skill_scoring():
    service = ResumeScoringService()

    # In _sample_draft_dict:
    # Python: demonstrated + verified quote -> 100
    # Docker: mentioned -> 25
    # PostgreSQL: partial + verified quote -> 60
    # Average: round((100 + 25 + 60) / 3) = round(185 / 3) = 62
    draft_verified = _verified_draft(with_jd=False)
    res1 = service.score(
        draft=draft_verified,
        document_info=_doc_info(),
        extracted_text=SAMPLE_RESUME_TEXT,
        target_role="Backend Engineer",
        job_description_provided=False,
    )
    tech_dim1 = next(d for d in res1.dimensions if d.key == "technical_evidence")
    assert tech_dim1.score == 62

    # Now fabricate Python's quote so it is unverified -> downgraded to 'mentioned' -> 25
    # Average: round((25 + 25 + 60) / 3) = round(110 / 3) = 37
    def break_python_quote(raw):
        raw["candidateProfile"]["skills"][0]["supportingEvidence"][0]["quote"] = "Built nuclear reactor in Python."

    draft_unverified = _verified_draft(with_jd=False, mutate=break_python_quote)
    res2 = service.score(
        draft=draft_unverified,
        document_info=_doc_info(),
        extracted_text=SAMPLE_RESUME_TEXT,
        target_role="Backend Engineer",
        job_description_provided=False,
    )
    tech_dim2 = next(d for d in res2.dimensions if d.key == "technical_evidence")
    assert tech_dim2.score == 37


def test_project_scoring_with_and_without_jd_and_no_projects():
    service = ResumeScoringService()

    # With JD: verified evidence (25) + 2 matched tech reqs ("Python", "PostgreSQL" in Projects block -> round(50 * 2/3) = 33) = 58
    # (descriptionSummary and contributions in _sample_draft_dict contain unverified phrases)
    res_jd = service.score(
        draft=_verified_draft(with_jd=True),
        document_info=_doc_info(),
        extracted_text=SAMPLE_RESUME_TEXT,
        target_role="Backend Engineer",
        job_description_provided=True,
    )
    proj_jd = next(d for d in res_jd.dimensions if d.key == "project_relevance")
    assert proj_jd.score == 58

    # Without JD: verified_ev(20) + all 3 project-block technologies (Python, FastAPI, PostgreSQL -> 20) = 40
    res_no_jd = service.score(
        draft=_verified_draft(with_jd=False),
        document_info=_doc_info(),
        extracted_text=SAMPLE_RESUME_TEXT,
        target_role="Backend Engineer",
        job_description_provided=False,
    )
    proj_no_jd = next(d for d in res_no_jd.dimensions if d.key == "project_relevance")
    assert proj_no_jd.score == 40

    # No projects -> 0 with honest explanation
    draft_no_proj = _verified_draft(with_jd=False, mutate=lambda r: r["candidateProfile"].__setitem__("projects", []))
    res_empty = service.score(
        draft=draft_no_proj,
        document_info=_doc_info(),
        extracted_text=SAMPLE_RESUME_TEXT,
        target_role="Backend Engineer",
        job_description_provided=False,
    )
    proj_empty = next(d for d in res_empty.dimensions if d.key == "project_relevance")
    assert proj_empty.score == 0
    assert "No documented projects" in proj_empty.rationale


def test_education_and_experience_scoring_for_freshers():
    service = ResumeScoringService()
    draft = _verified_draft(with_jd=False)  # experience == [], education + verified project present
    assessment = service.score(
        draft=draft,
        document_info=_doc_info(),
        extracted_text=SAMPLE_RESUME_TEXT,
        target_role="Backend Engineer",
        job_description_provided=False,
    )
    edu_dim = next(d for d in assessment.dimensions if d.key == "education_experience_relevance")
    assert edu_dim.score == 100  # fresher with verified education, field/year, and verified project is not penalized
    assert "absence of verified employment is not penalized" in edu_dim.rationale


def test_resume_readability_observable_indicators_and_parser_warnings():
    service = ResumeScoringService()
    draft = _verified_draft(with_jd=False)

    res_clean = service.score(
        draft=draft,
        document_info=_doc_info(status="success", warnings=[]),
        extracted_text=SAMPLE_RESUME_TEXT,
        target_role="Backend Engineer",
        job_description_provided=False,
    )
    read_clean = next(d for d in res_clean.dimensions if d.key == "resume_readability")
    assert "Visual layout, margins, fonts, and colors are not inspected" in read_clean.rationale

    res_warn = service.score(
        draft=draft,
        document_info=_doc_info(status="partial", warnings=["Page 2 contained no extractable text."]),
        extracted_text=SAMPLE_RESUME_TEXT,
        target_role="Backend Engineer",
        job_description_provided=False,
    )
    read_warn = next(d for d in res_warn.dimensions if d.key == "resume_readability")
    assert read_warn.score < read_clean.score
    assert "1 warning(s)" in read_warn.rationale


def test_insufficient_skills_and_empty_inputs_raise_controlled_errors():
    service = ResumeScoringService()
    draft_no_skills = _verified_draft(with_jd=False, mutate=lambda r: r["candidateProfile"].__setitem__("skills", []))

    with pytest.raises(ResumeScoringDataError):
        service.score(
            draft=draft_no_skills,
            document_info=_doc_info(),
            extracted_text=SAMPLE_RESUME_TEXT,
            target_role="Backend Engineer",
            job_description_provided=False,
        )

    with pytest.raises(ResumeScoringDataError):
        service.score(
            draft=_verified_draft(with_jd=False),
            document_info=_doc_info(),
            extracted_text="   ",
            target_role="Backend Engineer",
            job_description_provided=False,
        )


def test_same_inputs_produce_identical_scores():
    service = ResumeScoringService()
    draft = _verified_draft(with_jd=True)
    doc = _doc_info()

    a1 = service.score(
        draft=draft,
        document_info=doc,
        extracted_text=SAMPLE_RESUME_TEXT,
        target_role="Backend Engineer",
        job_description_provided=True,
    )
    a2 = service.score(
        draft=draft,
        document_info=doc,
        extracted_text=SAMPLE_RESUME_TEXT,
        target_role="Backend Engineer",
        job_description_provided=True,
    )
    assert a1.model_dump() == a2.model_dump()


def test_invalid_score_dimensions_rejected_by_pydantic():
    with pytest.raises(ValidationError):
        ScoreDimension(
            key="resume_readability",
            label="Resume Readability",
            score=120,
            weight=10,
            rationale="Invalid",
        )


# ---------------------------------------------------------------------------
# Prompt 8.1: Evidence-Gating & Deduplication Integrity Tests
# ---------------------------------------------------------------------------

def test_requirement_evidence_gating_rules():
    service = ResumeScoringService()

    def setup_reqs(raw):
        raw["requirementMatches"] = {
            "matched": [
                {
                    "requirement": "Python",
                    "status": "matched",
                    "supportingEvidence": [
                        {"quote": "Built REST APIs using FastAPI and Python.", "sourceSection": "Projects"}
                    ],
                    "explanation": "Verified match.",
                },
                {
                    "requirement": "AWS",
                    "status": "matched",
                    "supportingEvidence": [
                        {"quote": "Deployed EKS clusters on AWS.", "sourceSection": "Experience"}
                    ],
                    "explanation": "Fabricated quote.",
                },
                {
                    "requirement": "Terraform",
                    "status": "matched",
                    "supportingEvidence": [],
                    "explanation": "No evidence provided.",
                },
            ],
            "partial": [
                {
                    "requirement": "PostgreSQL",
                    "status": "partial",
                    "supportingEvidence": [
                        {"quote": "Used PostgreSQL for persistent storage.", "sourceSection": "Projects"}
                    ],
                    "explanation": "Verified partial.",
                },
                {
                    "requirement": "Redis",
                    "status": "partial",
                    "supportingEvidence": [
                        {"quote": "Managed Redis cluster.", "sourceSection": "Experience"}
                    ],
                    "explanation": "Unverified partial.",
                },
            ],
            "notDetected": [
                {
                    "requirement": "Kubernetes",
                    "status": "not_detected",
                    "supportingEvidence": [],
                    "explanation": "Not detected in resume.",
                }
            ],
        }

    draft = _verified_draft(with_jd=True, mutate=setup_reqs)
    assessment = service.score(
        draft=draft,
        document_info=_doc_info(),
        extracted_text=SAMPLE_RESUME_TEXT,
        target_role="Backend Engineer",
        job_description_provided=True,
    )
    req_dim = next(d for d in assessment.dimensions if d.key == "required_skill_coverage")
    # 6 total reqs: 1 verified matched (100) + 1 verified partial (50) + 4 zero-point (2 unverified matched, 1 unverified partial, 1 not_detected)
    # round(150 / 6) = 25
    assert req_dim.score == 25
    assert "AI-classified: 3 matched, 2 partial, 1 not detected" in req_dim.rationale
    assert "Requirement-supported: 1 matched (100 pts), 1 partial (50 pts), 3 unverified claimed match(es) (0 pts), 0 unrelated verified quote claim(s) (0 pts)" in req_dim.rationale
    # Original AI classifications remain untouched
    assert len(assessment.requirement_matches.matched) == 3
    assert len(assessment.requirement_matches.partial) == 2


def test_project_technology_evidence_gating_and_boundaries():
    service = ResumeScoringService()
    resume_with_specials = (
        "Skills\n"
        "- Go, SQL, Kubernetes\n\n"
        "Projects\n"
        "- Engine: Built C++, C#, Node.js, and .NET services on Google Cloud with NoSQL.\n"
        "- OtherProj: Used Redis cache.\n\n"
        "Education\n"
        "B.Tech Computer Science, State University (2026)"
    )

    def setup_proj(raw):
        raw["candidateProfile"]["skills"] = [
            {
                "name": "Go",
                "category": "programming_language",
                "evidenceLevel": "mentioned",
                "supportingEvidence": [
                    {"quote": "- Go, SQL, Kubernetes", "sourceSection": "Skills"}
                ],
            }
        ]
        raw["candidateProfile"]["projects"] = [
            {
                "name": "Engine",
                "descriptionSummary": "Built C++, C#, Node.js, and .NET services on Google Cloud with NoSQL.",
                "technologiesUsed": ["C++", "C#", "Node.js", ".NET", "Go", "SQL", "Redis", "Kubernetes"],
                "contributions": ["Built C++, C#, Node.js, and .NET services."],
                "outcomes": [],
                "supportingEvidence": [
                    {
                        "quote": "Built C++, C#, Node.js, and .NET services on Google Cloud with NoSQL.",
                        "sourceSection": "Projects",
                    }
                ],
                "improvementObservations": [],
            }
        ]
        raw["requirementMatches"] = {
            "matched": [],
            "partial": [],
            "notDetected": [
                {"requirement": "C++", "status": "not_detected", "supportingEvidence": [], "explanation": "not detected in resume"},
                {"requirement": "C#", "status": "not_detected", "supportingEvidence": [], "explanation": "not detected in resume"},
                {"requirement": "Node.js", "status": "not_detected", "supportingEvidence": [], "explanation": "not detected in resume"},
                {"requirement": ".NET", "status": "not_detected", "supportingEvidence": [], "explanation": "not detected in resume"},
                {"requirement": "Go", "status": "not_detected", "supportingEvidence": [], "explanation": "not detected in resume"},
                {"requirement": "SQL", "status": "not_detected", "supportingEvidence": [], "explanation": "not detected in resume"},
                {"requirement": "Redis", "status": "not_detected", "supportingEvidence": [], "explanation": "not detected in resume"},
                {"requirement": "Kubernetes", "status": "not_detected", "supportingEvidence": [], "explanation": "not detected in resume"},
            ],
        }

    raw = _sample_draft_dict(with_jd=True)
    setup_proj(raw)
    draft = ResumeAIAnalysisDraft.model_validate(raw)
    verified, _ = verify_analysis_draft(draft, resume_with_specials)

    # All 4 special-char technologies (C++, C#, Node.js, .NET) match 4 requirements -> 50/50 overlap + 50/50 doc = 100
    # Now test that Go (vs Google), SQL (vs NoSQL), Kubernetes (only in Skills), and Redis (only in OtherProj) get 0 overlap!
    def setup_false_positives_only(r):
        setup_proj(r)
        r["candidateProfile"]["projects"][0]["technologiesUsed"] = ["Go", "SQL", "Redis", "Kubernetes"]

    raw_fp = _sample_draft_dict(with_jd=True)
    setup_false_positives_only(raw_fp)
    draft_fp = ResumeAIAnalysisDraft.model_validate(raw_fp)
    verified_fp, _ = verify_analysis_draft(draft_fp, resume_with_specials)

    doc_fp = _doc_info()
    res_supported = service.score(
        draft=verified,
        document_info=doc_fp,
        extracted_text=resume_with_specials,
        target_role="Systems Engineer",
        job_description_provided=True,
    )
    res_fp = service.score(
        draft=verified_fp,
        document_info=doc_fp,
        extracted_text=resume_with_specials,
        target_role="Systems Engineer",
        job_description_provided=True,
    )

    proj_supported = next(d for d in res_supported.dimensions if d.key == "project_relevance")
    proj_fp = next(d for d in res_fp.dimensions if d.key == "project_relevance")
    assert proj_supported.score == 100
    assert proj_fp.score == 50  # doc/verified evidence only (50), 0 overlap from Go/SQL/Redis/Kubernetes


def test_education_and_experience_evidence_gating():
    service = ResumeScoringService()

    # 1. Fresher with unverified education (fabricated quote) and no verified projects -> 0
    def unverified_fresher(raw):
        raw["candidateProfile"]["experience"] = []
        raw["candidateProfile"]["education"][0]["supportingEvidence"][0]["quote"] = "PhD MIT 2020"
        raw["candidateProfile"]["projects"] = []

    draft_unv_fresher = _verified_draft(with_jd=False, mutate=unverified_fresher)
    res_unv_fresher = service.score(
        draft=draft_unv_fresher,
        document_info=_doc_info(),
        extracted_text=SAMPLE_RESUME_TEXT,
        target_role="Backend Engineer",
        job_description_provided=False,
    )
    edu_unv = next(d for d in res_unv_fresher.dimensions if d.key == "education_experience_relevance")
    assert edu_unv.score == 0
    assert "could not be verified" in edu_unv.rationale

    # 2. Candidate with unverified work experience (even with populated responsibilities & achievements) -> 0 exp credit
    def unverified_exp(raw):
        raw["candidateProfile"]["experience"] = [
            {
                "roleTitle": "Staff Engineer",
                "organization": "BigCorp",
                "duration": "2024-2026",
                "responsibilities": ["Led platform architecture."],
                "achievements": ["Saved $1M/yr."],
                "evidence": [{"quote": "Staff Engineer at BigCorp saving $1M/yr.", "sourceSection": "Experience"}],
            }
        ]
        raw["candidateProfile"]["education"] = []
        raw["candidateProfile"]["projects"] = []

    draft_unv_exp = _verified_draft(with_jd=False, mutate=unverified_exp)
    res_unv_exp = service.score(
        draft=draft_unv_exp,
        document_info=_doc_info(),
        extracted_text=SAMPLE_RESUME_TEXT,
        target_role="Backend Engineer",
        job_description_provided=False,
    )
    exp_unv = next(d for d in res_unv_exp.dimensions if d.key == "education_experience_relevance")
    assert exp_unv.score == 0

    # 3. Verified experience + verified education + unverified JD matched req -> alignment uses only verified matches
    resume_with_exp = SAMPLE_RESUME_TEXT + "\n\nExperience\nBackend Intern at Acme: Maintained FastAPI APIs."

    def verified_exp_with_unverified_jd(raw):
        raw["candidateProfile"]["experience"] = [
            {
                "roleTitle": "Backend Intern",
                "organization": "Acme",
                "duration": "2025",
                "responsibilities": ["Maintained FastAPI APIs."],
                "achievements": ["Maintained FastAPI APIs."],
                "evidence": [{"quote": "Backend Intern at Acme: Maintained FastAPI APIs.", "sourceSection": "Experience"}],
            }
        ]
        # Make the JD 'matched' item have an unverified quote -> 0 alignment credit instead of 10
        raw["requirementMatches"]["matched"][0]["supportingEvidence"][0]["quote"] = "Fabricated Python quote."

    raw_exp = _sample_draft_dict(with_jd=True)
    verified_exp_with_unverified_jd(raw_exp)
    draft_exp = ResumeAIAnalysisDraft.model_validate(raw_exp)
    verified_exp_draft, _ = verify_analysis_draft(draft_exp, resume_with_exp)

    res_exp = service.score(
        draft=verified_exp_draft,
        document_info=_doc_info(),
        extracted_text=resume_with_exp,
        target_role="Backend Engineer",
        job_description_provided=True,
    )
    exp_dim = next(d for d in res_exp.dimensions if d.key == "education_experience_relevance")
    assert exp_dim.score == 90  # 35 edu + 25 resp + 20 ev + 10 ach + 0 unverified JD alignment


def test_duplicate_skills_deduplicated_before_scoring():
    service = ResumeScoringService()

    def add_duplicate_python(raw):
        # Add 3 duplicate 'Python' entries with 'demonstrated' to try to inflate average
        dup = dict(raw["candidateProfile"]["skills"][0])
        raw["candidateProfile"]["skills"].extend([dup, dup, dup])

    draft_single = _verified_draft(with_jd=False)
    draft_dups = _verified_draft(with_jd=False, mutate=add_duplicate_python)

    res_single = service.score(
        draft=draft_single,
        document_info=_doc_info(),
        extracted_text=SAMPLE_RESUME_TEXT,
        target_role="Backend Engineer",
        job_description_provided=False,
    )
    res_dups = service.score(
        draft=draft_dups,
        document_info=_doc_info(),
        extracted_text=SAMPLE_RESUME_TEXT,
        target_role="Backend Engineer",
        job_description_provided=False,
    )

    assert res_single.overall_score == res_dups.overall_score
    tech_single = next(d for d in res_single.dimensions if d.key == "technical_evidence")
    tech_dups = next(d for d in res_dups.dimensions if d.key == "technical_evidence")
    assert tech_single.score == tech_dups.score


# ---------------------------------------------------------------------------
# Prompt 8.2: Claim-Level Evidence Integrity Regression Tests
# ---------------------------------------------------------------------------

def test_project_one_verified_quote_does_not_credit_fabricated_contributions_or_outcomes():
    service = ResumeScoringService()

    def mutate(raw):
        raw["candidateProfile"]["projects"] = [
            {
                "name": "Order Service API",
                "descriptionSummary": "Built REST APIs using FastAPI and Python.",
                "technologiesUsed": ["FastAPI", "Python"],
                "contributions": ["Designed distributed Raft consensus across 12 regions."],
                "outcomes": ["Reduced global p99 latency by 90% for 50M users."],
                "supportingEvidence": [
                    {"quote": "Built REST APIs using FastAPI and Python.", "sourceSection": "Projects"}
                ],
                "improvementObservations": [],
            }
        ]

    draft = _verified_draft(with_jd=False, mutate=mutate)
    res = service.score(
        draft=draft,
        document_info=_doc_info(),
        extracted_text=SAMPLE_RESUME_TEXT,
        target_role="Backend Engineer",
        job_description_provided=False,
    )
    proj_dim = next(d for d in res.dimensions if d.key == "project_relevance")
    # Verified evidence (20) + verified description (20) + verified technologies (20) = 60 (0 for fabricated contrib/outcomes)
    assert proj_dim.score == 60
    assert "could not be verified" in proj_dim.rationale


def test_project_verified_description_with_unrelated_technologies_gets_zero_tech_credit():
    service = ResumeScoringService()

    def mutate(raw):
        raw["candidateProfile"]["projects"] = [
            {
                "name": "Order Service API",
                "descriptionSummary": "Built REST APIs using FastAPI and Python.",
                "technologiesUsed": ["Rust", "Kubernetes", "GraphQL"],
                "contributions": ["Built REST APIs using FastAPI and Python."],
                "outcomes": [],
                "supportingEvidence": [
                    {"quote": "Built REST APIs using FastAPI and Python.", "sourceSection": "Projects"}
                ],
                "improvementObservations": [],
            }
        ]

    draft = _verified_draft(with_jd=False, mutate=mutate)
    res = service.score(
        draft=draft,
        document_info=_doc_info(),
        extracted_text=SAMPLE_RESUME_TEXT,
        target_role="Backend Engineer",
        job_description_provided=False,
    )
    proj_dim = next(d for d in res.dimensions if d.key == "project_relevance")
    # Verified evidence (20) + description (20) + contributions (25) = 65 (0 for unrelated technologies)
    assert proj_dim.score == 65


def test_project_verified_technology_with_fabricated_contributions_jd_mode():
    service = ResumeScoringService()

    def mutate(raw):
        raw["candidateProfile"]["projects"] = [
            {
                "name": "Order Service API",
                "descriptionSummary": "Engineered a planetary-scale streaming fabric.",
                "technologiesUsed": ["Python"],
                "contributions": ["Managed multi-region Kafka clusters."],
                "outcomes": [],
                "supportingEvidence": [
                    {"quote": "Built REST APIs using FastAPI and Python.", "sourceSection": "Projects"}
                ],
                "improvementObservations": [],
            }
        ]

    draft = _verified_draft(with_jd=True, mutate=mutate)
    res = service.score(
        draft=draft,
        document_info=_doc_info(),
        extracted_text=SAMPLE_RESUME_TEXT,
        target_role="Backend Engineer",
        job_description_provided=True,
    )
    proj_dim = next(d for d in res.dimensions if d.key == "project_relevance")
    # 25 verified evidence + 0 fabricated description + 0 fabricated contribution + 17 JD overlap (1/3 * 50) = 42
    assert proj_dim.score == 42


def test_experience_verified_role_quote_does_not_credit_unsupported_resp_or_achievements():
    service = ResumeScoringService()
    resume_exp = SAMPLE_RESUME_TEXT + "\n\nExperience\nBackend Intern at Acme."

    def mutate(raw):
        raw["candidateProfile"]["experience"] = [
            {
                "roleTitle": "Backend Intern",
                "organization": "Acme",
                "duration": "2025",
                "responsibilities": ["Architected global Kubernetes federation."],
                "achievements": ["Cut cloud spend by $2M annually."],
                "evidence": [{"quote": "Backend Intern at Acme.", "sourceSection": "Experience"}],
            }
        ]

    raw = _sample_draft_dict(with_jd=False)
    mutate(raw)
    draft = ResumeAIAnalysisDraft.model_validate(raw)
    verified, _ = verify_analysis_draft(draft, resume_exp)

    res = service.score(
        draft=verified,
        document_info=_doc_info(),
        extracted_text=resume_exp,
        target_role="Backend Engineer",
        job_description_provided=False,
    )
    edu_exp = next(d for d in res.dimensions if d.key == "education_experience_relevance")
    # 20 verified role/org + 35 verified edu + 10 verified skill/project alignment = 65 (0 for unsupported resp/ach)
    assert edu_exp.score == 65


def test_entirely_unverified_experience_keeps_fresher_in_fresher_mode():
    service = ResumeScoringService()

    def mutate(raw):
        raw["candidateProfile"]["experience"] = [
            {
                "roleTitle": "Principal Engineer",
                "organization": "FakeCorp",
                "duration": "2024-2026",
                "responsibilities": ["Led 50 engineers."],
                "achievements": ["10x revenue."],
                "evidence": [{"quote": "Principal Engineer at FakeCorp.", "sourceSection": "Experience"}],
            }
        ]

    draft = _verified_draft(with_jd=False, mutate=mutate)
    res = service.score(
        draft=draft,
        document_info=_doc_info(),
        extracted_text=SAMPLE_RESUME_TEXT,
        target_role="Backend Engineer",
        job_description_provided=False,
    )
    edu_exp = next(d for d in res.dimensions if d.key == "education_experience_relevance")
    # Stays in fresher mode: 55 verified edu + 15 verified field/year + 30 verified project = 100
    assert edu_exp.score == 100
    assert "fresher/academic profile" in edu_exp.rationale
    assert "unverified experience entry/entries were excluded" in edu_exp.rationale


def test_unverified_education_field_and_year_earn_no_bonus_points():
    service = ResumeScoringService()

    def mutate(raw):
        raw["candidateProfile"]["experience"] = []
        raw["candidateProfile"]["projects"] = []
        raw["candidateProfile"]["education"] = [
            {
                "qualification": "B.Tech Computer Science",
                "institution": "State University",
                "fieldOfStudy": "Quantum Computing",  # not in quote
                "graduationYear": "2022",  # not in quote (2026 is)
                "supportingEvidence": [
                    {"quote": "B.Tech Computer Science, State University (2026)", "sourceSection": "Education"}
                ],
            }
        ]

    draft = _verified_draft(with_jd=False, mutate=mutate)
    res = service.score(
        draft=draft,
        document_info=_doc_info(),
        extracted_text=SAMPLE_RESUME_TEXT,
        target_role="Backend Engineer",
        job_description_provided=False,
    )
    edu_exp = next(d for d in res.dimensions if d.key == "education_experience_relevance")
    # 55 for verified qualification+institution, 0 for unverified fieldOfStudy/graduationYear
    assert edu_exp.score == 55


def test_experienced_mode_extra_credit_requires_verified_skill_or_project_evidence():
    service = ResumeScoringService()
    resume_exp = (
        "Skills\nPython\n\n"
        "Experience\nBackend Intern at Acme: Maintained FastAPI APIs.\n\n"
        "Education\nB.Tech Computer Science, State University (2026)"
    )

    def mutate(raw):
        raw["candidateProfile"]["projects"] = []
        # All skills are unverified/mentioned only
        raw["candidateProfile"]["skills"] = [
            {
                "name": "Python",
                "category": "programming_language",
                "evidenceLevel": "mentioned",
                "supportingEvidence": [{"quote": "Nonexistent quote", "sourceSection": "Skills"}],
            }
        ]
        raw["candidateProfile"]["experience"] = [
            {
                "roleTitle": "Backend Intern",
                "organization": "Acme",
                "duration": "2025",
                "responsibilities": ["Maintained FastAPI APIs."],
                "achievements": [],
                "evidence": [{"quote": "Backend Intern at Acme: Maintained FastAPI APIs.", "sourceSection": "Experience"}],
            }
        ]

    raw = _sample_draft_dict(with_jd=False)
    mutate(raw)
    draft = ResumeAIAnalysisDraft.model_validate(raw)
    verified, _ = verify_analysis_draft(draft, resume_exp)

    res = service.score(
        draft=verified,
        document_info=_doc_info(),
        extracted_text=resume_exp,
        target_role="Backend Engineer",
        job_description_provided=False,
    )
    edu_exp = next(d for d in res.dimensions if d.key == "education_experience_relevance")
    # 20 role/org + 35 edu + 25 resp + 0 ach + 0 alignment (no verified skill or project!) = 80
    assert edu_exp.score == 80


def test_duplicate_skills_different_levels_and_reversed_order_produce_identical_scores():
    service = ResumeScoringService()

    skill_verified_demo = {
        "name": "Python",
        "category": "programming_language",
        "evidenceLevel": "demonstrated",
        "supportingEvidence": [
            {"quote": "Built REST APIs using FastAPI and Python.", "sourceSection": "Projects"}
        ],
    }
    skill_unverified_mentioned = {
        "name": "python",
        "category": "programming_language",
        "evidenceLevel": "mentioned",
        "supportingEvidence": [{"quote": "Python listed in footer", "sourceSection": "Skills"}],
    }

    draft_forward = _verified_draft(
        with_jd=False,
        mutate=lambda r: r["candidateProfile"].__setitem__("skills", [skill_verified_demo, skill_unverified_mentioned]),
    )
    draft_reversed = _verified_draft(
        with_jd=False,
        mutate=lambda r: r["candidateProfile"].__setitem__("skills", [skill_unverified_mentioned, skill_verified_demo]),
    )

    res_fwd = service.score(
        draft=draft_forward,
        document_info=_doc_info(),
        extracted_text=SAMPLE_RESUME_TEXT,
        target_role="Backend Engineer",
        job_description_provided=False,
    )
    res_rev = service.score(
        draft=draft_reversed,
        document_info=_doc_info(),
        extracted_text=SAMPLE_RESUME_TEXT,
        target_role="Backend Engineer",
        job_description_provided=False,
    )

    assert res_fwd.overall_score == res_rev.overall_score
    tech_fwd = next(d for d in res_fwd.dimensions if d.key == "technical_evidence")
    tech_rev = next(d for d in res_rev.dimensions if d.key == "technical_evidence")
    assert tech_fwd.score == tech_rev.score == 100


# ---------------------------------------------------------------------------
# Prompt 8.3: Strict Evidence Matching & Proportional Claim Scoring Tests
# ---------------------------------------------------------------------------

def test_short_quote_does_not_validate_embellished_longer_claim():
    service = ResumeScoringService()

    def mutate(raw):
        raw["candidateProfile"]["projects"] = [
            {
                "name": "Order Service API",
                "descriptionSummary": "Built REST APIs using FastAPI and Python serving 10M users at 99.99% SLA.",
                "technologiesUsed": ["FastAPI", "Python"],
                "contributions": ["Built REST APIs using FastAPI and Python and cut p99 latency by 80%."],
                "outcomes": ["Built REST APIs using FastAPI and Python generating $5M ARR."],
                "supportingEvidence": [
                    {"quote": "Built REST APIs using FastAPI and Python.", "sourceSection": "Projects"}
                ],
                "improvementObservations": [],
            }
        ]

    draft = _verified_draft(with_jd=False, mutate=mutate)
    res = service.score(
        draft=draft,
        document_info=_doc_info(),
        extracted_text=SAMPLE_RESUME_TEXT,
        target_role="Backend Engineer",
        job_description_provided=False,
    )
    proj_dim = next(d for d in res.dimensions if d.key == "project_relevance")
    # Only verified evidence (20) + 2/2 technologies (20) = 40; all 3 embellished claims get 0
    assert proj_dim.score == 40
    assert "2/5 project claims/technologies verified" in proj_dim.rationale


def test_led_platform_architecture_not_supported_by_led_platform_teams():
    service = ResumeScoringService()
    resume_txt = SAMPLE_RESUME_TEXT + "\n\nExperience\nEngineering Lead at Acme: Led platform teams."

    def mutate(raw):
        raw["candidateProfile"]["experience"] = [
            {
                "roleTitle": "Engineering Lead",
                "organization": "Acme",
                "duration": "2025",
                "responsibilities": [
                    "Led platform architecture",
                    "Led platform teams",
                ],
                "achievements": [],
                "evidence": [
                    {"quote": "Engineering Lead at Acme: Led platform teams.", "sourceSection": "Experience"}
                ],
            }
        ]

    raw = _sample_draft_dict(with_jd=False)
    mutate(raw)
    draft = ResumeAIAnalysisDraft.model_validate(raw)
    verified, _ = verify_analysis_draft(draft, resume_txt)

    res = service.score(
        draft=verified,
        document_info=_doc_info(),
        extracted_text=resume_txt,
        target_role="Backend Engineer",
        job_description_provided=False,
    )
    edu_exp = next(d for d in res.dimensions if d.key == "education_experience_relevance")
    # 20 role/org + 35 edu + round(25 * 1/2) resp (12) + 0 ach + 10 alignment = 77
    assert edu_exp.score == 77
    assert "1/2 responsibility claim(s) verified" in edu_exp.rationale


def test_legitimate_exact_claim_still_accepted():
    service = ResumeScoringService()

    def mutate(raw):
        raw["candidateProfile"]["projects"] = [
            {
                "name": "Order Service API",
                "descriptionSummary": "Built REST APIs using FastAPI and Python.",
                "technologiesUsed": ["FastAPI", "Python"],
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

    draft = _verified_draft(with_jd=False, mutate=mutate)
    res = service.score(
        draft=draft,
        document_info=_doc_info(),
        extracted_text=SAMPLE_RESUME_TEXT,
        target_role="Backend Engineer",
        job_description_provided=False,
    )
    proj_dim = next(d for d in res.dimensions if d.key == "project_relevance")
    assert proj_dim.score == 100
    assert "5/5 project claims/technologies verified" in proj_dim.rationale


def test_proportional_project_technologies_contributions_and_outcomes():
    service = ResumeScoringService()

    def mutate(raw):
        raw["candidateProfile"]["projects"] = [
            {
                "name": "Order Service API",
                "descriptionSummary": "Built REST APIs using FastAPI and Python.",
                # 1 of 4 technologies supported (Python) -> round(20 * 1/4) = 5
                "technologiesUsed": ["Python", "Rust", "Kafka", "Kubernetes"],
                # 1 of 2 contributions supported -> round(25 * 1/2) = 12
                "contributions": [
                    "Implemented async request handlers.",
                    "Built custom Raft consensus engine.",
                ],
                # 1 of 3 outcomes supported -> round(15 * 1/3) = 5
                "outcomes": [
                    "Used PostgreSQL for persistent storage.",
                    "Handled 100k RPS.",
                    "Saved $500k.",
                ],
                "supportingEvidence": [
                    {"quote": "Built REST APIs using FastAPI and Python.", "sourceSection": "Projects"},
                    {"quote": "Implemented async request handlers.", "sourceSection": "Projects"},
                    {"quote": "Used PostgreSQL for persistent storage.", "sourceSection": "Projects"},
                ],
                "improvementObservations": [],
            }
        ]

    draft = _verified_draft(with_jd=False, mutate=mutate)
    res = service.score(
        draft=draft,
        document_info=_doc_info(),
        extracted_text=SAMPLE_RESUME_TEXT,
        target_role="Backend Engineer",
        job_description_provided=False,
    )
    proj_dim = next(d for d in res.dimensions if d.key == "project_relevance")
    # 20 evidence + 20 desc + 5 tech (1/4) + 12 contrib (1/2) + 5 outcome (1/3) = 62
    assert proj_dim.score == 62
    assert "4/10 project claims/technologies verified" in proj_dim.rationale
    assert "6 unsupported project claim(s)" in proj_dim.rationale


def test_proportional_project_contributions_in_jd_mode():
    service = ResumeScoringService()

    def mutate(raw):
        raw["candidateProfile"]["projects"] = [
            {
                "name": "Order Service API",
                "descriptionSummary": "Built REST APIs using FastAPI and Python.",
                "technologiesUsed": ["Python", "FastAPI", "PostgreSQL"],
                # 1 of 3 contributions supported -> round(15 * 1/3) = 5
                "contributions": [
                    "Implemented async request handlers.",
                    "Designed multi-region active-active failover.",
                    "Migrated 50TB warehouse.",
                ],
                "outcomes": [],
                "supportingEvidence": [
                    {"quote": "Built REST APIs using FastAPI and Python.", "sourceSection": "Projects"},
                    {"quote": "Implemented async request handlers.", "sourceSection": "Projects"},
                    {"quote": "Used PostgreSQL for persistent storage.", "sourceSection": "Projects"},
                ],
                "improvementObservations": [],
            }
        ]

    draft = _verified_draft(with_jd=True, mutate=mutate)
    res = service.score(
        draft=draft,
        document_info=_doc_info(),
        extracted_text=SAMPLE_RESUME_TEXT,
        target_role="Backend Engineer",
        job_description_provided=True,
    )
    proj_dim = next(d for d in res.dimensions if d.key == "project_relevance")
    # 25 evidence + 10 desc + 5 contrib (1/3 of 15) + 33 JD overlap (2/3 of 50 -> Python & PostgreSQL) = 73
    assert proj_dim.score == 73
    assert "5/7 project claims/technologies verified" in proj_dim.rationale


def test_experience_proportional_responsibilities_and_achievements():
    service = ResumeScoringService()
    resume_exp = (
        SAMPLE_RESUME_TEXT
        + "\n\nExperience\nBackend Intern at Acme: Maintained REST APIs. Improved test coverage."
    )

    def mutate(raw):
        raw["candidateProfile"]["experience"] = [
            {
                "roleTitle": "Backend Intern",
                "organization": "Acme",
                "duration": "2025",
                # 1 of 2 verified -> round(25 * 1/2) = 12
                "responsibilities": [
                    "Maintained REST APIs.",
                    "Operated global Kubernetes clusters.",
                ],
                # 1 of 2 verified -> round(10 * 1/2) = 5
                "achievements": [
                    "Improved test coverage.",
                    "Reduced AWS spend by 60%.",
                ],
                "evidence": [
                    {
                        "quote": "Backend Intern at Acme: Maintained REST APIs. Improved test coverage.",
                        "sourceSection": "Experience",
                    }
                ],
            }
        ]

    raw = _sample_draft_dict(with_jd=False)
    mutate(raw)
    draft = ResumeAIAnalysisDraft.model_validate(raw)
    verified, _ = verify_analysis_draft(draft, resume_exp)

    res = service.score(
        draft=verified,
        document_info=_doc_info(),
        extracted_text=resume_exp,
        target_role="Backend Engineer",
        job_description_provided=False,
    )
    edu_exp = next(d for d in res.dimensions if d.key == "education_experience_relevance")
    # 20 role/org + 35 edu + 12 resp (1/2) + 5 ach (1/2) + 10 alignment = 82
    assert edu_exp.score == 82
    assert "1/2 responsibility claim(s) verified" in edu_exp.rationale
    assert "1/2 achievement claim(s) verified" in edu_exp.rationale
    assert "Unsupported claims received no credit" in edu_exp.rationale


def test_fresher_education_field_and_year_proportional_bonus():
    service = ResumeScoringService()

    def mutate(raw):
        raw["candidateProfile"]["experience"] = []
        raw["candidateProfile"]["projects"] = []
        raw["candidateProfile"]["education"] = [
            {
                "qualification": "B.Tech Computer Science",
                "institution": "State University",
                "fieldOfStudy": "Computer Science",  # verified
                "graduationYear": "2023",  # NOT in quote (quote has 2026)
                "supportingEvidence": [
                    {"quote": "B.Tech Computer Science, State University (2026)", "sourceSection": "Education"}
                ],
            }
        ]

    draft = _verified_draft(with_jd=False, mutate=mutate)
    res = service.score(
        draft=draft,
        document_info=_doc_info(),
        extracted_text=SAMPLE_RESUME_TEXT,
        target_role="Backend Engineer",
        job_description_provided=False,
    )
    edu_exp = next(d for d in res.dimensions if d.key == "education_experience_relevance")
    # 55 qual+inst + round(15 * 1/2) = 55 + 8 = 63 (not full 70!)
    assert edu_exp.score == 63
    assert "1/2 education field/year detail(s) verified" in edu_exp.rationale
    assert "Unsupported education details received no credit" in edu_exp.rationale


# ---------------------------------------------------------------------------
# Prompt 8.4: Claim Matcher Boundary Integrity Regression Tests
# ---------------------------------------------------------------------------

def test_claim_matcher_rejects_word_internal_substring_false_positives():
    assert _claim_supported_by_quotes("Python", ["Built Pythonic helpers."]) is False
    assert _claim_supported_by_quotes("Go", ["Deployed on Google Cloud."]) is False
    assert _claim_supported_by_quotes("SQL", ["Designed NoSQL schemas."]) is False
    assert _claim_supported_by_quotes("C", ["Developed in Scala and Java."]) is False
    assert _claim_supported_by_quotes("R", ["Built REST microservices."]) is False
    assert _claim_supported_by_quotes("Developed in C", ["Developed in Java."]) is False


def test_claim_matcher_preserves_genuine_technical_identifiers():
    assert _claim_supported_by_quotes("Developed in C", ["Developed in C and Python."]) is True
    assert _claim_supported_by_quotes("R", ["Statistical modeling in R and SQL."]) is True
    assert _claim_supported_by_quotes("C++", ["Built C++ low-latency engine."]) is True
    assert _claim_supported_by_quotes("C#", ["Implemented C# backend APIs."]) is True
    assert _claim_supported_by_quotes("Node.js", ["Created Node.js worker queues."]) is True
    assert _claim_supported_by_quotes(".NET", ["Maintained .NET Core services."]) is True
    assert _claim_supported_by_quotes("Python", ["Built FastAPI services in Python."]) is True


def test_claim_matcher_respects_token_order_and_multiplicity():
    # Repeated token in claim cannot be satisfied by single occurrence in quote
    assert _claim_supported_by_quotes("Python Python", ["Built Python service."]) is False
    assert _claim_supported_by_quotes("Python Python", ["Built Python CLI and Python API."]) is True
    # Out-of-order claim tokens must not match
    assert _claim_supported_by_quotes("FastAPI built Python", ["Built Python FastAPI service."]) is False
    # Scoring integration: 'Developed in C' does not earn credit from 'Developed in Java'
    service = ResumeScoringService()
    resume_java = SAMPLE_RESUME_TEXT + "\n\nExperience\nDeveloper at Acme: Developed in Java."

    def mutate(raw):
        raw["candidateProfile"]["experience"] = [
            {
                "roleTitle": "Developer",
                "organization": "Acme",
                "duration": "2025",
                "responsibilities": ["Developed in C", "Developed in Java"],
                "achievements": [],
                "evidence": [{"quote": "Developer at Acme: Developed in Java.", "sourceSection": "Experience"}],
            }
        ]

    raw = _sample_draft_dict(with_jd=False)
    mutate(raw)
    draft = ResumeAIAnalysisDraft.model_validate(raw)
    verified, _ = verify_analysis_draft(draft, resume_java)
    res = service.score(
        draft=verified,
        document_info=_doc_info(),
        extracted_text=resume_java,
        target_role="Backend Engineer",
        job_description_provided=False,
    )
    edu_exp = next(d for d in res.dimensions if d.key == "education_experience_relevance")
    # 20 role/org + 35 edu + round(25 * 1/2) resp (12) + 10 alignment = 77
    assert edu_exp.score == 77
    assert "1/2 responsibility claim(s) verified" in edu_exp.rationale


# ---------------------------------------------------------------------------
# Prompt 8.5: JD Requirement-Specific Evidence Integrity Regression Tests
# ---------------------------------------------------------------------------

def test_matched_and_partial_aws_with_verified_python_quote_receive_zero():
    service = ResumeScoringService()

    def mutate(raw):
        raw["requirementMatches"] = {
            "matched": [
                {
                    "requirement": "AWS",
                    "status": "matched",
                    "supportingEvidence": [
                        {"quote": "Built REST APIs using FastAPI and Python.", "sourceSection": "Projects"}
                    ],
                    "explanation": "Verified quote, but unrelated to AWS.",
                },
                {
                    "requirement": "Python",
                    "status": "matched",
                    "supportingEvidence": [
                        {"quote": "Built REST APIs using FastAPI and Python.", "sourceSection": "Projects"}
                    ],
                    "explanation": "Requirement-supported Python match.",
                },
            ],
            "partial": [
                {
                    "requirement": "AWS Lambda",
                    "status": "partial",
                    "supportingEvidence": [
                        {"quote": "Built REST APIs using FastAPI and Python.", "sourceSection": "Projects"}
                    ],
                    "explanation": "Verified quote, but unrelated to AWS Lambda.",
                }
            ],
            "notDetected": [],
        }

    draft = _verified_draft(with_jd=True, mutate=mutate)
    res = service.score(
        draft=draft,
        document_info=_doc_info(),
        extracted_text=SAMPLE_RESUME_TEXT,
        target_role="Cloud Engineer",
        job_description_provided=True,
    )
    req_dim = next(d for d in res.dimensions if d.key == "required_skill_coverage")
    # 3 requirements: AWS (0) + Python (100) + AWS Lambda (0) -> round(100 / 3) = 33
    assert req_dim.score == 33
    assert "source-verified evidence present: 2 matched, 1 partial" in req_dim.rationale
    assert "Requirement-supported: 1 matched (100 pts), 0 partial (50 pts)" in req_dim.rationale
    assert "2 unrelated verified quote claim(s) (0 pts)" in req_dim.rationale
    # Original AI classifications preserved untouched
    assert len(res.requirement_matches.matched) == 2
    assert len(res.requirement_matches.partial) == 1


def test_requirement_cannot_combine_multiple_unrelated_quotes():
    service = ResumeScoringService()

    def mutate(raw):
        raw["requirementMatches"] = {
            "matched": [
                {
                    "requirement": "FastAPI PostgreSQL",
                    "status": "matched",
                    "supportingEvidence": [
                        {"quote": "Built REST APIs using FastAPI and Python.", "sourceSection": "Projects"},
                        {"quote": "Used PostgreSQL for persistent storage.", "sourceSection": "Projects"},
                    ],
                    "explanation": "Each quote only mentions one of the two tokens.",
                }
            ],
            "partial": [],
            "notDetected": [],
        }

    draft = _verified_draft(with_jd=True, mutate=mutate)
    res = service.score(
        draft=draft,
        document_info=_doc_info(),
        extracted_text=SAMPLE_RESUME_TEXT,
        target_role="Backend Engineer",
        job_description_provided=True,
    )
    req_dim = next(d for d in res.dimensions if d.key == "required_skill_coverage")
    assert req_dim.score == 0
    assert "1 unrelated verified quote claim(s) (0 pts)" in req_dim.rationale


def test_education_experience_jd_alignment_excludes_unrelated_verified_quotes():
    service = ResumeScoringService()
    resume_exp = SAMPLE_RESUME_TEXT + "\n\nExperience\nBackend Intern at Acme: Maintained FastAPI APIs."

    def mutate(raw):
        raw["candidateProfile"]["experience"] = [
            {
                "roleTitle": "Backend Intern",
                "organization": "Acme",
                "duration": "2025",
                "responsibilities": ["Maintained FastAPI APIs."],
                "achievements": [],
                "evidence": [{"quote": "Backend Intern at Acme: Maintained FastAPI APIs.", "sourceSection": "Experience"}],
            }
        ]
        raw["requirementMatches"] = {
            "matched": [
                {
                    "requirement": "AWS",
                    "status": "matched",
                    "supportingEvidence": [
                        # Verified quote in resume, but completely unrelated to AWS
                        {"quote": "Built REST APIs using FastAPI and Python.", "sourceSection": "Projects"}
                    ],
                    "explanation": "Unrelated quote.",
                }
            ],
            "partial": [],
            "notDetected": [],
        }

    raw = _sample_draft_dict(with_jd=True)
    mutate(raw)
    draft = ResumeAIAnalysisDraft.model_validate(raw)
    verified, _ = verify_analysis_draft(draft, resume_exp)

    res = service.score(
        draft=verified,
        document_info=_doc_info(),
        extracted_text=resume_exp,
        target_role="Backend Engineer",
        job_description_provided=True,
    )
    edu_exp = next(d for d in res.dimensions if d.key == "education_experience_relevance")
    # 20 role/org + 35 edu + 25 resp + 0 ach + 0 alignment (AWS quote unrelated!) = 80
    assert edu_exp.score == 80


# ---------------------------------------------------------------------------
# Prompt 9.2: Claim-Specific Skill Evidence Scoring Regression Tests
# ---------------------------------------------------------------------------

def test_demonstrated_aws_skill_with_unrelated_python_quote_receives_baseline_points_and_excludes_quote():
    service = ResumeScoringService()
    resume_txt = SAMPLE_RESUME_TEXT + "\n\nCloud\nBuilt AWS EC2 deployment scripts."

    # 1. Demonstrated AWS skill with ONLY an unrelated verified Python quote
    def mutate_unrelated(raw):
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

    raw_unrel = _sample_draft_dict(with_jd=False)
    mutate_unrelated(raw_unrel)
    draft_unrel = ResumeAIAnalysisDraft.model_validate(raw_unrel)
    verified_unrel, _ = verify_analysis_draft(draft_unrel, resume_txt)

    res_unrel = service.score(
        draft=verified_unrel,
        document_info=_doc_info(),
        extracted_text=resume_txt,
        target_role="Cloud Engineer",
        job_description_provided=False,
    )
    rr_unrel = next(d for d in res_unrel.dimensions if d.key == "required_skill_coverage")
    tech_unrel = next(d for d in res_unrel.dimensions if d.key == "technical_evidence")
    assert rr_unrel.score == 35
    assert tech_unrel.score == 25
    assert rr_unrel.evidence == []
    assert tech_unrel.evidence == []

    # 2. Demonstrated AWS skill with a genuinely AWS-supporting verified quote
    def mutate_valid(raw):
        raw["candidateProfile"]["skills"] = [
            {
                "name": "AWS",
                "category": "cloud",
                "evidenceLevel": "demonstrated",
                "supportingEvidence": [
                    {"quote": "Built REST APIs using FastAPI and Python.", "sourceSection": "Projects"},
                    {"quote": "Built AWS EC2 deployment scripts.", "sourceSection": "Cloud"},
                ],
            }
        ]

    raw_valid = _sample_draft_dict(with_jd=False)
    mutate_valid(raw_valid)
    draft_valid = ResumeAIAnalysisDraft.model_validate(raw_valid)
    verified_valid, _ = verify_analysis_draft(draft_valid, resume_txt)

    res_valid = service.score(
        draft=verified_valid,
        document_info=_doc_info(),
        extracted_text=resume_txt,
        target_role="Cloud Engineer",
        job_description_provided=False,
    )
    rr_valid = next(d for d in res_valid.dimensions if d.key == "required_skill_coverage")
    tech_valid = next(d for d in res_valid.dimensions if d.key == "technical_evidence")
    assert rr_valid.score == 100
    assert tech_valid.score == 100
    assert [ev.quote for ev in rr_valid.evidence] == ["Built AWS EC2 deployment scripts."]
    assert [ev.quote for ev in tech_valid.evidence] == ["Built AWS EC2 deployment scripts."]


# ---------------------------------------------------------------------------
# P14.1: Project Section Verification & Readability Extended Heading Tests
# ---------------------------------------------------------------------------

def test_project_claims_verified_from_extracted_projects_section_without_ai_quotes():
    service = ResumeScoringService()
    resume_txt = (
        "Professional Summary\n"
        "Final-year Computer Science student focused on backend and full-stack systems.\n\n"
        "Technical Skills\n"
        "- Python, C++, Kubernetes\n\n"
        "Projects\n"
        "GearGrid | React, Node.js, Express, MongoDB\n"
        "- Built full-stack e-commerce APIs using Express, Node.js, and JWT authentication.\n"
        "- Wrote 333 Jest/Supertest tests across 24 suites achieving ~77% line coverage.\n\n"
        "Certification\n"
        "- Cloud Foundations Certificate (2025)\n\n"
        "Hackathons & Leadership\n"
        "- Smart City Hackathon Finalist (2025)\n\n"
        "Education\n"
        "B.Tech Computer Science, Apex Institute (2026)"
    )

    def mutate(raw):
        raw["candidateProfile"]["projects"] = [
            {
                "name": "GearGrid",
                "descriptionSummary": "Full-stack e-commerce APIs using Express, Node.js, and JWT authentication.",
                # Kubernetes is ONLY in Technical Skills; GraphQL is absent -> neither should be credited!
                "technologiesUsed": ["React.js", "Express.js", "Node.js", "MongoDB", "Kubernetes", "GraphQL"],
                "contributions": [
                    "Built full-stack e-commerce APIs using Express, Node.js, and JWT authentication.",
                ],
                "outcomes": [
                    "Wrote 333 Jest/Supertest tests across 24 suites achieving ~77% line coverage.",
                ],
                # AI omitted most quotes and only gave 1 quote
                "supportingEvidence": [
                    {"quote": "GearGrid | React, Node.js, Express, MongoDB", "sourceSection": "Projects"}
                ],
                "improvementObservations": [],
            }
        ]

    raw = _sample_draft_dict(with_jd=False)
    mutate(raw)
    draft = ResumeAIAnalysisDraft.model_validate(raw)
    verified, _ = verify_analysis_draft(draft, resume_txt)

    res = service.score(
        draft=verified,
        document_info=ResumeDocumentInfo(
            file_name="resume.pdf",
            file_type="PDF",
            page_count=1,
            extracted_characters=len(resume_txt),
            extraction_status="success",
            warnings=[],
        ),
        extracted_text=resume_txt,
        target_role="Full Stack Developer",
        job_description_provided=False,
    )
    proj = next(d for d in res.dimensions if d.key == "project_relevance")
    # 20 evidence + 20 desc + 13 tech (4/6: React.js, Express.js, Node.js, MongoDB; 0 for Kubernetes/GraphQL) + 25 contrib + 15 outcome = 93
    assert proj.score == 93
    assert "7/9 project claims/technologies verified" in proj.rationale


def test_readability_recognizes_del_bullets_and_extended_headings():
    service = ResumeScoringService()
    resume_txt = (
        "Professional Summary\n"
        "Backend engineer.\n\n"
        "Technical Skills\n"
        "\x7f Python, FastAPI, PostgreSQL\n\n"
        "Projects\n"
        "\x7f Built REST APIs using FastAPI and Python.\n"
        "\x7f Used PostgreSQL for persistent storage.\n\n"
        "Certification\n"
        "\x7f Backend Certificate\n\n"
        "Hackathons & Leadership\n"
        "\x7f Organized campus hackathon (2025)\n\n"
        "Education\n"
        "B.Tech CS, State University (2026)"
    )
    draft = _verified_draft(with_jd=False)
    res = service.score(
        draft=draft,
        document_info=ResumeDocumentInfo(
            file_name="resume.pdf",
            file_type="PDF",
            page_count=1,
            extracted_characters=len(resume_txt),
            extraction_status="success",
            warnings=[],
        ),
        extracted_text=resume_txt,
        target_role="Backend Engineer",
        job_description_provided=False,
    )
    readability = next(d for d in res.dimensions if d.key == "resume_readability")
    assert readability.score == 100
    assert "6 section heading(s), 5 bullet line(s)" in readability.rationale


# ---------------------------------------------------------------------------
# P14.1.1: Final Evidence Attribution & Classification Hardening Tests
# ---------------------------------------------------------------------------

def test_skills_section_only_quotes_score_mentioned_tier_in_technical_evidence():
    service = ResumeScoringService()
    resume_txt = (
        "Technical Skills\n"
        "Languages: C, C++, Java, Python, SQL\n\n"
        "Projects\n"
        "GearGrid | Express, Node.js\n"
        "- Built backend services with Express and Node.js.\n\n"
        "Education\nB.Tech CS, State University (2026)"
    )

    def mutate(raw):
        raw["candidateProfile"]["skills"] = [
            {
                "name": name,
                "category": "programming_language",
                "evidenceLevel": "demonstrated",
                "supportingEvidence": [
                    {"quote": "Languages: C, C++, Java, Python, SQL", "sourceSection": "Projects"}
                ],
            }
            for name in ("C", "C++", "Java", "Python", "SQL")
        ]

    draft = _verified_draft(with_jd=False, mutate=mutate)
    # _verified_draft uses SAMPLE_RESUME_TEXT, so test verify_analysis_draft + score directly with resume_txt:
    raw = _sample_draft_dict(with_jd=False)
    mutate(raw)
    verified, _ = verify_analysis_draft(ResumeAIAnalysisDraft.model_validate(raw), resume_txt)
    res = service.score(
        draft=verified,
        document_info=ResumeDocumentInfo(
            file_name="resume.pdf",
            file_type="PDF",
            page_count=1,
            extracted_characters=len(resume_txt),
            extraction_status="success",
            warnings=[],
        ),
        extracted_text=resume_txt,
        target_role="Backend Engineer",
        job_description_provided=False,
    )
    tech_dim = next(d for d in res.dimensions if d.key == "technical_evidence")
    assert tech_dim.score == 25
    assert "0 demonstrated in resume (100 pts)" in tech_dim.rationale
    assert "5 listed in resume without demonstrated usage (25 pts)" in tech_dim.rationale


def test_project_isolation_blocks_geargrid_quote_on_seatseal():
    service = ResumeScoringService()
    resume_txt = (
        "Skills\n"
        "- Python, FastAPI, Express, React\n\n"
        "Projects\n"
        "GearGrid | Express, React, MongoDB\n"
        "- Built checkout service using Express and React.\n\n"
        "SeatSeal | Python, FastAPI\n"
        "- Built seat booking validation endpoints.\n\n"
        "Education\nB.Tech CS, State University (2026)"
    )

    def mutate(raw):
        raw["candidateProfile"]["projects"] = [
            {
                "name": "SeatSeal",
                # Claims derived from SeatSeal vs GearGrid cross-contamination!
                "descriptionSummary": "Built seat booking validation endpoints.",
                "technologiesUsed": ["Python", "FastAPI", "Express", "React"],
                "contributions": [
                    "Built seat booking validation endpoints.",
                    "Built checkout service using Express and React.",
                ],
                "outcomes": [],
                "supportingEvidence": [
                    # AI mistakenly attached GearGrid's verified quote to SeatSeal!
                    {"quote": "Built checkout service using Express and React.", "sourceSection": "Projects"},
                    {"quote": "Built seat booking validation endpoints.", "sourceSection": "Projects"},
                ],
                "improvementObservations": [],
            }
        ]

    raw = _sample_draft_dict(with_jd=False)
    mutate(raw)
    verified, _ = verify_analysis_draft(ResumeAIAnalysisDraft.model_validate(raw), resume_txt)
    res = service.score(
        draft=verified,
        document_info=ResumeDocumentInfo(
            file_name="resume.pdf",
            file_type="PDF",
            page_count=1,
            extracted_characters=len(resume_txt),
            extraction_status="success",
            warnings=[],
        ),
        extracted_text=resume_txt,
        target_role="Backend Engineer",
        job_description_provided=False,
    )
    proj = next(d for d in res.dimensions if d.key == "project_relevance")
    # 20 verified evidence + 20 desc + 10 tech (2/4: Python & FastAPI only) + 12 contrib (1/2) = 62
    assert proj.score == 62
    assert "4/7 project claims/technologies verified" in proj.rationale
    assert [ev.quote for ev in proj.evidence] == ["Built seat booking validation endpoints."]


def test_cross_bullet_claim_synthesis_rejected_while_wrapped_bullet_supported():
    service = ResumeScoringService()
    resume_txt = (
        "Skills\n"
        "- Express, JWT, Jest, PostgreSQL\n\n"
        "Projects\n"
        "GearGrid | Express, Node.js, PostgreSQL\n"
        "- Built REST APIs with Express\n"
        "  and JWT authentication.\n"
        "- Wrote 333 Jest tests\n"
        "  with PostgreSQL storage.\n\n"
        "Education\nB.Tech CS, State University (2026)"
    )

    def mutate(raw):
        raw["candidateProfile"]["projects"] = [
            {
                "name": "GearGrid",
                # Valid wrapped bullet 1 matches cleanly:
                "descriptionSummary": "Built REST APIs with Express and JWT authentication.",
                "technologiesUsed": ["Express", "Node.js", "PostgreSQL"],
                "contributions": [
                    # Valid wrapped bullet 1:
                    "Built REST APIs with Express and JWT authentication.",
                    # Fabricated cross-bullet synthesis combining bullet 1 ("Built REST APIs with Express")
                    # and bullet 2 ("with PostgreSQL storage"): MUST FAIL!
                    "Built REST APIs with Express with PostgreSQL storage.",
                ],
                "outcomes": [
                    # Valid wrapped bullet 2:
                    "Wrote 333 Jest tests with PostgreSQL storage.",
                    # Fabricated cross-bullet synthesis combining bullet 2 + bullet 1: MUST FAIL!
                    "Wrote 333 Jest tests and JWT authentication.",
                ],
                "supportingEvidence": [
                    {"quote": "GearGrid | Express, Node.js, PostgreSQL", "sourceSection": "Projects"}
                ],
                "improvementObservations": [],
            }
        ]

    raw = _sample_draft_dict(with_jd=False)
    mutate(raw)
    verified, _ = verify_analysis_draft(ResumeAIAnalysisDraft.model_validate(raw), resume_txt)
    res = service.score(
        draft=verified,
        document_info=ResumeDocumentInfo(
            file_name="resume.pdf",
            file_type="PDF",
            page_count=1,
            extracted_characters=len(resume_txt),
            extraction_status="success",
            warnings=[],
        ),
        extracted_text=resume_txt,
        target_role="Backend Engineer",
        job_description_provided=False,
    )
    proj = next(d for d in res.dimensions if d.key == "project_relevance")
    # 20 evidence + 20 desc + 20 tech (3/3) + 12 contrib (1/2) + 8 outcome (1/2) = 80
    assert proj.score == 80
    assert "6/8 project claims/technologies verified" in proj.rationale


# ---------------------------------------------------------------------------
# P14.1.2: Coherent Unit Quote Attribution Regression Tests
# ---------------------------------------------------------------------------

def test_ai_quote_spanning_separate_source_units_rejected_while_wrapped_bullet_kept():
    from app.services.resume_scoring_service import _project_evidence_pool

    resume_txt = (
        "Projects\n"
        "GearGrid | Express, Node.js\n"
        "- Built REST APIs with Express\n"
        "  and JWT authentication.\n"
        "- Wrote 333 Jest tests with PostgreSQL.\n\n"
        "Education\nB.Tech CS, State University (2026)"
    )
    cross_unit_quote = "- Built REST APIs with Express\n  and JWT authentication.\n- Wrote 333 Jest tests with PostgreSQL."
    wrapped_bullet_quote = "Built REST APIs with Express\n  and JWT authentication."

    def mutate(raw):
        raw["candidateProfile"]["projects"] = [
            {
                "name": "GearGrid",
                "descriptionSummary": "GearGrid project",
                "technologiesUsed": ["Express", "Node.js", "PostgreSQL"],
                "contributions": ["Built REST APIs with Express and JWT authentication."],
                "outcomes": ["Wrote 333 Jest tests with PostgreSQL."],
                "supportingEvidence": [
                    {"quote": cross_unit_quote, "sourceSection": "Projects"},
                    {"quote": wrapped_bullet_quote, "sourceSection": "Projects"},
                ],
                "improvementObservations": [],
            }
        ]

    raw = _sample_draft_dict(with_jd=False)
    mutate(raw)
    verified, _ = verify_analysis_draft(ResumeAIAnalysisDraft.model_validate(raw), resume_txt)
    project = verified.candidate_profile.projects[0]
    # Even though verify_quote marks both verbatim substrings is_verified=True,
    # _project_evidence_pool rejects the cross-unit quote and attributes only the wrapped single-bullet quote.
    assert project.supporting_evidence[0].is_verified is True
    assert project.supporting_evidence[1].is_verified is True

    _, attributed_ev, has_proof = _project_evidence_pool(
        project, resume_txt, verified.candidate_profile.projects
    )
    assert has_proof is True
    assert [ev.quote for ev in attributed_ev] == [wrapped_bullet_quote]
