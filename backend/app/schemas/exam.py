from typing import Any, Dict, List, Optional, Literal
from datetime import datetime
from pydantic import BaseModel, ConfigDict, Field, computed_field, field_validator

DifficultyLevel = Literal["easy", "medium", "hard"]
ExamCategory = Literal["dsa", "technical", "hr", "system_design", "math", "physics", "cs", "general"]


class QuestionCreate(BaseModel):
    title: str
    prompt: str
    description: Optional[str] = None
    mode: Literal["interview", "exam"] = "exam"
    category: ExamCategory = "general"
    subject: Optional[str] = None
    topic: Optional[str] = None
    year: Optional[int] = None
    difficulty: DifficultyLevel = "medium"
    tags: List[str] = Field(default_factory=list)
    hints: Optional[List[str]] = None
    sampleAnswer: Optional[str] = Field(None, alias="sampleAnswer")
    rubrics: Optional[List[str]] = None
    formulas: Optional[List[str]] = None
    frequencyRank: Optional[int] = Field(None, alias="frequencyRank")
    options: Optional[List[str]] = None
    correctAnswer: Optional[str] = Field(None, alias="correctAnswer")
    codeSnippet: Optional[str] = Field(None, alias="codeSnippet")

    model_config = ConfigDict(populate_by_name=True)


class QuestionResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True, populate_by_name=True)

    id: str
    userId: Optional[str] = Field(None, alias="user_id", serialization_alias="userId")
    title: str
    prompt: str
    description: Optional[str] = None
    mode: str = "exam"
    category: str = "general"
    subject: Optional[str] = None
    topic: Optional[str] = None
    year: Optional[int] = None
    difficulty: str = "medium"
    tags: List[str] = Field(default_factory=list)
    hints: Optional[List[str]] = None
    sampleAnswer: Optional[str] = Field(None, alias="sample_answer", serialization_alias="sampleAnswer")
    rubrics: Optional[List[str]] = None
    formulas: Optional[List[str]] = None
    frequencyRank: Optional[int] = Field(None, alias="frequency_rank", serialization_alias="frequencyRank")
    options: Optional[List[str]] = None
    correctAnswer: Optional[str] = Field(None, alias="correct_answer", serialization_alias="correctAnswer")
    codeSnippet: Optional[str] = Field(None, alias="code_snippet", serialization_alias="codeSnippet")

    @computed_field(alias="isLibrary")
    @property
    def is_library(self) -> bool:
        return self.userId is None


class FormulaVariable(BaseModel):
    symbol: str
    meaning: str


class FormulaCreate(BaseModel):
    name: str
    subject: str
    topic: str
    formula: str
    explanation: str
    variables: List[FormulaVariable] = Field(default_factory=list)
    example: str
    difficulty: Optional[DifficultyLevel] = "medium"

    model_config = ConfigDict(populate_by_name=True)


class ReadFormula(BaseModel):
    """A formula the AI read from a photo or PDF. `formula` is LaTeX without $ signs."""

    name: str = ""
    formula: str
    explanation: str = ""
    variables: List[FormulaVariable] = Field(default_factory=list)


class FormulaReadResponse(BaseModel):
    formulas: List[ReadFormula] = Field(default_factory=list)


class FormulaResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True, populate_by_name=True)

    id: str
    userId: Optional[str] = Field(None, alias="user_id", serialization_alias="userId")
    name: str
    subject: str
    topic: str
    formula: str
    explanation: str
    variables: List[Dict[str, Any]] = Field(default_factory=list)
    example: str
    difficulty: Optional[str] = None

    @computed_field(alias="isLibrary")
    @property
    def is_library(self) -> bool:
        return self.userId is None


class RevisionNoteCreate(BaseModel):
    title: str
    subject: str
    topic: str
    summary: str
    keyPoints: List[str] = Field(default_factory=list, alias="keyPoints")
    codeOrSnippet: Optional[str] = Field(None, alias="codeOrSnippet")
    importantFormulas: Optional[List[str]] = Field(None, alias="importantFormulas")

    model_config = ConfigDict(populate_by_name=True)


class RevisionNoteResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True, populate_by_name=True)

    id: str
    userId: Optional[str] = Field(None, alias="user_id", serialization_alias="userId")
    title: str
    subject: str
    topic: str
    summary: str
    keyPoints: List[str] = Field(default_factory=list, alias="key_points", serialization_alias="keyPoints")
    codeOrSnippet: Optional[str] = Field(None, alias="code_or_snippet", serialization_alias="codeOrSnippet")
    importantFormulas: Optional[List[str]] = Field(None, alias="important_formulas", serialization_alias="importantFormulas")


# ==========================================
# STATELESS EXAM AI GENERATION SCHEMAS
# ==========================================

class ExamRevisionHeading(BaseModel):
    heading: str
    subheadings: List[str] = Field(default_factory=list)
    points: List[str] = Field(default_factory=list)


class ExamRevisionDefinition(BaseModel):
    term: str
    definition: str


class ExamRevisionNoteGenerateRequest(BaseModel):
    text: str = Field(..., min_length=20, max_length=15000)
    title: Optional[str] = Field(None, max_length=250)
    subject: Optional[str] = Field(None, max_length=128)
    chapter: Optional[str] = Field(None, max_length=128)

    @field_validator("text")
    @classmethod
    def validate_non_empty_text(cls, v: str) -> str:
        cleaned = v.strip()
        if len(cleaned) < 20:
            raise ValueError("Selected text must contain at least 20 non-whitespace characters.")
        return cleaned


class ExamRevisionNoteGenerateResponse(BaseModel):
    title: str
    summary: str
    headings: List[ExamRevisionHeading] = Field(default_factory=list)
    keyPoints: List[str] = Field(default_factory=list)
    definitions: List[ExamRevisionDefinition] = Field(default_factory=list)
    importantConcepts: List[str] = Field(default_factory=list)
    examples: List[str] = Field(default_factory=list)
    formulas: List[str] = Field(default_factory=list)


