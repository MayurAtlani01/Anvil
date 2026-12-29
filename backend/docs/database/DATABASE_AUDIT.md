# ANVIL — Central Database Audit

> **Since the ANVIL ID merge:** the shared identity table is `users`. `studio_users` and `studio_refresh_tokens` below
> no longer exist, and revisions `001`-`004` were replaced by `0003_studio_on_anvil_id`. The rest of this document applies
> with `users` in their place.

**Branch audited:** `Piushhh`  
**Audit scope:** `backend/app/db/`, `backend/app/routers/`, `backend/app/schemas/`, `backend/app/services/`, `backend/app/core/config.py`, `backend/app/main.py`, `backend/alembic/`, `backend/tests/`, and frontend extension/web stores (`frontend/src/store/`, `frontend/src/types/`, `web/src/`).  
**Remote database contact:** None. All inspection was local and read-only against code and test fixtures.

---

## 1. Existing Table Inventory

Currently `backend/app/db/models.py` defines **27 SQLAlchemy models** across two generations:

### 1.1 Legacy / Extension-Era Tables (`backend/app/db/models.py` lines 28–205)

| Table | Primary Key | Owner Column | Foreign Keys | Active Code Usage | Assessment |
|---|---|---|---|---|---|
| `bookmarks` | `id` (`String(64)`) | `user_id` (`String(36)`, nullable, indexed, no FK) | None (`content_id` polymorphic string) | `routers/bookmarks.py`, `exam.py`, `interview.py` (all persistence routes gated `503` by `require_authenticated_persistence`) | Used conceptually; needs real user FK & unique constraint `(user_id, url, content_type, content_id)` |
| `notes` | `id` (`String(64)`) | `user_id` (`String(36)`, nullable, indexed, no FK) | None | `routers/notes.py` (`503`-gated); Reading extension uses local `chrome.storage` fallback | Used conceptually for Reading notes; missing `user_id` FK & canonical document link |
| `annotations` | `id` (`String(64)`) | `user_id` (`String(36)`, nullable, indexed, no FK) | None (`note_id` has no FK to `notes.id`) | `routers/annotations.py` (`503`-gated) | Used for highlights; missing FKs to user and `notes` |
| `flashcards` | `id` (`String(64)`) | `user_id` (`String(36)`, nullable, indexed, no FK) | None (`deck_id` plain string `"default"`) | `routers/flashcards.py` (`503`-gated) & `routers/progress.py` | **Partial**: overwrites SM-2 fields in-place; lacks `flashcard_decks` & `flashcard_reviews` history table |
| `questions` | `id` (`String(64)`) | `user_id` (`String(36)`, nullable, indexed, no FK) | None | `routers/exam.py` (curated PYQs `/pyqs/library`), `routers/interview.py` (`/questions`, `/rounds`) | **Overloaded** across `mode='interview'` and `mode='exam'`; nullable `user_id` intentionally indicates curated Anvil library items (`user_id IS NULL`) |
| `formulas` | `id` (`String(64)`) | `user_id` (`String(36)`, nullable, indexed, no FK) | None | `routers/exam.py` (`/formulas/library`) | Active for curated formulas (`user_id IS NULL`); extension personal formulas currently stored locally (`anvil_exam_formulas_data`) |
| `revision_notes` | `id` (`String(64)`) | `user_id` (`String(36)`, nullable, indexed, no FK) | None | `routers/exam.py` (`/revision-notes/*`, user routes `503`-gated) | Extension local-first currently; cloud table lacks subject/chapter FK |
| `interview_rounds` | `id` (`String(64)`) | None | None | **Unreferenced in `routers/interview.py`** (`get_rounds_compat` builds hardcoded list from `Question` counts) | **Legacy / unused table** (retain untouched for compatibility until reset approved) |
| `interview_sessions` | `id` (`String(64)`) | `user_id` (`String(36)`, nullable, indexed, no FK) | None (`round_id` plain string) | `routers/interview.py` (`503`-gated) | Pending Interview teammate domain requirements |
| `resume_analyses` | `id` (`String(64)`) | `user_id` (`String(36)`, nullable, indexed, no FK) | None | `routers/interview.py` (`503`-gated) | Pending Interview teammate domain requirements |
| `progress_entries` | `id` (`String(64)`) | `user_id` (`String(36)`, nullable, indexed, no FK) | None | `routers/progress.py` (`503`-gated) | Polymorphic cross-mode activity log relying on `metadata_json` |

