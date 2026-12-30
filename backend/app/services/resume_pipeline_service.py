from datetime import datetime, timezone
from typing import Optional
import uuid
from fastapi import UploadFile

from app.schemas.resume import ResumeAnalysisResponse
from app.services.resume_analysis_service import (
    ResumeAnalysisService,
    sanitize_text_for_ai,
)
from app.services.resume_recommendation_service import ResumeRecommendationService
from app.services.resume_scoring_service import (
    ResumeScoringService,
    reconcile_candidate_profile_project_evidence,
)
from app.utils.resume_parser import parse_resume_upload


class ResumePipelineService:
    """Stateless orchestrator for the end-to-end Resume ATS analysis pipeline."""

    def __init__(
        self,
        analysis_service: Optional[ResumeAnalysisService] = None,
        scoring_service: Optional[ResumeScoringService] = None,
        recommendation_service: Optional[ResumeRecommendationService] = None,
    ) -> None:
        self._analysis_service = (
            analysis_service if analysis_service is not None else ResumeAnalysisService()
        )
        self._scoring_service = (
            scoring_service if scoring_service is not None else ResumeScoringService()
        )
        self._recommendation_service = (
            recommendation_service
            if recommendation_service is not None
            else ResumeRecommendationService()
        )

    async def analyze_upload(
        self,
        upload_file: UploadFile,
        target_role: str,
        job_description: Optional[str] = None,
    ) -> ResumeAnalysisResponse:
        """Execute upload parsing, AI analysis, verification, scoring, and guidance assembly."""
        parsed_document = await parse_resume_upload(upload_file)

        analysis_result = await self._analysis_service.analyze_parsed_resume(
            parsed_document=parsed_document,
            target_role=target_role,
            job_description=job_description,
        )

        # Reuse the exact same deterministic sanitization rules used by AI & evidence verification.
        sanitized_resume = sanitize_text_for_ai(
            parsed_document.extracted_text.strip(),
            is_resume=True,
        )
        sanitized_role = sanitize_text_for_ai(
            target_role.strip(),
            is_resume=False,
        )
        job_description_provided = bool(
            isinstance(job_description, str) and job_description.strip()
        )

        role_assessment = self._scoring_service.score(
            draft=analysis_result.draft,
            document_info=analysis_result.document,
            extracted_text=sanitized_resume,
            target_role=sanitized_role,
            job_description_provided=job_description_provided,
        )

        guidance = self._recommendation_service.generate_guidance(
            draft=analysis_result.draft,
            assessment=role_assessment,
            extracted_text=sanitized_resume,
        )

        attributed_profile = reconcile_candidate_profile_project_evidence(
            analysis_result.draft.candidate_profile,
            sanitized_resume,
        )

        return ResumeAnalysisResponse(
            analysis_id=str(uuid.uuid4()),
            generated_at=datetime.now(timezone.utc),
            document=analysis_result.document,
            candidate_profile=attributed_profile,
            role_assessment=role_assessment,
            strengths=guidance.strengths,
            improvement_areas=guidance.improvement_areas,
            recommendations=guidance.recommendations,
            learning_roadmap=guidance.learning_roadmap,
            interview_questions=guidance.interview_questions,
            final_conclusion=guidance.final_conclusion,
        )
