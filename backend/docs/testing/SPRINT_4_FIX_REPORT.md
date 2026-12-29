# ANVIL — Sprint 4 Final Hardening Fix Report

**Branch:** `exam-mode`  
**Base Commit:** `7463f69d96c75583f2da478e4e6330232481a0b3`  
**Scope:** `BUG-020` through `BUG-027` from the ANVIL Master Quality Audit  

---

## 1. Sprint 4 Issue Status Matrix

| Audit ID | Area | Summary of Implemented Fix | Status | Verification Evidence |
|---|---|---|---|---|
| **BUG-020** | Backend File & Upload Security | Added `sanitize_download_filename` and RFC 5987 `build_content_disposition` in `file_storage.py`; applied to studio resource & answer-sheet downloads (`studio.py`). Wrapped `request._receive` inside `RequestHardeningMiddleware` (`observability.py`) to enforce `MAX_REQUEST_BODY_BYTES` on chunked/streaming bodies without `Content-Length`, returning HTTP `413` immediately. | **FIXED & VERIFIED** | `test_bug020_content_disposition_sanitization_and_unicode`, `test_bug020_download_headers_and_chunked_streaming_limit` (SQLite + PostgreSQL 19.0) |
| **BUG-021** | Backend Auth, Config & Rate Limiting | Enforced `StudioUser.account_status == "active"` in both `require_studio_auth` (`dependencies/studio_auth.py`) and `refresh_studio_session` (`routers/studio_auth.py`). Added `SECRET_KEY` legacy compatibility (>=32 chars fallback to `AUTH_SECRET_KEY`) and `RATE_LIMIT_TRUSTED_PROXIES` list parsing (`core/config.py`). Added trusted-proxy `extract_client_ip` and automatic bucket pruning in `InMemoryRateLimiter` (`services/rate_limiter.py`). | **FIXED & VERIFIED** | `test_bug021_suspended_user_blocked_on_auth_and_refresh`, `test_bug021_production_secret_compatibility_and_validation`, `test_bug021_trusted_proxy_rate_limiter_and_bucket_pruning`, `test_live_postgresql_sprint4_suspension_metadata_and_resources` |
| **BUG-022** | ANVIL Web UX, Pagination & Error Paths | Implemented `fetchAllPaginated` (`listAllResources`, `listAllExams`, `listAllAttempts`) so collections >50 items load without silent truncation or duplicates. Added `URL.revokeObjectURL` cleanup on downloads (`MyResourcesPage.tsx`, `HistoryPage.tsx`). Fixed PATCH metadata clearing via `model_fields_set` so explicit `null` clears `examYear`/`university` (`studio.py` + `buildResourceMetadataPatch`). Aborted evaluation when saving question mappings fails (`runMappingThenEvaluate`), added per-section `questionType`, cleared stale `subjectId` on subject delete (`clearSubjectFromCachedEntities`), guarded duplicate deletes with error surfacing, and updated `SettingsPage.tsx` with `SETTINGS_AUTH_GUIDANCE`. Also fixed `inspect_study_resource_pdf` (`exam_studio_service.py`) dict/model handling. | **FIXED & VERIFIED** | `test_bug022_patch_resource_allows_explicit_null_clearing` (SQLite + PG); `web/src/utils/studioReliability.test.ts` (5/5 unit checks) + `web` `tsc --noEmit` & `vite build` |
| **BUG-023** | Flashcards Sync & Progress Accuracy | Updated `flashcardsService.ts` + `useFlashcardsStore.ts` via `mergeServerAndLocalFlashcards` and `selectDueFlashcardsForDeck` so server deletions aren't resurrected and server SM-2 intervals win. Updated backend `compute_progress_stats_for_user` (`routers/progress.py`) and extension `Progress.tsx` to aggregate total seconds before rounding to minutes so sub-30s activities aren't lost. Fixed `useInterviewStore.ts` to keep empty question list empty instead of falling back to mock data. | **FIXED & VERIFIED (Unit/Backend)** / **UI Manual BLOCKED** | `test_bug023_progress_aggregates_sub_30s_durations_before_rounding`; `sprint4Helpers.test.ts` (`BUG-023` 2/2); Extension `tsc --noEmit` & `vite build` |
| **BUG-024** | Extension Reading, Popup & SidePanel Polish | Added `createLatestRequestGuard` in `ReadingContextualPopup.tsx` to cancel stale responses. Synced `speechRateRef` and added `purple`/`pink` highlight support in `content/index.tsx`. Updated `PopupShell.tsx` to query `{ active: true, currentWindow: true }` and deliver `OPEN_SETTINGS` cleanly to `SidePanelShell.tsx`. Updated `background/index.ts` `activateMode` to preserve valid existing `subView`. Added `unlimitedStorage` in `manifest.config.ts` and `isStorageQuotaError` rejection in `storage.ts`. Fixed Reading Mode `handleSaveFeed` (`normalizeHttpUrl` + `notesService.create`), persisted pin preference, and active minimize/restore bar in `SidePanelShell.tsx`. | **FIXED (Unit/Build)** / **Live Chrome E2E BLOCKED** | `sprint4Helpers.test.ts` (`BUG-024`); Extension `tsc --noEmit` & `vite build`; live Chrome DevTools unavailable on ports `9222`/`9229` |
| **BUG-025** | Extension Exam Mode, PYQ & PDF Extraction | Fixed `SyllabusTracker.tsx` auto-expand to run once per mount. Switched `PomodoroTimer.tsx` today filter to local calendar day (`buildLocalDateKey`). Wired `FloatingExamCard.tsx` to `reconcilePomodoroState` and feature-scoped fetches (aligned `feature === 'frequent'`). Updated `PyqPatternExplorer.tsx` via `chunkQuestionsForPyqAnalysis` (chunks of 200 up to 600 with explicit truncation notice). Rewrote `pdfClientExtractor.ts` using `traversePdfPageObjectIds` (`/Catalog -> /Pages -> /Kids`) and word-boundary `/\bstream/` parsing. Removed unused `SearchInput` usage and made Web Studio URL configurable (`VITE_ANVIL_WEB_URL` / `localStorage.anvil_web_url`) in `ExamView.tsx`. | **FIXED (Unit/Build)** / **Live Chrome E2E BLOCKED** | `sprint4Helpers.test.ts` (`BUG-025`); Extension `tsc --noEmit` & `vite build` |
| **BUG-026** | Residual Security & Cleanup Defense | Closed `get_studio_me` dev-bypass fallback whenever `AUTH_DEV_ALLOW_HEADER_BYPASS` is false (`routers/studio_auth.py`). Enforced HTTP `422` validation on invalid `resource_type` (`routers/studio.py`). Added `_cleanup_orphaned_workspace_files` on subject deletion and reference-count checks on resource deletion (`services/exam_studio_service.py`). Added client 25 MB PDF pre-upload validation (`validateClientPdfSize`). | **FIXED & VERIFIED** | `test_bug026_strict_resource_type_subject_cleanup_and_job_validation`, `test_bug026_me_does_not_expose_dev_bypass_when_disabled`, `BUG-026` Web test |
| **BUG-027** | Startup Schema Detection & Dead Code Cleanup | Extracted `check_or_init_engine` (`db/database.py`) to distinguish Alembic-stamped, fresh Alembic-bootstrapped, legacy `anvil_schema_migrations`, and unstamped schemas cleanly. Removed 5 verified unused legacy content components (`SelectionToolbar.tsx`, `ReadingHoverOverlay.tsx`, `FloatingSummaryCard.tsx`, `FloatingSelectionSummary.tsx`, `HoverMeaningPopover.tsx`). | **FIXED & VERIFIED** | `test_bug027_init_db_handles_stamped_vs_legacy_unstamped_cleanly`; `tsc --noEmit` + `vite build` (Extension) |

