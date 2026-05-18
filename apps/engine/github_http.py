"""Shared GitHub HTTP helpers for spike and FastAPI scan paths."""

import asyncio
import time
from typing import Optional

import httpx

from app.errors import GitHubRateLimitError

RATE_LIMIT_RESET_THRESHOLD_SECONDS = 10
RATE_LIMIT_STATUS_CODES = {403, 429}
RETRYABLE_STATUS_CODES = {429, 502, 503, 504}


def seconds_until_rate_limit_reset(
    reset_header: Optional[str],
    *,
    now: Optional[int] = None,
) -> int:
    current = now if now is not None else int(time.time())
    reset_at = int(reset_header or "0")
    return max(0, reset_at - current)


def is_exhausted_rate_limit(resp: httpx.Response, *, now: Optional[int] = None) -> bool:
    if resp.status_code not in RATE_LIMIT_STATUS_CODES:
        return False
    if resp.headers.get("x-ratelimit-remaining") != "0":
        return False
    wait_seconds = seconds_until_rate_limit_reset(
        resp.headers.get("x-ratelimit-reset"),
        now=now,
    )
    return wait_seconds > RATE_LIMIT_RESET_THRESHOLD_SECONDS


def short_rate_limit_wait_seconds(resp: httpx.Response, *, now: Optional[int] = None) -> int:
    wait_seconds = seconds_until_rate_limit_reset(
        resp.headers.get("x-ratelimit-reset"),
        now=now,
    )
    return min(wait_seconds, RATE_LIMIT_RESET_THRESHOLD_SECONDS)


async def wait_for_rate_limit_retry(resp: httpx.Response, *, now: Optional[int] = None) -> None:
    await asyncio.sleep(short_rate_limit_wait_seconds(resp, now=now))


def raise_if_exhausted_rate_limit(resp: httpx.Response, *, now: Optional[int] = None) -> None:
    if is_exhausted_rate_limit(resp, now=now):
        raise GitHubRateLimitError()
