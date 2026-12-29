from collections import defaultdict, deque
import time
from typing import Deque, Dict
from fastapi import HTTPException, Request, status

from app.services.rate_limiter import extract_client_ip

_REQUEST_BUCKETS: Dict[str, Deque[float]] = defaultdict(deque)


def rate_limit(scope: str, max_requests: int = 20, window_seconds: int = 60):
    """Lightweight sliding-window rate limiter for auth endpoints."""

    def _dependency(request: Request) -> None:
        client_ip = extract_client_ip(request)
        key = f"{scope}:{client_ip}"
        now = time.monotonic()
        bucket = _REQUEST_BUCKETS[key]

        while bucket and (now - bucket[0]) > window_seconds:
            bucket.popleft()

        if len(bucket) >= max_requests:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Too many requests. Please try again shortly.",
            )

        bucket.append(now)

    return _dependency