### 1.2 AI Exam Studio, Hardening & Auth Tables (`backend/app/db/models.py` lines 211–517)

| Table | Primary Key | Owner / Scope Column | Foreign Keys | Active Code Usage | Assessment |
|---|---|---|---|---|---|
| `studio_users` | `id` (`String(64)`) | `id`, `email` (unique) | Root identity | `routers/studio_auth.py`, `dependencies/studio_auth.py` | **Needs shared identity additions**: missing stable `anvil_id`, `account_status`, profile/preferences link |
| `studio_refresh_tokens` | `id` (`String(64)`) | `user_id` | `studio_users.id` (CASCADE) | `routers/studio_auth.py` | Solid; supports token rotation & family reuse revocation |
| `studio_workspaces` | `id` (`String(80)`) | `owner_user_id` | `studio_users.id` (CASCADE) | `routers/studio_auth.py`, `dependencies/studio_auth.py` | Active shared workspace entity |
| `studio_workspace_members` | `id` (`String(64)`) | `(workspace_id, user_id)` unique | `studio_workspaces.id`, `studio_users.id` (CASCADE) | `dependencies/studio_auth.py` | Enforces server-side workspace authorization |
| `studio_subjects` | `id` (`String(64)`) | `workspace_id` | None to `studio_workspaces.id` yet | `routers/studio.py` | Missing FK to `studio_workspaces.id`; needs chapter/topic normalization if syncing Extension syllabus |
| `studio_resources` | `id` (`String(64)`) | `workspace_id` | `studio_subjects.id` (SET NULL) | `routers/studio.py` | Stores file metadata only (good — no binaries in DB); lacks explicit `upload_status`, `scan_status`, and FK to `studio_workspaces.id` |
| `studio_generated_exams` | `id` (`String(64)`) | `workspace_id` | `studio_subjects.id` (SET NULL) | `routers/studio.py` | Stores mock exam blueprint; needs FK to `studio_workspaces.id` and `created_by_user_id` |
| `studio_exam_questions` | `id` (`String(64)`) | via `exam_id` | `studio_generated_exams.id` (CASCADE) | `routers/studio.py` | Already snapshots immutable question text, marks, rubric points, and provenance JSON per exam |
| `studio_exam_attempts` | `id` (`String(64)`) | `workspace_id` | `studio_generated_exams.id` (CASCADE) | `routers/studio.py` | Has `started_at`, `duration_seconds`, `deadline_at`, `version`, state machine; missing `user_id` FK |
| `studio_submitted_answers` | `id` (`String(64)`) | via `attempt_id` | `studio_exam_attempts.id` (CASCADE), `studio_exam_questions.id` (SET NULL) | `routers/studio.py` | Solid; supports typed & OCR answers + mapping review flags |
| `studio_evaluation_results` | `id` (`String(64)`) | via `attempt_id` | `studio_exam_attempts.id`, `studio_exam_questions.id`, `studio_submitted_answers.id` | `routers/studio.py` | Solid; preserves `awarded_marks` separately from `student_override_marks` |
| `studio_evaluation_audit_logs` | `id` (`String(64)`) | `actor_user_id` | `studio_evaluation_results.id`, `studio_exam_attempts.id` (CASCADE) | `routers/studio.py` | Preserves AI vs student dispute vs instructor override history |
| `studio_ai_usage_ledger` | `id` (`String(64)`) | `user_id`, `workspace_id`, `client_ip_hash` | None (audit ledger retained independently) | `services/ai_quota_service.py` | Transactional quota reservation/reconciliation ledger |
| `studio_idempotency_records` | `id` (`String(64)`) | `scope_key` | Unique `(scope_key, operation, idempotency_key)` | `services/idempotency_service.py` | Durable idempotency guard |
| `studio_background_jobs` | `id` (`String(64)`) | `workspace_id`, `user_id` | None | `services/job_service.py`, `workers/studio_worker.py` | Durable async job state |

