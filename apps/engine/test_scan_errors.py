from unittest.mock import AsyncMock, patch

import pytest
from fastapi.testclient import TestClient

from app.errors import (
    GitHubFetchError,
    GitHubRateLimitError,
    NoPriorityFilesError,
    RepoNotFoundError,
)
from app.main import app

client = TestClient(app, raise_server_exceptions=False)

SCAN_BODY = {"repo_url": "https://github.com/acme/demo"}


@pytest.mark.parametrize(
    ("exc", "status_code", "error_code"),
    [
        (ValueError("internal parse detail"), 400, "invalid_repo_url"),
        (RepoNotFoundError(), 404, "repo_not_found"),
        (GitHubRateLimitError(), 429, "github_rate_limited"),
        (GitHubFetchError(), 502, "github_fetch_failed"),
        (NoPriorityFilesError(), 400, "no_priority_files"),
    ],
)
def test_scan_structured_errors(
    exc: Exception,
    status_code: int,
    error_code: str,
) -> None:
    with patch(
        "app.main.fetch_priority_files",
        new_callable=AsyncMock,
        side_effect=exc,
    ):
        response = client.post("/scan", json=SCAN_BODY)

    assert response.status_code == status_code
    detail = response.json()["detail"]
    assert detail["code"] == error_code
    assert "message" in detail
    assert "internal parse detail" not in response.text


def test_scan_unexpected_error_returns_generic_500() -> None:
    with patch(
        "app.main.fetch_priority_files",
        new_callable=AsyncMock,
        side_effect=RuntimeError("secret-token-abc"),
    ):
        response = client.post("/scan", json=SCAN_BODY)

    assert response.status_code == 500
    detail = response.json()["detail"]
    assert detail["code"] == "internal_error"
    assert "secret-token-abc" not in response.text
