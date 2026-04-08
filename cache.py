"""
Simple in-memory cache for ROAST LAB.

Provides TTL-based caching without external dependencies (no Redis needed).
Ideal for dashboard stats, ticker data, and other frequently read endpoints.
"""
import logging
import threading
import time
from typing import Any, Optional

logger = logging.getLogger("roastlab.cache")

_store: dict[str, dict[str, Any]] = {}
_lock = threading.Lock()


def cache_get(key: str) -> Optional[Any]:
    """Get cached value if it exists and hasn't expired."""
    with _lock:
        entry = _store.get(key)
        if entry is None:
            return None
        if time.time() > entry["expires"]:
            del _store[key]
            return None
        return entry["value"]


def cache_set(key: str, value: Any, ttl: int = 60) -> None:
    """Store a value in cache with TTL (seconds)."""
    with _lock:
        _store[key] = {
            "value": value,
            "expires": time.time() + ttl,
        }


def cache_delete(key: str) -> None:
    """Remove a specific key from cache."""
    with _lock:
        _store.pop(key, None)


def cache_invalidate(prefix: str) -> None:
    """Remove all keys matching a prefix (e.g., 'dashboard:')."""
    with _lock:
        keys = [k for k in _store if k.startswith(prefix)]
        for k in keys:
            del _store[k]
    if keys:
        logger.debug("Cache invalidated: %d keys with prefix '%s'", len(keys), prefix)


def cache_clear() -> None:
    """Clear entire cache."""
    with _lock:
        _store.clear()
    logger.info("Cache cleared")
