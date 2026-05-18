# Shipcheck Decisions

## Current Status

Last completed task: Wrote landing page copy in `apps/web`.

Next task: Write 5 launch posts.

## Notes

Manual spike results:
- shadcn-ui/ui: 0 findings.
- stripe-samples/checkout-one-time-payments: 0 findings.
- stripe-samples/accept-a-payment: 0 findings.
- vercel/nextjs-subscription-payments: 0 findings.

Interpretation:
The spike is currently conservative on control and likely known-good repos. Local fixtures now cover the Stripe and Supabase calibration cases below so the next task can add pytest coverage without GitHub calls.

## Local fixtures (`apps/engine/fixtures/`)

| Directory | Intent | Expected `check_stripe` | Expected `check_supabase_rls` |
|-----------|--------|-------------------------|-------------------------------|
| `stripe-webhook-good` | `constructEvent` present | no finding | n/a |
| `stripe-webhook-bad` | webhook handler, no verification | `stripe_webhook_signature_missing` | n/a |
| `stripe-import-only` | Stripe usage, no webhook route | no finding | n/a |
| `supabase-policy-good` | client usage + migration with RLS/policy | n/a | no finding |
| `supabase-weak` | client usage, no policy SQL in tree | n/a | `supabase_rls_policy_evidence_missing` |

Layout mirrors mini app repos (`app/api/...`, `lib/...`, `supabase/migrations/...`) so tests can load paths as `RepoFile` entries relative to each fixture root. Replaced the earlier `stripe-bad` stub with `stripe-webhook-bad` for a consistent naming scheme.

`stripe-import-only` uses `stripe.products.list` (not `checkout.sessions`) so the spike’s webhook handler regex does not treat checkout API usage as webhook handling.

All five fixtures matched expected `check_stripe` / `check_supabase_rls` outcomes when spot-checked with a local `RepoFile` loader.

## Stripe pytest (`apps/engine/`)

- `conftest.py` — `load_local_fixture(name)` reads `fixtures/<name>/` into `RepoFile` paths relative to the fixture root.
- `test_stripe_fixtures.py` — asserts `check_stripe` is `None` for `stripe-webhook-good` and `stripe-import-only`, and returns `stripe_webhook_signature_missing` with severity `critical` for `stripe-webhook-bad`.
- `requirements-dev.txt` — `httpx` (spike import) and `pytest`.

Run:

```bash
cd apps/engine
python3 -m venv .venv && .venv/bin/pip install -r requirements-dev.txt
.venv/bin/pytest
```

No scanner logic changes were required for Stripe tests.

## Supabase pytest (`apps/engine/`)

- `test_supabase_fixtures.py` — asserts `check_supabase_rls` is `None` for `supabase-policy-good`, and returns `supabase_rls_policy_evidence_missing` with severity `high` and confidence `low` or `medium` for `supabase-weak` (fixture has client usage only, no SQL migration files, so confidence is `low`).

Run all engine tests with `.venv/bin/pytest` from `apps/engine/` (same setup as Stripe tests). Seven tests total after the API layer; no scanner changes required.

## FastAPI engine (`apps/engine/app/`)

- `main.py` — `GET /health` returns `{"ok": true}`. `GET /version` returns `{"version": "0.1.0", "build": "<BUILD_ID or local>"}`. `POST /scan` calls `fetch_priority_files`, then `check_stripe` / `check_supabase_rls` (same path as `run_spike`). When `deployed_url` is set, `validate_deployed_url` runs before any GitHub fetch (no live URL probe yet).
- `models.py` — Pydantic `ScanRequest` / `ScanResponse` / `FindingResponse` matching the calibration response shape (`score` always `null`, `score_partial` true).
- `errors.py` — `ShipcheckError` base plus `GitHubFetchError`, `GitHubRateLimitError`, `RepoNotFoundError`, `NoPriorityFilesError`. Spike raises these types; `/scan` returns `{"detail": {"code", "message"}}` without stack traces or internal strings.
- `/scan` errors: invalid repo URL → 400 `invalid_repo_url`; invalid deployed URL → 400 `invalid_deployed_url`; repo not found → 404 `repo_not_found`; rate limit → 429 `github_rate_limited`; GitHub fetch failure → 502 `github_fetch_failed`; no priority files → 400 `no_priority_files`; unexpected → 500 `internal_error` (generic message only).

