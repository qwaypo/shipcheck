# Shipcheck Build Queue

## Phase 1: Scanner Spike

- [x] Create `apps/engine/spike_scan.py`
- [x] Implement GitHub repo parser.
- [x] Fetch repo metadata and default branch.
- [x] Fetch recursive Git tree.
- [x] Score and select max 30 priority files.
- [x] Fetch raw source with capped concurrency.
- [x] Add async retry with bounded backoff using `await asyncio.sleep(...)`.
- [x] Add Stripe webhook verification check.
- [x] Add strong/weak Stripe evidence split.
- [x] Add Supabase usage/RLS evidence check.
- [x] Add labeled evidence snippets with file and line.
- [x] Add debug gate output.
- [x] Add fixture repos or local fixture files.
- [x] Add tests for Stripe good/bad/import-only cases.
- [x] Add tests for Supabase policy/no-policy cases.

## Phase 2: Backend

- [x] Convert spike into FastAPI app.
- [x] Add `/scan`.
- [x] Add `/health`.
- [x] Add `/version`.
- [x] Add structured errors.
- [x] Add GitHub rate-limit handling.
- [x] Add SSRF-safe deployed URL validator.
- [x] Add HTTPS deployed URL check.
- [x] Add live security headers check.
- [x] Add Dockerfile.
- [x] Add backend README.

## Phase 3: Frontend

- [x] Create minimal Next.js app.
- [x] Add repo URL input.
- [x] Add optional deployed URL input.
- [x] Add `/api/scan` proxy route.
- [x] Wire form to `/api/scan`.
- [x] Render score.
- [x] Render findings.
- [x] Add copy fix prompt button.
- [x] Add localStorage event tracking.
- [x] Add stateless shareable report URL.

## Phase 4: Launch

- [x] Write landing page copy.
- [ ] Write 5 launch posts.
- [ ] Render evidence snippets.
- [ ] Write 10 outreach DMs.
- [ ] Create demo repo examples.
- [ ] Create manual validation sheet.
- [ ] Prepare deployment docs.
