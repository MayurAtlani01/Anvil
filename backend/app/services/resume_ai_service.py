import json
import logging
import math
import time
from typing import Any, Dict, Optional
import httpx

from app.core.config import settings

logger = logging.getLogger(__name__)

GEMINI_API_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/models"
DEFAULT_CONNECT_TIMEOUT_SECONDS = 10.0
DEFAULT_READ_TIMEOUT_SECONDS = 120.0
DEFAULT_WRITE_TIMEOUT_SECONDS = 15.0
DEFAULT_POOL_TIMEOUT_SECONDS = 10.0
DEFAULT_TIMEOUT = httpx.Timeout(
    connect=DEFAULT_CONNECT_TIMEOUT_SECONDS,
    read=DEFAULT_READ_TIMEOUT_SECONDS,
    write=DEFAULT_WRITE_TIMEOUT_SECONDS,
    pool=DEFAULT_POOL_TIMEOUT_SECONDS,
)
DEFAULT_MAX_OUTPUT_TOKENS = 16384
DEFAULT_TEMPERATURE = 0.1
DEFAULT_THINKING_LEVEL = "LOW"

_SAFETY_FINISH_REASONS = frozenset(
    {
        "SAFETY",
        "RECITATION",
        "BLOCKLIST",
        "PROHIBITED_CONTENT",
        "SPII",
    }
)


class ResumeAIServiceError(Exception):
    """Base controlled error for Resume ATS AI transport and response failures."""

    def __init__(self, message: str, status_code: int = 502) -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code


class ResumeAIConfigurationError(ResumeAIServiceError):
    """Raised when Resume AI credentials or provider configuration are invalid."""

    def __init__(self, message: str) -> None:
        super().__init__(message, status_code=503)


class ResumeAITimeoutError(ResumeAIServiceError):
    """Raised when the upstream Gemini request times out."""

    def __init__(self, message: str = "Resume AI request timed out. Please try again.") -> None:
        super().__init__(message, status_code=504)


class ResumeAIRateLimitError(ResumeAIServiceError):
    """Raised when the upstream Gemini provider rate-limits or exhausts quota."""

    def __init__(
        self,
        message: str = "Resume AI service is temporarily unavailable due to rate limits. Please try again shortly.",
    ) -> None:
        super().__init__(message, status_code=503)


class ResumeAIUpstreamError(ResumeAIServiceError):
    """Raised on upstream connection failures or non-200 HTTP responses."""

    def __init__(self, message: str = "Resume AI provider request failed.") -> None:
        super().__init__(message, status_code=502)


class ResumeAIResponseError(ResumeAIServiceError):
    """Raised when the provider response is blocked, truncated, empty, or invalid JSON."""

    def __init__(self, message: str) -> None:
        super().__init__(message, status_code=502)


