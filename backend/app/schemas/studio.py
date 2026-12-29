from datetime import datetime
from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, ConfigDict, Field


ResourceType = Literal["syllabus", "pyq", "question_bank", "notes", "study_material"]
ExamGenMode = Literal["university_pattern", "custom_practice"]
ExamDifficulty = Literal["easy", "medium", "hard", "mixed"]
ExamQuestionType = Literal[
    "short_answer",
    "long_answer",
    "definition",
    "explain",
    "compare",
    "descriptive",
    "numerical",
    "programming",
]


class StudioCapabilitiesResponse(BaseModel):
    backendStatus: str = "ok"
    databaseDialect: str
    storageBackend: str
    maxPdfMb: int
    aiConfigured: bool
    aiProvider: str
    aiModel: str
    multimodalHandwritingSupported: bool
    multimodalNote: str


class StudioSubjectCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(..., min_length=1, max_length=200)
    code: Optional[str] = Field(None, max_length=64)
    university: Optional[str] = Field(None, max_length=200)
    course: Optional[str] = Field(None, max_length=200)
    semester: Optional[str] = Field(None, max_length=64)
    description: Optional[str] = Field(None, max_length=2000)


class StudioSubjectResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True, populate_by_name=True)

    id: str
    name: str
    code: Optional[str] = None
    university: Optional[str] = None
    course: Optional[str] = None
    semester: Optional[str] = None
    description: Optional[str] = None
    createdAt: datetime = Field(validation_alias="created_at")
    updatedAt: datetime = Field(validation_alias="updated_at")


class StudioResourceMetadataUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    subjectId: Optional[str] = Field(None, max_length=64)
    resourceType: Optional[ResourceType] = None
    university: Optional[str] = Field(None, max_length=200)
    course: Optional[str] = Field(None, max_length=200)
    semester: Optional[str] = Field(None, max_length=64)
    examYear: Optional[int] = Field(None, ge=1950, le=2100)
    examType: Optional[str] = Field(None, max_length=64)
    paperCode: Optional[str] = Field(None, max_length=64)
    extractedChapters: Optional[List[str]] = Field(None, max_length=50)
    metadataConfirmed: Optional[bool] = None


class StudioResourceResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True, populate_by_name=True)

    id: str
    subjectId: Optional[str] = Field(None, validation_alias="subject_id")
    filename: str
    mimeType: str = Field("application/pdf", validation_alias="mime_type")
    fileSizeBytes: int = Field(0, validation_alias="file_size_bytes")
    uploadStatus: str = Field("uploaded", validation_alias="upload_status")
    scanStatus: str = Field("not_scanned", validation_alias="scan_status")
    resourceType: str = Field("study_material", validation_alias="resource_type")
    university: Optional[str] = None
    course: Optional[str] = None
    semester: Optional[str] = None
    examYear: Optional[int] = Field(None, validation_alias="exam_year")
    examType: Optional[str] = Field(None, validation_alias="exam_type")
    paperCode: Optional[str] = Field(None, validation_alias="paper_code")
    pageCount: int = Field(0, validation_alias="page_count")
    extractionStatus: str = Field("extracted", validation_alias="extraction_status")
    extractionWarnings: List[str] = Field(default_factory=list, validation_alias="extraction_warnings")
    extractedChapters: List[str] = Field(default_factory=list, validation_alias="extracted_chapters")
    extractedQuestions: List[Dict[str, Any]] = Field(default_factory=list, validation_alias="extracted_questions")
    extractedTextExcerpt: Optional[str] = Field(None, validation_alias="extracted_text_excerpt")
    metadataConfirmed: bool = Field(False, validation_alias="metadata_confirmed")
    createdAt: datetime = Field(validation_alias="created_at")
    updatedAt: datetime = Field(validation_alias="updated_at")


