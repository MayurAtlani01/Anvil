from datetime import datetime
from typing import Dict, List, Literal, Optional
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from pydantic.alias_generators import to_camel


# ---------------------------------------------------------------------------
# Constants & Shared Types
# ---------------------------------------------------------------------------

SCORE_DIMENSION_WEIGHTS: Dict[str, int] = {
    "required_skill_coverage": 35,
    "technical_evidence": 25,
    "project_relevance": 20,
    "education_experience_relevance": 10,
    "resume_readability": 10,
}

ScoreDimensionKey = Literal[
    "required_skill_coverage",
    "technical_evidence",
    "project_relevance",
    "education_experience_relevance",
    "resume_readability",
]

ResumeFileType = Literal["PDF", "DOCX", "TXT"]
ExtractionStatus = Literal["success", "partial"]
SkillCategory = Literal[
    "programming_language",
    "framework",
    "database",
    "tool",
    "cloud",
    "concept",
    "other",
]
SkillEvidenceLevel = Literal["demonstrated", "mentioned", "partial"]
RequirementMatchStatus = Literal["matched", "partial", "not_detected"]
AssessmentType = Literal["job_match", "role_readiness"]
RecommendationPriority = Literal["high", "medium", "low"]
RecommendationCategory = Literal[
    "resume_presentation",
    "skill_development",
    "project_improvement",
    "interview_preparation",
    "project_depth",
    "experience_framing",
    "other",
]
QuestionDifficulty = Literal["easy", "medium", "hard"]


def _strip_required(value: str, field_name: str) -> str:
    cleaned = value.strip()
    if not cleaned:
        raise ValueError(f"{field_name} must not be blank.")
    return cleaned


class ResumeBaseModel(BaseModel):
    """Base contract with camelCase JSON aliases, snake_case attributes, and strict fields."""

    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
        extra="forbid",
        str_strip_whitespace=True,
    )


# ---------------------------------------------------------------------------
# Request Contracts
# ---------------------------------------------------------------------------

