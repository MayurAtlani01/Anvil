from typing import List, Optional, Literal
from pydantic import BaseModel, ConfigDict, Field, field_validator


def _require_non_empty(value: str, field_name: str) -> str:
    cleaned = value.strip()
    if not cleaned:
        raise ValueError(f"{field_name} must not be empty.")
    return cleaned


class SummarizeRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=15000)
    title: Optional[str] = Field(None, max_length=250)

    @field_validator("text")
    @classmethod
    def validate_text(cls, v: str) -> str:
        return _require_non_empty(v, "text")


class SummarizeResponse(BaseModel):
    summary: str
    bulletPoints: List[str] = Field(default_factory=list, serialization_alias="bulletPoints")
    keyEntities: List[str] = Field(default_factory=list, serialization_alias="keyEntities")
    readTimeMin: int = Field(..., serialization_alias="readTimeMin")


class ExplainRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=10000)
    context: Optional[str] = Field(None, max_length=4000)

    @field_validator("text")
    @classmethod
    def validate_text(cls, v: str) -> str:
        return _require_non_empty(v, "text")


class ExplainResponse(BaseModel):
    explanation: str
    simplified: str
    practicalExample: str = Field(..., serialization_alias="practicalExample")
    relatedConcepts: List[str] = Field(default_factory=list, serialization_alias="relatedConcepts")


class TranslateRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=10000)
    targetLang: str = Field(..., alias="targetLang", min_length=1, max_length=64)

    model_config = ConfigDict(populate_by_name=True)

    @field_validator("text")
    @classmethod
    def validate_text(cls, v: str) -> str:
        return _require_non_empty(v, "text")

    @field_validator("targetLang")
    @classmethod
    def validate_target_lang(cls, v: str) -> str:
        return _require_non_empty(v, "targetLang")


class TranslateResponse(BaseModel):
    original: str
    translated: str
    sourceLang: str = Field(..., serialization_alias="sourceLang")
    targetLang: str = Field(..., serialization_alias="targetLang")


class FlashcardGenerateRequest(BaseModel):
    text: str = Field(..., min_length=5, max_length=15000)
    count: int = Field(2, ge=1, le=20)

    @field_validator("text")
    @classmethod
    def validate_text(cls, v: str) -> str:
        cleaned = _require_non_empty(v, "text")
        if len(cleaned) < 5:
            raise ValueError("text must contain at least 5 non-whitespace characters.")
        return cleaned


class GeneratedFlashcardItem(BaseModel):
    front: str
    back: str
    difficulty: Literal["easy", "medium", "hard"] = "medium"


class EvaluateAnswerRequest(BaseModel):
    questionTitle: str = Field(..., alias="questionTitle", min_length=1, max_length=300)
    questionPrompt: str = Field(..., alias="questionPrompt", min_length=1, max_length=4000)
    answerText: str = Field(..., alias="answerText", min_length=1, max_length=15000)
    rubrics: Optional[List[str]] = Field(None, max_length=20)

    model_config = ConfigDict(populate_by_name=True)

    @field_validator("questionTitle", "questionPrompt", "answerText")
    @classmethod
    def validate_non_empty_fields(cls, v: str, info) -> str:
        return _require_non_empty(v, str(info.field_name))


class AnswerFeedbackResponse(BaseModel):
    score: int
    strengths: List[str] = Field(default_factory=list)
    improvements: List[str] = Field(default_factory=list)
    keyTakeaway: str = Field(..., serialization_alias="keyTakeaway")
    suggestedAnswerSnippet: Optional[str] = Field(None, serialization_alias="suggestedAnswerSnippet")
