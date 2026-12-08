from unittest.mock import AsyncMock, patch
import httpx
import pytest


def test_exam_ai_endpoints_return_503_when_unconfigured(client):
    """Stateless Exam AI endpoints must return 503 with zero mock data when AI_API_KEY is unset."""
    res_notes = client.post(
        "/api/exam/revision-notes/generate",
        json={"text": "Process synchronization requires mutual exclusion and bounded waiting."},
    )
    assert res_notes.status_code == 503
    assert "AI service is not configured" in res_notes.json()["detail"]

    res_quiz = client.post(
        "/api/exam/quiz/generate",
        json={
            "text": "Deadlock occurs when four Coffman conditions hold simultaneously in an operating system.",
            "count": 3,
            "difficulty": "medium",
        },
    )
    assert res_quiz.status_code == 503
    assert "AI service is not configured" in res_quiz.json()["detail"]


def test_exam_ai_input_validation(client):
    """Short, empty, or out-of-range payloads must be rejected with 422."""
    assert (
        client.post("/api/exam/revision-notes/generate", json={"text": "   too short   "}).status_code
        == 422
    )
    assert (
        client.post(
            "/api/exam/quiz/generate",
            json={"text": "Short text", "count": 5},
        ).status_code
        == 422
    )
    assert (
        client.post(
            "/api/exam/quiz/generate",
            json={"text": "Valid length study material for quiz validation testing.", "count": 50},
        ).status_code
        == 422
    )


def test_exam_ai_malformed_json_returns_502(client):
    """Malformed LLM JSON must return controlled HTTP 502 rather than crashing or faking data."""
    with patch("app.services.ai_service.settings.AI_API_KEY", "test-key"), patch.object(
        __import__("app.services.ai_service", fromlist=["ai_service"]).ai_service,
        "api_key",
        "test-key",
    ), patch.object(
        __import__("app.services.ai_service", fromlist=["ai_service"]).ai_service,
        "_call_llm",
        new=AsyncMock(return_value="not valid json at all"),
    ):
        res_notes = client.post(
            "/api/exam/revision-notes/generate",
            json={"text": "Banker's algorithm checks for safe state before allocating resources."},
        )
        assert res_notes.status_code == 502

        res_quiz = client.post(
            "/api/exam/quiz/generate",
            json={"text": "Banker's algorithm checks for safe state before allocating resources."},
        )
        assert res_quiz.status_code == 502


def test_exam_ai_timeout_returns_504(client):
    """Upstream LLM timeout must return controlled HTTP 504."""
    with patch("app.services.ai_service.settings.AI_API_KEY", "test-key"), patch.object(
        __import__("app.services.ai_service", fromlist=["ai_service"]).ai_service,
        "api_key",
        "test-key",
    ), patch.object(
        __import__("app.services.ai_service", fromlist=["ai_service"]).ai_service,
        "_call_llm",
        new=AsyncMock(side_effect=httpx.ReadTimeout("timeout")),
    ):
        res = client.post(
            "/api/exam/quiz/generate",
            json={
                "text": "Paging eliminates external fragmentation by dividing memory into fixed frames.",
                "questionType": "true_false",
            },
        )
        assert res.status_code == 504

    assert (
        client.post(
            "/api/exam/quiz/generate",
            json={
                "text": "Paging eliminates external fragmentation by dividing memory into fixed frames.",
                "questionType": "invalid_type",
            },
        ).status_code
        == 422
    )
