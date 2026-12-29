# ANVIL — Database Architecture Decisions & Open Questions

> **Since the ANVIL ID merge:** the shared identity table is `users`. `studio_users` and `studio_refresh_tokens` below
> no longer exist, and revisions `001`-`004` were replaced by `0003_studio_on_anvil_id`. The rest of this document applies
> with `users` in their place.

---

## 1. Key Architectural Decisions

### Decision 1: Extend Existing `studio_users` Instead of Creating a Second `users` Table
- **Choice:** Add `anvil_id` (unique stable identifier e.g. `ANV-...`) and `account_status` (`active|suspended|deleted`) directly onto `studio_users`, and build `user_preferences` referencing `studio_users.id`.
- **Alternatives Considered:** Creating a brand-new `users` table alongside `studio_users`. Rejected because it violates the rule against duplicate auth systems and creates dual foreign-key headaches.
- **Compatibility:** Legacy `/api/auth/*` remains unmounted (`404` per `tests/test_crud.py` and `tests/test_health.py`), while `/api/studio/auth/*` serves as the shared authentication foundation until the extension cloud persistence switch (`require_authenticated_persistence`) is re-enabled with the Reading/Interview teams.

### Decision 2: Keep Legacy Tables Intact While Adding Relational Reading/Exam Tables Non-Destructively
- **Choice:** Preserve `bookmarks`, `notes`, `annotations`, `flashcards`, `questions`, `formulas`, `revision_notes`, `interview_rounds`, `interview_sessions`, `resume_analyses`, `progress_entries` in-place, adding normalized Reading tables (`reading_sources`, `flashcard_decks`, `flashcard_reviews`) and additive nullable columns (`deck_ref_id`, `source_id`) so existing Pydantic schemas and routers break zero existing contracts.
- **Alternatives Considered:** Dropping/splitting `questions` into `interview_questions` and `exam_pyqs` immediately. Rejected because all current Extension endpoints and `tests/test_modes.py` rely directly on `questions.mode`.

### Decision 3: Snapshot Generated Exam Questions (`studio_exam_questions`)
- **Choice:** Store full question text, rubric points, marks, and provenance snapshots on `studio_exam_questions` with an optional `source_question_id` (`ON DELETE SET NULL`).
- **Rationale:** Guarantees that editing a question in the question bank or deleting a source PDF later never corrupts historical mock papers or breaks evaluation mark totals.

### Decision 4: Deterministic Incremental Alembic Chain (`001` → `002` → `003`) Without `create_all()`
- **Problem Observed:** Revision `001_exam_studio_hardening.py` originally invoked `Base.metadata.create_all()`, coupling a historical migration to whatever future SQLAlchemy models might exist in `models.py`. Repository audit (`git status` & `git log`) confirmed `backend/alembic/` was brand-new, untracked on branch `Piushhh`, never committed/pushed, and not deployed via Alembic to any shared or production database.
- **Strategy Chosen:**
  1. Replace `Base.metadata.create_all()` in `001_exam_studio_hardening.py` with explicit deterministic DDL for the exact 26 pre-`002` baseline tables (with `if tbl not in existing_tables` guards for safe idempotency) and dependency-ordered `downgrade()`.
  2. Keep `002_central_architecture.py` strictly declarative for the 8 Central Architecture tables, `anvil_id`, and `002` relational additions.
  3. Add `003_readiness_remediation.py` for final FK resolution, orphan-safe legacy `user_id` unification (`String(36)` → `String(64)`), and `studio_users.anvil_id` non-null enforcement.

### Decision 5: Startup Migration Coordination (Eliminate Competing DDL Runners)
- **Choice:** `app/db/database.py::init_db()` inspects `alembic_version` at startup. When `alembic_version` is present, `init_db()` skips `create_all()` and never runs `run_idempotent_migrations()` (`anvil_schema_migrations`). Empty local SQLite dev databases bootstrap via Alembic (`command.upgrade(cfg, "head")`), while production and non-SQLite databases skip startup DDL and require explicit `alembic upgrade head` deployment runs.
- **Test Compatibility:** `run_idempotent_migrations()` stays in `app/db/migrations.py` strictly as a deprecated helper for existing in-memory SQLite unit tests.

