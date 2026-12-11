import json
import httpx
import pytest

from app.core.config import settings
from app.services.ai_service import AIService
from app.services.resume_ai_service import (
    ResumeAIConfigurationError,
    ResumeAIRateLimitError,
    ResumeAIResponseError,
    ResumeAIService,
    ResumeAITimeoutError,
    ResumeAIUpstreamError,
)


SAMPLE_SCHEMA = {
    "type": "OBJECT",
    "properties": {
        "status": {"type": "STRING"},
        "count": {"type": "INTEGER"},
    },
    "required": ["status", "count"],
}


def _make_mock_client(handler):
    return httpx.AsyncClient(transport=httpx.MockTransport(handler))


def test_uses_independent_resume_ai_configuration(monkeypatch):
    monkeypatch.setattr(settings, "AI_API_KEY", "shared-secret")
    monkeypatch.setattr(settings, "AI_PROVIDER", "openai")
    monkeypatch.setattr(settings, "AI_MODEL", "gpt-4o-mini")

    monkeypatch.setattr(settings, "RESUME_AI_API_KEY", "resume-secret")
    monkeypatch.setattr(settings, "RESUME_AI_PROVIDER", "gemini")
    monkeypatch.setattr(settings, "RESUME_AI_MODEL", "gemini-3.8-flash")

    service = ResumeAIService()
    shared = AIService()

    assert service.api_key == "resume-secret"
    assert service.provider == "gemini"
    assert service.model == "gemini-3.8-flash"

    # Existing shared AIService remains completely unaffected
    assert shared.api_key == "shared-secret"
    assert shared.provider == "openai"
    assert shared.model == "gpt-4o-mini"


@pytest.mark.asyncio
async def test_missing_api_key_raises_configuration_error(monkeypatch):
    monkeypatch.setattr(settings, "RESUME_AI_API_KEY", "")
    service = ResumeAIService()

    with pytest.raises(ResumeAIConfigurationError) as exc:
        await service.generate_structured_json("hello", SAMPLE_SCHEMA)
    assert exc.value.status_code == 503


@pytest.mark.asyncio
async def test_unsupported_provider_rejected():
    service = ResumeAIService(api_key="test-key", provider="openai", model="gemini-3.8-flash")

    with pytest.raises(ResumeAIConfigurationError) as exc:
        await service.generate_structured_json("hello", SAMPLE_SCHEMA)
    assert exc.value.status_code == 503


@pytest.mark.asyncio
async def test_request_format_headers_model_schema_and_system_instruction():
    captured = {}

    def handler(request: httpx.Request) -> httpx.Response:
        captured["url"] = str(request.url)
        captured["query"] = request.url.query.decode()
        captured["headers"] = dict(request.headers)
        captured["body"] = json.loads(request.content.decode("utf-8"))
        return httpx.Response(
            200,
            json={
                "candidates": [
                    {
                        "finishReason": "STOP",
                        "content": {"parts": [{"text": '{"status":"ok","count":2}'}]},
                    }
                ]
            },
        )

    async with _make_mock_client(handler) as client:
        service = ResumeAIService(
            api_key="secret-resume-key",
            provider="gemini",
            model="gemini-3.8-flash-custom",
            http_client=client,
        )
        result = await service.generate_structured_json(
            prompt="Extract structured fields.",
            response_schema=SAMPLE_SCHEMA,
            system_instruction="Return strict JSON only.",
        )

    assert result == {"status": "ok", "count": 2}
    assert captured["url"] == "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash-custom:generateContent"
    assert "secret-resume-key" not in captured["url"]
    assert captured["query"] == ""
    assert captured["headers"].get("x-goog-api-key") == "secret-resume-key"
    assert captured["body"]["generationConfig"]["responseMimeType"] == "application/json"
    assert captured["body"]["generationConfig"]["responseSchema"] == SAMPLE_SCHEMA
    assert captured["body"]["systemInstruction"] == {"parts": [{"text": "Return strict JSON only."}]}