---

## 2. Modified & Added Code Files (Sprint 4)

- **Backend:**
  - `backend/app/core/config.py`, `backend/app/core/observability.py`
  - `backend/app/db/database.py`
  - `backend/app/dependencies/studio_auth.py`, `backend/app/routers/studio_auth.py`
  - `backend/app/routers/progress.py`, `backend/app/routers/studio.py`
  - `backend/app/services/exam_studio_service.py`, `backend/app/services/file_storage.py`, `backend/app/services/rate_limiter.py`
  - `backend/tests/test_sprint4_fixes.py` (new)
- **ANVIL Web:**
  - `web/src/utils/studioReliability.ts`, `web/src/utils/studioReliability.test.ts` (new)
  - `web/src/services/studioApi.ts`, `web/src/store/useStudioStore.ts`
  - `web/src/pages/ExamStudioPage.tsx`, `web/src/pages/HistoryPage.tsx`, `web/src/pages/MyResourcesPage.tsx`, `web/src/pages/SettingsPage.tsx`
- **Chrome Extension:**
  - `frontend/manifest.config.ts`
  - `frontend/src/utils/sprint4Helpers.ts`, `frontend/src/utils/sprint4Helpers.test.ts` (new)
  - `frontend/src/background/index.ts`, `frontend/src/services/storage/storage.ts`, `frontend/src/services/storage/flashcardsService.ts`
  - `frontend/src/store/useFlashcardsStore.ts`, `frontend/src/store/useInterviewStore.ts`
  - `frontend/src/components/PopupShell.tsx`, `frontend/src/components/Progress.tsx`, `frontend/src/components/SidePanelShell.tsx`
  - `frontend/src/content/ReadingContextualPopup.tsx`, `frontend/src/content/FloatingExamCard.tsx`, `frontend/src/content/index.tsx`
  - `frontend/src/modes/exam/ExamView.tsx`, `frontend/src/modes/exam/syllabus/SyllabusTracker.tsx`, `frontend/src/modes/exam/timer/PomodoroTimer.tsx`, `frontend/src/modes/exam/pyq-explorer/PyqPatternExplorer.tsx`, `frontend/src/modes/exam/pyq-explorer/pdfClientExtractor.ts`
  - Removed 5 dead content components under `frontend/src/content/`
