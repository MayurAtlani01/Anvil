from abc import ABC, abstractmethod
import asyncio
from collections import deque
from dataclasses import dataclass
import ipaddress
import math
import time
from typing import Deque, Dict, List, Optional, Tuple
from urllib.parse import urlparse
from fastapi import Depends, HTTPException, Request, Response, status

from app.core.config import settings
from app.core.security import hash_client_ip
from app.dependencies.studio_auth import get_optional_studio_user_id

# Atomic sliding-window Lua script for Redis ZSET: returns {allowed (1|0), remaining, reset_epoch_sec}
SLIDING_WINDOW_LUA = """
local key = KEYS[1]
local now_ms = tonumber(ARGV[1])
local window_ms = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
local member = ARGV[4]

local cutoff = now_ms - window_ms
redis.call('ZREMRANGEBYSCORE', key, '-inf', cutoff)
local current = redis.call('ZCARD', key)
if current >= limit then
  local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
  local oldest_ms = now_ms
  if #oldest >= 2 then
    oldest_ms = tonumber(oldest[2])
  end
  local reset_sec = math.ceil((oldest_ms + window_ms) / 1000)
  return {0, 0, reset_sec}
end

redis.call('ZADD', key, now_ms, member)
redis.call('PEXPIRE', key, window_ms + 1000)
local remaining = math.max(0, limit - (current + 1))
local reset_sec = math.ceil((now_ms + window_ms) / 1000)
return {1, remaining, reset_sec}
"""


@dataclass
class RateLimitResult:
    allowed: bool
    limit: int
    remaining: int
    reset_epoch: int
    retry_after: int


class RateLimiter(ABC):
    @abstractmethod
    async def check(self, key: str, limit: int, window_seconds: int) -> RateLimitResult:
        """Atomically evaluate and record one request against a rate limit policy."""

    @abstractmethod
    async def ping(self) -> bool:
        """Check backend health."""


class InMemoryRateLimiter(RateLimiter):
    """Thread/async-safe sliding-window limiter strictly for local dev & automated tests."""

    def __init__(self) -> None:
        self._buckets: Dict[str, Deque[float]] = {}
        self._lock = asyncio.Lock()

    async def check(self, key: str, limit: int, window_seconds: int) -> RateLimitResult:
        now = time.time()
        cutoff = now - float(window_seconds)
        async with self._lock:
            q = self._buckets.setdefault(key, deque())
            while q and q[0] <= cutoff:
                q.popleft()
            if len(q) >= limit:
                oldest = q[0]
                reset_epoch = int(math.ceil(oldest + window_seconds))
                retry_after = max(1, int(math.ceil(oldest + window_seconds - now)))
                return RateLimitResult(
                    allowed=False,
                    limit=limit,
                    remaining=0,
                    reset_epoch=reset_epoch,
                    retry_after=retry_after,
                )
            q.append(now)
            remaining = max(0, limit - len(q))
            reset_epoch = int(math.ceil(now + window_seconds))
            if len(self._buckets) > 256:
                self._prune_unlocked(now, window_seconds)
            return RateLimitResult(
                allowed=True,
                limit=limit,
                remaining=remaining,
                reset_epoch=reset_epoch,
                retry_after=0,
            )

    def _prune_unlocked(self, now: float, max_age_seconds: float) -> int:
        cutoff = now - float(max_age_seconds)
        stale_keys = []
        for k, q in self._buckets.items():
            while q and q[0] <= cutoff:
                q.popleft()
            if not q:
                stale_keys.append(k)
        for k in stale_keys:
            self._buckets.pop(k, None)
        return len(stale_keys)

    def prune_expired(self, max_age_seconds: float = 300.0) -> int:
        return self._prune_unlocked(time.time(), max_age_seconds)

    async def ping(self) -> bool:
        return True

    def clear(self) -> None:
        self._buckets.clear()


