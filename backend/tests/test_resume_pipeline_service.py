from datetime import timezone
from io import BytesIO
from unittest.mock import AsyncMock, MagicMock, patch
import uuid

from fastapi import HTTPException, UploadFile
import pytest
from starlette.datastructures import Headers

from app.schemas.resume import ResumeAnalysisResponse
from app.schemas.resume_ai import ResumeAIAnalysisDraft
from app.services.resume_ai_service import (
    ResumeAIConfigurationError,
    ResumeAIResponseError,
    ResumeAIService,
    ResumeAITimeoutError,
)
from app.services.resume_analysis_service import (
    ResumeAnalysisService,
    sanitize_text_for_ai,
)
from app.services.resume_pipeline_service import ResumePipelineService
from app.services.resume_recommendation_service import ResumeRecommendationService
from app.services.resume_scoring_service import ResumeScoringDataError, ResumeScoringService
from app.utils.resume_parser import parse_resume_upload
from tests.test_resume_analysis_service import _sample_draft_dict

CLEAN_RESUME_TEXT = (
    "Summary\n"
    "Backend engineering student.\n\n"
    "Skills\n"
    "- Python, FastAPI, PostgreSQL, Docker, Git\n"
    "Tools: Git, Docker\n\n"
    "Projects\n"
    "- Order Service API: Built REST APIs using FastAPI and Python.\n"
    "- Implemented async request handlers and Pydantic validation.\n"
    "- Used PostgreSQL for persistent storage.\n\n"
    "Education\n"
    "B.Tech Computer Science, State University (2026)"
)


def _make_upload(text: str = CLEAN_RESUME_TEXT, filename: str = "resume.txt") -> UploadFile:
    raw = text.encode("utf-8")
    return UploadFile(
        file=BytesIO(raw),
        filename=filename,
        headers=Headers({"content-type": "text/plain"}),
        size=len(raw),
    )


def _make_mock_ai_service(
    return_value: dict | None = None,
    side_effect: Exception | None = None,
) -> ResumeAIService:
    ai_service = ResumeAIService(
        api_key="super-secret-resume-key",
        provider="gemini",
        model="gemini-3.8-flash",
    )
    ai_service.generate_structured_json = AsyncMock(  # type: ignore[method-assign]
        return_value=return_value,
        side_effect=side_effect,
    )
    return ai_service


def _build_spied_pipeline(
    *,
    ai_return: dict | None = None,
    ai_side_effect: Exception | None = None,
):
    ai_service = _make_mock_ai_service(return_value=ai_return, side_effect=ai_side_effect)
    analysis_service = ResumeAnalysisService(ai_service=ai_service)
    scoring_service = ResumeScoringService()
    recommendation_service = ResumeRecommendationService()

    analyze_spy = AsyncMock(wraps=analysis_service.analyze_parsed_resume)
    analysis_service.analyze_parsed_resume = analyze_spy  # type: ignore[method-assign]

    score_spy = MagicMock(wraps=scoring_service.score)
    scoring_service.score = score_spy  # type: ignore[method-assign]

    guidance_spy = MagicMock(wraps=recommendation_service.generate_guidance)
    recommendation_service.generate_guidance = guidance_spy  # type: ignore[method-assign]

    pipeline = ResumePipelineService(
        analysis_service=analysis_service,
        scoring_service=scoring_service,
        recommendation_service=recommendation_service,
    )
    return pipeline, ai_service, analyze_spy, score_spy, guidance_spy


def test_default_dependency_instantiation():
    pipeline = ResumePipelineService()
    assert isinstance(pipeline._analysis_service, ResumeAnalysisService)
    assert isinstance(pipeline._scoring_service, ResumeScoringService)
    assert isinstance(pipeline._recommendation_service, ResumeRecommendationService)


@pytest.mark.asyncio
async def test_successful_pipeline_with_job_description():
    pipeline, ai_service, analyze_spy, score_spy, guidance_spy = _build_spied_pipeline(
        ai_return=_sample_draft_dict(with_jd=True)
    )
    upload = _make_upload()

    with patch(
        "app.services.resume_pipeline_service.parse_resume_upload",
        new=AsyncMock(wraps=parse_resume_upload),
    ) as parser_spy:
        response = await pipeline.analyze_upload(
            upload_file=upload,
            target_role="Backend Engineer",
            job_description="Looking for Python, FastAPI, PostgreSQL, and Kubernetes.",
        )

    assert isinstance(response, ResumeAnalysisResponse)
    assert response.document.file_name == "resume.txt"
    assert response.document.file_type == "TXT"
    assert response.role_assessment.assessment_type == "job_match"
    assert response.role_assessment.job_description_provided is True
    assert response.role_assessment.target_role == "Backend Engineer"
    assert len(response.role_assessment.dimensions) == 5
    assert response.candidate_profile.projects[0].name == "Order Service API"
    assert len(response.recommendations) >= 1
    assert len(response.learning_roadmap.items) >= 1
    assert len(response.interview_questions) >= 1
    assert response.final_conclusion.overall_summary

    # Execution counts: each stage runs once
    parser_spy.assert_awaited_once_with(upload)
    analyze_spy.assert_awaited_once()
    ai_service.generate_structured_json.assert_awaited_once()
    score_spy.assert_called_once()
    guidance_spy.assert_called_once()

    # Scoring and recommendation inputs match verified draft & computed assessment
    score_kwargs = score_spy.call_args.kwargs
    assert score_kwargs["job_description_provided"] is True
    assert isinstance(score_kwargs["draft"], ResumeAIAnalysisDraft)

    guidance_kwargs = guidance_spy.call_args.kwargs
    assert guidance_kwargs["draft"] == score_kwargs["draft"]
    assert guidance_kwargs["assessment"] == response.role_assessment


