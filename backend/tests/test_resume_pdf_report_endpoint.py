from unittest.mock import MagicMock

from fastapi.testclient import TestClient
from pypdf import PdfReader
import io
import pytest

from app.db.database import get_db
from app.dependencies import require_authenticated_persistence
from app.main import app
from app.routers.interview import get_resume_pdf_report_service, router as interview_router
from app.services.resume_pdf_report_service import ResumePDFReportError, ResumePDFReportService
from tests.test_resume_pdf_report_service import _build_canonical_analysis

REPORT_ENDPOINT_URL = "/api/interview/resume/ats/report"


@pytest.fixture
def report_client_factory():
    def _create(pdf_service=None) -> TestClient:
        if pdf_service is not None:
            app.dependency_overrides[get_resume_pdf_report_service] = lambda: pdf_service

        def _forbid_get_db():
            raise AssertionError("Stateless PDF report endpoint must not request a DB session.")

        app.dependency_overrides[get_db] = _forbid_get_db
        return TestClient(app)

    yield _create
    app.dependency_overrides.clear()


def test_download_report_success_streams_valid_pdf_with_required_headers(report_client_factory):
    canonical = _build_canonical_analysis(with_jd=True)
    test_client = report_client_factory()

    res = test_client.post(
        REPORT_ENDPOINT_URL,
        json={"analysis": canonical.model_dump(mode="json", by_alias=True)},
    )

    assert res.status_code == 200
    assert res.headers["content-type"].startswith("application/pdf")
    assert (
        res.headers["content-disposition"]
        == 'attachment; filename="ANVIL_Resume_ATS_Report.pdf"'
    )
    assert res.headers["cache-control"] == "no-store"
    assert res.headers["x-content-type-options"] == "nosniff"
    assert res.content.startswith(b"%PDF-")

    reader = PdfReader(io.BytesIO(res.content))
    extracted = "\n".join(page.extract_text() or "" for page in reader.pages)
    assert "ANVIL RESUME ATS" in extracted
    assert "Backend Engineer" in extracted


def test_report_endpoint_dependency_override_works(report_client_factory):
    canonical = _build_canonical_analysis(with_jd=False)
    fake_service = MagicMock(spec=ResumePDFReportService)
    fake_service.generate_report.return_value = b"%PDF-1.4\n%fake-pdf\n%%EOF"
    test_client = report_client_factory(pdf_service=fake_service)

    res = test_client.post(
        REPORT_ENDPOINT_URL,
        json={"analysis": canonical.model_dump(mode="json", by_alias=True)},
    )

    assert res.status_code == 200
    assert res.content == b"%PDF-1.4\n%fake-pdf\n%%EOF"
    fake_service.generate_report.assert_called_once()


def test_report_endpoint_has_no_db_or_persistence_dependency():
    matching_routes = [
        route for route in interview_router.routes if getattr(route, "path", None) == REPORT_ENDPOINT_URL
    ]
    assert len(matching_routes) == 1
    route = matching_routes[0]
    dep_calls = [dep.call for dep in route.dependant.dependencies]
    assert get_db not in dep_calls
    assert require_authenticated_persistence not in dep_calls

    # Execute request with zero DB overrides
    canonical = _build_canonical_analysis(with_jd=False)
    with TestClient(app) as raw_client:
        res = raw_client.post(
            REPORT_ENDPOINT_URL,
            json={"analysis": canonical.model_dump(mode="json", by_alias=True)},
        )
    assert res.status_code == 200
    assert res.content.startswith(b"%PDF-")


def test_malformed_analysis_payload_returns_422(report_client_factory):
    fake_service = MagicMock(spec=ResumePDFReportService)
    test_client = report_client_factory(pdf_service=fake_service)

    res = test_client.post(
        REPORT_ENDPOINT_URL,
        json={"analysis": {"invalid": "payload"}},
    )

    assert res.status_code == 422
    fake_service.generate_report.assert_not_called()


def test_controlled_pdf_generation_error_returns_safe_500(report_client_factory):
    canonical = _build_canonical_analysis(with_jd=True)
    failing_service = MagicMock(spec=ResumePDFReportService)
    failing_service.generate_report.side_effect = ResumePDFReportError(
        "Failed to generate the Resume ATS PDF report."
    )
    test_client = report_client_factory(pdf_service=failing_service)

    res = test_client.post(
        REPORT_ENDPOINT_URL,
        json={"analysis": canonical.model_dump(mode="json", by_alias=True)},
    )

    assert res.status_code == 500
    assert res.json()["detail"] == "Failed to generate the Resume ATS PDF report."
