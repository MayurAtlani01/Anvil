from datetime import datetime, timezone
from typing import Optional
from unittest.mock import AsyncMock

from fastapi import HTTPException, UploadFile, status
from fastapi.testclient import TestClient
import pytest

from app.db.database import get_db
from app.main import app
from app.routers.interview import get_resume_pipeline_service, router as interview_router
from app.schemas.resume import (
    ResumeAnalysisResponse as CanonicalResumeAnalysisResponse,
    ResumeDocumentInfo,
)
from app.schemas.resume_ai import ResumeAIAnalysisDraft
from app.services.resume_ai_service import (
    ResumeAIConfigurationError,
    ResumeAIResponseError,
    ResumeAIServiceError,
    ResumeAITimeoutError,
)
from app.services.resume_analysis_service import ResumeAnalysisInputError
from app.services.resume_evidence_service import verify_analysis_draft
from app.services.resume_recommendation_service import ResumeRecommendationService
from app.services.resume_scoring_service import ResumeScoringDataError, ResumeScoringService
from tests.test_resume_analysis_service import _sample_draft_dict

SAMPLE_RESUME_TEXT = (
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

ENDPOINT_URL = "/api/interview/resume/ats/analyze"


def _build_canonical_response(
    *,
    file_name: str = "resume.pdf",
    target_role: str = "Backend Engineer",
    with_jd: bool = True,
) -> CanonicalResumeAnalysisResponse:
    raw = _sample_draft_dict(with_jd=with_jd)
    draft = ResumeAIAnalysisDraft.model_validate(raw)
    verified_draft, _ = verify_analysis_draft(draft, SAMPLE_RESUME_TEXT)
    doc_info = ResumeDocumentInfo(
        file_name=file_name,
        file_type="PDF",
        page_count=1,
        extracted_characters=len(SAMPLE_RESUME_TEXT),
        extraction_status="success",
        warnings=[],
    )
    assessment = ResumeScoringService().score(
        draft=verified_draft,
        document_info=doc_info,
        extracted_text=SAMPLE_RESUME_TEXT,
        target_role=target_role,
        job_description_provided=with_jd,
    )
    guidance = ResumeRecommendationService().generate_guidance(
        draft=verified_draft,
        assessment=assessment,
    )
    return CanonicalResumeAnalysisResponse(
        analysis_id="11111111-2222-4333-8444-555555555555",
        generated_at=datetime(2026, 12, 12, 10, 0, 0, tzinfo=timezone.utc),
        document=doc_info,
        candidate_profile=verified_draft.candidate_profile,
        role_assessment=assessment,
        strengths=guidance.strengths,
        improvement_areas=guidance.improvement_areas,
        recommendations=guidance.recommendations,
        learning_roadmap=guidance.learning_roadmap,
        interview_questions=guidance.interview_questions,
        final_conclusion=guidance.final_conclusion,
    )


class _RecordingFakePipeline:
    def __init__(
        self,
        *,
        response: Optional[CanonicalResumeAnalysisResponse] = None,
        error: Optional[Exception] = None,
    ) -> None:
        self.response = response
        self.error = error
        self.calls: list[dict] = []

    async def analyze_upload(
        self,
        upload_file: UploadFile,
        target_role: str,
        job_description: Optional[str] = None,
    ) -> CanonicalResumeAnalysisResponse:
        content = await upload_file.read()
        self.calls.append(
            {
                "filename": upload_file.filename,
                "content_type": upload_file.content_type,
                "content": content,
                "target_role": target_role,
                "job_description": job_description,
            }
        )
        if self.error is not None:
            raise self.error
        assert self.response is not None
        return self.response


@pytest.fixture
def ats_client_factory():
    def _create(fake_pipeline: _RecordingFakePipeline, *, forbid_db: bool = True) -> TestClient:
        app.dependency_overrides[get_resume_pipeline_service] = lambda: fake_pipeline
        if forbid_db:
            def _forbid_get_db():
                raise AssertionError("Stateless ATS endpoint must not request a DB session.")

            app.dependency_overrides[get_db] = _forbid_get_db
        return TestClient(app)

    yield _create
    app.dependency_overrides.clear()


def test_ats_analyze_with_job_description_and_camel_case_serialization(ats_client_factory):
    canonical = _build_canonical_response(with_jd=True)
    fake_pipeline = _RecordingFakePipeline(response=canonical)
    test_client = ats_client_factory(fake_pipeline)

    res = test_client.post(
        ENDPOINT_URL,
        files={"file": ("candidate.pdf", b"%PDF-1.4\nhello", "application/pdf")},
        data={
            "target_role": "Backend Engineer",
            "job_description": "Need Python, FastAPI, and PostgreSQL.",
        },
    )

    assert res.status_code == 200
    assert len(fake_pipeline.calls) == 1
    call = fake_pipeline.calls[0]
    assert call["filename"] == "candidate.pdf"
    assert call["content"] == b"%PDF-1.4\nhello"
    assert call["target_role"] == "Backend Engineer"
    assert call["job_description"] == "Need Python, FastAPI, and PostgreSQL."

    body = res.json()
    # Verify canonical camelCase JSON keys & structure
    expected_top_keys = {
        "analysisId",
        "generatedAt",
        "document",
        "candidateProfile",
        "roleAssessment",
        "strengths",
        "improvementAreas",
        "recommendations",
        "learningRoadmap",
        "interviewQuestions",
        "finalConclusion",
    }
    assert expected_top_keys.issubset(body.keys())
    assert body["analysisId"] == "11111111-2222-4333-8444-555555555555"
    assert body["document"]["fileName"] == "resume.pdf"
    assert body["roleAssessment"]["assessmentType"] == "job_match"
    assert body["roleAssessment"]["jobDescriptionProvided"] is True
    assert len(body["roleAssessment"]["dimensions"]) == 5
    assert "overallFitScore" not in body  # Ensure legacy interview schema is NOT returned

    # Validate round-trip against canonical schema
    validated = CanonicalResumeAnalysisResponse.model_validate(body)
    assert validated.role_assessment.target_role == "Backend Engineer"


def test_ats_analyze_without_job_description(ats_client_factory):
    canonical = _build_canonical_response(with_jd=False)
    fake_pipeline = _RecordingFakePipeline(response=canonical)
    test_client = ats_client_factory(fake_pipeline)

    res = test_client.post(
        ENDPOINT_URL,
        files={"file": ("resume.txt", b"Built FastAPI services.", "text/plain")},
        data={"target_role": "Backend Engineer"},
    )

    assert res.status_code == 200
    assert len(fake_pipeline.calls) == 1
    call = fake_pipeline.calls[0]
    assert call["filename"] == "resume.txt"
    assert call["content"] == b"Built FastAPI services."
    assert call["target_role"] == "Backend Engineer"
    assert call["job_description"] is None

    body = res.json()
    assert body["roleAssessment"]["assessmentType"] == "role_readiness"
    assert body["roleAssessment"]["jobDescriptionProvided"] is False
    assert body["roleAssessment"]["requirementMatches"] == {
        "matched": [],
        "partial": [],
        "notDetected": [],
    }


def test_missing_required_file_or_target_role_returns_422(ats_client_factory):
    fake_pipeline = _RecordingFakePipeline(response=_build_canonical_response())
    test_client = ats_client_factory(fake_pipeline)

    res_no_file = test_client.post(ENDPOINT_URL, data={"target_role": "Backend Engineer"})
    assert res_no_file.status_code == 422

    res_no_role = test_client.post(
        ENDPOINT_URL,
        files={"file": ("resume.txt", b"Python FastAPI", "text/plain")},
    )
    assert res_no_role.status_code == 422
    assert fake_pipeline.calls == []


@pytest.mark.parametrize(
    ("service_error", "expected_status"),
    [
        (ResumeAIConfigurationError("Resume AI is not configured."), 503),
        (ResumeAITimeoutError("Timed out calling Gemini."), 504),
        (ResumeAIResponseError("Invalid structured JSON."), 502),
        (ResumeAnalysisInputError("Target role must not be empty."), 422),
        (ResumeScoringDataError("Insufficient technical skill data."), 422),
        (ResumeAIServiceError("Upstream AI failure.", status_code=502), 502),
    ],
)
def test_resume_ai_service_errors_mapped_to_http_exception(
    ats_client_factory,
    service_error: ResumeAIServiceError,
    expected_status: int,
):
    fake_pipeline = _RecordingFakePipeline(error=service_error)
    test_client = ats_client_factory(fake_pipeline)

    res = test_client.post(
        ENDPOINT_URL,
        files={"file": ("resume.txt", b"Python FastAPI", "text/plain")},
        data={"target_role": "Backend Engineer"},
    )

    assert res.status_code == expected_status
    assert res.json()["detail"] == service_error.message


@pytest.mark.parametrize(
    ("status_code", "detail"),
    [
        (status.HTTP_415_UNSUPPORTED_MEDIA_TYPE, "Unsupported file type."),
        (status.HTTP_413_CONTENT_TOO_LARGE, "Resume exceeds size limit."),
        (status.HTTP_422_UNPROCESSABLE_CONTENT, "Scanned PDFs are not supported."),
    ],
)
def test_parser_http_exception_propagates(ats_client_factory, status_code: int, detail: str):
    fake_pipeline = _RecordingFakePipeline(
        error=HTTPException(status_code=status_code, detail=detail)
    )
    test_client = ats_client_factory(fake_pipeline)

    res = test_client.post(
        ENDPOINT_URL,
        files={"file": ("resume.exe", b"MZ...", "application/octet-stream")},
        data={"target_role": "Backend Engineer"},
    )

    assert res.status_code == status_code
    assert res.json()["detail"] == detail


def test_stateless_route_has_no_db_or_persistence_dependency():
    # Verify route definition itself carries neither get_db nor require_authenticated_persistence
    matching_routes = [
        route for route in interview_router.routes if getattr(route, "path", None) == ENDPOINT_URL
    ]
    assert len(matching_routes) == 1
    route = matching_routes[0]
    dep_calls = [dep.call for dep in route.dependant.dependencies]
    assert get_db not in dep_calls
    from app.dependencies import require_authenticated_persistence

    assert require_authenticated_persistence not in dep_calls

    # Execute request with zero DB dependency overrides and zero persistence mocks,
    # only mocking ResumePipelineService.analyze_upload via dependency override.
    canonical = _build_canonical_response(with_jd=False)
    mock_pipeline = AsyncMock()
    mock_pipeline.analyze_upload = AsyncMock(return_value=canonical)
    app.dependency_overrides[get_resume_pipeline_service] = lambda: mock_pipeline
    try:
        with TestClient(app) as raw_client:
            res = raw_client.post(
                ENDPOINT_URL,
                files={"file": ("resume.txt", b"Python FastAPI", "text/plain")},
                data={"target_role": "Backend Engineer"},
            )
        assert res.status_code == 200
        mock_pipeline.analyze_upload.assert_awaited_once()
    finally:
        app.dependency_overrides.clear()