@pytest.mark.asyncio
async def test_multiple_text_parts_combined_and_parsed():
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={
                "candidates": [
                    {
                        "finishReason": "STOP",
                        "content": {
                            "parts": [
                                {"text": '{"status": "ok", '},
                                {"text": '"count": 5}'},
                            ]
                        },
                    }
                ]
            },
        )

    async with _make_mock_client(handler) as client:
        service = ResumeAIService(api_key="k", provider="gemini", model="gemini-3.8-flash", http_client=client)
        result = await service.generate_structured_json("prompt", SAMPLE_SCHEMA)
        assert result == {"status": "ok", "count": 5}


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "payload",
    [
        {},
        {"candidates": []},
        {"candidates": [{"finishReason": "STOP"}]},
        {"candidates": [{"finishReason": "STOP", "content": {"parts": []}}]},
        {"candidates": [{"finishReason": "STOP", "content": {"parts": [{"text": "   "}]}}]},
        {"candidates": [{"finishReason": "STOP", "content": {"parts": [{"text": "not valid json {["}]}}]},
        {"candidates": [{"finishReason": "SAFETY", "content": {"parts": [{"text": '{"status":"ok"}'}]}}]},
        {"promptFeedback": {"blockReason": "SAFETY"}, "candidates": []},
        {"candidates": [{"finishReason": "MAX_TOKENS", "content": {"parts": [{"text": '{"status":"ok"'}]}}]},
    ],
)
async def test_invalid_or_blocked_responses_rejected(payload):
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json=payload)

    async with _make_mock_client(handler) as client:
        service = ResumeAIService(api_key="k", provider="gemini", model="gemini-3.8-flash", http_client=client)
        with pytest.raises(ResumeAIResponseError):
            await service.generate_structured_json("prompt", SAMPLE_SCHEMA)


@pytest.mark.asyncio
async def test_timeout_handled_without_retry():
    calls = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        raise httpx.ReadTimeout("timed out", request=request)

    async with _make_mock_client(handler) as client:
        service = ResumeAIService(api_key="k", provider="gemini", model="gemini-3.8-flash", http_client=client)
        with pytest.raises(ResumeAITimeoutError) as exc:
            await service.generate_structured_json("prompt", SAMPLE_SCHEMA)
        assert exc.value.status_code == 504
    assert calls == 1


@pytest.mark.asyncio
async def test_connection_failure_handled():
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("connection refused", request=request)

    async with _make_mock_client(handler) as client:
        service = ResumeAIService(api_key="k", provider="gemini", model="gemini-3.8-flash", http_client=client)
        with pytest.raises(ResumeAIUpstreamError) as exc:
            await service.generate_structured_json("prompt", SAMPLE_SCHEMA)
        assert exc.value.status_code == 502


@pytest.mark.asyncio
async def test_http_429_rate_limit_normalized_without_retry():
    calls = 0

    def handler(request: httpx.Request) -> httpx.Response:
        nonlocal calls
        calls += 1
        return httpx.Response(429, text='{"error":{"message":"Quota exceeded for secret-key-123"}}')

    async with _make_mock_client(handler) as client:
        service = ResumeAIService(api_key="secret-key-123", provider="gemini", model="gemini-3.8-flash", http_client=client)
        with pytest.raises(ResumeAIRateLimitError) as exc:
            await service.generate_structured_json("prompt", SAMPLE_SCHEMA)
        assert exc.value.status_code == 503
        assert "secret-key-123" not in exc.value.message
        assert "Quota exceeded" not in exc.value.message
    assert calls == 1


@pytest.mark.asyncio
async def test_upstream_5xx_handled_without_leaking_body_or_secret():
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(500, text="INTERNAL STACK TRACE secret-key-123")

    async with _make_mock_client(handler) as client:
        service = ResumeAIService(api_key="secret-key-123", provider="gemini", model="gemini-3.8-flash", http_client=client)
        with pytest.raises(ResumeAIUpstreamError) as exc:
            await service.generate_structured_json("prompt", SAMPLE_SCHEMA)
        assert exc.value.status_code == 502
        assert "INTERNAL STACK TRACE" not in exc.value.message
        assert "secret-key-123" not in exc.value.message