## Deployed URL SSRF guard (`apps/engine/app/deployed_url.py`)

- Only `http://` and `https://`; no embedded credentials; blocks localhost, loopback, private/link-local/reserved IPs, `0.0.0.0`, and `169.254.169.254`.
- Hostnames are resolved with `socket.getaddrinfo`; every resolved address must pass the IP blocklist (rejects DNS to private/metadata targets).
- Unresolvable hostnames are rejected. Does not fetch the deployed site yet.
- `test_deployed_url.py` covers allowed public URLs, blocked literals, DNS-to-private mock, and `/scan` rejecting before GitHub fetch.

## Deployed URL HTTPS check (`apps/engine/app/deployed_https.py`)

- Runs only when `deployed_url` is present and passes `validate_deployed_url`.
- Scheme-only check (no live HTTP): `http://` adds finding `deployed_url_not_https`; `https://` does not.
- `test_deployed_https.py` covers unit and `/scan` integration cases.

## Live security headers (`apps/engine/app/live_security_headers.py`)

- Runs after SSRF validation when `deployed_url` is set. Single `GET` with `Shipcheck/0.1` user-agent, 5s timeout, redirects disabled (V0).
- Warns with `live_security_headers_missing` when any of CSP, X-Frame-Options, X-Content-Type-Options, or Referrer-Policy are absent.
- Live fetch errors/timeouts set `scan_incomplete=true` with a generic `incomplete_reason`; repo findings are still returned.
- `test_live_security_headers.py` mocks `httpx` and `/scan` integration paths (no real network in tests).

## GitHub rate limits (`apps/engine/github_http.py`)

- Shared by `spike_scan.fetch_with_retry` and the FastAPI `/scan` path (via `fetch_priority_files`).
- On 403/429 with `x-ratelimit-remaining: 0`: if reset is more than 10s away, raise `GitHubRateLimitError` immediately (public-safe message, no token/stack data).
- If reset is soon, `await asyncio.sleep(...)` for a short bounded wait (max 10s) and retry, up to 3 attempts total.
- Other retryable statuses (429/502/503/504 without exhausted quota) use exponential backoff, also capped at 3 attempts.
- `test_github_rate_limit.py` covers far reset, short wait retry, bounded attempts, and max-attempt stop.

Run API locally:

```bash
cd apps/engine
.venv/bin/uvicorn app.main:app --reload --port 8000
```

## Docker (`apps/engine/`)

- `Dockerfile` — `python:3.12-slim`, installs `requirements.txt` (FastAPI, uvicorn, httpx), copies `app/`, `spike_scan.py`, and `github_http.py` only.
- `.dockerignore` — excludes `.venv`, tests, fixtures, and dev requirements from the image.

Build and run:

```bash
cd apps/engine
docker build -t shipcheck-engine .
docker run --rm -p 8000:8000 shipcheck-engine
curl -s http://127.0.0.1:8000/health
```

Optional: pass `GITHUB_TOKEN` for higher GitHub API limits:

```bash
docker run --rm -p 8000:8000 -e GITHUB_TOKEN ghcr.io/your-org/shipcheck-engine
```

Docker build was not executed in the agent environment (`docker` CLI unavailable); run the commands above locally to verify.

Operator docs live in `apps/engine/README.md` (setup, env vars, tests, uvicorn, Docker, curl examples, V0 scope notes).

## Web app (`apps/web/`)

