# ANVIL — Release Readiness Report

**Branch:** `exam-mode`  
**Base Commit:** `7463f69d96c75583f2da478e4e6330232481a0b3`  
**Remote:** `origin` -> `https://github.com/MayurAtlani01/Anvil.git` (no commits or pushes executed)  
**Overall Verdict:** **CONDITIONALLY READY FOR STAGING / CODE-FREEZE REVIEW (Live Chrome MV3 Browser E2E & Cloud Staging Smoke Pending)**

---

## 1. End-to-End Verification Results (Final Code State)

All automated suites below were executed **after** the final code edit:

| Target Suite | Environment | Result | Notes |
|---|---|---|---|
| Backend full suite (`pytest -v`) | Isolated `scratch\isolated_backend`, SQLite (`Python 3.14.2`) | **68 passed, 5 skipped** | All 5 skipped tests are live PostgreSQL tests requiring `ANVIL_TEST_PG_URL`. |
| Backend Sprint 1–4 PostgreSQL suite (`pytest tests/test_sprint1_fixes.py tests/test_sprint2_fixes.py tests/test_sprint3_fixes.py tests/test_sprint4_fixes.py -v`) | Isolated local **PostgreSQL 19.0** (`127.0.0.1:55432/anvil_pg_test`, server cleanly stopped after run) | **35 passed, 0 skipped** | All 5 live PG integration tests (`test_bug001_live_postgresql_concurrent_quota_enforcement`, `test_live_postgresql_migrations_audit_and_concurrent_exam_lock`, `test_live_postgresql_sprint2_usage_quota_and_ownership`, `test_live_postgresql_sprint3_handwritten_preserves_typed_answers`, `test_live_postgresql_sprint4_suspension_metadata_and_resources`) passed. |
| ANVIL Web unit tests (`node --test web\src\utils\*.test.ts`) | Node.js test runner | **16 passed, 0 failed** | Covers `BUG-002`, `BUG-003`, `BUG-007`, `BUG-022A/D/E/F`, `BUG-026`. |
| ANVIL Web typecheck & build (`tsc --noEmit` + `vite build`) | Vite `5.4.21` | **Passed** | Built `dist/assets/index-*.js` (275.35 kB) cleanly. |
| Chrome Extension unit tests (`node --test frontend\src\utils\*.test.ts`) | Node.js test runner | **18 passed, 0 failed** | Covers `BUG-010`..`BUG-015`, `BUG-023`, `BUG-024`, `BUG-025`. |
| Chrome Extension typecheck & build (`tsc --noEmit` + `vite build`) | Vite `5.4.21` + CRXJS | **Passed** | Built `dist/manifest.json` + all entry bundles cleanly. |
| Live Chrome MV3 unpacked extension E2E (`127.0.0.1:9222` / `9229`) | Chrome DevTools TCP check | **BLOCKED** | Ports `9222` and `9229` are closed (`TcpTestSucceeded: False`); live unpacked browser interaction (including live `BUG-003`, `BUG-024`, `BUG-025` browser walkthroughs) could not run in this session. |

---

## 2. Complete Audit Bug Ledger (`BUG-001` through `BUG-027`)