---

## 2. Identified Architectural Problems

1. **Fragmented Ownership & Missing Foreign Keys:**
   - Legacy tables (`bookmarks`, `notes`, `annotations`, `flashcards`, `interview_sessions`, `resume_analyses`, `progress_entries`, user-owned `questions`/`formulas`/`revision_notes`) use `user_id: String(36)` with **no Foreign Key constraint** and **nullable=True**, whereas `studio_users.id` is `String(64)`.
   - Studio domain tables (`studio_subjects`, `studio_resources`, `studio_generated_exams`, `studio_exam_attempts`) hold `workspace_id` strings without a Foreign Key constraint pointing to `studio_workspaces.id`.
2. **Dual Authentication Boundary:**
   - Extension legacy cloud routes remain disabled (`503`) by `app/dependencies/__init__.py::require_authenticated_persistence()` after commit `ef47505`, while Web Studio has full working auth under `/api/studio/auth/*`. Keeping `/api/auth/*` returning `404` is currently asserted by `tests/test_crud.py` and `tests/test_health.py`.
3. **Reading Mode Flashcard Data Loss Risk:**
   - `Flashcard` (`flashcards`) has no `flashcard_decks` parent table and overwrites SM-2 state on every review (`routers/flashcards.py` lines 97–108), losing historical review performance, response ratings, and timestamps.
   - `annotations.note_id` has no FK to `notes.id`.
4. **Chrome Extension Exam Mode Data Lives Only in Browser Storage:**
   - Syllabus Tracker (`anvil_exam_syllabus_data`), Pomodoro Sessions (`anvil_exam_pomodoro_sessions`), Personal Question Bank (`anvil_exam_question_bank`), Personal Revision Notes, and Quizzes currently persist only in `chrome.storage.local`. Relational cloud sync tables are needed to share progress between Chrome Extension and ANVIL Web.
5. **Migration History Mixes `Base.metadata.create_all()`:**
   - `backend/alembic/versions/001_exam_studio_hardening.py` calls `Base.metadata.create_all(bind=bind)`, which defeats strict point-in-time schema tracking as models evolve.
6. **File Metadata Missing Explicit Scan & Upload Lifecycle:**
   - `studio_resources` tracks `extraction_status` but lacks explicit `upload_status` (`pending` | `uploaded` | `deleted`) and `scan_status` (`not_scanned` | `clean` | `quarantined`).

---

## 3. Data Persistence vs Browser-Local State Classification

| Feature / Data | Must Be Persisted in Central DB | Remains Browser-Local (`chrome.storage.local` / `localStorage`) |
|---|---|---|
| User identity (`anvil_id`, email, hashed password), preferences, workspaces, sessions | **Yes (Core Platform)** | Cached UI session hints & non-sensitive theme/accent choice |
| Reading Mode bookmarks, notes, highlights, decks, flashcards, review logs | **Yes (Reading Domain)** when user signs in | Local offline cache & active highlight range cache |
| Exam Studio subjects, PDF metadata, mock papers, snapshots, attempts, answers, AI grades, audits | **Yes (Exam Studio)** | Active in-browser unsaved keystroke buffer before autosave |
| Extension Syllabus, Personal Question Bank, Formulas, Notes, Quizzes, Pomodoro history | **Yes (for authenticated cross-device sync)** | Primary offline-first cache when extension runs unauthenticated |
| Ephemeral UI state (`SideSectionNav` collapse, active tab, Pomodoro 1s display ticker, draft form text) | No | **Yes (Chrome Extension / Browser local only)** |
| Raw PDF binaries & uploaded handwritten scans | **No (Private File/Object Storage only via `storage_key`)** | Temporary File object during upload only |
| Distributed rate-limit sliding windows & job queue notifications | **No (Redis only)** | Not applicable |