class ResumeAIService:
    """Dedicated stateless Gemini structured-output transport for Resume ATS."""

    def __init__(
        self,
        *,
        api_key: Optional[str] = None,
        provider: Optional[str] = None,
        model: Optional[str] = None,
        timeout: Optional[httpx.Timeout] = None,
        read_timeout_seconds: Optional[float] = None,
        max_output_tokens: Optional[int] = None,
        temperature: float = DEFAULT_TEMPERATURE,
        thinking_level: Optional[str] = None,
        http_client: Optional[httpx.AsyncClient] = None,
    ) -> None:
        self.api_key = settings.RESUME_AI_API_KEY if api_key is None else api_key
        self.provider = (settings.RESUME_AI_PROVIDER if provider is None else provider).strip().lower()
        self.model = (settings.RESUME_AI_MODEL if model is None else model).strip()

        raw_read_timeout = (
            settings.RESUME_AI_READ_TIMEOUT_SECONDS
            if read_timeout_seconds is None
            else read_timeout_seconds
        )
        self._explicit_timeout = timeout
        self.read_timeout_seconds = raw_read_timeout
        if timeout is not None:
            self.timeout = timeout
        elif (
            not isinstance(raw_read_timeout, bool)
            and isinstance(raw_read_timeout, (int, float))
            and math.isfinite(raw_read_timeout)
            and raw_read_timeout > 0
        ):
            self.timeout = httpx.Timeout(
                connect=DEFAULT_CONNECT_TIMEOUT_SECONDS,
                read=float(raw_read_timeout),
                write=DEFAULT_WRITE_TIMEOUT_SECONDS,
                pool=DEFAULT_POOL_TIMEOUT_SECONDS,
            )
        else:
            # Deferred to _validate_config() so Settings/constructor errors remain clean ResumeAIConfigurationError
            self.timeout = DEFAULT_TIMEOUT

        self.max_output_tokens = (
            settings.RESUME_AI_MAX_OUTPUT_TOKENS
            if max_output_tokens is None
            else max_output_tokens
        )
        self.temperature = temperature
        self.thinking_level = (
            DEFAULT_THINKING_LEVEL if thinking_level is None else thinking_level.strip().upper()
        )
        self._http_client = http_client

    def _validate_config(self) -> None:
        if not self.api_key or not self.api_key.strip():
            raise ResumeAIConfigurationError(
                "Resume ATS AI service is not configured. Provide RESUME_AI_API_KEY."
            )
        if self.provider != "gemini":
            raise ResumeAIConfigurationError(
                f"Unsupported Resume ATS AI provider: '{self.provider}'."
            )
        if not self.model:
            raise ResumeAIConfigurationError(
                "Resume ATS AI model is not configured. Provide RESUME_AI_MODEL."
            )
        if (
            isinstance(self.max_output_tokens, bool)
            or not isinstance(self.max_output_tokens, int)
            or self.max_output_tokens <= 0
        ):
            raise ResumeAIConfigurationError(
                "Resume ATS AI max output tokens must be a positive integer."
            )
        if self._explicit_timeout is None:
            if (
                isinstance(self.read_timeout_seconds, bool)
                or not isinstance(self.read_timeout_seconds, (int, float))
                or not math.isfinite(self.read_timeout_seconds)
                or self.read_timeout_seconds <= 0
            ):
                raise ResumeAIConfigurationError(
                    "Resume ATS AI read timeout must be a positive number of seconds."
                )
        else:
            read_val = self._explicit_timeout.read
            if read_val is not None and (
                not math.isfinite(read_val) or read_val <= 0
            ):
                raise ResumeAIConfigurationError(
                    "Resume ATS AI read timeout must be a positive number of seconds."
                )

    def _build_endpoint(self) -> str:
        return f"{GEMINI_API_BASE_URL}/{self.model}:generateContent"

    def _build_payload(
        self,
        prompt: str,
        response_schema: Dict[str, Any],
        system_instruction: Optional[str],
    ) -> Dict[str, Any]:
        payload: Dict[str, Any] = {
            "contents": [
                {
                    "role": "user",
                    "parts": [{"text": prompt}],
                }
            ],
            "generationConfig": {
                "responseMimeType": "application/json",
                "responseSchema": response_schema,
                "temperature": self.temperature,
                "maxOutputTokens": self.max_output_tokens,
                "thinkingConfig": {
                    "thinkingLevel": self.thinking_level,
                },
            },
        }
        if system_instruction and system_instruction.strip():
            payload["systemInstruction"] = {
                "parts": [{"text": system_instruction.strip()}]
            }
        return payload

    def _log_provider_diagnostics(
        self,
        data: Any,
        *,
        elapsed_ms: Optional[float] = None,
    ) -> None:
        """Log safe token-usage and finish metadata without candidate content, prompts, or secrets."""
        if not isinstance(data, dict):
            return
        candidates = data.get("candidates")
        first_candidate = (
            candidates[0]
            if isinstance(candidates, list) and candidates and isinstance(candidates[0], dict)
            else {}
        )
        usage = data.get("usageMetadata")
        usage_dict = usage if isinstance(usage, dict) else {}

        logger.info(
            "Resume AI response metadata: finishReason=%s promptTokenCount=%s "
            "candidatesTokenCount=%s thoughtsTokenCount=%s totalTokenCount=%s "
            "modelVersion=%s responseId=%s elapsedMs=%s",
            first_candidate.get("finishReason"),
            usage_dict.get("promptTokenCount"),
            usage_dict.get("candidatesTokenCount"),
            usage_dict.get("thoughtsTokenCount"),
            usage_dict.get("totalTokenCount"),
            data.get("modelVersion"),
            data.get("responseId"),
            elapsed_ms,
        )

    def _extract_structured_json(
        self,
        data: Any,
        *,
        elapsed_ms: Optional[float] = None,
    ) -> Dict[str, Any]:
        self._log_provider_diagnostics(data, elapsed_ms=elapsed_ms)
        if not isinstance(data, dict):
            raise ResumeAIResponseError("Unexpected provider response structure.")

        prompt_feedback = data.get("promptFeedback")
        if isinstance(prompt_feedback, dict):
            block_reason = prompt_feedback.get("blockReason")
            if block_reason and block_reason != "BLOCK_REASON_UNSPECIFIED":
                raise ResumeAIResponseError(
                    "Resume AI request was blocked by provider safety filters."
                )

        candidates = data.get("candidates")
        if not isinstance(candidates, list) or not candidates:
            raise ResumeAIResponseError("Resume AI response contained no candidates.")

        candidate = candidates[0]
        if not isinstance(candidate, dict):
            raise ResumeAIResponseError("Unexpected candidate structure in Resume AI response.")

        finish_reason = candidate.get("finishReason")
        if finish_reason in _SAFETY_FINISH_REASONS:
            raise ResumeAIResponseError(
                "Resume AI response was blocked by provider safety policies."
            )
        if finish_reason == "MAX_TOKENS":
            raise ResumeAIResponseError(
                "Resume AI response was incomplete due to output token limits."
            )

        content = candidate.get("content")
        if not isinstance(content, dict):
            raise ResumeAIResponseError("Resume AI response contained no content.")

        parts = content.get("parts")
        if not isinstance(parts, list) or not parts:
            raise ResumeAIResponseError("Resume AI response contained no text parts.")

        text_chunks = [
            part["text"]
            for part in parts
            if isinstance(part, dict) and isinstance(part.get("text"), str)
        ]
        combined_text = "".join(text_chunks).strip()
        if not combined_text:
            raise ResumeAIResponseError("Resume AI returned an empty response.")

        try:
            parsed = json.loads(combined_text)
        except json.JSONDecodeError:
            raise ResumeAIResponseError("Resume AI returned invalid JSON.")

        if not isinstance(parsed, dict):
            raise ResumeAIResponseError("Resume AI structured output must be a JSON object.")

        return parsed

    async def generate_structured_json(
        self,
        prompt: str,
        response_schema: Dict[str, Any],
        system_instruction: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Send a single stateless structured-JSON request to Gemini and return parsed dict."""
        self._validate_config()

        if not prompt or not prompt.strip():
            raise ResumeAIResponseError("Prompt must not be empty.")

        url = self._build_endpoint()
        headers = {
            "Content-Type": "application/json",
            "x-goog-api-key": self.api_key.strip(),
        }
        payload = self._build_payload(prompt, response_schema, system_instruction)

        started_at = time.monotonic()
        try:
            if self._http_client is not None:
                response = await self._http_client.post(
                    url, headers=headers, json=payload, timeout=self.timeout
                )
            else:
                async with httpx.AsyncClient(timeout=self.timeout) as client:
                    response = await client.post(url, headers=headers, json=payload)
        except httpx.TimeoutException as exc:
            elapsed_ms = round((time.monotonic() - started_at) * 1000.0, 1)
            logger.warning(
                "Resume AI request failed: errorClass=TIMEOUT timeoutType=%s elapsedMs=%.1f readTimeoutSec=%s",
                type(exc).__name__,
                elapsed_ms,
                self.timeout.read,
            )
            raise ResumeAITimeoutError() from exc
        except httpx.RequestError as exc:
            elapsed_ms = round((time.monotonic() - started_at) * 1000.0, 1)
            logger.warning(
                "Resume AI request failed: errorClass=UPSTREAM_CONNECTION errorType=%s elapsedMs=%.1f",
                type(exc).__name__,
                elapsed_ms,
            )
            raise ResumeAIUpstreamError("Unable to connect to Resume AI provider.") from exc

        elapsed_ms = round((time.monotonic() - started_at) * 1000.0, 1)
        if response.status_code == 429:
            logger.warning(
                "Resume AI request failed: errorClass=RATE_LIMIT statusCode=429 elapsedMs=%.1f",
                elapsed_ms,
            )
            raise ResumeAIRateLimitError()
        if response.status_code != 200:
            logger.warning(
                "Resume AI request failed: errorClass=UPSTREAM_HTTP statusCode=%s elapsedMs=%.1f",
                response.status_code,
                elapsed_ms,
            )
            raise ResumeAIUpstreamError(
                f"Resume AI provider returned HTTP {response.status_code}."
            )

        try:
            raw_json = response.json()
        except ValueError:
            raise ResumeAIResponseError("Resume AI provider returned non-JSON HTTP body.")

        return self._extract_structured_json(raw_json, elapsed_ms=elapsed_ms)