@pytest.mark.asyncio
async def test_successful_pipeline_without_job_description_is_role_readiness():
    # Even if AI tries to include JD requirement matches, none may leak when JD is None
    pipeline, ai_service, _, score_spy, _ = _build_spied_pipeline(
        ai_return=_sample_draft_dict(with_jd=True)
    )
    upload = _make_upload()

    response = await pipeline.analyze_upload(
        upload_file=upload,
        target_role="Backend Engineer",
        job_description=None,
    )

    assert response.role_assessment.assessment_type == "role_readiness"
    assert response.role_assessment.job_description_provided is False
    assert response.role_assessment.requirement_matches.matched == []
    assert response.role_assessment.requirement_matches.partial == []
    assert response.role_assessment.requirement_matches.not_detected == []
    assert score_spy.call_args.kwargs["job_description_provided"] is False
    ai_service.generate_structured_json.assert_awaited_once()


@pytest.mark.asyncio
async def test_whitespace_only_job_description_treated_as_absent():
    pipeline, ai_service, _, score_spy, _ = _build_spied_pipeline(
        ai_return=_sample_draft_dict(with_jd=True)
    )
    upload = _make_upload()

    response = await pipeline.analyze_upload(
        upload_file=upload,
        target_role="Backend Engineer",
        job_description="   \n\t  ",
    )

    assert response.role_assessment.assessment_type == "role_readiness"
    assert response.role_assessment.job_description_provided is False
    assert response.role_assessment.requirement_matches.matched == []
    assert response.role_assessment.requirement_matches.partial == []
    assert response.role_assessment.requirement_matches.not_detected == []
    assert score_spy.call_args.kwargs["job_description_provided"] is False
    assert '"job_description": null' in ai_service.generate_structured_json.call_args.kwargs["prompt"]


@pytest.mark.asyncio
async def test_privacy_sanitizes_scoring_inputs_and_prevents_pii_in_canonical_response():
    pii_resume = (
        "Priya Sharma\n"
        "priya.sharma@example.com | +1 (415) 555-0198\n"
        "Flat No. 402, Green Valley Apartments, Indiranagar, Bengaluru - 560038\n\n"
        f"{CLEAN_RESUME_TEXT}"
    )
    dirty_role = "Backend Engineer (contact hr@acme.example, +1 415-555-0142)"

    pipeline, _, _, score_spy, _ = _build_spied_pipeline(
        ai_return=_sample_draft_dict(with_jd=False)
    )
    upload = _make_upload(text=pii_resume)

    response = await pipeline.analyze_upload(
        upload_file=upload,
        target_role=dirty_role,
        job_description=None,
    )

    score_kwargs = score_spy.call_args.kwargs
    expected_sanitized_resume = sanitize_text_for_ai(pii_resume.strip(), is_resume=True)
    expected_sanitized_role = sanitize_text_for_ai(dirty_role.strip(), is_resume=False)

    assert score_kwargs["extracted_text"] == expected_sanitized_resume
    assert score_kwargs["target_role"] == expected_sanitized_role

    for pii_token in (
        "Priya Sharma",
        "priya.sharma@example.com",
        "415) 555-0198",
        "Green Valley Apartments",
        "560038",
        "hr@acme.example",
        "415-555-0142",
    ):
        assert pii_token not in score_kwargs["extracted_text"]
        assert pii_token not in score_kwargs["target_role"]

    # Valid technical evidence survives sanitization and verifies cleanly
    assert "Built REST APIs using FastAPI and Python." in score_kwargs["extracted_text"]
    assert response.candidate_profile.projects[0].supporting_evidence[0].is_verified is True

    # Raw PII does not enter the canonical response via target_role or serialized payload
    serialized = response.model_dump_json(by_alias=True)
    assert "hr@acme.example" not in response.role_assessment.target_role
    assert "415-555-0142" not in response.role_assessment.target_role
    assert "hr@acme.example" not in serialized
    assert "415-555-0142" not in serialized
    assert "Priya Sharma" not in serialized
    assert "priya.sharma@example.com" not in serialized


@pytest.mark.asyncio
async def test_parser_error_propagates_and_stops_downstream_stages():
    pipeline, ai_service, analyze_spy, score_spy, guidance_spy = _build_spied_pipeline(
        ai_return=_sample_draft_dict(with_jd=False)
    )
    bad_upload = UploadFile(
        file=BytesIO(b"not allowed"),
        filename="resume.exe",
        headers=Headers({"content-type": "application/octet-stream"}),
        size=11,
    )

    with pytest.raises(HTTPException) as exc_info:
        await pipeline.analyze_upload(bad_upload, target_role="Backend Engineer")

    assert exc_info.value.status_code == 415
    analyze_spy.assert_not_called()
    ai_service.generate_structured_json.assert_not_called()
    score_spy.assert_not_called()
    guidance_spy.assert_not_called()


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "ai_error",
    [
        ResumeAIConfigurationError("Missing API key"),
        ResumeAITimeoutError("Timed out"),
        ResumeAIResponseError("Malformed JSON"),
    ],
)
async def test_ai_errors_propagate_and_stop_downstream_stages(ai_error: Exception):
    pipeline, _, _, score_spy, guidance_spy = _build_spied_pipeline(ai_side_effect=ai_error)
    upload = _make_upload()

    with pytest.raises(type(ai_error)):
        await pipeline.analyze_upload(upload, target_role="Backend Engineer")

    score_spy.assert_not_called()
    guidance_spy.assert_not_called()


