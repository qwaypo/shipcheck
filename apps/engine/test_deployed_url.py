import ipaddress
from unittest.mock import AsyncMock, patch

import pytest
from fastapi.testclient import TestClient

from app.deployed_url import validate_deployed_url
from app.errors import InvalidDeployedUrlError
from app.main import app

client = TestClient(app, raise_server_exceptions=False)


@pytest.mark.parametrize(
    "url",
    [
        "https://example.com",
        "http://my-app.vercel.app",
        "https://example.com/path?q=1",
        "http://8.8.8.8",
    ],
)
def test_validate_deployed_url_accepts_public_urls(url: str, monkeypatch) -> None:
    monkeypatch.setattr(
        "app.deployed_url.resolve_host_ips",
        lambda _host, _port: [ipaddress.ip_address("93.184.216.34")],
    )
    validate_deployed_url(url)


@pytest.mark.parametrize(
    "url",
    [
        "ftp://example.com",
        "javascript:alert(1)",
        "http://localhost",
        "http://LOCALHOST",
        "http://127.0.0.1",
        "http://0.0.0.0",
        "http://10.0.0.1",
        "http://172.16.0.1",
        "http://192.168.1.1",
        "http://169.254.169.254",
        "http://[::1]",
        "http://[fe80::1]",
        "http://user:pass@example.com",
        "https://secret:token@example.com",
        "",
        "not-a-url",
    ],
)
def test_validate_deployed_url_rejects_blocked_urls(url: str) -> None:
    with pytest.raises(InvalidDeployedUrlError):
        validate_deployed_url(url)


def test_validate_deployed_url_rejects_dns_to_private_ip(monkeypatch) -> None:
    monkeypatch.setattr(
        "app.deployed_url.resolve_host_ips",
        lambda _host, _port: [ipaddress.ip_address("10.0.0.5")],
    )

    with pytest.raises(InvalidDeployedUrlError):
        validate_deployed_url("https://evil.example")


def test_scan_rejects_blocked_deployed_url_before_fetch() -> None:
    with patch(
        "app.main.fetch_priority_files",
        new_callable=AsyncMock,
    ) as fetch_mock:
        response = client.post(
            "/scan",
            json={
                "repo_url": "https://github.com/acme/demo",
                "deployed_url": "http://127.0.0.1",
            },
        )

    assert response.status_code == 400
    assert response.json()["detail"]["code"] == "invalid_deployed_url"
    fetch_mock.assert_not_called()
