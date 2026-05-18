from typing import Any, Optional

from pydantic import BaseModel


class VersionResponse(BaseModel):
    version: str
    build: str


class ScanRequest(BaseModel):
    repo_url: str
    deployed_url: Optional[str] = None


class FindingResponse(BaseModel):
    check_id: str
    title: str
    severity: str
    confidence: str
    evidence: list[str]
    risk_summary: str
    fix_prompt: str
    debug: dict[str, Any]


class ScanResponse(BaseModel):
    repo: str
    branch: str
    files_selected: int
    files_fetched: int
    score: Optional[float] = None
    score_partial: bool = True
    scan_incomplete: bool = False
    incomplete_reason: Optional[str] = None
    findings: list[FindingResponse]
