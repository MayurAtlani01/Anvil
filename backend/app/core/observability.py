from contextvars import ContextVar
import json
import logging
import re
import time
from threading import Lock
from typing import Dict
import uuid
from fastapi import Request, Response
from starlette.middleware.base import BaseHTTPMiddleware

from app.core.config import settings

request_id_ctx: ContextVar[str] = ContextVar("anvil_request_id", default="-")

_REDACT_PATTERNS = [
    re.compile(r"(postgresql(?:\+\w+)?://[^:\s]+:)[^@\s]+(@)", re.IGNORECASE),
    re.compile(r"(Bearer\s+)[A-Za-z0-9._-]+", re.IGNORECASE),
    re.compile(r"(AIza[0-9A-Za-z\-_]{10,}|sk-[A-Za-z0-9\-_]{10,})"),
]


def redact_sensitive(msg: str) -> str:
    clean = msg
    for pat in _REDACT_PATTERNS:
        clean = pat.sub(r"\1***REDACTED***" if pat.groups >= 1 else "***REDACTED***", clean)
    return clean


class JsonStructuredFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        payload = {
            "ts": self.formatTime(record, "%Y-%m-%dT%H:%M:%SZ"),
            "level": record.levelname,
            "logger": record.name,
            "requestId": request_id_ctx.get("-"),
            "msg": redact_sensitive(record.getMessage()),
        }
        return json.dumps(payload, ensure_ascii=True)


def configure_logging() -> None:
    root = logging.getLogger("anvil")
    level = getattr(logging, (settings.LOG_LEVEL or "INFO").upper(), logging.INFO)
    root.setLevel(level)
    if not root.handlers:
        handler = logging.StreamHandler()
        handler.setFormatter(JsonStructuredFormatter())
        root.addHandler(handler)
    # httpx logs full URLs at INFO, and signed storage URLs must not reach the logs.
    logging.getLogger("httpx").setLevel(logging.WARNING)


class _MetricsStore:
    def __init__(self) -> None:
        self._lock = Lock()
        self.counters: Dict[str, int] = {
            "http_requests_total": 0,
            "http_errors_5xx_total": 0,
            "rate_limit_429_total": 0,
            "ai_calls_total": 0,
            "ai_failures_total": 0,
            "ai_fallbacks_total": 0,
            "pdf_parses_total": 0,
            "jobs_completed_total": 0,
            "jobs_failed_total": 0,
        }
        self.latency_sum_ms: Dict[str, float] = {
            "http_request": 0.0,
            "ai_call": 0.0,
            "pdf_parse": 0.0,
        }
        self.latency_count: Dict[str, int] = {
            "http_request": 0,
            "ai_call": 0,
            "pdf_parse": 0,
        }

    def inc(self, name: str, amount: int = 1) -> None:
        with self._lock:
            self.counters[name] = self.counters.get(name, 0) + amount

    def observe(self, metric: str, ms: float) -> None:
        with self._lock:
            self.latency_sum_ms[metric] = self.latency_sum_ms.get(metric, 0.0) + max(0.0, ms)
            self.latency_count[metric] = self.latency_count.get(metric, 0) + 1

    def render_prometheus(self) -> str:
        with self._lock:
            lines = []
            for k, v in sorted(self.counters.items()):
                lines.append(f"# TYPE anvil_{k} counter")
                lines.append(f"anvil_{k} {v}")
            for k in sorted(self.latency_sum_ms):
                lines.append(f"# TYPE anvil_{k}_duration_ms_sum counter")
                lines.append(f"anvil_{k}_duration_ms_sum {self.latency_sum_ms[k]:.2f}")
                lines.append(f"anvil_{k}_duration_ms_count {self.latency_count.get(k, 0)}")
            return "\n".join(lines) + "\n"


metrics = _MetricsStore()
logger = logging.getLogger("anvil.http")


class _PayloadTooLargeError(Exception):
    """Internal signal raised immediately when streamed request bytes exceed MAX_REQUEST_BODY_BYTES."""


class RequestHardeningMiddleware(BaseHTTPMiddleware):
    """Correlates request IDs, enforces size cap, adds security headers, and records telemetry."""

    async def dispatch(self, request: Request, call_next) -> Response:
        req_id = (request.headers.get("X-Request-ID") or "").strip()[:64] or uuid.uuid4().hex[:16]
        token = request_id_ctx.set(req_id)
        start = time.perf_counter()

        content_len = request.headers.get("content-length")
        if content_len and content_len.isdigit() and int(content_len) > settings.MAX_REQUEST_BODY_BYTES:
            request_id_ctx.reset(token)
            return Response(
                content=json.dumps({"detail": "Request payload exceeds maximum allowed size."}),
                status_code=413,
                media_type="application/json",
                headers={"X-Request-ID": req_id},
            )

        orig_receive = request._receive
        bytes_seen = 0

        async def _limited_receive():
            nonlocal bytes_seen
            message = await orig_receive()
            if message.get("type") == "http.request":
                chunk = message.get("body") or b""
                bytes_seen += len(chunk)
                if bytes_seen > settings.MAX_REQUEST_BODY_BYTES:
                    raise _PayloadTooLargeError()
            return message

        request._receive = _limited_receive

        try:
            response = await call_next(request)
        except _PayloadTooLargeError:
            request_id_ctx.reset(token)
            return Response(
                content=json.dumps({"detail": "Request payload exceeds maximum allowed size."}),
                status_code=413,
                media_type="application/json",
                headers={"X-Request-ID": req_id},
            )
        except Exception:
            metrics.inc("http_requests_total")
            metrics.inc("http_errors_5xx_total")
            request_id_ctx.reset(token)
            raise

        duration_ms = (time.perf_counter() - start) * 1000.0
        metrics.inc("http_requests_total")
        metrics.observe("http_request", duration_ms)
        if response.status_code == 429:
            metrics.inc("rate_limit_429_total")
        elif response.status_code >= 500:
            metrics.inc("http_errors_5xx_total")

        response.headers["X-Request-ID"] = req_id
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        if request.url.path.startswith("/api/studio"):
            response.headers["Cache-Control"] = "no-store"

        logger.info(
            "%s %s status=%d duration_ms=%.2f",
            request.method,
            request.url.path,
            response.status_code,
            duration_ms,
        )
        request_id_ctx.reset(token)
        return response
