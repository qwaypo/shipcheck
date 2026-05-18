
"""
Shipcheck V0 Calibration Spike

Goal:
Calibrate checks against real repo shapes, not build production infrastructure.

This script checks only:
1. Stripe webhook signature verification evidence.
2. Supabase RLS/policy evidence.

It intentionally does NOT include:
- FastAPI
- Next.js
- Docker
- auth
- database
- billing
- private repo support
- PDF
- GitHub Actions
- LLM reports

Run:
  pip install httpx
  python apps/engine/spike_scan.py https://github.com/owner/repo

Optional:
  export GITHUB_TOKEN=ghp_xxx

Calibration notes:

Repos tested:
1.
2.
3.
4.
5.
6.

Stripe webhook signature check:
High-confidence true positive:
Low-confidence finding:
Known false positive:
Evidence required:
Do not fire when:
Fix prompt shape:

Supabase RLS/policy evidence check:
High-confidence true positive:
Low-confidence finding:
Known false positive:
Evidence required:
Do not fire when:
Fix prompt shape:

Decisions after spike:
- Keep:
- Cut:
- Reword:
- Lower confidence:
- Needs fixture repo:
"""

import asyncio
import os
import re
import sys
from dataclasses import dataclass
from typing import Any, Optional

import httpx

from github_http import (
    RATE_LIMIT_STATUS_CODES,
    RETRYABLE_STATUS_CODES,
    is_exhausted_rate_limit,
    wait_for_rate_limit_retry,
)

# -----------------------------------------------------------------------------
# Config
# -----------------------------------------------------------------------------

GITHUB_TOKEN = os.environ.get("GITHUB_TOKEN")
MAX_FILES = 30
MAX_TREE_ENTRIES = 10_000
MAX_FILE_BYTES = 200_000
CONCURRENT_FETCHES = 6
MAX_RETRY_ATTEMPTS = 3


# -----------------------------------------------------------------------------
# Data shapes
# -----------------------------------------------------------------------------

@dataclass
class RepoFile:
    path: str
    content: str


@dataclass
class Finding:
    check_id: str
    title: str
    severity: str        # critical | high | medium | warning
    confidence: str      # high | medium | low
    evidence: list[str]
    risk_summary: str
    fix_prompt: str
    debug: dict[str, Any]


# -----------------------------------------------------------------------------
# Errors (public-safe types live in app.errors)
# -----------------------------------------------------------------------------

from app.errors import (
    GitHubFetchError,
    GitHubRateLimitError,
    NoPriorityFilesError,
    RepoNotFoundError,
)

# -----------------------------------------------------------------------------
# GitHub helpers
# -----------------------------------------------------------------------------

def github_headers() -> dict[str, str]:
    headers = {
        "Accept": "application/vnd.github+json",
        "User-Agent": "shipcheck-spike-v0",
        "X-GitHub-Api-Version": "2022-11-28",
    }

    if GITHUB_TOKEN:
        headers["Authorization"] = f"Bearer {GITHUB_TOKEN}"

    return headers


def parse_repo(repo_url: str) -> tuple[str, str]:
    """
    Accepts:
      https://github.com/owner/repo
      https://github.com/owner/repo/
      https://github.com/owner/repo.git
      owner/repo
    """
    value = repo_url.strip().rstrip("/")

    if value.endswith(".git"):
        value = value[:-4]

    value = value.replace("https://github.com/", "")
    value = value.replace("http://github.com/", "")
    value = value.replace("github.com/", "")

    parts = value.split("/")

    if len(parts) < 2 or not parts[0] or not parts[1]:
        raise ValueError(f"Could not parse GitHub repo from: {repo_url}")

    return parts[0], parts[1]


async def fetch_with_retry(
    client: httpx.AsyncClient,
    url: str,
    *,
    headers: Optional[dict[str, str]] = None,
    params: Optional[dict[str, str]] = None,
    max_attempts: int = MAX_RETRY_ATTEMPTS,
) -> httpx.Response:
    last_exc: Optional[Exception] = None
    saw_rate_limit = False

    for attempt in range(max_attempts):
        try:
            resp = await client.get(url, headers=headers, params=params)

            if resp.status_code in RATE_LIMIT_STATUS_CODES:
                if is_exhausted_rate_limit(resp):
                    raise GitHubRateLimitError()

                if resp.headers.get("x-ratelimit-remaining") == "0":
                    saw_rate_limit = True
                    if attempt < max_attempts - 1:
                        await wait_for_rate_limit_retry(resp)
                        continue
                    raise GitHubRateLimitError()

            if resp.status_code in RETRYABLE_STATUS_CODES:
                if attempt < max_attempts - 1:
                    await asyncio.sleep(min(2 ** attempt, 8))
                    continue

            return resp

        except (httpx.TimeoutException, httpx.NetworkError) as exc:
            last_exc = exc

            if attempt < max_attempts - 1:
                await asyncio.sleep(min(2 ** attempt, 8))
                continue

            raise

    if saw_rate_limit:
        raise GitHubRateLimitError()

    if last_exc:
        raise last_exc

    raise GitHubFetchError()


