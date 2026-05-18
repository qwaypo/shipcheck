from dataclasses import dataclass
from typing import Optional

import httpx

from spike_scan import Finding

SECURITY_HEADERS = (
    "content-security-policy",
    "x-frame-options",
    "x-content-type-options",
    "referrer-policy",
)
USER_AGENT = "Shipcheck/0.1"
LIVE_HEADERS_TIMEOUT_SECONDS = 5.0
INCOMPLETE_REASON = (
    "Live deployed URL checks did not complete. Repo scan results are still included."
)


@dataclass
class LiveHeadersResult:
    finding: Optional[Finding] = None
    scan_incomplete: bool = False
    incomplete_reason: Optional[str] = None


def missing_security_headers(headers: httpx.Headers) -> list[str]:
    present = {name.lower() for name in headers.keys()}
    return [name for name in SECURITY_HEADERS if name not in present]


def build_security_headers_finding(
    deployed_url: str,
    missing: list[str],
    *,
    status_code: int,
) -> Finding:
    return Finding(
        check_id="live_security_headers_missing",
        title="Live site response is missing common security headers",
        severity="warning",
        confidence="high",
        evidence=[
            f"missing headers — {', '.join(missing)}",
            f"deployed URL — {deployed_url.strip()}",
        ],
        risk_summary=(
            "Shipcheck could not find evidence of common security headers on the live "
            "deployed URL response. Missing headers may increase exposure to clickjacking, "
            "MIME sniffing, or unintended referrer leakage, depending on how the app is built."
        ),
        fix_prompt=(
            "# @cursor:fix\n"
            "Add common security headers to the deployed site response: "
            "Content-Security-Policy, X-Frame-Options, X-Content-Type-Options, and "
            "Referrer-Policy. Configure them at your hosting provider, CDN, or web server."
        ),
        debug={
            "missing_headers": missing,
            "status_code": status_code,
        },
    )


async def check_live_security_headers(
    deployed_url: str,
    *,
    client: Optional[httpx.AsyncClient] = None,
) -> LiveHeadersResult:
    value = deployed_url.strip()
    owns_client = client is None

    if owns_client:
        client = httpx.AsyncClient(
            timeout=LIVE_HEADERS_TIMEOUT_SECONDS,
            follow_redirects=False,
            headers={"User-Agent": USER_AGENT},
        )

    try:
        response = await client.get(value)
        missing = missing_security_headers(response.headers)
        if not missing:
            return LiveHeadersResult()

        return LiveHeadersResult(
            finding=build_security_headers_finding(
                value,
                missing,
                status_code=response.status_code,
            ),
        )
    except (httpx.TimeoutException, httpx.NetworkError, httpx.HTTPError):
        return LiveHeadersResult(
            scan_incomplete=True,
            incomplete_reason=INCOMPLETE_REASON,
        )
    finally:
        if owns_client:
            await client.aclose()
