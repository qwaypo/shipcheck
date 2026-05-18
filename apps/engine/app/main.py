import os

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from app.deployed_https import check_deployed_https
from app.deployed_url import validate_deployed_url
from app.live_security_headers import check_live_security_headers
from app.errors import (
    INVALID_REPO_URL_DETAIL,
    ShipcheckError,
)
from app.models import FindingResponse, ScanRequest, ScanResponse, VersionResponse
from spike_scan import (
    Finding,
    check_stripe,
    check_supabase_rls,
    fetch_priority_files,
)

app = FastAPI(title="Shipcheck Engine", version="0.0.0-calibration")


@app.exception_handler(ShipcheckError)
async def shipcheck_error_handler(
    _request: Request,
    exc: ShipcheckError,
) -> JSONResponse:
    return JSONResponse(
        status_code=exc.status_code,
        content={"detail": exc.to_detail()},
    )


@app.exception_handler(ValueError)
async def invalid_repo_url_handler(
    _request: Request,
    _exc: ValueError,
) -> JSONResponse:
    return JSONResponse(
        status_code=400,
        content={"detail": INVALID_REPO_URL_DETAIL},
    )


@app.get("/health")
async def health() -> dict[str, bool]:
    return {"ok": True}


@app.get("/version", response_model=VersionResponse)
async def version() -> VersionResponse:
    return VersionResponse(
        version="0.1.0",
        build=os.environ.get("BUILD_ID", "local"),
    )


def _finding_to_response(finding: Finding) -> FindingResponse:
    return FindingResponse(
        check_id=finding.check_id,
        title=finding.title,
        severity=finding.severity,
        confidence=finding.confidence,
        evidence=finding.evidence,
        risk_summary=finding.risk_summary,
        fix_prompt=finding.fix_prompt,
        debug=finding.debug,
    )


def _collect_findings(files: list) -> list[Finding]:
    findings: list[Finding] = []

    stripe_finding = check_stripe(files)
    if stripe_finding:
        findings.append(stripe_finding)

    supabase_finding = check_supabase_rls(files)
    if supabase_finding:
        findings.append(supabase_finding)

    return findings


@app.post("/scan", response_model=ScanResponse)
async def scan(request: ScanRequest) -> ScanResponse:
    if request.deployed_url:
        validate_deployed_url(request.deployed_url)

    try:
        repo_name, branch, selected, files = await fetch_priority_files(request.repo_url)
    except (ShipcheckError, ValueError):
        raise
    except Exception:
        raise ShipcheckError() from None

    findings = _collect_findings(files)
    scan_incomplete = False
    incomplete_reason = None

    if request.deployed_url:
        https_finding = check_deployed_https(request.deployed_url)
        if https_finding:
            findings.append(https_finding)

        live_headers = await check_live_security_headers(request.deployed_url)
        if live_headers.finding:
            findings.append(live_headers.finding)
        if live_headers.scan_incomplete:
            scan_incomplete = True
            incomplete_reason = live_headers.incomplete_reason

    return ScanResponse(
        repo=repo_name,
        branch=branch,
        files_selected=len(selected),
        files_fetched=len(files),
        score=None,
        score_partial=True,
        scan_incomplete=scan_incomplete,
        incomplete_reason=incomplete_reason,
        findings=[_finding_to_response(f) for f in findings],
    )
