from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient

from app.main import app
from conftest import load_local_fixture

client = TestClient(app)


def test_health() -> None:
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"ok": True}


def test_version_default_build(monkeypatch) -> None:
    monkeypatch.delenv("BUILD_ID", raising=False)
    response = client.get("/version")
    assert response.status_code == 200
    assert response.json() == {"version": "0.1.0", "build": "local"}


def test_version_uses_build_id_env(monkeypatch) -> None:
    monkeypatch.setenv("BUILD_ID", "ci-abc123")
    response = client.get("/version")
    assert response.status_code == 200
    assert response.json() == {"version": "0.1.0", "build": "ci-abc123"}


def test_scan_uses_spike_checks_on_mocked_repo() -> None:
    files = load_local_fixture("stripe-webhook-bad")
    selected = [(100, "app/api/webhook/route.ts")]

    with patch(
        "app.main.fetch_priority_files",
        new_callable=AsyncMock,
        return_value=("acme/demo", "main", selected, files),
    ):
        response = client.post(
            "/scan",
            json={"repo_url": "https://github.com/acme/demo"},
        )

    assert response.status_code == 200
    body = response.json()
    assert body["repo"] == "acme/demo"
    assert body["branch"] == "main"
    assert body["files_selected"] == 1
    assert body["files_fetched"] == 1
    assert body["score"] is None
    assert body["score_partial"] is True
    assert body["scan_incomplete"] is False
    assert body["incomplete_reason"] is None
    assert len(body["findings"]) == 1
    assert body["findings"][0]["check_id"] == "stripe_webhook_signature_missing"


def test_scan_accepts_optional_deployed_url(monkeypatch) -> None:
    import ipaddress

    from app.live_security_headers import LiveHeadersResult

    files = load_local_fixture("stripe-webhook-good")
    monkeypatch.setattr(
        "app.deployed_url.resolve_host_ips",
        lambda _host, _port: [ipaddress.ip_address("93.184.216.34")],
    )

    with (
        patch(
            "app.main.fetch_priority_files",
            new_callable=AsyncMock,
            return_value=("acme/demo", "main", [], files),
        ),
        patch(
            "app.main.check_live_security_headers",
            new_callable=AsyncMock,
            return_value=LiveHeadersResult(),
        ),
    ):
        response = client.post(
            "/scan",
            json={
                "repo_url": "https://github.com/acme/demo",
                "deployed_url": "https://8.8.8.8",
            },
        )

    assert response.status_code == 200
    assert response.json()["findings"] == []
