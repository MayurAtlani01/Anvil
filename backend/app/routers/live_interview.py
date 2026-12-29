"""The interview for one job: questions from its description, follow-ups, and a hire or no-hire report.

It is stored as a normal InterviewSession, so history and statistics include it. The first question also
carries the `brief`: the short description of the job and the candidate that later calls need.
"""
from datetime import datetime, timezone
import logging
from typing import Any, Dict, Optional
import uuid

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from sqlalchemy.orm import Session

from app.db.database import get_db
from app.db.models import InterviewSession, ProgressEntry, User
from app.dependencies.auth import get_current_user
from app.routers.interview import counted_ai_call, extract_text_from_upload, to_utc
from app.schemas.interview import InterviewSessionResponse
from app.schemas.live_interview import (
    LiveAnswerRequest,
    LiveNudgeRequest,
    LiveStartRequest,
    PlannedQuestion,
    ResumeTextResponse,
    TurnReaction,
)
from app.services import live_interview_service as live
from app.services.ai_service import ai_service
from app.services.rate_limiter import rate_limit
from app.services.upload_service import read_transient_upload

logger = logging.getLogger("anvil.interview")

router = APIRouter(prefix="/api/interview/live", tags=["Live Interview"])

ROUND_ID = "job"
MIN_JOB_CHARS = 80
MAX_NUDGES = 2


def _own_session(db: Session, id: str, user: User) -> InterviewSession:
    session = (
        db.query(InterviewSession)
        .filter(
            InterviewSession.id == id,
            InterviewSession.user_id == user.id,
            InterviewSession.round_id == ROUND_ID,
        )
        .first()
    )
    if not session:
        raise HTTPException(status_code=404, detail="Interview not found.")
    return session


def _open_session(db: Session, id: str, user: User, question_id: str) -> tuple[InterviewSession, Dict[str, Any]]:
    """The running interview and its current question, which must be the one the browser means."""
    session = _own_session(db, id, user)
    index = session.current_question_index
    if session.status != "in_progress" or index >= len(session.questions):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This interview is already over.")
    question = session.questions[index]
    if question["id"] != question_id:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="This question was already answered.")
    return session, question


def _question(planned: PlannedQuestion, **extra: Any) -> Dict[str, Any]:
    return {
        "id": f"lq_{uuid.uuid4().hex[:12]}",
        "title": planned.skill,
        "prompt": planned.question,
        "category": ROUND_ID,
        "difficulty": "medium",
        "tags": [],
        "hints": [],
        "rubrics": planned.lookFor,
        "skill": planned.skill,
        "interviewer": planned.interviewer,
        "kind": planned.kind,
        **extra,
    }


@router.post("/resume-text", response_model=ResumeTextResponse, dependencies=[Depends(rate_limit("ai"))])
async def read_resume_text(
    file: Optional[UploadFile] = File(None),
    upload_key: Optional[str] = Form(None, max_length=200),
    upload_name: Optional[str] = Form(None, max_length=300),
    current_user: User = Depends(get_current_user),
):
    """The text of a resume, for the browser to keep. The server stores neither the file nor the text."""
    filename = (file.filename if file else upload_name) or "resume.pdf"
    content = await read_transient_upload(file, upload_key, current_user.id)
    return ResumeTextResponse(fileName=filename, text=await extract_text_from_upload(filename, content))


@router.post(
    "", response_model=InterviewSessionResponse, status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(rate_limit("ai"))],
)
async def start_live_interview(
    body: LiveStartRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    earlier = _own_session(db, body.repeatOf, current_user) if body.repeatOf else None
    if earlier:
        brief = earlier.questions[0]["brief"]
        job_text = f"{brief['role']}\n{brief['company']}\n{brief['jobSummary']}"
        resume_text = body.resumeText.strip() or brief["resumeSummary"]
        skills = list(dict.fromkeys(q["skill"] for q in earlier.questions))
    else:
        job_text, resume_text, skills = body.jobText.strip(), body.resumeText.strip(), None
        if len(job_text) < MIN_JOB_CHARS:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Paste the full job description first."
            )

    ai_service._ensure_configured()
    async with counted_ai_call(db, current_user, "live_interview"):
        plan = await live.plan_interview(job_text, resume_text, body.mood, body.panel, body.codeRound, skills)
    if not plan.isJob and not earlier:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="This does not look like a job. Open the job's own page, or paste its description.",
        )

    brief = {
        "role": earlier.questions[0]["brief"]["role"] if earlier else plan.role or "This job",
        "company": earlier.questions[0]["brief"]["company"] if earlier else plan.company,
        "jobSummary": plan.jobSummary or job_text[:1500],
        "resumeSummary": plan.resumeSummary if resume_text else "",
        "mood": body.mood,
        "panel": body.panel,
        "codeRound": body.codeRound,
        "repeatOf": earlier.id if earlier else None,
    }
    first, *others = plan.questions
    session = InterviewSession(
        user_id=current_user.id,
        round_id=ROUND_ID,
        round_title=" at ".join(part for part in (brief["role"], brief["company"]) if part),
        status="in_progress",
        start_time=datetime.now(timezone.utc),
        current_question_index=0,
        questions=[_question(first, brief=brief), *(_question(q) for q in others)],
        answers=[],
    )
    db.add(session)
    db.commit()
    db.refresh(session)
    return session


