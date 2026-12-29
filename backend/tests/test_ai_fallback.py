"""A busy Gemini model hands over to the second one; a refused request does not."""
import asyncio
import json

from fastapi import HTTPException
import httpx
import pytest

from app.core.config import settings
from app.services import ai_service as module

MAIN, LIGHT, LAST = "main-model", "light-model", "last-model"


@pytest.fixture
def ask(monkeypatch):
    calls = []

    def run(answers: dict):
        async def reply(request: httpx.Request) -> httpx.Response:
            model = request.url.path.split("/")[-1].split(":")[0]
            calls.append(model)
            answer = answers[model]
            if isinstance(answer, Exception):
                raise answer
            return httpx.Response(answer, json={"candidates": [{"content": {"parts": [{"text": model}]}}]})

        real = httpx.AsyncClient
        monkeypatch.setattr(module.httpx, "AsyncClient", lambda **kw: real(transport=httpx.MockTransport(reply), **kw))
        text, _ = asyncio.run(service._call_llm_with_usage("hi"))
        return text

    async def no_wait(_seconds):
        return None

    monkeypatch.setattr(module.asyncio, "sleep", no_wait)
    monkeypatch.setattr(settings, "AI_FALLBACK_MODELS", f"{LIGHT}, {LAST}")
    service = module.AIService()
    service.api_key, service.provider, service.model = "test-key", "gemini", MAIN
    return run, calls


@pytest.mark.parametrize("failure", [503, 500, 429, httpx.ReadTimeout("slow")])
def test_busy_model_hands_over_at_once(ask, failure):
    run, calls = ask
    assert run({MAIN: failure, LIGHT: 200}) == LIGHT
    assert calls == [MAIN, LIGHT]


def test_working_model_is_used_alone(ask):
    run, calls = ask
    assert run({MAIN: 200, LIGHT: 200}) == MAIN
    assert calls == [MAIN]


@pytest.mark.parametrize("refusal", [400, 403])
def test_refused_request_is_not_repeated(ask, refusal):
    run, calls = ask
    with pytest.raises(HTTPException):
        run({MAIN: refusal, LIGHT: 200})
    assert calls == [MAIN]


def test_second_model_busy_goes_to_the_third(ask):
    run, calls = ask
    assert run({MAIN: 429, LIGHT: 503, LAST: 200}) == LAST
    assert calls == [MAIN, LIGHT, LAST]


def test_all_busy_reports_the_error(ask):
    run, calls = ask
    with pytest.raises(HTTPException) as exc:
        run({MAIN: 503, LIGHT: 503, LAST: 503})
    assert exc.value.status_code == 502 and calls == [MAIN, LIGHT] + [LAST] * 3


def test_reply_in_several_parts_is_read_whole(monkeypatch):
    sent = []

    async def reply(request: httpx.Request) -> httpx.Response:
        sent.append(json.loads(request.content))
        parts = [{"text": "Let me think", "thought": True}, {"text": '{"questions": ["a",'}, {"text": ' "b"]}'}]
        return httpx.Response(200, json={"candidates": [{"content": {"parts": parts}}]})

    real = httpx.AsyncClient
    monkeypatch.setattr(module.httpx, "AsyncClient", lambda **kw: real(transport=httpx.MockTransport(reply), **kw))
    service = module.AIService()
    service.api_key, service.provider, service.model = "test-key", "gemini", MAIN
    parsed, _ = asyncio.run(service._call_llm_exam_safe_with_usage("hi", "json"))
    assert parsed == {"questions": ["a", "b"]}
    assert sent[0]["generationConfig"]["responseMimeType"] == "application/json"
