import asyncio
import ipaddress
from typing import Optional
from unittest.mock import AsyncMock, MagicMock, patch

import httpx
from fastapi.testclient import TestClient

from app.live_security_headers import (
    INCOMPLETE_REASON,
    check_live_security_headers,
    missing_security_headers,
)
from app.main import app

client = TestClient(app, raise_server_exceptions=False)

SCAN_BODY = {"repo_url": "https://github.com/acme/demo"}


def _headers_response(
    header_map: dict[str, str],
    *,
    status_code: int = 200,
) -> httpx.Response:
    request = httpx.Request("GET", "https://example.com")
    return httpx.Response(status_code, headers=header_map, request=request)


def _mock_client(response: httpx.Response) -> httpx.AsyncClient:
    mock_client = MagicMock(spec=httpx.AsyncClient)
    mock_client.get = AsyncMock(return_value=response)
    mock_client.aclose = AsyncMock()
    return mock_client


def test_missing_security_headers_detects_absent_values() -> None:
    headers = httpx.Headers({"x-frame-options": "DENY"})
    missing = missing_security_headers(headers)
    assert "content-security-policy" in missing
    assert "x-content-type-options" in missing
    assert "referrer-policy" in missing
    assert "x-frame-options" not in missing


def test_check_live_security_headers_no_finding_when_present() -> None:
    response = _headers_response(
        {
            "content-security-policy": "default-src 'self'",
            "x-frame-options": "DENY",
            "x-content-type-options": "nosniff",
            "referrer-policy": "strict-origin-when-cross-origin",
        },
    )
    result = asyncio.run(
        check_live_security_headers(
            "https://example.com",
            client=_mock_client(response),
        ),
    )

    assert result.finding is None
    assert result.scan_incomplete is False


def test_check_live_security_headers_finding_when_missing() -> None:
    response = _headers_response({"x-frame-options": "DENY"})
    result = asyncio.run(
        check_live_security_headers(
            "https://example.com",
            client=_mock_client(response),
        ),
    )

    assert result.finding is not None
    assert result.finding.check_id == "live_security_headers_missing"
    assert result.finding.severity == "warning"
    assert "content-security-policy" in result.finding.evidence[0]
    assert result.scan_incomplete is False


def test_check_live_security_headers_incomplete_on_timeout() -> None:
    mock_client = MagicMock(spec=httpx.AsyncClient)
    mock_client.get = AsyncMock(side_effect=httpx.TimeoutException("timed out"))
    mock_client.aclose = AsyncMock()

    result = asyncio.run(
        check_live_security_headers(
            "https://example.com",
            client=mock_client,
        ),
    )

    assert result.finding is None
    assert result.scan_incomplete is True
    assert result.incomplete_reason == INCOMPLETE_REASON


def _mock_ssrf(monkeypatch) -> None:
    monkeypatch.setattr(
        "app.deployed_url.resolve_host_ips",
        lambda _host, _port: [ipaddress.ip_address("93.184.216.34")],
    )


def _scan(deployed_url: Optional[str], monkeypatch) -> dict:
    _mock_ssrf(monkeypatch)
    body = {**SCAN_BODY}
    if deployed_url is not None:
        body["deployed_url"] = deployed_url

    with patch(
        "app.main.fetch_priority_files",
        new_callable=AsyncMock,
        return_value=("acme/demo", "main", [], []),
    ):
        response = client.post("/scan", json=body)

    assert response.status_code == 200
    return response.json()


def test_scan_marks_incomplete_when_live_headers_fail(monkeypatch) -> None:
    incomplete = MagicMock(
        finding=None,
        scan_incomplete=True,
        incomplete_reason=INCOMPLETE_REASON,
    )

    with patch(
        "app.main.check_live_security_headers",
        new_callable=AsyncMock,
        return_value=incomplete,
    ):
        body = _scan("https://example.com", monkeypatch)

    assert body["scan_incomplete"] is True
    assert body["incomplete_reason"] == INCOMPLETE_REASON


def test_scan_includes_headers_finding_from_live_check(monkeypatch) -> None:
    from app.live_security_headers import build_security_headers_finding

    finding = build_security_headers_finding(
        "https://example.com",
        ["referrer-policy"],
        status_code=200,
    )
    complete = MagicMock(
        finding=finding,
        scan_incomplete=False,
        incomplete_reason=None,
    )

    with patch(
        "app.main.check_live_security_headers",
        new_callable=AsyncMock,
        return_value=complete,
    ):
        body = _scan("https://example.com", monkeypatch)

    ids = [item["check_id"] for item in body["findings"]]
    assert "live_security_headers_missing" in ids
    assert body["scan_incomplete"] is False