@router.post("/{id}/answer", response_model=InterviewSessionResponse, dependencies=[Depends(rate_limit("ai"))])
async def answer_live_question(
    id: str,
    body: LiveAnswerRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Store the answer, then let the interviewer react and maybe ask further."""
    session, question = _open_session(db, id, current_user, body.questionId)
    answer = {
        "questionId": question["id"],
        "answerText": body.answerText.strip(),
        "delivery": body.delivery.model_dump(),
        "reply": "",
        "feedback": None,
    }
    # Saved and moved on before the AI is asked, so a slow or failing AI never costs an answer.
    session.answers = [*session.answers, answer]
    session.current_question_index += 1
    db.commit()

    follow_ups = sum(1 for q in session.questions if q.get("followUpOf"))
    if question.get("followUpOf") or follow_ups >= live.MAX_FOLLOW_UPS:
        db.refresh(session)
        return session

    try:
        async with counted_ai_call(db, current_user, "live_interview_turn"):
            reaction = await live.react_to_answer(question, answer["answerText"], session.questions[0]["brief"])
    except Exception as exc:
        logger.warning("No reaction to an interview answer (%s)", type(exc).__name__)
        reaction = TurnReaction()

    db.refresh(session)
    session.answers = [
        {**a, "reply": reaction.reply} if a["questionId"] == question["id"] else a for a in session.answers
    ]
    # Skipped if the interview was finished in another tab meanwhile.
    if reaction.followUp and session.status == "in_progress":
        follow_up = _question(
            PlannedQuestion(
                question=reaction.followUp, skill=question["skill"], interviewer=question["interviewer"],
                lookFor=question["rubrics"],
            ),
            followUpOf=question["id"],
        )
        position = 1 + next(i for i, q in enumerate(session.questions) if q["id"] == question["id"])
        session.questions = [*session.questions[:position], follow_up, *session.questions[position:]]
    db.commit()
    db.refresh(session)
    return session


@router.post("/{id}/nudge", response_model=TurnReaction, dependencies=[Depends(rate_limit("ai"))])
async def nudge_during_code(
    id: str,
    body: LiveNudgeRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """What the interviewer says while the candidate is still writing code. Empty when there is nothing to say."""
    session, question = _open_session(db, id, current_user, body.questionId)
    if question["kind"] != "code" or question.get("nudges", 0) >= MAX_NUDGES:
        return TurnReaction()
    session.questions = [
        {**q, "nudges": q.get("nudges", 0) + 1} if q["id"] == question["id"] else q for q in session.questions
    ]
    db.commit()
    async with counted_ai_call(db, current_user, "live_interview_turn"):
        text = await live.nudge_coder(question, body.draft, session.questions[0]["brief"])
    return TurnReaction(reply=text)


@router.post("/{id}/finish", response_model=InterviewSessionResponse, dependencies=[Depends(rate_limit("ai"))])
async def finish_live_interview(
    id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Judge the interview. If the AI fails, the interview stays open and can be finished again."""
    session = _own_session(db, id, current_user)
    if session.status == "completed":
        return session
    if not session.answers:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Answer at least one question first.")

    answers = {a["questionId"]: a for a in session.answers}
    async with counted_ai_call(db, current_user, "live_interview_turn"):
        result = await live.review_interview(session.questions, answers, session.questions[0]["brief"])

    db.refresh(session)
    if session.status == "completed":
        return session
    now = datetime.now(timezone.utc)
    report = {**result["report"], "previous": _previous_result(db, session)}
    session.answers = [{**a, "feedback": result["feedback"].get(a["questionId"])} for a in session.answers]
    session.overall_feedback = report
    session.status = "completed"
    session.end_time = now
    db.add(
        ProgressEntry(
            user_id=current_user.id,
            date=now,
            mode="interview",
            activity_type="interview_session_completed",
            score=report["totalScore"],
            duration_sec=int((now - to_utc(session.start_time)).total_seconds()),
            metadata_json={"sessionId": session.id, "title": session.round_title},
        )
    )
    db.commit()
    db.refresh(session)
    return session


def _previous_result(db: Session, session: InterviewSession) -> Optional[Dict[str, Any]]:
    """The attempt this one repeats, to compare with."""
    earlier_id = session.questions[0]["brief"].get("repeatOf")
    earlier = (
        db.query(InterviewSession)
        .filter(InterviewSession.id == earlier_id, InterviewSession.user_id == session.user_id)
        .first()
        if earlier_id
        else None
    )
    if not earlier or not earlier.overall_feedback:
        return None
    return {
        "totalScore": earlier.overall_feedback.get("totalScore"),
        "skills": earlier.overall_feedback.get("skills", []),
        "date": to_utc(earlier.start_time).isoformat(),
    }
