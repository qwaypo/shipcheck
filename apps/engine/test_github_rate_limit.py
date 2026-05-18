import asyncio
from unittest.mock import AsyncMock, MagicMock

import pytest

from app.errors import GitHubFetchError, GitHubRateLimitError
from github_http import (
    is_exhausted_rate_limit,
    seconds_until_rate_limit_reset,
    short_rate_limit_wait_seconds,
)
from spike_scan import fetch_with_retry


def test_seconds_until_rate_limit_reset() -> None:
    assert seconds_until_rate_limit_reset("1100", now=1000) == 100
    assert seconds_until_rate_limit_reset(None, now=1000) == 0


def test_is_exhausted_rate_limit_when_reset_far() -> None:
    resp = MagicMock(
        status_code=403,
        headers={"x-ratelimit-remaining": "0", "x-ratelimit-reset": "2000"},
    )
    assert is_exhausted_rate_limit(resp, now=1000) is True


def test_short_rate_limit_wait_caps_at_threshold() -> None:
    resp = MagicMock(
        status_code=429,
        headers={"x-ratelimit-remaining": "0", "x-ratelimit-reset": "1020"},
    )
    assert short_rate_limit_wait_seconds(resp, now=1000) == 10


def test_fetch_with_retry_raises_when_reset_far(monkeypatch) -> None:
    monkeypatch.setattr("github_http.time.time", lambda: 1000)

    resp = MagicMock(
        status_code=403,
        headers={"x-ratelimit-remaining": "0", "x-ratelimit-reset": "2000"},
    )
    client = AsyncMock()
    client.get = AsyncMock(return_value=resp)

    with pytest.raises(GitHubRateLimitError):
        asyncio.run(fetch_with_retry(client, "https://api.github.com/repos/o/r"))


def test_fetch_with_retry_waits_and_retries_on_short_reset(monkeypatch) -> None:
    monkeypatch.setattr("github_http.time.time", lambda: 1000)
    sleep_calls: list[float] = []

    async def record_sleep(seconds: float) -> None:
        sleep_calls.append(seconds)

    monkeypatch.setattr("spike_scan.asyncio.sleep", record_sleep)

    limited = MagicMock(
        status_code=429,
        headers={"x-ratelimit-remaining": "0", "x-ratelimit-reset": "1005"},
    )
    ok = MagicMock(status_code=200, headers={})
    client = AsyncMock()
    client.get = AsyncMock(side_effect=[limited, ok])

    result = asyncio.run(
        fetch_with_retry(client, "https://api.github.com/repos/o/r"),
    )

    assert result.status_code == 200
    assert sleep_calls == [5]


def test_fetch_with_retry_bounded_attempts_on_rate_limit(monkeypatch) -> None:
    monkeypatch.setattr("github_http.time.time", lambda: 1000)
    monkeypatch.setattr("spike_scan.asyncio.sleep", AsyncMock())

    limited = MagicMock(
        status_code=403,
        headers={"x-ratelimit-remaining": "0", "x-ratelimit-reset": "1005"},
    )
    client = AsyncMock()
    client.get = AsyncMock(return_value=limited)

    with pytest.raises(GitHubRateLimitError):
        asyncio.run(
            fetch_with_retry(
                client,
                "https://api.github.com/repos/o/r",
                max_attempts=3,
            ),
        )

    assert client.get.await_count == 3


def test_fetch_with_retry_stops_after_max_attempts() -> None:
    resp = MagicMock(status_code=503, headers={})
    client = AsyncMock()
    client.get = AsyncMock(return_value=resp)

    result = asyncio.run(
        fetch_with_retry(
            client,
            "https://api.github.com/repos/o/r",
            max_attempts=3,
        ),
    )

    assert result.status_code == 503
    assert client.get.await_count == 3