@pytest.mark.asyncio
async def test_scoring_error_propagates_and_stops_recommendations():
    # Payload has JD=True with empty requirements -> triggers ResumeScoringDataError
    invalid_for_scoring = _sample_draft_dict(with_jd=True)
    invalid_for_scoring["requirementMatches"] = {"matched": [], "partial": [], "notDetected": []}

    pipeline, _, _, score_spy, guidance_spy = _build_spied_pipeline(ai_return=invalid_for_scoring)
    upload = _make_upload()

    with pytest.raises(ResumeScoringDataError):
        await pipeline.analyze_upload(
            upload,
            target_role="Backend Engineer",
            job_description="Need Kubernetes",
        )

    score_spy.assert_called_once()
    guidance_spy.assert_not_called()


@pytest.mark.asyncio
async def test_response_integrity_unique_ids_utc_timestamp_and_no_internal_leaks():
    pipeline, _, _, _, _ = _build_spied_pipeline(ai_return=_sample_draft_dict(with_jd=True))

    res1 = await pipeline.analyze_upload(
        _make_upload(),
        target_role="Backend Engineer",
        job_description="Need Python and FastAPI",
    )
    res2 = await pipeline.analyze_upload(
        _make_upload(),
        target_role="Backend Engineer",
        job_description="Need Python and FastAPI",
    )

    assert res1.analysis_id
    assert res2.analysis_id
    assert res1.analysis_id != res2.analysis_id
    assert str(uuid.UUID(res1.analysis_id)) == res1.analysis_id

    assert res1.generated_at.tzinfo is timezone.utc
    assert res2.generated_at.tzinfo is timezone.utc

    dumped = res1.model_dump(by_alias=True)
    assert "verificationSummary" not in dumped
    assert "extractedText" not in dumped
    assert "sanitizedText" not in dumped
    assert "super-secret-resume-key" not in res1.model_dump_json(by_alias=True)

    # Confirm canonical contract round-trip validation
    validated = ResumeAnalysisResponse.model_validate(dumped)
    assert validated.analysis_id == res1.analysis_id


@pytest.mark.asyncio
async def test_pipeline_propagates_sanitized_text_to_guidance_for_project_and_skill_isolation():
    resume_txt = (
        "Technical Skills\n"
        "Languages: Python, SQL\n\n"
        "Projects\n"
        "GearGrid | Express, Node.js\n"
        "- Built REST APIs with Express and Node.js.\n\n"
        "SeatSeal | PostgreSQL\n\n"
        "Education\nB.Tech CS, State University (2026)"
    )

    payload = _sample_draft_dict(with_jd=False)
    payload["candidateProfile"]["skills"] = [
        {
            "name": "Express",
            "category": "framework",
            "evidenceLevel": "demonstrated",
            "supportingEvidence": [
                {"quote": "Built REST APIs with Express and Node.js.", "sourceSection": "Projects"}
            ],
        },
        {
            "name": "Python",
            "category": "programming_language",
            "evidenceLevel": "demonstrated",
            "supportingEvidence": [
                {"quote": "Languages: Python, SQL", "sourceSection": "Projects"}
            ],
        },
    ]
    payload["candidateProfile"]["projects"] = [
        {
            "name": "GearGrid",
            "descriptionSummary": "Built REST APIs with Express and Node.js.",
            "technologiesUsed": ["Express", "Node.js"],
            "contributions": ["Built REST APIs with Express and Node.js."],
            "outcomes": [],
            "supportingEvidence": [
                {"quote": "Built REST APIs with Express and Node.js.", "sourceSection": "Projects"}
            ],
            "improvementObservations": [],
        },
        {
            "name": "SeatSeal",
            "descriptionSummary": "Built REST APIs with Express and Node.js.",
            "technologiesUsed": ["Express"],
            "contributions": ["Built REST APIs with Express and Node.js."],
            "outcomes": [],
            "supportingEvidence": [
                {"quote": "Built REST APIs with Express and Node.js.", "sourceSection": "Projects"}
            ],
            "improvementObservations": [],
        },
    ]
    payload["strengths"] = []

    pipeline, _, _, _, guidance_spy = _build_spied_pipeline(ai_return=payload)
    upload = _make_upload(text=resume_txt, filename="resume.txt")
    res = await pipeline.analyze_upload(upload, target_role="Backend Engineer")

    assert "extracted_text" in guidance_spy.call_args.kwargs
    assert guidance_spy.call_args.kwargs["extracted_text"]
    assert not any("SeatSeal" in s.title or "SeatSeal" in s.description for s in res.strengths)
    assert not any("SeatSeal" in q.question for q in res.interview_questions)
    assert not any("Based on your work with Python" in q.question or "Based on your practical work with Python" in q.question for q in res.interview_questions)
    assert any("GearGrid" in q.question for q in res.interview_questions)


