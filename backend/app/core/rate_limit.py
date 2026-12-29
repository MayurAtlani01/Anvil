from fastapi import HTTPException, Request, status

from app.core.security import hash_client_ip
from app.services.rate_limiter import extract_client_ip, get_rate_limiter


def rate_limit(scope: str, max_requests: int = 20, window_seconds: int = 60):
    """Limit per client IP for auth endpoints, shared by all server instances through Redis."""

    async def _dependency(request: Request) -> None:
        key = f"{scope}:ip:{hash_client_ip(extract_client_ip(request))}"
        result = await get_rate_limiter().check(key, limit=max_requests, window_seconds=window_seconds)
        if not result.allowed:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Too many requests. Please try again shortly.",
                headers={"Retry-After": str(result.retry_after)},
            )

    return _dependency
