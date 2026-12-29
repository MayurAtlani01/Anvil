"""The interview for one job: what the browser sends, and what the AI must answer."""
from typing import Annotated, List, Literal, Optional

from pydantic import BaseModel, BeforeValidator, Field

Mood = Literal["friendly", "strict", "quiet"]
Interviewer = Literal["people", "tech", "manager"]


def _short(limit: int):
    """AI text: always a string, cut instead of refused when it is too long."""
    return Annotated[str, BeforeValidator(lambda v: "" if v is None else str(v).strip()[:limit])]


# --- requests ---

class LiveStartRequest(BaseModel):
    jobText: str = Field("", max_length=20_000)
    resumeText: str = Field("", max_length=15_000)
    mood: Mood = "friendly"
    panel: bool = False
    codeRound: bool = False
    # Practise the job of an earlier interview again. The job text is not needed then.
    repeatOf: Optional[str] = Field(None, max_length=64)


class Delivery(BaseModel):
    """How the answer was given. Measured in the browser, used only as coaching material."""

    spoken: bool = False
    seconds: float = Field(0, ge=0, le=7200)
    startDelay: float = Field(0, ge=0, le=7200)
    words: int = Field(0, ge=0, le=20_000)
    fillers: int = Field(0, ge=0, le=20_000)


class LiveAnswerRequest(BaseModel):
    questionId: str = Field(..., min_length=1, max_length=64)
    answerText: str = Field(..., min_length=1, max_length=8000)
    delivery: Delivery = Field(default_factory=Delivery)


class LiveNudgeRequest(BaseModel):
    questionId: str = Field(..., min_length=1, max_length=64)
    draft: str = Field(..., min_length=1, max_length=8000)


class ResumeTextResponse(BaseModel):
    fileName: str
    text: str


# --- what the AI answers ---

class PlannedQuestion(BaseModel):
    question: _short(1200) = Field(..., min_length=5)
    skill: _short(60) = "General"
    interviewer: Interviewer = "tech"
    kind: Literal["talk", "code"] = "talk"
    lookFor: List[_short(300)] = Field(default_factory=list)


class InterviewPlan(BaseModel):
    isJob: bool = True
    role: _short(120) = ""
    company: _short(120) = ""
    jobSummary: _short(1500) = ""
    resumeSummary: _short(1500) = ""
    questions: List[PlannedQuestion] = Field(default_factory=list)


class TurnReaction(BaseModel):
    reply: _short(240) = ""
    followUp: _short(600) = ""


class AnswerReview(BaseModel):
    number: int
    score: int = Field(..., ge=0, le=100)
    strengths: List[_short(300)] = Field(default_factory=list)
    improvements: List[_short(300)] = Field(default_factory=list)
    verdict: _short(300) = ""
    betterAnswer: _short(1500) = ""


class InterviewReview(BaseModel):
    summary: _short(700) = ""
    reasons: List[_short(300)] = Field(default_factory=list)
    nextSteps: List[_short(300)] = Field(default_factory=list)
    answers: List[AnswerReview]
