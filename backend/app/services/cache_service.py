from threading import Lock
import time
from typing import Any, Dict, Generic, Optional, Tuple, TypeVar

T = TypeVar("T")


class PublicTTLCache(Generic[T]):
    """Scoped TTL cache strictly for public, non-user-owned curated read-only data."""

    def __init__(self, ttl_seconds: int = 120, max_entries: int = 256) -> None:
        self.ttl_seconds = ttl_seconds
        self.max_entries = max_entries
        self._lock = Lock()
        self._store: Dict[str, Tuple[float, T]] = {}

    def get(self, key: str) -> Optional[T]:
        now = time.monotonic()
        with self._lock:
            entry = self._store.get(key)
            if not entry:
                return None
            expires_at, value = entry
            if now >= expires_at:
                del self._store[key]
                return None
            return value

    def set(self, key: str, value: T) -> None:
        now = time.monotonic()
        with self._lock:
            if len(self._store) >= self.max_entries:
                # Evict oldest entry deterministically
                oldest_key = min(self._store.items(), key=lambda kv: kv[1][0])[0]
                del self._store[oldest_key]
            self._store[key] = (now + self.ttl_seconds, value)

    def invalidate_all(self) -> None:
        with self._lock:
            self._store.clear()


curated_library_cache: PublicTTLCache[Any] = PublicTTLCache(ttl_seconds=120, max_entries=128)