| ID | Sprint | Scope | Status |
|---|---|---|---|
| **BUG-001** | Sprint 1 | PostgreSQL AI quota reservation advisory locking (`ai_quota_service.py`) | **FIXED & VERIFIED (SQLite + PG 19.0)** |
| **BUG-002** | Sprint 2 | Web PYQ Pattern Explorer API request contract (`PyqPatternExplorer`, `studioApi.ts`, `exam.py`) | **FIXED & VERIFIED (Unit + Backend)** |
| **BUG-003** | Sprint 1 | Server deadline remaining time, 15s autosave & single auto-submit (`timedExamHelpers.ts`, `ExamStudioPage.tsx`, `studio.py`) | **FIXED (Unit/Backend Verified; Live Browser E2E BLOCKED)** |
| **BUG-004** | Sprint 1 | Idempotency failure release & retry after 429/provider error (`idempotency_service.py`) | **FIXED & VERIFIED (SQLite + PG 19.0)** |
| **BUG-005** | Sprint 1 | Re-evaluation preserves `evaluation_audit_logs` + Alembic `004_preserve_eval_audit_logs.py` | **FIXED & VERIFIED (SQLite + PG 19.0)** |
| **BUG-006** | Sprint 1 | Exam marks/structure locked once attempt exists | **FIXED & VERIFIED (SQLite + PG 19.0)** |
| **BUG-007** | Sprint 2 | Web single-flight refresh token coordinator | **FIXED & VERIFIED (Unit)** |
| **BUG-008** | Sprint 2 | Concurrent AI calls & multi-chunk/retry token accounting | **FIXED & VERIFIED (SQLite + PG 19.0)** |
| **BUG-009** | Sprint 2 | Input bounds, rate limiting, prompt safety & CORS hardening | **FIXED & VERIFIED (SQLite + PG 19.0)** |
| **BUG-010** | Sprint 3 | Canonical `http/https` URL matching & closed legacy unauthenticated routes (503) | **FIXED & VERIFIED (Unit + Backend)** |
| **BUG-011** | Sprint 3 | Interview track canonicalization, honest scoring & PDF/DOCX resume extraction | **FIXED & VERIFIED (Unit + Backend)** |
| **BUG-012** | Sprint 3 | MV3 session fallback, bounded port reconnect & clean content unmount | **FIXED & VERIFIED (Unit + Build)** |
| **BUG-013** | Sprint 3 | Reading Mode navigation & context-menu routing | **FIXED & VERIFIED (Unit + Build)** |
| **BUG-014** | Sprint 3 | Pomodoro duration clamping & durable SW phase claim | **FIXED & VERIFIED (Unit + Build)** |
| **BUG-015** | Sprint 3 | PYQ review queue stability & serialized extension storage queue | **FIXED & VERIFIED (Unit + Build)** |
| **BUG-016** | Sprint 2 | Strict resource workspace/user ownership & background jobs | **FIXED & VERIFIED (SQLite + PG 19.0)** |
| **BUG-017** | Sprint 3 | Handwritten PDF upload preserves typed answers & status guards | **FIXED & VERIFIED (SQLite + PG 19.0)** |
| **BUG-018** | Sprint 3 | Quiz option index rejects boolean / missing values | **FIXED & VERIFIED (SQLite)** |
| **BUG-019** | Sprint 2 | Gemini header auth, custom base URL & circuit breaker isolation | **FIXED & VERIFIED (SQLite)** |
| **BUG-020** | Sprint 4 | Header-safe `Content-Disposition` & chunked streaming body limit | **FIXED & VERIFIED (SQLite + PG 19.0)** |
| **BUG-021** | Sprint 4 | Suspended user blocking, legacy `SECRET_KEY` compat, trusted-proxy IP & rate bucket pruning | **FIXED & VERIFIED (SQLite + PG 19.0)** |
| **BUG-022** | Sprint 4 | Web pagination >50, blob URL cleanup, explicit `null` PATCH clearing, mapping-save gate, subject cleanup, `inspect_study_resource_pdf` dict fix | **FIXED & VERIFIED (Unit + Backend + Build)** |
| **BUG-023** | Sprint 4 | Flashcard server-delete & SM-2 sync, sub-30s progress aggregation & honest empty interview state | **FIXED & VERIFIED (Unit + Backend + Build)** |
| **BUG-024** | Sprint 4 | Latest-request popup guard, active window tab query, `OPEN_SETTINGS` handoff, `unlimitedStorage` & SidePanel Reading controls | **FIXED (Unit + Build; Live Browser E2E BLOCKED)** |
| **BUG-025** | Sprint 4 | Local-day Pomodoro stats, feature-scoped card fetch, PYQ >200 chunking, PDF `/Pages` tree traversal | **FIXED (Unit + Build; Live Browser E2E BLOCKED)** |
| **BUG-026** | Sprint 4 | Dev-bypass lock when disabled, strict `resource_type`, orphan file cleanup, 25 MB client PDF check | **FIXED & VERIFIED (Unit + Backend + PG 19.0)** |
| **BUG-027** | Sprint 4 | Deterministic `check_or_init_engine` migration inspection & dead content script cleanup | **FIXED & VERIFIED (Backend + Build)** |

---

## 3. Repository & Environment Safety Confirmation

- **Branch / Commit:** Verified `exam-mode` at `7463f69d96c75583f2da478e4e6330232481a0b3`, staged diff empty (`git diff --cached --stat`), no commits/pushes/resets performed.
- **Preserved User Files Verified Unchanged:**
  - `backend/.env` (1097 bytes)
  - `backend/test_anvil.db` (811008 bytes)
  - `backend/anvil.db` (335872 bytes)
  - `backend/load_test_anvil.db` (778240 bytes)
  - `piyush.md` (196 bytes)
- **Neon / Cloud Safety:** Zero connections or migrations executed against Neon `production`, `development`, `development-backup`, or `pg-validation`.

---

## 4. Remaining Release Blockers / Pre-Deployment Checks

1. **Live Browser E2E Smoke (`BLOCKED` in this environment):** Run an unpacked Chrome load test of `frontend/dist/` against a running local Web + FastAPI stack to verify `BUG-003` timed exam autosave/reload, `BUG-024` Reading popup & popup-to-sidepanel `OPEN_SETTINGS`, and `BUG-025` Exam contextual workflows interactively.
2. **Staging Database Migration (`alembic upgrade head`):** Apply `001` through `004_preserve_eval_audit_logs` cleanly on the staging Neon `development` branch after explicit team authorization, then run production-config startup validation against configured Redis + PostgreSQL + AI provider credentials.
3. **Human Git Review & Clean Staging:** Stage only intentional source, migration, test, and report files (exclude `.env`, `*.db`, `piyush.md`, `dist/`, node/venv artifacts, and unrelated stray root files).