class ResumeAnalyzeOptions(ResumeBaseModel):
    """Multipart form options accompanying a resume upload."""

    target_role: str = Field(..., min_length=1, max_length=200)
    job_description: Optional[str] = Field(None, max_length=10000)

    @field_validator("target_role")
    @classmethod
    def validate_target_role(cls, v: str) -> str:
        return _strip_required(v, "target_role")

    @field_validator("job_description", mode="before")
    @classmethod
    def normalize_job_description(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        if not isinstance(v, str):
            raise ValueError("job_description must be a string.")
        cleaned = v.strip()
        return cleaned or None


# ---------------------------------------------------------------------------
# Evidence & Document Metadata
# ---------------------------------------------------------------------------

class ResumeEvidence(ResumeBaseModel):
    """Exact excerpt from extracted resume text paired with its source section."""

    quote: str = Field(..., min_length=1, max_length=1000)
    source_section: str = Field(..., min_length=1, max_length=100)
    is_verified: bool = Field(default=False)

    @field_validator("quote")
    @classmethod
    def validate_quote(cls, v: str) -> str:
        return _strip_required(v, "quote")

    @field_validator("source_section")
    @classmethod
    def validate_source_section(cls, v: str) -> str:
        return _strip_required(v, "source_section")


class ResumeDocumentInfo(ResumeBaseModel):
    """Public metadata about the processed resume file (no local filesystem paths)."""

    file_name: str = Field(..., min_length=1, max_length=255)
    file_type: ResumeFileType
    page_count: Optional[int] = Field(None, ge=1, le=500)
    extracted_characters: int = Field(..., ge=0)
    extraction_status: ExtractionStatus
    warnings: List[str] = Field(default_factory=list)

    @field_validator("file_name")
    @classmethod
    def validate_file_name(cls, v: str) -> str:
        cleaned = _strip_required(v, "file_name")
        if "/" in cleaned or "\\" in cleaned:
            raise ValueError("file_name must be a file name without directory paths.")
        return cleaned

    @field_validator("file_type", mode="before")
    @classmethod
    def normalize_file_type(cls, v: str) -> str:
        if isinstance(v, str):
            return v.strip().upper()
        return v


# ---------------------------------------------------------------------------
# Candidate Profile
# ---------------------------------------------------------------------------

class CandidateSkill(ResumeBaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    category: SkillCategory
    evidence_level: SkillEvidenceLevel
    supporting_evidence: List[ResumeEvidence] = Field(default_factory=list)

    @field_validator("category", mode="before")
    @classmethod
    def normalize_category(cls, v: str) -> str:
        if isinstance(v, str) and v.strip().lower() == "programming language":
            return "programming_language"
        return v


class CandidateProject(ResumeBaseModel):
    name: str = Field(..., min_length=1, max_length=200)
    description_summary: str = Field(..., min_length=1)
    technologies_used: List[str] = Field(default_factory=list)
    contributions: List[str] = Field(default_factory=list)
    outcomes: List[str] = Field(default_factory=list)
    supporting_evidence: List[ResumeEvidence] = Field(default_factory=list)
    improvement_observations: List[str] = Field(default_factory=list)


class CandidateExperience(ResumeBaseModel):
    role_title: str = Field(..., min_length=1, max_length=200)
    organization: Optional[str] = Field(None, max_length=200)
    duration: Optional[str] = Field(None, max_length=120)
    responsibilities: List[str] = Field(default_factory=list)
    achievements: List[str] = Field(default_factory=list)
    evidence: List[ResumeEvidence] = Field(default_factory=list)

    @field_validator("organization", "duration", mode="before")
    @classmethod
    def normalize_optional_str(cls, v: Optional[object]) -> Optional[str]:
        if v is None:
            return None
        cleaned = str(v).strip()
        return cleaned or None


class CandidateEducation(ResumeBaseModel):
    qualification: str = Field(..., min_length=1, max_length=200)
    institution: str = Field(..., min_length=1, max_length=200)
    field_of_study: Optional[str] = Field(None, max_length=200)
    graduation_year: Optional[str] = Field(None, max_length=32)
    supporting_evidence: List[ResumeEvidence] = Field(default_factory=list)

    @field_validator("field_of_study", "graduation_year", mode="before")
    @classmethod
    def coerce_optional_education_str(cls, v: Optional[object]) -> Optional[str]:
        if v is None:
            return None
        cleaned = str(v).strip()
        return cleaned or None


class CandidateProfile(ResumeBaseModel):
    """Structured candidate profile extracted from resume content (excludes PII contact fields)."""

    skills: List[CandidateSkill] = Field(default_factory=list)
    projects: List[CandidateProject] = Field(default_factory=list)
    experience: List[CandidateExperience] = Field(default_factory=list)
    education: List[CandidateEducation] = Field(default_factory=list)


# ---------------------------------------------------------------------------
# Job Matching & Five-Dimensional Scoring
# ---------------------------------------------------------------------------

class RequirementMatch(ResumeBaseModel):
    requirement: str = Field(..., min_length=1, max_length=300)
    status: RequirementMatchStatus
    supporting_evidence: List[ResumeEvidence] = Field(default_factory=list)
    explanation: str = Field(..., min_length=1)


class RequirementMatchSummary(ResumeBaseModel):
    matched: List[RequirementMatch] = Field(default_factory=list)
    partial: List[RequirementMatch] = Field(default_factory=list)
    not_detected: List[RequirementMatch] = Field(default_factory=list)

    @model_validator(mode="after")
    def validate_grouped_statuses(self) -> "RequirementMatchSummary":
        if any(item.status != "matched" for item in self.matched):
            raise ValueError("All items in 'matched' must have status 'matched'.")
        if any(item.status != "partial" for item in self.partial):
            raise ValueError("All items in 'partial' must have status 'partial'.")
        if any(item.status != "not_detected" for item in self.not_detected):
            raise ValueError("All items in 'not_detected' must have status 'not_detected'.")
        return self


class ScoreDimension(ResumeBaseModel):
    key: ScoreDimensionKey
    label: str = Field(..., min_length=1, max_length=120)
    score: int = Field(..., ge=0, le=100)
    weight: int = Field(..., ge=1, le=100)
    rationale: str = Field(..., min_length=1)
    evidence: List[ResumeEvidence] = Field(default_factory=list)
    improvements: List[str] = Field(default_factory=list)

    @model_validator(mode="after")
    def validate_dimension_weight(self) -> "ScoreDimension":
        expected = SCORE_DIMENSION_WEIGHTS[self.key]
        if self.weight != expected:
            raise ValueError(
                f"Dimension '{self.key}' must have weight {expected}, got {self.weight}."
            )
        return self


class RoleAssessment(ResumeBaseModel):
    target_role: str = Field(..., min_length=1, max_length=200)
    assessment_type: AssessmentType
    overall_score: int = Field(..., ge=0, le=100)
    score_label: str = Field(..., min_length=1, max_length=80)
    job_description_provided: bool
    dimensions: List[ScoreDimension]
    requirement_matches: RequirementMatchSummary

    @model_validator(mode="after")
    def validate_assessment_integrity(self) -> "RoleAssessment":
        if self.assessment_type == "job_match" and not self.job_description_provided:
            raise ValueError("assessment_type 'job_match' requires job_description_provided=True.")
        if self.assessment_type == "role_readiness" and self.job_description_provided:
            raise ValueError("assessment_type 'role_readiness' requires job_description_provided=False.")

        keys = [d.key for d in self.dimensions]
        if len(keys) != len(set(keys)):
            raise ValueError("Duplicate scoring dimension keys are not allowed.")

        expected_keys = set(SCORE_DIMENSION_WEIGHTS.keys())
        if set(keys) != expected_keys:
            missing = sorted(expected_keys - set(keys))
            raise ValueError(f"Missing required scoring dimensions: {missing}.")

        total_weight = sum(d.weight for d in self.dimensions)
        if total_weight != 100:
            raise ValueError(f"Total scoring dimension weights must equal 100, got {total_weight}.")

        return self


# ---------------------------------------------------------------------------
# Observations, Recommendations, Roadmap, Questions & Conclusion
# ---------------------------------------------------------------------------

class ResumeObservation(ResumeBaseModel):
    title: str = Field(..., min_length=1, max_length=200)
    description: str = Field(..., min_length=1)
    supporting_evidence: List[ResumeEvidence] = Field(default_factory=list)
    source_section: str = Field(..., min_length=1, max_length=100)


class ImprovementRecommendation(ResumeBaseModel):
    priority: RecommendationPriority
    category: RecommendationCategory
    identified_issue: str = Field(..., min_length=1)
    recommended_action: str = Field(..., min_length=1)
    why_it_matters: str = Field(..., min_length=1)
    suggested_concepts: List[str] = Field(default_factory=list)


class LearningRoadmapItem(ResumeBaseModel):
    topic: str = Field(..., min_length=1, max_length=200)
    priority: RecommendationPriority
    reason: str = Field(..., min_length=1)
    expected_outcome: str = Field(..., min_length=1)
    practice_activity: str = Field(..., min_length=1)


class LearningRoadmap(ResumeBaseModel):
    summary: str = Field(..., min_length=1)
    items: List[LearningRoadmapItem] = Field(default_factory=list)


class InterviewQuestionRecommendation(ResumeBaseModel):
    question: str = Field(..., min_length=1)
    category: str = Field(..., min_length=1, max_length=100)
    difficulty: QuestionDifficulty
    supporting_evidence: List[ResumeEvidence] = Field(..., min_length=1)
    rationale: str = Field(..., min_length=1)


class ResumeConclusion(ResumeBaseModel):
    overall_summary: str = Field(..., min_length=1)
    highest_priority_improvements: List[str] = Field(default_factory=list)
    skills_to_learn: List[str] = Field(default_factory=list)
    interview_prep_focus: List[str] = Field(default_factory=list)
    final_recommendation: str = Field(..., min_length=1)


# ---------------------------------------------------------------------------
# Canonical API Response & Report Request
# ---------------------------------------------------------------------------

class ResumeAnalysisResponse(ResumeBaseModel):
    """Canonical stateless Resume ATS analysis contract."""

    analysis_id: str = Field(..., min_length=1, max_length=128)
    generated_at: datetime
    document: ResumeDocumentInfo
    candidate_profile: CandidateProfile
    role_assessment: RoleAssessment
    strengths: List[ResumeObservation] = Field(default_factory=list)
    improvement_areas: List[ResumeObservation] = Field(default_factory=list)
    recommendations: List[ImprovementRecommendation] = Field(default_factory=list)
    learning_roadmap: LearningRoadmap
    interview_questions: List[InterviewQuestionRecommendation] = Field(default_factory=list)
    final_conclusion: ResumeConclusion


class ResumeReportRequest(ResumeBaseModel):
    """Stateless PDF report generation request using a validated analysis payload."""

    analysis: ResumeAnalysisResponse