- Minimal Next.js 16 App Router shell with TypeScript (`app/page.tsx`, `app/layout.tsx`).
- Landing page has GitHub repo URL input, optional deployed URL input, and Run Scan button (`repoUrl` / `deployedUrl` state; button disabled when repo URL is empty or a scan is running).
- Form submission posts to `/api/scan` with `{ repo_url, deployed_url: deployedUrl || null }`, shows a loading label, surfaces a simple error message on failure, stores successful scan JSON in state, and renders a basic JSON preview below the form. This is intentionally not the final report UI.
- Successful scans now render a basic summary section: calibration score when `score` is null, `Score: {score}/100` when assigned, V0 limitation copy, repo/branch/file counts, scan incomplete status, and incomplete reason when present. The raw JSON remains available in a collapsed debug `<details>` section.
- Findings render below the summary. Empty scans use careful evidence language: "Shipcheck V0 did not find evidence of the launch blockers it checks for. This does not mean the app is production-ready." Non-empty scans render simple cards with title, severity, confidence, risk summary, collapsed evidence snippets, and a `Copy fix prompt` button.
- The copy button writes `finding.fix_prompt` to the clipboard, shows temporary `Copied` state for that finding, and shows a small error message if clipboard write fails or no prompt is present. No analytics are attached yet.
- Lightweight local-only tracking logs events to the console and stores counters/history in `localStorage` under `shipcheck_tracking_v1`. It tracks `repo_scanned`, `deployed_url_added`, one-time `second_repo_scanned` after two unique repo URLs, `finding_expanded`, and `fix_prompt_copied`. Unique repo URLs are stored under `shipcheck_scanned_repos_v1`; no data is sent to any server or third-party analytics service.
- Successful scans now update the current page URL to `#report=<encoded-report>` using client-side encoded JSON state. Shared report hashes are decoded on page load and rendered without calling the backend. Invalid or incomplete shared hashes show: "This shared report link appears incomplete or invalid. Please run the scan again." A `Copy share link` button copies the stateless URL, shows temporary `Copied` state, and tracks `report_shared` with the existing local-only tracker.
- Homepage copy now uses the hero "Paste your repo. Find launch blockers before deploy.", a direct subhead about scanning public GitHub repos for evidence of AI-built app launch risks, a compact "What it checks" list, and the V0 caveat: "Shipcheck V0 does not certify your app as secure. It checks a small set of launch-readiness signals and shows evidence when something looks risky."
- `app/api/scan/route.ts` proxies server-side POST requests to `SHIPCHECK_ENGINE_URL` plus `/scan`; it validates `repo_url`, allows `deployed_url` as string/null/empty, forwards successful JSON, forwards public backend error details when present, returns 500 when the engine URL is missing, and returns 502 when the engine cannot be reached.
- `.env.example` documents `SHIPCHECK_ENGINE_URL=http://localhost:8000`. The route intentionally does not use `NEXT_PUBLIC_SHIPCHECK_ENGINE_URL`.

Run:

```bash
cd apps/web
cp .env.example .env.local
npm install
npm run dev    # http://localhost:3000
npm run build
```

Example:

```bash
curl -s -X POST http://127.0.0.1:8000/scan \
  -H 'content-type: application/json' \
  -d '{"repo_url":"https://github.com/owner/repo"}'
```

`requirements-dev.txt` adds `fastapi` and `uvicorn`. `test_scan_api.py` mocks `fetch_priority_files` so tests stay offline.

## Product Scope

Shipcheck V0 is intentionally narrow.

No auth, no database, no billing, no private repos, no dashboard, no PDF, no PR auto-fix.

## Current Goal

Build a working public repo scanner that proves whether users value evidence-based findings and copy-paste fix prompts.

## Validation Signals

Primary:
- second_repo_scanned
- same repo rescanned after fixes

Secondary:
- fix_prompt_copied
- finding_expanded
- deployed_url_added
- report_shared