@pytest.mark.asyncio
async def test_candidate_profile_project_evidence_attribution_and_pdf_consistency():
    from pypdf import PdfReader
    from app.services.resume_pdf_report_service import ResumePDFReportService

    resume_txt = (
        "Technical Skills\n"
        "Express, React, Node.js, Python\n\n"
        "Projects\n"
        "GearGrid | Express, React\n"
        "- Built checkout APIs using Express and React.\n"
        "- Wrote 333 Jest/Supertest tests across 24 suites achieving ~77% line coverage.\n\n"
        "SeatSeal | Python\n"
        "- Designed seat reservation rules in Python.\n\n"
        "Education\nB.Tech CS, State University (2026)"
    )

    payload = _sample_draft_dict(with_jd=False)
    payload["candidateProfile"]["skills"] = [
        {
            "name": "Express",
            "category": "framework",
            "evidenceLevel": "demonstrated",
            "supportingEvidence": [
                {"quote": "Built checkout APIs using Express and React.", "sourceSection": "Projects"}
            ],
        },
        {
            "name": "Python",
            "category": "programming_language",
            "evidenceLevel": "demonstrated",
            "supportingEvidence": [
                {"quote": "Designed seat reservation rules in Python.", "sourceSection": "Projects"}
            ],
        },
    ]
    payload["candidateProfile"]["projects"] = [
        {
            "name": "GearGrid",
            "descriptionSummary": "Built checkout APIs using Express and React.",
            "technologiesUsed": ["Express", "React"],
            "contributions": ["Built checkout APIs using Express and React."],
            "outcomes": ["Wrote 333 Jest/Supertest tests across 24 suites achieving ~77% line coverage."],
            "supportingEvidence": [
                {"quote": "Built checkout APIs using Express and React.", "sourceSection": "Projects"},
                {"quote": "Wrote 333 Jest/Supertest tests across 24 suites achieving ~77% line coverage.", "sourceSection": "Projects"},
            ],
            "improvementObservations": [],
        },
        {
            "name": "SeatSeal",
            "descriptionSummary": "Seat reservation system in Python.",
            "technologiesUsed": ["Python"],
            "contributions": ["Designed seat reservation rules in Python."],
            "outcomes": [],
            "supportingEvidence": [
                # Mistakenly attributed GearGrid quote MUST become is_verified=False in final CandidateProfile!
                {"quote": "Built checkout APIs using Express and React.", "sourceSection": "Projects"},
                # Legitimate SeatSeal quote MUST stay is_verified=True!
                {"quote": "Designed seat reservation rules in Python.", "sourceSection": "Projects"},
            ],
            "improvementObservations": [],
        },
    ]
    payload["strengths"] = []

    pipeline, _, _, _, _ = _build_spied_pipeline(ai_return=payload)
    res = await pipeline.analyze_upload(
        _make_upload(text=resume_txt, filename="resume.txt"),
        target_role="Backend Engineer",
    )

    by_proj = {p.name: p for p in res.candidate_profile.projects}
    geargrid = by_proj["GearGrid"]
    seatseal = by_proj["SeatSeal"]

    # GearGrid evidence remains verified
    assert all(ev.is_verified is True for ev in geargrid.supporting_evidence)

    # SeatSeal keeps its useful metadata fields while misattributed GearGrid quote becomes unverified
    assert seatseal.description_summary == "Seat reservation system in Python."
    assert seatseal.technologies_used == ["Python"]
    assert seatseal.contributions == ["Designed seat reservation rules in Python."]
    seatseal_ev = {ev.quote: ev.is_verified for ev in seatseal.supporting_evidence}
    assert seatseal_ev["Built checkout APIs using Express and React."] is False
    assert seatseal_ev["Designed seat reservation rules in Python."] is True

    # Guidance remains isolated
    assert not any("SeatSeal" in s.title and "Express" in s.description for s in res.strengths)

    # PDF-facing output reflects final attribution consistently
    import unicodedata
    pdf_bytes = ResumePDFReportService().generate_report(res)
    pdf_text = unicodedata.normalize(
        "NFKC",
        " ".join((page.extract_text() or "").replace("\n", " ") for page in PdfReader(BytesIO(pdf_bytes)).pages),
    )
    assert '[Unverified] "Built checkout APIs using Express and React."' in pdf_text
    assert '[Verified] "Designed seat reservation rules in Python."' in pdf_text