def priority_score(path: str) -> int:
    p = path.lower()
    score = 0

    # Skip obvious junk.
    if any(part in p for part in [
        "node_modules/",
        ".git/",
        "dist/",
        "build/",
        ".next/",
        "coverage/",
        "public/",
        "assets/",
    ]):
        return 0

    if p.endswith((".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".ico", ".lock")):
        return 0

    # High-value exact/config files.
    if p in {"package.json", ".env.example"}:
        score += 100

    if re.search(r"(^|/)next\.config\.(js|ts|mjs|cjs)$", p):
        score += 95

    if re.search(r"(^|/)middleware\.(js|ts)$", p):
        score += 90

    # API/server areas.
    if re.search(r"(^|/)(app|pages)/api/", p):
        score += 85

    if re.search(r"(^|/)(server|api|routes)/", p):
        score += 75

    if re.search(r"(^|/)supabase/", p):
        score += 80

    if re.search(r"(^|/)supabase/migrations/", p):
        score += 95

    # File keywords.
    keywords = [
        "stripe",
        "webhook",
        "checkout",
        "payment",
        "cors",
        "auth",
        "supabase",
        "middleware",
        "env",
    ]

    for keyword in keywords:
        if keyword in p:
            score += 20

    # Source files get light weight.
    if p.endswith((".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".py", ".sql", ".toml")):
        score += 10

    # Docs/tests are less useful for these checks, but not always useless.
    if re.search(r"(\.md$|\.mdx$|test|spec|fixture|fixtures|__mock__|__mocks__)", p):
        score -= 50

    return max(score, 0)


async def fetch_priority_files(repo_url: str) -> tuple[str, str, list[tuple[int, str]], list[RepoFile]]:
    owner, repo = parse_repo(repo_url)
    base = f"https://api.github.com/repos/{owner}/{repo}"

    async with httpx.AsyncClient(timeout=20.0, follow_redirects=True) as client:
        meta_resp = await fetch_with_retry(client, base, headers=github_headers())

        if meta_resp.status_code == 404:
            raise RepoNotFoundError()

        if meta_resp.status_code >= 400:
            raise GitHubFetchError(
                f"GitHub metadata fetch failed with HTTP {meta_resp.status_code}"
            )

        meta = meta_resp.json()
        default_branch = meta.get("default_branch", "main")

        tree_resp = await fetch_with_retry(
            client,
            f"{base}/git/trees/{default_branch}",
            headers=github_headers(),
            params={"recursive": "1"},
        )

        if tree_resp.status_code >= 400:
            raise GitHubFetchError(
                f"GitHub tree fetch failed with HTTP {tree_resp.status_code}"
            )

        tree_data = tree_resp.json()
        tree = [
            item for item in tree_data.get("tree", [])
            if item.get("type") == "blob"
        ]

        if len(tree) > MAX_TREE_ENTRIES:
            print(
                f"[spike] Repo tree has {len(tree)} files, over cap {MAX_TREE_ENTRIES}. "
                f"Using first {MAX_TREE_ENTRIES} entries for calibration."
            )
            tree = tree[:MAX_TREE_ENTRIES]

        scored = []

        for item in tree:
            path = item.get("path", "")
            size = item.get("size", 0)

            if size > MAX_FILE_BYTES:
                continue

            score = priority_score(path)

            if score > 0:
                scored.append((score, path))

        scored.sort(key=lambda pair: pair[0], reverse=True)
        selected = scored[:MAX_FILES]

        if not selected:
            raise NoPriorityFilesError()

        sem = asyncio.Semaphore(CONCURRENT_FETCHES)

        async def fetch_one(path: str) -> Optional[RepoFile]:
            async with sem:
                raw_url = (
                    f"https://raw.githubusercontent.com/"
                    f"{owner}/{repo}/{default_branch}/{path}"
                )

                resp = await fetch_with_retry(client, raw_url)

                if resp.status_code != 200:
                    return None

                if len(resp.content) > MAX_FILE_BYTES:
                    return None

                try:
                    return RepoFile(path=path, content=resp.text)
                except Exception:
                    return None

        results = await asyncio.gather(
            *[fetch_one(path) for _, path in selected]
        )

        files = [item for item in results if item is not None]

        return f"{owner}/{repo}", default_branch, selected, files


# -----------------------------------------------------------------------------
# Evidence helpers
# -----------------------------------------------------------------------------

def collect_labeled_matches(
    files: list[RepoFile],
    pattern: re.Pattern,
    label: str,
    *,
    max_matches: int = 5,
    include_context: bool = True,
) -> list[str]:
    """
    Intentional: max_matches is a total cap across all files for spike readability.
    Do not change into a per-file cap.
    """
    evidence = []

    for f in files:
        lines = f.content.splitlines()

        for line_no, line in enumerate(lines, start=1):
            if pattern.search(line):
                if include_context:
                    start = max(0, line_no - 2)
                    end = min(len(lines), line_no + 3)
                    context = "\n".join(
                        f"{idx + 1}: {lines[idx][:160]}"
                        for idx in range(start, end)
                    )
                    evidence.append(
                        f"{label} — {f.path}:{line_no}\n{context}"
                    )
                else:
                    evidence.append(
                        f"{label} — {f.path}:{line_no}: {line.strip()[:180]}"
                    )

            if len(evidence) >= max_matches:
                return evidence

    return evidence


# -----------------------------------------------------------------------------
# Stripe check
# -----------------------------------------------------------------------------

STRIPE_USAGE_RE = re.compile(
    r"("
    r"from\s+['\"]stripe['\"]|"
    r"require\s*\(\s*['\"]stripe['\"]\s*\)|"
    r"new\s+Stripe\s*\(|"
    r"stripe\.webhooks|"
    r"STRIPE_SECRET_KEY|"
    r"@stripe/stripe-js"
    r")",
    re.IGNORECASE,
)

STRIPE_CLIENT_ONLY_RE = re.compile(
    r"(@stripe/stripe-js|CardElement|Elements\s+stripe|loadStripe)",
    re.IGNORECASE,
)

WEBHOOK_HANDLER_RE = re.compile(
    r"("
    r"webhook|"
    r"stripe-signature|"
    r"checkout\.session|"
    r"payment_intent|"
    r"invoice\.|"
    r"customer\.subscription|"
    r"event\.type"
    r")",
    re.IGNORECASE,
)

STRIPE_STRONG_VERIFY_RE = re.compile(
    r"(constructEvent|stripe\.webhooks\.constructEvent|webhooks\.constructEvent)",
    re.IGNORECASE,
)

STRIPE_WEAK_VERIFY_RE = re.compile(
    r"(stripe-signature|STRIPE_WEBHOOK_SECRET)",
    re.IGNORECASE,
)


def check_stripe(files: list[RepoFile]) -> Optional[Finding]:
    stripe_usage_evidence = collect_labeled_matches(
        files,
        STRIPE_USAGE_RE,
        "stripe usage evidence",
        max_matches=5,
    )

    stripe_usage_detected = len(stripe_usage_evidence) > 0

    if not stripe_usage_detected:
        return None

    webhook_evidence = collect_labeled_matches(
        files,
        WEBHOOK_HANDLER_RE,
        "webhook/event handling evidence",
        max_matches=5,
    )

    webhook_handling_detected = len(webhook_evidence) > 0

    if not webhook_handling_detected:
        # Stripe import/client/payment usage only. Do not fire webhook finding.
        return None

    strong_verify_evidence = collect_labeled_matches(
        files,
        STRIPE_STRONG_VERIFY_RE,
        "strong verification evidence",
        max_matches=5,
    )

    weak_verify_evidence = collect_labeled_matches(
        files,
        STRIPE_WEAK_VERIFY_RE,
        "weak verification evidence",
        max_matches=5,
    )

    strong_verification_detected = len(strong_verify_evidence) > 0
    weak_verification_detected = len(weak_verify_evidence) > 0

    debug = {
        "stripe_usage_detected": stripe_usage_detected,
        "webhook_handling_detected": webhook_handling_detected,
        "strong_verification_detected": strong_verification_detected,
        "weak_verification_detected": weak_verification_detected,
        "stripe_usage_evidence_count": len(stripe_usage_evidence),
        "webhook_evidence_count": len(webhook_evidence),
        "strong_verify_evidence_count": len(strong_verify_evidence),
        "weak_verify_evidence_count": len(weak_verify_evidence),
    }

    if strong_verification_detected:
        return None

    if weak_verification_detected:
        return Finding(
            check_id="stripe_webhook_verification_weak_evidence",
            title="Stripe webhook verification evidence appears incomplete",
            severity="warning",
            confidence="low",
            evidence=(webhook_evidence[:3] + weak_verify_evidence[:3]),
            risk_summary=(
                "Shipcheck found Stripe webhook-related code and weak verification signals "
                "such as STRIPE_WEBHOOK_SECRET or stripe-signature, but could not locate a "
                "constructEvent call. Verification may be implemented in a way Shipcheck did "
                "not recognize, or it may be incomplete."
            ),
            fix_prompt=(
                "# @cursor:fix\n"
                "Review the Stripe webhook handler. Confirm it verifies events with "
                "stripe.webhooks.constructEvent using the raw request body, the Stripe-Signature "
                "header, and STRIPE_WEBHOOK_SECRET before processing any event. If verification "
                "is implemented through a wrapper, add a short comment near the handler explaining it."
            ),
            debug=debug,
        )

    return Finding(
        check_id="stripe_webhook_signature_missing",
        title="Stripe detected but webhook signature verification evidence missing",
        severity="critical",
        confidence="medium",
        evidence=(stripe_usage_evidence[:2] + webhook_evidence[:4]),
        risk_summary=(
            "Shipcheck detected Stripe webhook/event-related code, but could not find evidence "
            "of Stripe webhook signature verification, such as stripe.webhooks.constructEvent. "
            "If signature verification is actually missing, the webhook endpoint may accept "
            "forged events and process fake payment data."
        ),
        fix_prompt=(
            "# @cursor:fix\n"
            "Review the Stripe webhook handler. Ensure the route reads the raw request body and "
            "verifies events using stripe.webhooks.constructEvent with the Stripe-Signature header "
            "and STRIPE_WEBHOOK_SECRET. Do not process webhook events unless signature verification "
            "succeeds. Use framework-appropriate raw body handling."
        ),
        debug=debug,
    )


# -----------------------------------------------------------------------------
# Supabase RLS check
# -----------------------------------------------------------------------------

SUPABASE_USAGE_RE = re.compile(
    r"("
    r"@supabase/supabase-js|"
    r"@supabase/ssr|"
    r"createServerClient|"
    r"createBrowserClient|"
    r"supabase\.from\s*\(|"
    r"supabase\.auth\."
    r")",
    re.IGNORECASE,
)

SQL_OR_MIGRATION_RE = re.compile(
    r"(\.sql$|supabase/migrations/|supabase/seed|schema\.sql)",
    re.IGNORECASE,
)

RLS_EVIDENCE_RE = re.compile(
    r"("
    r"enable\s+row\s+level\s+security|"
    r"alter\s+table.+enable\s+row\s+level\s+security|"
    r"create\s+policy|"
    r"auth\.uid\(\)|"
    r"using\s*\("
    r")",
    re.IGNORECASE,
)

SUPABASE_CONTEXT_RE = re.compile(
    r"(SUPABASE_URL|SUPABASE_ANON_KEY|supabase/config\.toml)",
    re.IGNORECASE,
)


def check_supabase_rls(files: list[RepoFile]) -> Optional[Finding]:
    usage_evidence = collect_labeled_matches(
        files,
        SUPABASE_USAGE_RE,
        "supabase usage evidence",
        max_matches=5,
    )

    supabase_usage_detected = len(usage_evidence) > 0

    if not supabase_usage_detected:
        return None

    sql_files = [
        f for f in files
        if SQL_OR_MIGRATION_RE.search(f.path)
    ]

    rls_evidence = collect_labeled_matches(
        sql_files,
        RLS_EVIDENCE_RE,
        "RLS/policy evidence",
        max_matches=5,
    )

    context_evidence = collect_labeled_matches(
        files,
        SUPABASE_CONTEXT_RE,
        "supabase context evidence",
        max_matches=3,
    )

    rls_policy_evidence_found = len(rls_evidence) > 0
    sql_files_found = len(sql_files) > 0

    debug = {
        "supabase_usage_detected": supabase_usage_detected,
        "sql_files_found": sql_files_found,
        "rls_policy_evidence_found": rls_policy_evidence_found,
        "supabase_usage_evidence_count": len(usage_evidence),
        "sql_file_count": len(sql_files),
        "rls_evidence_count": len(rls_evidence),
        "context_evidence_count": len(context_evidence),
    }

    if rls_policy_evidence_found:
        return None

    confidence = "medium" if sql_files_found else "low"

    return Finding(
        check_id="supabase_rls_policy_evidence_missing",
        title="Supabase detected but RLS policy evidence not found in scanned files",
        severity="high",
        confidence=confidence,
        evidence=(usage_evidence[:4] + context_evidence[:2]),
        risk_summary=(
            "Shipcheck found Supabase client usage but could not locate RLS policy definitions "
            "in the scanned files. Policies may exist in the Supabase dashboard or outside the "
            "files Shipcheck scanned. If RLS is not enabled on user/client data tables, users may "
            "be able to access data they should not."
        ),
        fix_prompt=(
            "# @cursor:fix\n"
            "Audit the Supabase tables used by this app. Confirm Row Level Security is enabled "
            "on user/client data tables and add policies using auth.uid() or equivalent ownership "
            "checks. If policies exist outside the repo, add a short docs/supabase-policies.md file "
            "summarizing which tables are protected and where policies are managed."
        ),
        debug=debug,
    )


# -----------------------------------------------------------------------------
# Report output
# -----------------------------------------------------------------------------

def print_selected_files(selected: list[tuple[int, str]], files: list[RepoFile]) -> None:
    fetched_paths = {f.path for f in files}

    print("\nSelected priority files:")
    for score, path in selected:
        marker = "fetched" if path in fetched_paths else "not fetched"
        print(f"  {score:>3}  {marker:<11} {path}")


def print_finding(finding: Finding, index: int) -> None:
    print(f"\n--- Finding {index}: [{finding.severity.upper()}] [{finding.confidence} confidence] ---")
    print(f"Check ID : {finding.check_id}")
    print(f"Title    : {finding.title}")

    print("\nDebug gates:")
    for key, value in finding.debug.items():
        print(f"  {key}: {value}")

    print("\nEvidence:")
    if finding.evidence:
        for item in finding.evidence:
            print("\n" + item)
    else:
        print("  No evidence snippets collected.")

    print("\nRisk summary:")
    print(finding.risk_summary)

    print("\nFix prompt:")
    print(finding.fix_prompt)


def print_report(
    repo_url: str,
    repo_name: str,
    branch: str,
    selected: list[tuple[int, str]],
    files: list[RepoFile],
    findings: list[Finding],
) -> None:
    print("\n" + "=" * 80)
    print(f"SHIPCHECK SPIKE REPORT — {repo_url}")
    print("=" * 80)
    print(f"Repo          : {repo_name}")
    print(f"Branch        : {branch}")
    print(f"Files selected: {len(selected)}")
    print(f"Files fetched : {len(files)}")
    print(f"Findings      : {len(findings)}")
    print("Score         : No production score. Calibration only.")
    print("=" * 80)

    print_selected_files(selected, files)

    if not findings:
        print("\nNo findings from spike checks.")
        print("Shipcheck V0 only checks a small set of launch-readiness signals.")
        print("This does not mean the app is production-ready.")
    else:
        for idx, finding in enumerate(findings, start=1):
            print_finding(finding, idx)

    print("\n" + "=" * 80)
    print()


# -----------------------------------------------------------------------------
# Main
# -----------------------------------------------------------------------------

async def run_spike(repo_url: str) -> None:
    repo_name, branch, selected, files = await fetch_priority_files(repo_url)

    findings: list[Finding] = []

    stripe_finding = check_stripe(files)
    if stripe_finding:
        findings.append(stripe_finding)

    supabase_finding = check_supabase_rls(files)
    if supabase_finding:
        findings.append(supabase_finding)

    print_report(repo_url, repo_name, branch, selected, files, findings)


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print("Usage:")
        print("  python apps/engine/spike_scan.py https://github.com/owner/repo")
        print("  python apps/engine/spike_scan.py owner/repo")
        sys.exit(1)

    try:
        asyncio.run(run_spike(sys.argv[1]))
    except GitHubRateLimitError as exc:
        print(f"[RATE LIMIT] {exc}")
        sys.exit(2)
    except Exception as exc:
        print(f"[ERROR] {exc}")
        sys.exit(1)