class _MinimalRespClient:
    """Pure-Python async RESP2 client for atomic Redis EVAL/PING when redis-py is unavailable."""

    def __init__(self, redis_url: str, timeout_sec: float = 2.0) -> None:
        self.redis_url = redis_url
        self.timeout_sec = timeout_sec

    async def _execute(self, *args: str) -> object:
        parsed = urlparse(self.redis_url)
        host = parsed.hostname or "127.0.0.1"
        port = parsed.port or 6379
        password = parsed.password
        db_num = 0
        if parsed.path and parsed.path.strip("/").isdigit():
            db_num = int(parsed.path.strip("/"))

        use_ssl = parsed.scheme == "rediss"
        reader, writer = await asyncio.wait_for(
            asyncio.open_connection(host, port, ssl=use_ssl),
            timeout=self.timeout_sec,
        )
        try:
            if password:
                await self._send_cmd(reader, writer, "AUTH", password)
            if db_num > 0:
                await self._send_cmd(reader, writer, "SELECT", str(db_num))
            return await self._send_cmd(reader, writer, *args)
        finally:
            writer.close()
            try:
                await writer.wait_closed()
            except Exception:
                pass

    async def _send_cmd(
        self,
        reader: asyncio.StreamReader,
        writer: asyncio.StreamWriter,
        *args: str,
    ) -> object:
        parts = [f"*{len(args)}\r\n".encode("ascii")]
        for arg in args:
            b = arg.encode("utf-8")
            parts.append(f"${len(b)}\r\n".encode("ascii") + b + b"\r\n")
        writer.write(b"".join(parts))
        await asyncio.wait_for(writer.drain(), timeout=self.timeout_sec)
        return await asyncio.wait_for(self._read_resp(reader), timeout=self.timeout_sec)

    async def _read_resp(self, reader: asyncio.StreamReader) -> object:
        line = await reader.readline()
        if not line:
            raise ConnectionError("Unexpected EOF from Redis")
        prefix = line[:1]
        body = line[1:-2]
        if prefix == b"+":
            return body.decode("utf-8", errors="replace")
        if prefix == b"-":
            raise RuntimeError(body.decode("utf-8", errors="replace"))
        if prefix == b":":
            return int(body)
        if prefix == b"$":
            length = int(body)
            if length == -1:
                return None
            data = await reader.readexactly(length + 2)
            return data[:-2].decode("utf-8", errors="replace")
        if prefix == b"*":
            count = int(body)
            if count == -1:
                return None
            return [await self._read_resp(reader) for _ in range(count)]
        raise ValueError("Unsupported RESP frame")

    async def ping(self) -> bool:
        res = await self._execute("PING")
        return res == "PONG"

    async def eval_sliding_window(
        self,
        key: str,
        now_ms: int,
        window_ms: int,
        limit: int,
        member: str,
    ) -> Tuple[int, int, int]:
        res = await self._execute(
            "EVAL",
            SLIDING_WINDOW_LUA,
            "1",
            key,
            str(now_ms),
            str(window_ms),
            str(limit),
            member,
        )
        if not isinstance(res, list) or len(res) < 3:
            raise RuntimeError("Invalid Redis EVAL response")
        return int(res[0]), int(res[1]), int(res[2])


class RedisRateLimiter(RateLimiter):
    """Distributed atomic Redis sliding-window limiter using Lua EVAL."""

    def __init__(self, redis_url: str) -> None:
        if not redis_url.strip():
            raise RuntimeError("REDIS_URL is empty for RedisRateLimiter")
        self.redis_url = redis_url
        self._resp_client = _MinimalRespClient(redis_url)
        self._redis_py = None
        try:
            import redis.asyncio as aioredis  # type: ignore[import-not-found]

            self._redis_py = aioredis.from_url(redis_url, decode_responses=True, socket_timeout=2.0)
        except ImportError:
            self._redis_py = None

    async def check(self, key: str, limit: int, window_seconds: int) -> RateLimitResult:
        now_ms = int(time.time() * 1000)
        window_ms = max(1, int(window_seconds)) * 1000
        member = f"{now_ms}:{id(key)}:{time.monotonic_ns()}"
        namespaced = f"anvil:rl:{key}"

        try:
            if self._redis_py is not None:
                res = await self._redis_py.eval(
                    SLIDING_WINDOW_LUA,
                    1,
                    namespaced,
                    now_ms,
                    window_ms,
                    limit,
                    member,
                )
                allowed_i, rem_i, reset_i = int(res[0]), int(res[1]), int(res[2])
            else:
                allowed_i, rem_i, reset_i = await self._resp_client.eval_sliding_window(
                    namespaced, now_ms, window_ms, limit, member
                )
        except Exception as exc:
            # Fail closed on Redis errors so distributed rate limiting is never silently bypassed
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Rate limiting service temporarily unavailable. Please retry shortly.",
            ) from exc

        now_sec = time.time()
        retry_after = max(1, int(math.ceil(reset_i - now_sec))) if allowed_i == 0 else 0
        return RateLimitResult(
            allowed=allowed_i == 1,
            limit=limit,
            remaining=rem_i,
            reset_epoch=reset_i,
            retry_after=retry_after,
        )

    async def ping(self) -> bool:
        try:
            if self._redis_py is not None:
                return bool(await self._redis_py.ping())
            return await self._resp_client.ping()
        except Exception:
            return False