class SectionPatternSpec(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(..., min_length=1, max_length=120)
    questionCount: int = Field(..., ge=1, le=40)
    marksPerQuestion: int = Field(..., ge=1, le=50)
    questionType: ExamQuestionType = "short_answer"


class MockExamGenerateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: Optional[str] = Field(None, max_length=255)
    subjectId: Optional[str] = Field(None, max_length=64)
    subjectName: Optional[str] = Field(None, max_length=200)
    resourceIds: List[str] = Field(default_factory=list, max_length=20)
    mode: ExamGenMode = "custom_practice"
    totalMarks: int = Field(50, ge=5, le=300)
    durationMinutes: int = Field(90, ge=5, le=360)
    difficulty: ExamDifficulty = "mixed"
    questionCount: int = Field(10, ge=1, le=50)
    questionTypes: List[ExamQuestionType] = Field(
        default_factory=lambda: ["short_answer", "long_answer", "explain", "compare"],
        max_length=8,
    )
    focusTopics: List[str] = Field(default_factory=list, max_length=30)
    includePyqInspired: bool = True
    confirmCustomScheme: bool = False
    sectionPattern: Optional[List[SectionPatternSpec]] = Field(None, max_length=10)


class ProvenanceRef(BaseModel):
    resourceId: Optional[str] = None
    filename: str
    pageNumber: Optional[int] = None
    snippet: str


class GeneratedExamQuestionResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True, populate_by_name=True)

    id: str
    orderIndex: int = Field(validation_alias="order_index")
    questionNumber: str = Field(validation_alias="question_number")
    sectionName: Optional[str] = Field(None, validation_alias="section_name")
    questionText: str = Field(validation_alias="question_text")
    questionType: str = Field(validation_alias="question_type")
    marks: int
    topic: Optional[str] = None
    chapter: Optional[str] = None
    difficulty: str = "medium"
    rubricPoints: List[str] = Field(default_factory=list, validation_alias="rubric_points")
    modelAnswerOutline: Optional[str] = Field(None, validation_alias="model_answer_outline")
    sourceProvenance: List[Dict[str, Any]] = Field(default_factory=list, validation_alias="source_provenance")
    evaluationSupported: bool = Field(True, validation_alias="evaluation_supported")
    evaluationSupportNote: Optional[str] = Field(None, validation_alias="evaluation_support_note")


class GeneratedExamResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True, populate_by_name=True)

    id: str
    subjectId: Optional[str] = Field(None, validation_alias="subject_id")
    subjectName: Optional[str] = Field(None, validation_alias="subject_name")
    title: str
    mode: str
    totalMarks: int = Field(validation_alias="total_marks")
    durationMinutes: int = Field(validation_alias="duration_minutes")
    difficulty: str
    questionCount: int = Field(validation_alias="question_count")
    sourceResourceIds: List[str] = Field(default_factory=list, validation_alias="source_resource_ids")
    sectionsMeta: List[Dict[str, Any]] = Field(default_factory=list, validation_alias="sections_meta")
    includePyqInspired: bool = Field(True, validation_alias="include_pyq_inspired")
    markingSchemeConfirmed: bool = Field(False, validation_alias="marking_scheme_confirmed")
    markingSchemeNote: Optional[str] = Field(None, validation_alias="marking_scheme_note")
    status: str
    createdAt: datetime = Field(validation_alias="created_at")
    questions: List[GeneratedExamQuestionResponse] = Field(default_factory=list)


