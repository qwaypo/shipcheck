# Shipcheck Engine

FastAPI service for Shipcheck V0. It scans **public GitHub repositories** for launch-readiness signals and returns evidence-based findings with copy-paste fix prompts.

Current checks:

- **Repo (GitHub):** Stripe webhook signature verification, Supabase RLS/policy evidence (up to 30 priority files per scan).
- **Deployed URL (optional):** SSRF-safe URL validation, HTTPS scheme check, live security headers (CSP, X-Frame-Options, X-Content-Type-Options, Referrer-Policy).

V0 scope: **public GitHub repos only** — no private repo support, no auth, no database.

Deployed URL V0 includes SSRF validation, HTTPS check, and live security headers only. It does **not** include JS bundle scanning, sourcemap scanning, or MX/SPF/email DNS checks.

## Local setup

```bash
cd apps/engine
python3 -m venv .venv
source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements-dev.txt
```

## Environment variables

| Variable | Required | Description |
|----------|----------|-------------|
| `GITHUB_TOKEN` | Optional (recommended) | GitHub personal access token for higher public API rate limits. Works without a token at lower limits. |
| `BUILD_ID` | Optional | Build identifier returned by `GET /version` (default: `local`). |
| `ALLOWED_ORIGINS` | Not implemented yet | CORS allowlist is not configured in V0. |
| `LOG_LEVEL` | Not implemented yet | Use uvicorn’s `--log-level` flag when starting the server (e.g. `info`, `debug`). |

## Run tests

```bash
cd apps/engine
.venv/bin/pytest
```

## Run locally (uvicorn)

```bash
cd apps/engine
export GITHUB_TOKEN=ghp_your_token   # optional
.venv/bin/uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

## Run with Docker

```bash
cd apps/engine
docker build -t shipcheck-engine .
docker run --rm -p 8000:8000 -e GITHUB_TOKEN=ghp_your_token shipcheck-engine
```

## API examples

Health:

```bash
curl -s http://127.0.0.1:8000/health
```

Version:

```bash
curl -s http://127.0.0.1:8000/version
```

Scan (public repo only):

```bash
curl -s -X POST http://127.0.0.1:8000/scan \
  -H 'content-type: application/json' \
  -d '{
    "repo_url": "https://github.com/owner/repo",
    "deployed_url": "https://your-app.example.com"
  }'
```

`deployed_url` is optional. Omit it to run repo-only checks.

## Endpoints

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/health` | Liveness probe |
| `GET` | `/version` | API version and build id |
| `POST` | `/scan` | Run scan; returns findings and metadata |

`POST /scan` uses structured JSON errors (`detail.code`, `detail.message`) for invalid input, GitHub failures, and rate limits.
