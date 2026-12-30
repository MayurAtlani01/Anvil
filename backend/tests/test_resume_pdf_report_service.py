from datetime import datetime, timezone
import io
import re
import unicodedata
from unittest.mock import patch

from pypdf import PdfReader
import pytest
from reportlab.pdfbase import ttfonts as rl_ttfonts

import app.services.resume_pdf_report_service as pdf_report_mod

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
    RequirementMatchSummary,
    ResumeAnalysisResponse,
    ResumeConclusion,
    ResumeDocumentInfo,
    ResumeEvidence,
    ResumeObservation,
    RoleAssessment,
    ScoreDimension,
)
from app.schemas.resume_ai import ResumeAIAnalysisDraft
from app.services.resume_evidence_service import verify_analysis_draft
from app.services.resume_pdf_report_service import (
    ResumePDFReportError,
    ResumePDFReportService,
    generate_report,
)
from app.services.resume_recommendation_service import ResumeRecommendationService
from app.services.resume_scoring_service import ResumeScoringService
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
    "Experience\n"
    "Backend Intern at Acme Corp (May 2025 - Aug 2025): Built internal REST endpoints.\n\n"
    "Education\n"
    "B.Tech Computer Science, State University (2026)"
)


def _build_canonical_analysis(
    *,
    with_jd: bool = True,
    with_unverified_quote: bool = True,
    warnings: list[str] | None = None,
) -> ResumeAnalysisResponse:
    raw = _sample_draft_dict(with_jd=with_jd)
    raw["candidateProfile"]["experience"] = [
        {
            "roleTitle": "Backend Intern",
            "organization": "Acme Corp",
            "duration": "May 2025 - Aug 2025",
            "responsibilities": ["Built internal REST endpoints."],
            "achievements": [],
            "evidence": [
                {
                    "quote": "Backend Intern at Acme Corp (May 2025 - Aug 2025): Built internal REST endpoints.",
                    "sourceSection": "Experience",
                }
            ],
        }
    ]
    if with_unverified_quote:
        raw["improvementAreas"] = [
            {
                "title": "Containerization Evidence Missing",
                "description": "Docker is listed without concrete deployment proof.",
                "supportingEvidence": [
                    {"quote": "Fabricated Docker swarm deployment quote.", "sourceSection": "Skills"}
                ],
                "sourceSection": "Skills",
            }
        ]

    draft = ResumeAIAnalysisDraft.model_validate(raw)
    verified_draft, _ = verify_analysis_draft(draft, SAMPLE_RESUME_TEXT)
    doc_info = ResumeDocumentInfo(
        file_name="candidate_resume.pdf",
        file_type="PDF",
        page_count=1,
        extracted_characters=len(SAMPLE_RESUME_TEXT),
        extraction_status="partial" if warnings else "success",
        warnings=warnings or [],
    )
    assessment = ResumeScoringService().score(
        draft=verified_draft,
        document_info=doc_info,
        extracted_text=SAMPLE_RESUME_TEXT,
        target_role="Backend Engineer",
        job_description_provided=with_jd,
    )
    guidance = ResumeRecommendationService().generate_guidance(
        draft=verified_draft,
        assessment=assessment,
    )
    return ResumeAnalysisResponse(
        analysis_id="aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
        generated_at=datetime(2026, 12, 12, 14, 30, 0, tzinfo=timezone.utc),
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


def _extract_pdf_text(pdf_bytes: bytes) -> tuple[int, str]:
    reader = PdfReader(io.BytesIO(pdf_bytes))
    full_text = "\n".join(page.extract_text() or "" for page in reader.pages)
    # Normalize PDF line-wrapping breaks and HarfBuzz fi/fl typographic ligatures (e.g., U+FB01 -> fi).
    normalized = unicodedata.normalize("NFKC", " ".join(full_text.split()))
    return len(reader.pages), normalized


def test_generates_valid_deterministic_pdf_in_memory():
    analysis = _build_canonical_analysis(with_jd=True)
    pdf_a = generate_report(analysis)
    pdf_b = generate_report(analysis)

    assert isinstance(pdf_a, bytes)
    assert len(pdf_a) > 1000
    assert pdf_a.startswith(b"%PDF-")
    assert pdf_a == pdf_b

    page_count, text = _extract_pdf_text(pdf_a)
    assert page_count >= 1
    assert f"Page 1 of {page_count}" in text


def test_all_major_sections_dimensions_and_evidence_rendered():
    analysis = _build_canonical_analysis(
        with_jd=True,
        warnings=["Page 2 contained minimal selectable text."],
    )
    pdf_bytes = generate_report(analysis)
    _, text = _extract_pdf_text(pdf_bytes)

    for expected_section in (
        "ANVIL RESUME ATS",
        "Resume ATS Assessment Report",
        "1. Overall Score Breakdown",
        "2. Candidate Profile",
        "3. Job Description Matching",
        "4. Key Strengths",
        "5. Improvement Areas",
        "6. Actionable Recommendations",
        "7. Personalized Learning Roadmap",
        "8. Interview Preparation Questions",
        "9. Final Conclusion",
        "10. Document Metadata & Disclaimers",
    ):
        assert expected_section in text

    # Header & five dimensions with weights
    assert "candidate_resume.pdf" in text
    assert "Backend Engineer" in text
    assert "Job Match" in text
    assert f"{analysis.role_assessment.overall_score} / 100" in text

    for dim in analysis.role_assessment.dimensions:
        assert dim.label in text
        assert f"{dim.weight}%" in text
        assert f"{dim.score} / 100" in text

    # Job Match groups, evidence verification badges, recommendations, roadmap, and warnings
    assert "Matched Requirements" in text
    assert "Partially Matched Requirements" in text
    assert "Not Detected Requirements" in text
    assert "[Verified]" in text
    assert "Built REST APIs using FastAPI and Python." in text
    assert analysis.learning_roadmap.summary in text
    assert analysis.learning_roadmap.items[0].topic in text
    assert analysis.recommendations[0].identified_issue in text
    assert analysis.recommendations[0].recommended_action in text
    assert analysis.interview_questions[0].question in text
    assert analysis.final_conclusion.final_recommendation in text
    assert "Page 2 contained minimal selectable text." in text
    assert "not guarantee" in text.lower()


def test_job_match_and_unverified_evidence_status_preserved():
    analysis = _build_canonical_analysis(with_jd=True)
    # Attach one explicit unverified quote on a dimension to ensure [Unverified] renders distinctly
    dims = list(analysis.role_assessment.dimensions)
    dims[0] = dims[0].model_copy(
        update={
            "evidence": [
                ResumeEvidence(
                    quote="Built REST APIs using FastAPI and Python.",
                    source_section="Projects",
                    is_verified=True,
                ),
                ResumeEvidence(
                    quote="Claimed unverified Kubernetes production rollout.",
                    source_section="Experience",
                    is_verified=False,
                ),
            ]
        }
    )
    analysis = analysis.model_copy(
        update={
            "role_assessment": analysis.role_assessment.model_copy(update={"dimensions": dims}),
        }
    )

    _, text = _extract_pdf_text(generate_report(analysis))
    assert "[Verified]" in text
    assert "[Unverified]" in text
    assert "Claimed unverified Kubernetes production rollout." in text


def test_role_readiness_mode_does_not_fabricate_jd_matches():
    analysis = _build_canonical_analysis(with_jd=False)
    _, text = _extract_pdf_text(generate_report(analysis))

    assert "Role Readiness" in text
    assert "No job description was supplied for this analysis" in text
    assert "Matched Requirements" not in text
    assert "Partially Matched Requirements" not in text
    assert "Not Detected Requirements" not in text


def test_long_content_splits_cleanly_across_multiple_pages():
    base = _build_canonical_analysis(with_jd=True)
    long_projects = [
        CandidateProject(
            name=f"Distributed Platform Module {idx}",
            description_summary=(
                "Designed and implemented a resilient backend service handling high-throughput "
                "event ingestion, schema validation, and idempotent database persistence. " * 3
            ),
            technologies_used=["Python", "FastAPI", "PostgreSQL", "Docker", "Redis"],
            contributions=[
                f"Implemented worker pipeline stage {idx} with deterministic retry semantics."
                for _ in range(3)
            ],
            outcomes=[f"Processed batch workload {idx} with structured audit logging."],
            supporting_evidence=[
                ResumeEvidence(
                    quote="Built REST APIs using FastAPI and Python.",
                    source_section="Projects",
                    is_verified=True,
                )
            ],
            improvement_observations=["Document latency benchmarks where verified."],
        )
        for idx in range(1, 7)
    ]
    long_recs = [
        ImprovementRecommendation(
            priority="high" if i % 2 == 0 else "medium",
            category="project_improvement",
            identified_issue=f"Long gap analysis item {i}: " + ("missing concrete operational detail " * 5),
            recommended_action=f"Actionable step {i}: " + ("document verified implementation choices " * 5),
            why_it_matters="Helps interviewers evaluate engineering rigor across services.",
            suggested_concepts=["Idempotency", "Indexing", "Observability"],
        )
        for i in range(1, 9)
    ]

    heavy = base.model_copy(
        update={
            "candidate_profile": base.candidate_profile.model_copy(update={"projects": long_projects}),
            "recommendations": long_recs,
        }
    )

    pdf_bytes = generate_report(heavy)
    page_count, text = _extract_pdf_text(pdf_bytes)
    assert page_count >= 3
    assert f"Page 1 of {page_count}" in text
    assert f"Page {page_count} of {page_count}" in text
    assert "Distributed Platform Module 6" in text
    assert "Actionable step 8" in text


def test_html_xml_markup_and_special_chars_safely_escaped_as_literal_text():
    analysis = _build_canonical_analysis(with_jd=True)
    xss_role = 'Backend <script>alert("xss")</script> & <b>Bold</b> Engineer'
    xml_quote = 'Developed C++ & FastAPI services <tag attr="1"> with \'single\' quotes'

    dims = list(analysis.role_assessment.dimensions)
    dims[0] = dims[0].model_copy(
        update={
            "rationale": f"Verified {xml_quote}",
            "evidence": [
                ResumeEvidence(
                    quote=xml_quote,
                    source_section="Projects & <Core>",
                    is_verified=True,
                )
            ],
        }
    )
    analysis = analysis.model_copy(
        update={
            "role_assessment": analysis.role_assessment.model_copy(
                update={"target_role": xss_role, "dimensions": dims}
            )
        }
    )

    pdf_bytes = generate_report(analysis)
    assert pdf_bytes.startswith(b"%PDF-")
    _, text = _extract_pdf_text(pdf_bytes)
    assert '<script>alert("xss")</script>' in text
    assert "<b>Bold</b>" in text
    assert "C++ & FastAPI" in text


def test_empty_optional_collections_generate_cleanly():
    dims = [
        ScoreDimension(
            key=key,
            label=key.replace("_", " ").title(),
            score=50,
            weight=weight,
            rationale="Minimal resume content available for evaluation.",
            evidence=[],
            improvements=[],
        )
        for key, weight in SCORE_DIMENSION_WEIGHTS.items()
    ]
    minimal = ResumeAnalysisResponse(
        analysis_id="minimal-id-1",
        generated_at=datetime(2026, 12, 12, 0, 0, tzinfo=timezone.utc),
        document=ResumeDocumentInfo(
            file_name="empty_optional.txt",
            file_type="TXT",
            page_count=None,
            extracted_characters=42,
            extraction_status="success",
            warnings=[],
        ),
        candidate_profile=CandidateProfile(
            skills=[
                CandidateSkill(
                    name="Python",
                    category="programming_language",
                    evidence_level="mentioned",
                    supporting_evidence=[],
                )
            ],
            projects=[],
            experience=[
                CandidateExperience(
                    role_title="Junior Developer",
                    organization=None,
                    duration=None,
                    responsibilities=[],
                    achievements=[],
                    evidence=[],
                )
            ],
            education=[
                CandidateEducation(
                    qualification="B.Sc.",
                    institution="City College",
                    field_of_study=None,
                    graduation_year=None,
                    supporting_evidence=[],
                )
            ],
        ),
        role_assessment=RoleAssessment(
            target_role="Software Engineer",
            assessment_type="role_readiness",
            overall_score=50,
            score_label="Developing Readiness",
            job_description_provided=False,
            dimensions=dims,
            requirement_matches=RequirementMatchSummary(
                matched=[],
                partial=[],
                not_detected=[],
            ),
        ),
        strengths=[],
        improvement_areas=[],
        recommendations=[],
        learning_roadmap=LearningRoadmap(
            summary="Build foundational project evidence.",
            items=[
                LearningRoadmapItem(
                    topic="API Design",
                    priority="high",
                    reason="No project evidence found.",
                    expected_outcome="Demonstrate practical REST API implementation.",
                    practice_activity="Build a small CRUD service with tests.",
                )
            ],
        ),
        interview_questions=[
            InterviewQuestionRecommendation(
                question="What core Python data structures do you use for fast lookups?",
                category="Fundamentals",
                difficulty="easy",
                supporting_evidence=[
                    ResumeEvidence(
                        quote="Python",
                        source_section="Skills",
                        is_verified=True,
                    )
                ],
                rationale="Grounded in listed Python skill.",
            )
        ],
        final_conclusion=ResumeConclusion(
            overall_summary="Early-stage profile with limited project detail.",
            highest_priority_improvements=[],
            skills_to_learn=[],
            interview_prep_focus=[],
            final_recommendation="Document implemented projects with concrete details.",
        ),
    )

    pdf_bytes = generate_report(minimal)
    assert pdf_bytes.startswith(b"%PDF-")
    _, text = _extract_pdf_text(pdf_bytes)
    assert "empty_optional.txt" in text
    assert "Junior Developer" in text
    assert "City College" in text
    assert "No project entries were extracted from the resume." in text


def test_controlled_pdf_report_errors():
    service = ResumePDFReportService()
    with pytest.raises(ResumePDFReportError):
        service.generate_report("not-an-analysis")  # type: ignore[arg-type]

    valid = _build_canonical_analysis(with_jd=False)
    with patch(
        "app.services.resume_pdf_report_service.SimpleDocTemplate.build",
        side_effect=RuntimeError("Internal canvas detail with /secret/path"),
    ):
        with pytest.raises(ResumePDFReportError) as exc_info:
            service.generate_report(valid)
        assert "/secret/path" not in exc_info.value.message
        assert "Failed to generate the Resume ATS PDF report." == exc_info.value.message


def _embedded_font_names(pdf_bytes: bytes) -> set[str]:
    reader = PdfReader(io.BytesIO(pdf_bytes))
    names: set[str] = set()
    for page in reader.pages:
        resources = page.get("/Resources") or {}
        fonts = resources.get("/Font") or {}
        for font_ref in fonts.values():
            font_obj = font_ref.get_object()
            base_font = str(font_obj.get("/BaseFont", ""))
            if base_font:
                names.add(base_font)
    return names


def test_unicode_devanagari_rupee_and_latin_extended_rendering():
    assert rl_ttfonts.uharfbuzz is not None, "ReportLab shaping extra (uharfbuzz) must be active."

    base = _build_canonical_analysis(with_jd=True)
    mixed_summary = (
        "Candidate José Álvarez — Développeur built Hindi (हिंदी) and Marathi (मराठी) "
        "payroll tools saving ₹12,500 monthly; verified क्षत्रिय नियुक्ति प्राधिकारी workflow."
    )
    mixed_project = CandidateProject(
        name="मराठी Payroll & Analytics — José Álvarez",
        description_summary=(
            "Built mixed English and Devanagari reporting: क्षत्रिय नियुक्ति प्राधिकारी, "
            "हिंदी व मराठी NLP pipeline saving ₹12,500 per cycle."
        ),
        technologies_used=["Python", "FastAPI", "PostgreSQL"],
        contributions=[
            "Implemented bilingual हिंदी and मराठी templates for ₹12,500 invoice batches."
        ],
        outcomes=["Reduced monthly processing cost by ₹12,500."],
        supporting_evidence=[
            ResumeEvidence(
                quote="मराठी & हिंदी billing module — ₹12,500 verified output for José Álvarez",
                source_section="Projects",
                is_verified=True,
            )
        ],
        improvement_observations=[],
    )
    hindi_skill = CandidateSkill(
        name="हिंदी / मराठी NLP",
        category="concept",
        evidence_level="demonstrated",
        supporting_evidence=[
            ResumeEvidence(
                quote="Built क्षत्रिय नियुक्ति प्राधिकारी parser in हिंदी",
                source_section="Projects",
                is_verified=True,
            )
        ],
    )

    dims = list(base.role_assessment.dimensions)
    dims[0] = dims[0].model_copy(
        update={
            "rationale": "Evaluated mixed script: José Álvarez — Développeur | ₹12,500 | क्षत्रिय नियुक्ति प्राधिकारी हिंदी मराठी",
        }
    )

    unicode_analysis = base.model_copy(
        update={
            "candidate_profile": base.candidate_profile.model_copy(
                update={
                    "skills": [hindi_skill, *base.candidate_profile.skills],
                    "projects": [mixed_project, *base.candidate_profile.projects],
                }
            ),
            "role_assessment": base.role_assessment.model_copy(
                update={
                    "target_role": "Développeur / क्षत्रिय नियुक्ति प्राधिकारी — Backend",
                    "dimensions": dims,
                }
            ),
            "final_conclusion": base.final_conclusion.model_copy(
                update={"overall_summary": mixed_summary}
            ),
        }
    )

    # Generate twice in the same process to verify idempotent registration and determinism
    pdf_first = generate_report(unicode_analysis)
    pdf_second = generate_report(unicode_analysis)
    assert pdf_first.startswith(b"%PDF-")
    assert pdf_first == pdf_second

    # Verify embedded Unicode TrueType fonts are used and no text is drawn with Helvetica
    embedded_fonts = _embedded_font_names(pdf_first)
    assert any("NotoSans" in name and "Devanagari" not in name for name in embedded_fonts)
    assert any("NotoSansDevanagari" in name for name in embedded_fonts)
    reader = PdfReader(io.BytesIO(pdf_first))
    for page in reader.pages:
        page_fonts = (page.get("/Resources") or {}).get("/Font") or {}
        helvetica_keys = [
            key
            for key, ref in page_fonts.items()
            if "Helvetica" in str(ref.get_object().get("/BaseFont", ""))
        ]
        stream_data = (page.get_contents().get_data() if page.get_contents() else b"").decode(
            "latin-1", errors="ignore"
        )
        for h_key in helvetica_keys:
            # Ensure no BT...ET block draws text (Tj/TJ) while a Helvetica font key is selected
            for block in re.findall(r"BT(.*?)ET", stream_data, flags=re.S):
                if f"{h_key} " in block:
                    assert "Tj" not in block and "TJ" not in block

    # Verify Latin extended & Rupee symbols extract verbatim
    _, text = _extract_pdf_text(pdf_first)
    assert "José Álvarez" in text
    assert "Développeur" in text
    assert "₹12,500" in text

    # Verify Devanagari tokens (including adjacent punctuation) are wrapped with NotoSansDevanagari
    tagged = pdf_report_mod._escape_markup(
        "English (हिंदी) क्षत्रिय नियुक्ति प्राधिकारी, ₹12,500 मराठी & <tag>"
    )
    assert '<font name="NotoSansDevanagari">(हिंदी)</font>' in tagged
    assert '<font name="NotoSansDevanagari">प्राधिकारी,</font>' in tagged
    assert '<font name="NotoSansDevanagari">मराठी</font>' in tagged
    assert "&lt;tag&gt;" in tagged


def test_missing_font_assets_raise_controlled_error_without_helvetica_fallback(tmp_path):
    missing_dir = tmp_path / "missing_fonts_secret"
    service = ResumePDFReportService()
    analysis = _build_canonical_analysis(with_jd=False)

    with patch.object(pdf_report_mod, "_FONTS_DIR", missing_dir):
        with pytest.raises(ResumePDFReportError) as exc_info:
            service.generate_report(analysis)

    assert "missing_fonts_secret" not in exc_info.value.message
    assert exc_info.value.message == "Required PDF font assets could not be loaded."


def test_mixed_script_tokens_shape_without_splitting_or_missing_glyphs():
    pdf_report_mod._ensure_unicode_fonts_registered()
    styles = pdf_report_mod._build_styles()
    body_style = styles["AnvilBody"]

    # 1. Token supported entirely by NotoSansDevanagari cmap wraps as a single font span
    assert (
        pdf_report_mod._escape_markup("(हिंदी) प्राधिकारी, ₹12,500-मराठी")
        == '<font name="NotoSansDevanagari">(हिंदी)</font> '
        '<font name="NotoSansDevanagari">प्राधिकारी,</font> '
        '<font name="NotoSansDevanagari">₹12,500-मराठी</font>'
    )

    # 2. Latin-first, Devanagari-first, punctuation/symbol mixed tokens, and XML injection:
    #    Devanagari clusters stay contiguous (never split char-by-char), no spaces inserted,
    #    and XML tags are escaped.
    latin_first = pdf_report_mod._escape_markup("English-हिंदी Pythonनियुक्तिAPI")
    assert latin_first == (
        'English-<font name="NotoSansDevanagari">हिंदी</font> '
        'Python<font name="NotoSansDevanagari">नियुक्ति</font>API'
    )

    deva_first = pdf_report_mod._escape_markup("हिंदी-English क्षत्रिय/Backend")
    assert deva_first == (
        '<font name="NotoSansDevanagari">हिंदी</font>-English '
        '<font name="NotoSansDevanagari">क्षत्रिय</font>/Backend'
    )

    punct_and_xss = pdf_report_mod._escape_markup("C++/मराठी मराठी&हिंदी <script>हिंदी</script>")
    assert punct_and_xss == (
        'C++/<font name="NotoSansDevanagari">मराठी</font> '
        '<font name="NotoSansDevanagari">मराठी</font>&amp;<font name="NotoSansDevanagari">हिंदी</font> '
        '&lt;script&gt;<font name="NotoSansDevanagari">हिंदी</font>&lt;/script&gt;'
    )

    # 3. Verify Paragraph.breakLines shapes each mixed-script FragWord per font run with zero .notdef (\uffff)
    mixed_text = (
        "English-हिंदी | हिंदी-English | C++/मराठी | "
        "Pythonनियुक्तिAPI | मराठी&हिंदी | Separate: English (हिंदी) मराठी | <script>हिंदी</script>"
    )
    para = pdf_report_mod.Paragraph(pdf_report_mod._escape_markup(mixed_text), body_style)
    bl = para.breakLines(450)
    assert bl.lines
    for line in bl.lines:
        for frag in line.words:
            assert "\uffff" not in frag.text, f"Missing glyph (.notdef) in shaped frag {(frag.fontName, frag.text)!r}"

    # 4. Generate a full PDF report containing mixed tokens and confirm valid PDF output & extracted Latin/symbols
    base = _build_canonical_analysis(with_jd=True)
    mixed_analysis = base.model_copy(
        update={
            "role_assessment": base.role_assessment.model_copy(
                update={"target_role": "English-हिंदी / हिंदी-English / C++/मराठी"}
            ),
            "final_conclusion": base.final_conclusion.model_copy(
                update={
                    "overall_summary": (
                        "Evaluated English-हिंदी, हिंदी-English, C++/मराठी, "
                        "Pythonनियुक्तिAPI, and separate English (हिंदी) मराठी."
                    )
                }
            ),
        }
    )
    pdf_bytes = generate_report(mixed_analysis)
    assert pdf_bytes.startswith(b"%PDF-")
    _, extracted = _extract_pdf_text(pdf_bytes)
    assert "English-" in extracted
    assert "-English" in extracted
    assert "C++/" in extracted
