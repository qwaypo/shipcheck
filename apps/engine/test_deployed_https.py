import ipaddress
from typing import Optional
from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient

from app.deployed_https import check_deployed_https
from app.main import app

client = TestClient(app, raise_server_exceptions=False)

SCAN_BODY = {"repo_url": "https://github.com/acme/demo"}


def _mock_fetch(monkeypatch) -> None:
    monkeypatch.setattr(
        "app.deployed_url.resolve_host_ips",
        lambda _host, _port: [ipaddress.ip_address("93.184.216.34")],
    )


def test_check_deployed_https_finding_for_http() -> None:
    finding = check_deployed_https("http://example.com")

    assert finding is not None
    assert finding.check_id == "deployed_url_not_https"
    assert finding.severity == "high"
    assert finding.confidence == "high"
    assert "http://example.com" in finding.evidence[0]


def test_check_deployed_https_no_finding_for_https() -> None:
    assert check_deployed_https("https://example.com") is None


def _scan_with_deployed_url(deployed_url: Optional[str], monkeypatch) -> dict:
    _mock_fetch(monkeypatch)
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


def test_scan_http_deployed_url_adds_https_finding(monkeypatch) -> None:
    body = _scan_with_deployed_url("http://example.com", monkeypatch)
    ids = [f["check_id"] for f in body["findings"]]
    assert "deployed_url_not_https" in ids


def test_scan_https_deployed_url_has_no_https_finding(monkeypatch) -> None:
    body = _scan_with_deployed_url("https://example.com", monkeypatch)
    ids = [f["check_id"] for f in body["findings"]]
    assert "deployed_url_not_https" not in ids


def test_scan_without_deployed_url_has_no_https_finding(monkeypatch) -> None:
    body = _scan_with_deployed_url(None, monkeypatch)
    ids = [f["check_id"] for f in body["findings"]]
    assert "deployed_url_not_https" not in ids


def test_scan_invalid_deployed_url_still_rejected(monkeypatch) -> None:
    _mock_fetch(monkeypatch)
    with patch("app.main.fetch_priority_files", new_callable=AsyncMock) as fetch_mock:
        response = client.post(
            "/scan",
            json={**SCAN_BODY, "deployed_url": "http://127.0.0.1"},
        )

    assert response.status_code == 400
    assert response.json()["detail"]["code"] == "invalid_deployed_url"
    fetch_mock.assert_not_called()