@pytest.mark.asyncio
async def test_mock_frontend_resume_end_to_end_classifications_and_pdf_report():
    import unicodedata
    from pypdf import PdfReader
    from app.services.resume_pdf_report_service import ResumePDFReportService

    mock_frontend_resume = (
        "AARAV MEHTA\n"
        "FRONTEND DEVELOPER | REACT.JS | TYPESCRIPT | UI ENGINEERING\n"
        "Mumbai, Maharashtra | aarav.mehta@example.com | +91 90000 00000\n"
        "PROFESSIONAL SUMMARY\n"
        "Computer Engineering student focused on frontend development, with hands-on experience building "
        "responsive web interfaces using React, JavaScript and TypeScript. Currently learning Next.js and Storybook.\n"
        "TECHNICAL SKILLS\n"
        "Frontend: HTML5, CSS3, JavaScript (ES6+), TypeScript, React.js, Tailwind CSS, CSS Modules\n"
        "Testing & Tools: Vitest, React Testing Library, Git, GitHub, Vite, VS Code\n"
        "Currently Learning: Next.js, Storybook\n"
        "Additional Familiarity: GraphQL, Cypress\n"
        "PROJECTS\n"
        "LumaCart - Responsive E-Commerce Storefront | React, TypeScript, Vite, Tailwind CSS, React Router\n"
        "- Built a responsive storefront with searchable product catalogue, category filters, product details, wishlist and cart flows across mobile, tablet and desktop.\n"
        "- Created 18 reusable UI components, including product cards, filter panels, navigation, cart drawer and form controls; integrated REST endpoints with loading, empty and error states.\n"
        "- Improved Lighthouse performance from 71 to 93 through image optimisation, lazy loading and route-level code splitting; persisted cart state between visits.\n"
        "CampusConnect - Student Clubs & Events Portal | React, JavaScript, CSS Modules, Firebase\n"
        "- Added keyboard-friendly controls and tested key registration, search and RSVP flows with React Testing Library; documented 22 passing component tests.\n"
        "FrameKit - Reusable UI Component Library | React, TypeScript, CSS Variables, Vitest\n"
        "- Built a small component library with buttons, inputs, badges, dialogs, tabs and dropdowns using typed props and consistent design tokens.\n"
        "HACKATHONS & LEADERSHIP\n"
        "- Frontend Team Lead, Campus Innovation Sprint (2026): coordinated a 4-member team, divided UI tasks and managed Git branches and pull-\n"
        "request reviews during a 24-hour prototype sprint.\n"
        "CERTIFICATIONS\n"
        "- Responsive Web Design Certificate - WebCraft Academy (2025).\n"
        "EDUCATION\n"
        "B.E. - Computer Engineering | Westbridge Institute of Technology, Mumbai | Expected 2027\n"
        "CGPA: 8.62 / 10 | HSC (Class XII): 88.2% | SSC (Class X): 91.4%"
    )

    ai_payload = {
        "candidateProfile": {
            "skills": [
                {
                    "name": "React.js",
                    "category": "framework",
                    "evidenceLevel": "mentioned",
                    "supportingEvidence": [
                        {
                            "quote": "Built a responsive storefront with searchable product catalogue, category filters, product details, wishlist and cart flows across mobile, tablet and desktop.",
                            "sourceSection": "PROJECTS",
                        }
                    ],
                },
                {
                    "name": "TypeScript",
                    "category": "programming_language",
                    "evidenceLevel": "demonstrated",
                    "supportingEvidence": [
                        {
                            "quote": "LumaCart - Responsive E-Commerce Storefront | React, TypeScript, Vite, Tailwind CSS, React Router",
                            "sourceSection": "PROJECTS",
                        }
                    ],
                },
                {
                    "name": "JavaScript",
                    "category": "programming_language",
                    "evidenceLevel": "demonstrated",
                    "supportingEvidence": [
                        {
                            "quote": "CampusConnect - Student Clubs & Events Portal | React, JavaScript, CSS Modules, Firebase",
                            "sourceSection": "PROJECTS",
                        }
                    ],
                },
                {
                    "name": "Tailwind CSS",
                    "category": "framework",
                    "evidenceLevel": "demonstrated",
                    "supportingEvidence": [
                        {
                            "quote": "LumaCart - Responsive E-Commerce Storefront | React, TypeScript, Vite, Tailwind CSS, React Router",
                            "sourceSection": "PROJECTS",
                        }
                    ],
                },
                {
                    "name": "Vitest",
                    "category": "tool",
                    "evidenceLevel": "demonstrated",
                    "supportingEvidence": [
                        {
                            "quote": "FrameKit - Reusable UI Component Library | React, TypeScript, CSS Variables, Vitest",
                            "sourceSection": "PROJECTS",
                        }
                    ],
                },
                {
                    "name": "React Testing Library",
                    "category": "tool",
                    "evidenceLevel": "demonstrated",
                    "supportingEvidence": [
                        {
                            "quote": "tested key registration, search and RSVP flows with React Testing Library; documented 22 passing component tests.",
                            "sourceSection": "PROJECTS",
                        }
                    ],
                },
                {
                    # AI mislabeled Next.js as mentioned and omitted Storybook completely
                    "name": "Next.js",
                    "category": "framework",
                    "evidenceLevel": "mentioned",
                    "supportingEvidence": [
                        {"quote": "Currently Learning: Next.js, Storybook", "sourceSection": "TECHNICAL SKILLS"}
                    ],
                },
                {
                    "name": "GraphQL",
                    "category": "other",
                    "evidenceLevel": "mentioned",
                    "supportingEvidence": [
                        {"quote": "Additional Familiarity: GraphQL, Cypress", "sourceSection": "TECHNICAL SKILLS"}
                    ],
                },
            ],
            "projects": [
                {
                    "name": "LumaCart - Responsive E-Commerce Storefront",
                    "descriptionSummary": "Built a responsive storefront with searchable product catalogue, category filters, product details, wishlist and cart flows across mobile, tablet and desktop.",
                    "technologiesUsed": ["React", "TypeScript", "Vite", "Tailwind CSS", "React Router"],
                    "contributions": [
                        "Created 18 reusable UI components, including product cards, filter panels, navigation, cart drawer and form controls; integrated REST endpoints with loading, empty and error states."
                    ],
                    "outcomes": [
                        "Improved Lighthouse performance from 71 to 93 through image optimisation, lazy loading and route-level code splitting; persisted cart state between visits."
                    ],
                    "supportingEvidence": [
                        {
                            "quote": "LumaCart - Responsive E-Commerce Storefront | React, TypeScript, Vite, Tailwind CSS, React Router",
                            "sourceSection": "PROJECTS",
                        }
                    ],
                    "improvementObservations": [],
                },
                {
                    "name": "CampusConnect - Student Clubs & Events Portal",
                    "descriptionSummary": "Added keyboard-friendly controls and tested key registration, search and RSVP flows with React Testing Library; documented 22 passing component tests.",
                    "technologiesUsed": ["React", "JavaScript", "CSS Modules", "Firebase"],
                    "contributions": [
                        "Added keyboard-friendly controls and tested key registration, search and RSVP flows with React Testing Library; documented 22 passing component tests."
                    ],
                    "outcomes": ["documented 22 passing component tests."],
                    "supportingEvidence": [
                        {
                            "quote": "CampusConnect - Student Clubs & Events Portal | React, JavaScript, CSS Modules, Firebase",
                            "sourceSection": "PROJECTS",
                        }
                    ],
                    "improvementObservations": [],
                },
                {
                    "name": "FrameKit - Reusable UI Component Library",
                    "descriptionSummary": "Built a small component library with buttons, inputs, badges, dialogs, tabs and dropdowns using typed props and consistent design tokens.",
                    "technologiesUsed": ["React", "TypeScript", "CSS Variables", "Vitest"],
                    "contributions": [
                        "Built a small component library with buttons, inputs, badges, dialogs, tabs and dropdowns using typed props and consistent design tokens."
                    ],
                    "outcomes": [],
                    "supportingEvidence": [
                        {
                            "quote": "FrameKit - Reusable UI Component Library | React, TypeScript, CSS Variables, Vitest",
                            "sourceSection": "PROJECTS",
                        }
                    ],
                    "improvementObservations": [],
                },
            ],
            "experience": [
                {
                    # AI mistakenly placed Hackathons & Leadership into experience
                    "roleTitle": "Frontend Team Lead",
                    "organization": "Campus Innovation Sprint (2026)",
                    "duration": "2026",
                    "responsibilities": [
                        "coordinated a 4-member team, divided UI tasks and managed Git branches and pull-request reviews during a 24-hour prototype sprint."
                    ],
                    "achievements": [],
                    "evidence": [
                        {
                            "quote": "Frontend Team Lead, Campus Innovation Sprint (2026): coordinated a 4-member team, divided UI tasks and managed Git branches and pull-request reviews during a 24-hour prototype sprint.",
                            "sourceSection": "HACKATHONS & LEADERSHIP",
                        }
                    ],
                }
            ],
            "education": [
                {
                    "qualification": "B.E. - Computer Engineering",
                    "institution": "Westbridge Institute of Technology, Mumbai",
                    "fieldOfStudy": "Computer Engineering",
                    "graduationYear": "2027",
                    "supportingEvidence": [
                        {
                            "quote": "B.E. - Computer Engineering | Westbridge Institute of Technology, Mumbai | Expected 2027",
                            "sourceSection": "EDUCATION",
                        }
                    ],
                }
            ],
        },
        "requirementMatches": {"matched": [], "partial": [], "notDetected": []},
        "strengths": [
            {
                "title": "Strong Modern Frontend Skillset",
                "description": "Demonstrates practical experience with React, TypeScript, Tailwind CSS, and React Router across projects.",
                "supportingEvidence": [
                    {
                        "quote": "LumaCart - Responsive E-Commerce Storefront | React, TypeScript, Vite, Tailwind CSS, React Router",
                        "sourceSection": "PROJECTS",
                    }
                ],
                "sourceSection": "PROJECTS",
            }
        ],
        "improvementAreas": [],
        "recommendations": [],
        "learningRoadmap": {"summary": "Placeholder", "items": []},
        "interviewQuestions": [
            {
                "question": f"Placeholder {i}?",
                "category": "Architecture",
                "difficulty": "medium",
                "supportingEvidence": [
                    {
                        "quote": "LumaCart - Responsive E-Commerce Storefront | React, TypeScript, Vite, Tailwind CSS, React Router",
                        "sourceSection": "PROJECTS",
                    }
                ],
                "rationale": "Grounded.",
            }
            for i in range(5)
        ],
        "finalConclusion": {
            "overallSummary": "Placeholder",
            "highestPriorityImprovements": ["Placeholder"],
            "skillsToLearn": [],
            "interviewPrepFocus": ["LumaCart"],
            "finalRecommendation": "Placeholder",
        },
    }

    pipeline, _, _, _, _ = _build_spied_pipeline(ai_return=ai_payload)
    res = await pipeline.analyze_upload(
        _make_upload(text=mock_frontend_resume, filename="Mock_Frontend_Developer_Resume.txt"),
        target_role="Frontend Developer",
    )

    # 1. React / React.js resolved to Demonstrated (NOT Mentioned)
    by_skill = {s.name: s for s in res.candidate_profile.skills}
    assert by_skill["React.js"].evidence_level == "demonstrated"

    # 2. Currently Learning skills (Next.js, Storybook) both present and Partial
    assert by_skill["Next.js"].evidence_level == "partial"
    assert "Storybook" in by_skill
    assert by_skill["Storybook"].evidence_level == "partial"

    # GraphQL (Additional Familiarity) stays Mentioned
    assert by_skill["GraphQL"].evidence_level == "mentioned"

    tech_dim = next(d for d in res.role_assessment.dimensions if d.key == "technical_evidence")
    assert "6 demonstrated in resume (100 pts)" in tech_dim.rationale
    assert "2 partially evidenced / currently learning (60 pts)" in tech_dim.rationale
    assert "1 listed in resume without demonstrated usage (25 pts)" in tech_dim.rationale

    # 3. Hackathons & Leadership not misrepresented as formal Experience; verified leadership strength preserved
    assert res.candidate_profile.experience == []
    edu_dim = next(d for d in res.role_assessment.dimensions if d.key == "education_experience_relevance")
    assert edu_dim.score == 100
    assert "unverified experience entry" not in edu_dim.rationale
    leadership_strengths = [s for s in res.strengths if "Frontend Team Lead" in s.title or "pull-request reviews" in s.description]
    assert len(leadership_strengths) == 1
    assert leadership_strengths[0].supporting_evidence[0].is_verified is True
    assert leadership_strengths[0].supporting_evidence[0].source_section == "HACKATHONS & LEADERSHIP"

    # 4. Learning roadmap & final conclusion consistency (React.js excluded; Next.js/Storybook vs GraphQL distinguished)
    roadmap_topics = {item.topic for item in res.learning_roadmap.items}
    assert "React.js" not in roadmap_topics
    assert "Next.js" in roadmap_topics
    assert "Storybook" in roadmap_topics
    assert "GraphQL" in roadmap_topics
    graphql_item = next(i for i in res.learning_roadmap.items if i.topic == "GraphQL")
    assert "not established as absent" in graphql_item.reason

    conclusion_skills = res.final_conclusion.skills_to_learn
    assert not any("React.js" in item for item in conclusion_skills)
    assert any("Next.js (Currently Learning" in item for item in conclusion_skills)
    assert any("Storybook (Currently Learning" in item for item in conclusion_skills)
    assert any("GraphQL (Skills to Validate" in item for item in conclusion_skills)

    # 5. PDF extraction assertions
    pdf_bytes = ResumePDFReportService().generate_report(res)
    pdf_text = unicodedata.normalize(
        "NFKC",
        " ".join((page.extract_text() or "").replace("\n", " ") for page in PdfReader(BytesIO(pdf_bytes)).pages),
    )
    assert "React.js Framework Demonstrated" in pdf_text
    assert "Next.js Framework Partial" in pdf_text
    assert "Storybook Tool Partial" in pdf_text
    assert "GraphQL Other Mentioned" in pdf_text
    assert "No work experience entries were extracted from the resume." in pdf_text
    assert '[Verified] "Frontend Team Lead, Campus Innovation Sprint (2026):' in pdf_text
    assert "(HACKATHONS & LEADERSHIP)" in pdf_text
    assert "Evidence to Strengthen & Skills to Validate:" in pdf_text
    assert "Skills to Learn:" not in pdf_text