class ExamQuizGenerateRequest(BaseModel):
    text: str = Field(..., min_length=30, max_length=15000)
    count: int = Field(5, ge=1, le=15)
    difficulty: DifficultyLevel = "medium"
    questionType: Literal["mcq", "true_false", "mixed"] = "mcq"
    subject: Optional[str] = Field(None, max_length=128)
    chapter: Optional[str] = Field(None, max_length=128)

    @field_validator("text")
    @classmethod
    def validate_quiz_text(cls, v: str) -> str:
        cleaned = v.strip()
        if len(cleaned) < 30:
            raise ValueError("Selected text must contain at least 30 non-whitespace characters.")
        return cleaned


class ExamQuizQuestionGenerated(BaseModel):
    questionText: str = Field(..., min_length=5)
    options: List[str] = Field(..., min_length=2, max_length=6)
    correctOptionIndex: int = Field(..., ge=0)
    explanation: str = ""
    sourceReference: Optional[str] = None
    isAiGenerated: bool = True
    isVerified: bool = False

    @field_validator("correctOptionIndex")
    @classmethod
    def validate_correct_index(cls, v: int, info) -> int:
        options = info.data.get("options") or []
        if options and v >= len(options):
            raise ValueError("correctOptionIndex out of range for options.")
        return v


class ExamQuizGenerateResponse(BaseModel):
    title: str
    questions: List[ExamQuizQuestionGenerated] = Field(..., min_length=1)
    isAiGenerated: bool = True
    isVerified: bool = False


# ==========================================
# PYQ PATTERN EXPLORER (STATELESS PDF + AI)
# ==========================================

PyqQuestionTypeLiteral = Literal[
    "Theory",
    "Numerical",
    "Derivation",
    "Algorithm",
    "Construction",
    "Comparison",
    "Short answer",
    "Long answer",
    "MCQ",
    "Other",
]

PyqConfidenceLiteral = Literal["high", "medium", "low"]


class PyqPageText(BaseModel):
    pageNumber: int
    text: str
    charCount: int = 0


class PyqMetadataHints(BaseModel):
    examYear: Optional[int] = None
    paperCode: Optional[str] = None
    examType: Optional[str] = None


class PyqExtractedQuestionItem(BaseModel):
    id: str = Field(..., min_length=1, max_length=120)
    sourceDocId: str = Field(..., min_length=1, max_length=120)
    sourceFilename: str = Field(..., min_length=1, max_length=255)
    pageNumber: int = Field(..., ge=1)
    questionNumber: Optional[str] = None
    originalText: str = Field(..., min_length=3, max_length=5000)
    normalisedText: str = Field(..., min_length=3, max_length=5000)
    examYear: Optional[int] = Field(None, ge=1950, le=2100)
    marks: Optional[int] = Field(None, ge=1, le=100)
    questionType: PyqQuestionTypeLiteral = "Other"
    commandWord: Optional[str] = None
    hasSubQuestions: bool = False
    extractionConfidence: PyqConfidenceLiteral = "medium"
    topicConfidence: PyqConfidenceLiteral = "low"


class PyqPaperExtractResponse(BaseModel):
    filename: str
    status: Literal["extracted", "scanned", "encrypted", "error"]
    error: Optional[str] = None
    pageCount: int = 0
    pages: List[PyqPageText] = Field(default_factory=list)
    metadataHints: PyqMetadataHints = Field(default_factory=PyqMetadataHints)
    questions: List[PyqExtractedQuestionItem] = Field(default_factory=list)


class PyqPatternSyllabusChapterInput(BaseModel):
    id: str
    title: str
    topics: List[str] = Field(default_factory=list)


class PyqPatternSyllabusSubjectInput(BaseModel):
    id: str
    name: str
    chapters: List[PyqPatternSyllabusChapterInput] = Field(default_factory=list)


class PyqPatternQuestionInput(BaseModel):
    id: str = Field(..., min_length=1, max_length=120)
    text: str = Field(..., min_length=5, max_length=3000)
    examYear: Optional[int] = None
    marks: Optional[int] = None


class PyqPatternAnalyzeRequest(BaseModel):
    questions: List[PyqPatternQuestionInput] = Field(..., min_length=1, max_length=200)
    subjectHint: Optional[str] = Field(None, max_length=128)
    syllabusSubjects: List[PyqPatternSyllabusSubjectInput] = Field(default_factory=list)


class PyqAiQuestionEnrichment(BaseModel):
    questionId: str
    normalisedText: Optional[str] = None
    topic: str = Field(..., min_length=1, max_length=120)
    suggestedChapterId: Optional[str] = None
    suggestedChapterTitle: Optional[str] = None
    questionType: PyqQuestionTypeLiteral = "Other"
    commandWord: Optional[str] = None
    conceptTag: Optional[str] = Field(None, max_length=120)
    topicConfidence: PyqConfidenceLiteral = "medium"


class PyqAiSimilarityGroup(BaseModel):
    groupId: str
    conceptLabel: str = Field(..., min_length=2, max_length=160)
    matchKind: Literal["exact", "paraphrase", "shared_concept"]
    rationale: str = Field(..., min_length=3, max_length=500)
    questionIds: List[str] = Field(..., min_length=2)
    confidence: PyqConfidenceLiteral = "medium"


class PyqPatternAnalyzeResponse(BaseModel):
    enrichments: List[PyqAiQuestionEnrichment] = Field(default_factory=list)
    similarityGroups: List[PyqAiSimilarityGroup] = Field(default_factory=list)
    aiModel: Optional[str] = None