### Decision 6: Missing Foreign Keys & Explicit `ON DELETE` Policies (`003_readiness_remediation`)
- **`annotations.note_id` → `notes.id` (`ON DELETE SET NULL`):** Deleting a note clears `note_id` without destroying the user's webpage highlight.
- **`studio_evaluation_audit_logs.actor_user_id` → `studio_users.id` (`ON DELETE SET NULL`):** Preserves immutable grading & dispute audit records if an actor account is purged.
- **`studio_background_jobs.workspace_id` → `studio_workspaces.id` (`ON DELETE CASCADE`) & `user_id` → `studio_users.id` (`ON DELETE SET NULL`):** Workspace deletion cleans queued/completed workspace jobs, while member deletion preserves workspace job status with `user_id = NULL`.
- **Legacy `user_id` columns (`String(36)` → `String(64)` FK → `studio_users.id`, `ON DELETE CASCADE`):**
  - `bookmarks`, `notes`, `annotations`, `flashcards`, `interview_sessions`, `resume_analyses`, `progress_entries` become `nullable=False` (strict private user ownership; `003` fails loudly rather than silently orphaning existing rows if any unlinked/NULL rows exist).
  - `questions`, `formulas`, `revision_notes` intentionally remain `nullable=True` (`user_id IS NULL` represents public curated ANVIL library content), while `ON DELETE CASCADE` ensures deleting a user removes private items rather than setting `user_id = NULL` and leaking private records into the curated library.
  - All legacy `require_authenticated_persistence()` (`503`) gates remain intact until Reading/Interview persistence routes are migrated and tested.

### Decision 7: Private Object/File Storage Metadata + Strict Exclusion of PDF Blobs from PostgreSQL
- **Choice:** `studio_resources` holds `storage_key`, `mime_type`, `file_size_bytes`, `upload_status`, `scan_status`, and `extraction_status`. Actual PDF bytes remain solely in `FileStorageBackend` (local dev disk or S3/R2 in prod).
- **Important Security Limitation:** `scan_status` defaults honestly to `"not_scanned"` because ClamAV / virus scanning is not currently integrated.

---

## 2. Decisions Requiring Teammate Confirmation

### From Reading Mode Developer:
1. Should `flashcards.user_id`, `notes.user_id`, `annotations.user_id`, and `bookmarks.user_id` become `NOT NULL` with `ForeignKey("studio_users.id")` during the future clean Neon reset, and should extension auth use `/api/studio/auth/*` (or an alias under a new approved prefix)?
2. Confirm exact `anvil_id` format expected by the Reading UI (`ANV-` + 12 alphanumeric uppercase characters vs another format) and whether Reading Mode needs any extra fields on `flashcard_decks` / `reading_sources` (e.g., color, folder, reading time tracking).
3. Confirm whether Reading Mode wants `flashcards` to continue syncing only via `/api/flashcards` or via `flashcard_decks` + `flashcard_reviews` dual-write once auth is re-enabled.

### From Interview Mode Developer:
1. **`interview_rounds` table:** Confirm whether `interview_rounds` should remain populated by curated `Question` categories (current behavior in `routers/interview.py`) or become a user/admin-configurable table backed by real rows.
2. **`interview_sessions` & `resume_analyses` normalization:** Currently `questions` and `answers` inside `interview_sessions` are stored as JSON blobs. Confirm whether Interview Mode requires relational `interview_session_questions` / `interview_session_answers` tables and multi-attempt comparison analytics.
3. **Resumes & Files:** Confirm whether uploaded resume PDFs should also move into private `FileStorageBackend` (referenced by `storage_key` on `resume_analyses`) instead of transient extraction.

---

## 3. Assumptions Not Treated as Final Requirements

- Assuming curated Anvil items (`questions`, `formulas`, `revision_notes` where `user_id IS NULL`) will continue serving unauthenticated extension reads cleanly.
- Assuming `studio_users` acts as the unified user identity table for both ANVIL Web and future authenticated Extension persistence.
- Assuming Chrome Extension local-first Exam Mode features remain offline-capable via `chrome.storage.local` even when a student has not signed in to ANVIL Web.