_memory_limiter = InMemoryRateLimiter()
_redis_limiter: Optional[RedisRateLimiter] = None


def get_rate_limiter() -> RateLimiter:
    global _redis_limiter
    backend = (settings.RATE_LIMIT_BACKEND or "memory").strip().lower()
    if settings.is_production and backend != "redis":
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Production rate limiter misconfigured.",
        )
    if backend == "redis":
        if not settings.REDIS_URL.strip():
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Rate limiting service unavailable.",
            )
        if _redis_limiter is None or _redis_limiter.redis_url != settings.REDIS_URL:
            _redis_limiter = RedisRateLimiter(settings.REDIS_URL)
        return _redis_limiter
    return _memory_limiter


def get_policy_limit(policy: str) -> Tuple[int, int]:
    mapping = {
        "read": (settings.RATE_LIMIT_READ_PER_MIN, 60),
        "ai": (settings.RATE_LIMIT_AI_PER_MIN, 60),
        "upload": (settings.RATE_LIMIT_UPLOAD_PER_MIN, 60),
        "auth": (settings.RATE_LIMIT_AUTH_PER_MIN, 60),
    }
    return mapping.get(policy, (settings.RATE_LIMIT_READ_PER_MIN, 60))


def _ip_in_trusted_proxies(peer_ip: str, trusted_proxies: List[str]) -> bool:
    if not peer_ip or not trusted_proxies:
        return False
    for entry in trusted_proxies:
        if peer_ip == entry:
            return True
        try:
            net = ipaddress.ip_network(entry, strict=False)
            if ipaddress.ip_address(peer_ip) in net:
                return True
        except ValueError:
            continue
    return False


def extract_client_ip(request: Request, trusted_proxies: Optional[List[str]] = None) -> str:
    """Resolve client IP from X-Forwarded-For ONLY when peer is an explicitly configured proxy."""
    if settings.VERCEL == "1":
        # Vercel overwrites this header on every request, so a client cannot choose its value.
        real_ip = (request.headers.get("x-real-ip") or "").strip()
        if real_ip:
            return real_ip
    peer = request.client.host if request.client else "unknown"
    proxies = trusted_proxies if trusted_proxies is not None else list(settings.RATE_LIMIT_TRUSTED_PROXIES or [])
    if not _ip_in_trusted_proxies(peer, proxies):
        return peer

    xff = (request.headers.get("x-forwarded-for") or "").strip()
    if not xff:
        return peer
    hops = [h.strip() for h in xff.split(",") if h.strip()]
    for hop in reversed(hops):
        if not _ip_in_trusted_proxies(hop, proxies):
            return hop
    return hops[0] if hops else peer


def rate_limit(policy: str):
    """FastAPI dependency enforcing endpoint-specific limits by verified user_id or hashed client IP."""

    async def _enforce(
        request: Request,
        response: Response,
        user_id: Optional[str] = Depends(get_optional_studio_user_id),
    ) -> None:
        if not settings.RATE_LIMIT_ENABLED:
            return

        limit, window = get_policy_limit(policy)
        client_host = extract_client_ip(request)
        identity = f"usr:{user_id}" if user_id else f"ip:{hash_client_ip(client_host)}"
        limiter = get_rate_limiter()
        result = await limiter.check(f"{policy}:{identity}", limit=limit, window_seconds=window)

        response.headers["X-RateLimit-Limit"] = str(result.limit)
        response.headers["X-RateLimit-Remaining"] = str(result.remaining)
        response.headers["X-RateLimit-Reset"] = str(result.reset_epoch)

        if not result.allowed:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=f"Rate limit exceeded for {policy} requests. Please retry after {result.retry_after}s.",
                headers={
                    "Retry-After": str(result.retry_after),
                    "X-RateLimit-Limit": str(result.limit),
                    "X-RateLimit-Remaining": "0",
                    "X-RateLimit-Reset": str(result.reset_epoch),
                },
            )

    return _enforce