class GeneratedExamQuestionEdit(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str = Field(..., min_length=4, max_length=64)
    questionText: Optional[str] = Field(None, min_length=5, max_length=5000)
    marks: Optional[int] = Field(None, ge=1, le=100)
    topic: Optional[str] = Field(None, max_length=160)


class GeneratedExamUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: Optional[str] = Field(None, min_length=1, max_length=255)
    markingSchemeConfirmed: Optional[bool] = None
    questions: Optional[List[GeneratedExamQuestionEdit]] = Field(None, max_length=50)


class ExamAttemptStartRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    examId: str = Field(..., min_length=4, max_length=64)
    submissionMode: Literal["typed", "handwritten_pdf"] = "typed"


class AttemptAnswerItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    questionId: str = Field(..., min_length=4, max_length=64)
    typedAnswer: Optional[str] = Field(None, max_length=25000)
    isMarkedForReview: bool = False


class AttemptAnswerSaveRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    answers: List[AttemptAnswerItem] = Field(default_factory=list, max_length=100)
    timeSpentSeconds: Optional[int] = Field(None, ge=0, le=86400)
    expectedVersion: Optional[int] = Field(None, ge=1)


class SubmittedAnswerResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True, populate_by_name=True)

    id: str
    attemptId: str = Field(validation_alias="attempt_id")
    questionId: Optional[str] = Field(None, validation_alias="question_id")
    detectedQuestionLabel: Optional[str] = Field(None, validation_alias="detected_question_label")
    typedAnswer: Optional[str] = Field(None, validation_alias="typed_answer")
    ocrExtractedText: Optional[str] = Field(None, validation_alias="ocr_extracted_text")
    sourcePages: List[int] = Field(default_factory=list, validation_alias="source_pages")
    ocrConfidence: str = Field("high", validation_alias="ocr_confidence")
    mappingConfidence: str = Field("high", validation_alias="mapping_confidence")
    needsReview: bool = Field(False, validation_alias="needs_review")
    isMarkedForReview: bool = Field(False, validation_alias="is_marked_for_review")


class AnswerMappingItemUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    submittedAnswerId: str = Field(..., min_length=4, max_length=64)
    questionId: Optional[str] = Field(None, max_length=64)
    ocrExtractedText: Optional[str] = Field(None, max_length=25000)
    needsReview: Optional[bool] = None


class AnswerMappingUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    mappings: List[AnswerMappingItemUpdate] = Field(default_factory=list, max_length=100)


class EvaluationAuditLogResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True, populate_by_name=True)

    id: str
    evaluationId: Optional[str] = Field(None, validation_alias="evaluation_id")
    attemptId: str = Field(validation_alias="attempt_id")
    actorUserId: Optional[str] = Field(None, validation_alias="actor_user_id")
    actorRole: str = Field(validation_alias="actor_role")
    action: str
    previousMarks: Optional[float] = Field(None, validation_alias="previous_marks")
    newMarks: Optional[float] = Field(None, validation_alias="new_marks")
    reason: Optional[str] = None
    aiProvider: Optional[str] = Field(None, validation_alias="ai_provider")
    aiModel: Optional[str] = Field(None, validation_alias="ai_model")
    evaluationVersion: int = Field(1, validation_alias="evaluation_version")
    createdAt: datetime = Field(validation_alias="created_at")


class EvaluationResultResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True, populate_by_name=True)

    id: str
    attemptId: str = Field(validation_alias="attempt_id")
    questionId: str = Field(validation_alias="question_id")
    submittedAnswerId: Optional[str] = Field(None, validation_alias="submitted_answer_id")
    maxMarks: float = Field(validation_alias="max_marks")
    awardedMarks: float = Field(validation_alias="awarded_marks")
    confidence: str
    conceptualCorrectness: Optional[str] = Field(None, validation_alias="conceptual_correctness")
    importantPointsCovered: List[str] = Field(default_factory=list, validation_alias="important_points_covered")
    missingConcepts: List[str] = Field(default_factory=list, validation_alias="missing_concepts")
    explanationQuality: Optional[str] = Field(None, validation_alias="explanation_quality")
    relevanceToQuestion: Optional[str] = Field(None, validation_alias="relevance_to_question")
    answerStructure: Optional[str] = Field(None, validation_alias="answer_structure")
    technicalTerminology: Optional[str] = Field(None, validation_alias="technical_terminology")
    factualErrors: List[str] = Field(default_factory=list, validation_alias="factual_errors")
    improvementSuggestions: List[str] = Field(default_factory=list, validation_alias="improvement_suggestions")
    rubricBreakdown: List[Dict[str, Any]] = Field(default_factory=list, validation_alias="rubric_breakdown")
    aiDisclaimer: str = Field(validation_alias="ai_disclaimer")
    aiProvider: Optional[str] = Field(None, validation_alias="ai_provider")
    aiModel: Optional[str] = Field(None, validation_alias="ai_model")
    evaluationVersion: int = Field(1, validation_alias="evaluation_version")
    studentOverrideMarks: Optional[float] = Field(None, validation_alias="student_override_marks")
    studentChallengeNote: Optional[str] = Field(None, validation_alias="student_challenge_note")
    evaluatedAt: datetime = Field(validation_alias="evaluated_at")


class EvaluationReviewRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    studentOverrideMarks: Optional[float] = Field(None, ge=0, le=300)
    studentChallengeNote: Optional[str] = Field(None, min_length=3, max_length=2000)


class ExamAttemptResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True, populate_by_name=True)

    id: str
    examId: str = Field(validation_alias="exam_id")
    status: str
    submissionMode: str = Field(validation_alias="submission_mode")
    startedAt: datetime = Field(validation_alias="started_at")
    durationSeconds: int = Field(3600, validation_alias="duration_seconds")
    deadlineAt: Optional[datetime] = Field(None, validation_alias="deadline_at")
    submittedAt: Optional[datetime] = Field(None, validation_alias="submitted_at")
    timeSpentSeconds: int = Field(0, validation_alias="time_spent_seconds")
    version: int = 1
    lastError: Optional[str] = Field(None, validation_alias="last_error")
    answerSheetFilename: Optional[str] = Field(None, validation_alias="answer_sheet_filename")
    answerSheetPageCount: Optional[int] = Field(None, validation_alias="answer_sheet_page_count")
    totalAwardedMarks: Optional[float] = Field(None, validation_alias="total_awarded_marks")
    maxMarks: Optional[float] = Field(None, validation_alias="max_marks")
    percentage: Optional[float] = None
    overallFeedback: Optional[str] = Field(None, validation_alias="overall_feedback")
    answers: List[SubmittedAnswerResponse] = Field(default_factory=list)
    evaluations: List[EvaluationResultResponse] = Field(default_factory=list)
    auditTrail: List[EvaluationAuditLogResponse] = Field(default_factory=list)


class BackgroundJobResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True, populate_by_name=True)

    id: str
    workspaceId: str = Field(validation_alias="workspace_id")
    jobType: str = Field(validation_alias="job_type")
    status: str
    progressPct: int = Field(validation_alias="progress_pct")
    stage: str
    resultData: Optional[Dict[str, Any]] = Field(None, validation_alias="result_data")
    errorCode: Optional[str] = Field(None, validation_alias="error_code")
    errorMessage: Optional[str] = Field(None, validation_alias="error_message")
    attemptsCount: int = Field(validation_alias="attempts_count")
    createdAt: datetime = Field(validation_alias="created_at")
    startedAt: Optional[datetime] = Field(None, validation_alias="started_at")
    completedAt: Optional[datetime] = Field(None, validation_alias="completed_at")


class TopicAnalyticsItem(BaseModel):
    topic: str
    attemptsCount: int
    totalAwardedMarks: float
    totalMaxMarks: float
    accuracyPercentage: float


class StudioAnalyticsResponse(BaseModel):
    totalSubjects: int
    totalResources: int
    totalExamsGenerated: int
    totalAttempts: int
    evaluatedAttempts: int
    averageScorePercentage: Optional[float] = None
    topicPerformance: List[TopicAnalyticsItem] = Field(default_factory=list)
    recentScoreTrend: List[Dict[str, Any]] = Field(default_factory=list)