@pytest.mark.asyncio
async def test_live_report2_regressions_javascript_es6_and_both_hackathon_achievements_e2e():
    import unicodedata
    from pypdf import PdfReader
    from app.services.resume_pdf_report_service import ResumePDFReportService

    resume_text = (
        "AARAV MEHTA\n"
        "FRONTEND DEVELOPER | REACT.JS | TYPESCRIPT | UI ENGINEERING\n"
        "PROFESSIONAL SUMMARY\n"
        "Computer Engineering student focused on frontend development.\n"
        "TECHNICAL SKILLS\n"
        "Frontend: HTML5, CSS3, JavaScript (ES6+), TypeScript, React.js, Tailwind CSS, CSS Modules\n"
        "Testing & Tools: Vitest, React Testing Library, Git\n"
        "Currently Learning: Next.js, Storybook\n"
        "Additional Familiarity: GraphQL, Cypress\n"
        "PROJECTS\n"
        "LumaCart - Responsive E-Commerce Storefront | React, TypeScript, Vite, Tailwind CSS, React Router\n"
        "- Built a responsive storefront with searchable product catalogue and cart flows.\n"
        "- Improved Lighthouse performance from 71 to 93 through image optimisation and lazy loading; persisted cart state between visits.\n"
        "CampusConnect - Student Clubs & Events Portal | React, JavaScript, CSS Modules, Firebase\n"
        "- Developed event browsing and RSVP workflows with modular CSS and Firebase.\n"
        "- Added keyboard-friendly controls and tested key registration, search and RSVP flows with React Testing Library; documented 22 passing component tests.\n"
        "HACKATHONS & LEADERSHIP\n"
        "Frontend Team Lead — Campus Innovation Sprint (2026): Coordinated UI tasks, review-ready pull-\n"
        "request reviews and component integration across a 4-member team.\n"
        "Finalist — Inter-College Web Experience Challenge (2025): Built an accessible responsive web\n"
        "prototype within 24 hours.\n"
        "EDUCATION\n"
        "B.E. - Computer Engineering | Westbridge Institute of Technology, Mumbai | Expected 2027\n"
    )

    ai_payload = {
        "candidateProfile": {
            "skills": [
                {
                    "name": "React.js",
                    "category": "framework",
                    "evidenceLevel": "demonstrated",
                    "supportingEvidence": [
                        {
                            "quote": "LumaCart - Responsive E-Commerce Storefront | React, TypeScript, Vite, Tailwind CSS, React Router",
                            "sourceSection": "Projects",
                        }
                    ],
                },
                {
                    "name": "TypeScript",
                    "category": "programming_language",
                    "evidenceLevel": "demonstrated",
                    "supportingEvidence": [
                        {
                            "quote": "LumaCart - Responsive E-Commerce Storefront | React, TypeScript, Vite, Tailwind CSS, React Router",
                            "sourceSection": "Projects",
                        }
                    ],
                },
                {
                    # Live Gemini regression: JavaScript (ES6+) classified as Mentioned despite CampusConnect JavaScript evidence
                    "name": "JavaScript (ES6+)",
                    "category": "programming_language",
                    "evidenceLevel": "mentioned",
                    "supportingEvidence": [
                        {"quote": "JavaScript (ES6+)", "sourceSection": "Technical Skills"}
                    ],
                },
                {
                    "name": "GraphQL",
                    "category": "concept",
                    "evidenceLevel": "mentioned",
                    "supportingEvidence": [
                        {"quote": "GraphQL", "sourceSection": "Technical Skills"}
                    ],
                },
            ],
            "projects": [
                {
                    "name": "LumaCart - Responsive E-Commerce Storefront",
                    "descriptionSummary": "Responsive e-commerce storefront.",
                    "technologiesUsed": ["React", "TypeScript", "Vite", "Tailwind CSS", "React Router"],
                    "contributions": ["Built a responsive storefront with searchable product catalogue and cart flows."],
                    "outcomes": ["Improved Lighthouse performance from 71 to 93 through image optimisation and lazy loading; persisted cart state between visits."],
                    "supportingEvidence": [
                        {
                            "quote": "Improved Lighthouse performance from 71 to 93 through image optimisation and lazy loading; persisted cart state between visits.",
                            "sourceSection": "Projects",
                        }
                    ],
                },
                {
                    "name": "CampusConnect - Student Clubs & Events Portal",
                    "descriptionSummary": "Event discovery portal.",
                    "technologiesUsed": ["React", "JavaScript", "CSS Modules", "Firebase"],
                    "contributions": [
                        "Developed event browsing and RSVP workflows with modular CSS and Firebase.",
                        "Added keyboard-friendly controls and tested key registration, search and RSVP flows with React Testing Library; documented 22 passing component tests.",
                    ],
                    "outcomes": ["Documented 22 passing component tests using React Testing Library."],
                    "supportingEvidence": [
                        {
                            "quote": "Added keyboard-friendly controls and tested key registration, search and RSVP flows with React Testing Library; documented 22 passing component tests.",
                            "sourceSection": "Projects",
                        }
                    ],
                },
            ],
            # Case A: Gemini omits experience & omits hackathon strengths
            "experience": [],
            "education": [
                {
                    "qualification": "B.E. - Computer Engineering",
                    "institution": "Westbridge Institute of Technology, Mumbai",
                    "fieldOfStudy": "Computer Engineering",
                    "graduationYear": "Expected 2027",
                    "supportingEvidence": [
                        {
                            "quote": "B.E. - Computer Engineering | Westbridge Institute of Technology, Mumbai | Expected 2027",
                            "sourceSection": "EDUCATION",
                        }
                    ],
                }
            ],
        },
        "requirementMatches": {"matched": [], "partial": [], "notDetected": []},
        "strengths": [],
        "improvementAreas": [],
        "recommendations": [],
        "learningRoadmap": {"summary": "Placeholder", "items": []},
        "interviewQuestions": [
            {
                "question": f"Placeholder {i}?",
                "category": "Architecture",
                "difficulty": "medium",
                "supportingEvidence": [
                    {
                        "quote": "LumaCart - Responsive E-Commerce Storefront | React, TypeScript, Vite, Tailwind CSS, React Router",
                        "sourceSection": "Projects",
                    }
                ],
                "rationale": "Grounded.",
            }
            for i in range(5)
        ],
        "finalConclusion": {
            "overallSummary": "Placeholder",
            "highestPriorityImprovements": ["Placeholder"],
            "skillsToLearn": [],
            "interviewPrepFocus": ["LumaCart"],
            "finalRecommendation": "Placeholder",
        },
    }

    pipeline, _, _, _, _ = _build_spied_pipeline(ai_return=ai_payload)
    res = await pipeline.analyze_upload(
        _make_upload(text=resume_text, filename="Mock_Frontend_Developer_Resume.txt"),
        target_role="Frontend Developer",
    )

    by_skill = {s.name: s for s in res.candidate_profile.skills}
    assert by_skill["JavaScript (ES6+)"].evidence_level == "demonstrated"
    assert by_skill["React.js"].evidence_level == "demonstrated"
    assert by_skill["GraphQL"].evidence_level == "mentioned"
    assert "JavaScript (ES6+)" not in {i.topic for i in res.learning_roadmap.items}
    assert not any("JavaScript (ES6+)" in item for item in res.final_conclusion.skills_to_learn)

    assert res.candidate_profile.experience == []
    hackathon_strengths = [s for s in res.strengths if s.source_section == "HACKATHONS & LEADERSHIP"]
    assert len(hackathon_strengths) == 2
    assert any("Frontend Team Lead — Campus Innovation Sprint (2026)" in s.title for s in hackathon_strengths)
    assert any("Finalist — Inter-College Web Experience Challenge (2025)" in s.title for s in hackathon_strengths)
    assert all(
        ev.is_verified and ev.source_section == "HACKATHONS & LEADERSHIP"
        for s in hackathon_strengths
        for ev in s.supporting_evidence
    )

    pdf_bytes = ResumePDFReportService().generate_report(res)
    pdf_text = unicodedata.normalize(
        "NFKC",
        " ".join((page.extract_text() or "").replace("\n", " ") for page in PdfReader(BytesIO(pdf_bytes)).pages),
    )
    assert "JavaScript (ES6+) Programming Language Demonstrated" in pdf_text
    assert "Frontend Team Lead — Campus Innovation Sprint (2026) (HACKATHONS & LEADERSHIP)" in pdf_text
    assert "Finalist — Inter-College Web Experience Challenge (2025) (HACKATHONS & LEADERSHIP)" in pdf_text
    assert "No work experience entries were extracted from the resume." in pdf_text

    # Case B: AI mistakenly classifies Frontend Team Lead as formal employment -> excluded, both achievements preserved once
    ai_payload_with_exp = {
        **ai_payload,
        "candidateProfile": {
            **ai_payload["candidateProfile"],
            "experience": [
                {
                    "roleTitle": "Frontend Team Lead",
                    "organization": "Campus Innovation Sprint",
                    "duration": "2026",
                    "responsibilities": ["Coordinated UI tasks and component integration"],
                    "evidence": [
                        {
                            "quote": "Frontend Team Lead — Campus Innovation Sprint (2026): Coordinated UI tasks, review-ready pull-request reviews and component integration across a 4-member team.",
                            "sourceSection": "Experience",
                        }
                    ],
                }
            ],
        },
    }
    pipeline_b, _, _, _, _ = _build_spied_pipeline(ai_return=ai_payload_with_exp)
    res_b = await pipeline_b.analyze_upload(
        _make_upload(text=resume_text, filename="Mock_Frontend_Developer_Resume.txt"),
        target_role="Frontend Developer",
    )
    assert res_b.candidate_profile.experience == []
    hackathon_strengths_b = [s for s in res_b.strengths if s.source_section == "HACKATHONS & LEADERSHIP"]
    assert len(hackathon_strengths_b) == 2
    assert len(
        [s for s in hackathon_strengths_b if "Frontend Team Lead" in s.title]
    ) == 1
    assert len(
        [s for s in hackathon_strengths_b if "Finalist" in s.title]
    ) == 1
