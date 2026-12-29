# ANVIL — Database Migration Safety & Neon Development Reset Readiness

> **Since the ANVIL ID merge:** the shared identity table is `users`. `studio_users` and `studio_refresh_tokens` below
> no longer exist, and revisions `001`-`004` were replaced by `0003_studio_on_anvil_id`. The rest of this document applies
> with `users` in their place.

**Validation Date:** 2026-12-17  
**Branch Validated:** `Piushhh`  
**Final Alembic Head Revision:** `003_readiness_remediation`  
**Remote Database Contact:** **None.** Zero connections, drops, or SQL statements were executed against Neon (`development`, `development-backup`, or `production`).

---

## Classification: `READY FOR DEVELOPMENT RESET`

> **PostgreSQL Validation Caveat (Important):** Neither PostgreSQL (`psql` / `pg_ctl` / `initdb`) nor `docker` is installed in this local environment, so all migration, foreign-key, orphan-guard, and full test-suite executions ran against disposable SQLite databases with `PRAGMA foreign_keys=ON`. **PostgreSQL validation remains pending**, and SQLite success alone is not proof of PostgreSQL DDL parity. Run `alembic upgrade head` against a disposable PostgreSQL instance (or the newly cleared Neon `development` branch after snapshot) as the first verification gate during the controlled development reset.

All schema, foreign-key, ownership, orphan-prevention, startup-runner, and historical migration blockers have now been resolved and verified locally:
1. Removed `Base.metadata.create_all()` from `001_exam_studio_hardening.py`; the entire `001 -> 002 -> 003` chain is strictly deterministic and decoupled from future `models.py` edits.
2. Created incremental migration `003_readiness_remediation.py` resolving all 4 missing FKs (`annotations.note_id`, `studio_evaluation_audit_logs.actor_user_id`, `studio_background_jobs.workspace_id`, `studio_background_jobs.user_id`) and aligning all 10 legacy `user_id` columns from `String(36)` to `String(64)` with `ForeignKey("studio_users.id", ondelete="CASCADE")` and explicit orphan checks.
3. Preserved `nullable=True` solely where intentionally required (`questions`, `formulas`, `revision_notes` for curated `user_id IS NULL` library entries, plus audit `SET NULL` actor references), while setting `nullable=False` on all 7 private user-owned legacy tables and on `studio_users.anvil_id`.
4. Eliminated competing startup DDL: `app/db/database.py::init_db()` defers to `alembic_version`, bootstraps empty local SQLite dev via Alembic, and never executes `run_idempotent_migrations()` (`anvil_schema_migrations`) alongside Alembic.
5. Preserved all existing `503` fail-closed guards (`require_authenticated_persistence()`) on un-migrated legacy Reading/Interview/Exam persistence routes.

---

## 1. Historical Migration Strategy & Deterministic Chain (`001 → 002 → 003`)

### Why Rewriting `001` Was Safe Here
Inspection of `git status --short` and `git log -n 8 --oneline` confirmed that `backend/alembic/` and `backend/app/db/migrations.py` were **untracked (`??`) files** introduced in local working changes on branch `Piushhh`, never committed/pushed to GitHub, and unusable by Alembic prior to local `env.py`/`alembic.ini` fixes. No shared or production database had deployed Alembic revision `001`.

### Deterministic Revision Breakdown

| Revision | Down Revision | Scope & Guarantee |
|---|---|---|
| `001_exam_studio_hardening` | `None` | Pure declarative `op.create_table(...)` DDL (zero `Base.metadata.create_all()`) creating the exact **26 pre-002 baseline tables** (11 legacy extension tables with `String(36)` columns + 15 pre-002 Studio/hardening tables) with `if tbl not in existing_tables` guards; dependency-ordered 26-table `downgrade()`. |
| `002_central_architecture` | `001_exam_studio_hardening` | Adds `studio_users.anvil_id`, `studio_users.account_status`, creates the **8 Central Architecture tables** (`user_preferences`, `application_audit_logs`, `reading_sources`, `flashcard_decks`, `flashcard_reviews`, `syllabus_chapters`, `syllabus_topics`, `pomodoro_sessions`), and adds `notes.source_id`, `flashcards.deck_ref_id`, `studio_resources.(uploaded_by_user_id, upload_status, scan_status)`, `studio_generated_exams.created_by_user_id`, `studio_exam_questions.source_question_id`, `studio_exam_attempts.user_id` with FKs & indexes; complete symmetrical `downgrade()`. |
| `003_readiness_remediation` | `002_central_architecture` | Validates zero orphaned/NULL private `user_id` rows & dangling FK references (fail-loud `RuntimeError`, never silently deleting/orphaning data), backfills any `NULL` `studio_users.anvil_id` and enforces `nullable=False`, resolves the 4 missing FKs + indexes (`annotations.note_id`, `studio_evaluation_audit_logs.actor_user_id`, `studio_background_jobs.workspace_id`, `studio_background_jobs.user_id`), and upgrades all 10 legacy `user_id` columns from `String(36)` to `String(64)` FKs referencing `studio_users.id`; complete `downgrade()` to `002`. |

### Startup Migration Coordination
`backend/app/db/database.py::init_db()` (called during FastAPI lifespan in `backend/app/main.py`):
- Inspects `alembic_version`: if present, logs the active revision and returns immediately (no `create_all()`, no `anvil_schema_migrations`).
- For an empty local SQLite development DB (`not settings.is_production`), bootstraps directly via `alembic.command.upgrade(cfg, "head")`.
- For production or PostgreSQL databases lacking `alembic_version`, skips startup DDL and logs a warning requiring `alembic upgrade head`.
- `app/db/migrations.py::run_idempotent_migrations()` remains strictly a deprecated compatibility helper for in-memory SQLite unit tests (`tests/test_hardening.py`, `tests/test_database_architecture.py`).

---

## 2. Resolved Missing Foreign Keys & `ON DELETE` Policies

| Column | Referenced Target | Nullability | `ON DELETE` Policy | Index | Design Rationale |
|---|---|---|---|---|---|
| `annotations.note_id` | `notes.id` | `nullable=True` | `SET NULL` | `ix_annotations_note_id` | Annotations represent webpage highlights that may exist standalone or attached to a note; deleting a note detaches `note_id` without destroying highlights. |
| `studio_evaluation_audit_logs.actor_user_id` | `studio_users.id` | `nullable=True` | `SET NULL` | `ix_studio_evaluation_audit_logs_actor_user_id` | Evaluation override & dispute audit trails are immutable historical records and must survive actor account deletion (`Never CASCADE` audit history). |
| `studio_background_jobs.workspace_id` | `studio_workspaces.id` | `nullable=False` | `CASCADE` | `ix_studio_background_jobs_workspace_id` | Jobs (`mock_generate`, `evaluate`) belong exclusively to a workspace's lifecycle; deleting a workspace removes its queued/completed jobs. |
| `studio_background_jobs.user_id` | `studio_users.id` | `nullable=True` | `SET NULL` | `ix_studio_background_jobs_user_id` | Preserves workspace job telemetry if a workspace member leaves or is deactivated, while preventing dangling non-existent user IDs. |

---

## 3. Resolved Legacy User Identity Relationships (`String(36)` → `String(64)`)

All 10 legacy user-owned tables moved from unlinked `String(36), nullable=True` to `String(64), ForeignKey("studio_users.id", ondelete="CASCADE")` in `models.py` and `003_readiness_remediation`:

| Table | `user_id` Type | Nullable? | FK (`ON DELETE`) | Why Nullability Is Chosen This Way |
|---|---|---|---|---|
| `bookmarks` | `String(64)` | **`False`** | `studio_users.id` (`CASCADE`) | Strictly private user-owned bookmarks; no public catalog exists. |
| `notes` | `String(64)` | **`False`** | `studio_users.id` (`CASCADE`) | Strictly private reading/revision notes (`source_id -> reading_sources.id` remains `SET NULL`). |
| `annotations` | `String(64)` | **`False`** | `studio_users.id` (`CASCADE`) | Strictly private webpage highlights (`note_id -> notes.id` `SET NULL`). |
| `flashcards` | `String(64)` | **`False`** | `studio_users.id` (`CASCADE`) | Strictly private flashcards (`deck_ref_id -> flashcard_decks.id` `SET NULL`). |
| `interview_sessions` | `String(64)` | **`False`** | `studio_users.id` (`CASCADE`) | Private mock interview transcripts and feedback. |
| `resume_analyses` | `String(64)` | **`False`** | `studio_users.id` (`CASCADE`) | Private resume ATS analyses. |
| `progress_entries` | `String(64)` | **`False`** | `studio_users.id` (`CASCADE`) | Private per-user cross-mode activity log. |
| `questions` | `String(64)` | **`True`** *(Intentional)* | `studio_users.id` (`CASCADE`) | `user_id IS NULL` stores **public curated ANVIL PYQ/Interview library** items; `ON DELETE CASCADE` guarantees deleting a user removes private questions instead of setting `user_id = NULL` into the public library. |
| `formulas` | `String(64)` | **`True`** *(Intentional)* | `studio_users.id` (`CASCADE`) | `user_id IS NULL` stores **public curated formula library** (`/api/exam/formulas/library`); `CASCADE` protects against privacy leakage on delete. |
| `revision_notes` | `String(64)` | **`True`** *(Intentional)* | `studio_users.id` (`CASCADE`) | Supports public curated notes (`user_id IS NULL`) alongside private user-owned notes (`CASCADE` on user delete). |

**Orphan Protection:** Migration `003_readiness_remediation` inspects existing rows before applying `ALTER`/FK DDL and aborts with an explicit `RuntimeError` if any private table contains `NULL` or unlinked `user_id` values or if `questions`/`formulas`/`revision_notes` contain non-NULL unlinked `user_id` values. Existing `require_authenticated_persistence()` (`503`) guards on Reading, Exam user persistence, Progress, and Interview routes remain intact.

---

## 4. Complete Ownership Matrix (All 34 Application Tables)

### 4.1 Core Platform & Security Tables

| Table | Owner Column(s) & Type | Nullable | Real FK Exists? | Referenced Table.PK (`ON DELETE`) | Workspace Scoped? | API Authz Enforcement |
|---|---|---|---|---|---|---|
| `studio_users` | `id` (`String(64)` PK), `anvil_id` (`String(32)` UNIQUE, `NOT NULL`), `email` (`String(255)` UNIQUE) | `False` | Root entity | — | No | JWT (`sub=user.id`) + `is_active` check (`require_studio_auth`) |
| `user_preferences` | `user_id` (`String(64)` UNIQUE) | `False` | **Yes** | `studio_users.id` (`CASCADE`) | No | Verified JWT `user.id` |
| `studio_refresh_tokens` | `user_id` (`String(64)`) | `False` | **Yes** | `studio_users.id` (`CASCADE`) | No | Rotating hashed tokens + family reuse revocation |
| `studio_workspaces` | `owner_user_id` (`String(64)`) | `False` | **Yes** | `studio_users.id` (`CASCADE`) | Root workspace (`id` `String(80)`) | Verified via `studio_workspace_members` |
| `studio_workspace_members` | `user_id` (`String(64)`), `workspace_id` (`String(80)`) | `False` | **Yes** | `studio_users.id` (`CASCADE`), `studio_workspaces.id` (`CASCADE`) | `UNIQUE(workspace_id, user_id)` | Checked on every Studio route; forged `X-Anvil-Workspace-Id` rejected (`403`) |
| `application_audit_logs` | `actor_user_id` (`String(64)`), `workspace_id` (`String(80)`) | `True` (both) | **Partial** (`actor_user_id` FK) | `studio_users.id` (`SET NULL`); `workspace_id` intentionally unlinked | Audit metadata | Security audit history retained if workspace/user is purged |

### 4.2 Reading Mode Tables

| Table | Owner Column(s) & Type | Nullable | Real FK Exists? | Referenced Table.PK (`ON DELETE`) | Workspace Scoped? | API Authz Enforcement |
|---|---|---|---|---|---|---|
| `reading_sources` | `user_id` (`String(64)`) | `False` | **Yes** | `studio_users.id` (`CASCADE`) | No (`UNIQUE(user_id, canonical_url)`) | Ready for future authenticated Reading sync |
| `flashcard_decks` | `user_id` (`String(64)`) | `False` | **Yes** | `studio_users.id` (`CASCADE`) | No (`UNIQUE(user_id, title)`) | Ready for future authenticated Reading sync |
| `flashcard_reviews` | `user_id` (`String(64)`), `flashcard_id` (`String(64)`) | `False` | **Yes** | `studio_users.id` (`CASCADE`), `flashcards.id` (`CASCADE`) | No | Ready for future authenticated Reading sync |
| `bookmarks` | `user_id` (`String(64)`) | `False` | **Yes** | `studio_users.id` (`CASCADE`) | No | Fail-closed `503` via `require_authenticated_persistence()` |
| `notes` | `user_id` (`String(64)`), `source_id` (`String(64)`) | `user_id`: `False`; `source_id`: `True` | **Yes** (both) | `studio_users.id` (`CASCADE`), `reading_sources.id` (`SET NULL`) | No | Fail-closed `503` via `require_authenticated_persistence()` |
| `annotations` | `user_id` (`String(64)`), `note_id` (`String(64)`) | `user_id`: `False`; `note_id`: `True` | **Yes** (both) | `studio_users.id` (`CASCADE`), `notes.id` (`SET NULL`) | No | Fail-closed `503` via `require_authenticated_persistence()` |
| `flashcards` | `user_id` (`String(64)`), `deck_ref_id` (`String(64)`) | `user_id`: `False`; `deck_ref_id`: `True` | **Yes** (both) | `studio_users.id` (`CASCADE`), `flashcard_decks.id` (`SET NULL`) | No | Fail-closed `503` via `require_authenticated_persistence()` |

### 4.3 Exam Mode & AI Exam Studio Tables

| Table | Owner Column(s) & Type | Nullable | Real FK Exists? | Referenced Table.PK (`ON DELETE`) | Workspace Scoped? | API Authz Enforcement |
|---|---|---|---|---|---|---|
| `studio_subjects` | `workspace_id` (`String(80)`) | `False` | **Yes** | `studio_workspaces.id` (`CASCADE`) | **Yes** | `require_studio_auth` + `workspace_id` check |
| `syllabus_chapters` | `workspace_id` (`String(80)`), `subject_id` (`String(64)`) | `False` | **Yes** | `studio_workspaces.id` (`CASCADE`), `studio_subjects.id` (`CASCADE`) | **Yes** | Ready for Studio/extension sync (extension offline-first today) |
| `syllabus_topics` | `workspace_id` (`String(80)`), `chapter_id` (`String(64)`) | `False` | **Yes** | `studio_workspaces.id` (`CASCADE`), `syllabus_chapters.id` (`CASCADE`) | **Yes** | Ready for Studio/extension sync (extension offline-first today) |
| `pomodoro_sessions` | `user_id` (`String(64)`), `workspace_id` (`String(80)`), `subject_id`, `chapter_id` | `user_id`/`workspace_id`: `False`; others: `True` | **Yes** (all 4) | `studio_users.id` (`CASCADE`), `studio_workspaces.id` (`CASCADE`), `studio_subjects.id` (`SET NULL`), `syllabus_chapters.id` (`SET NULL`) | **Yes** | Ready for sync (extension offline-first today) |
| `studio_resources` | `workspace_id` (`String(80)`), `uploaded_by_user_id` (`String(64)`), `subject_id` | `workspace_id`: `False`; others: `True` | **Yes** (all 3) | `studio_workspaces.id` (`CASCADE`), `studio_users.id` (`SET NULL`), `studio_subjects.id` (`SET NULL`) | **Yes** | `require_studio_auth` + `workspace_id` check |
| `studio_generated_exams` | `workspace_id` (`String(80)`), `created_by_user_id` (`String(64)`), `subject_id` | `workspace_id`: `False`; others: `True` | **Yes** (all 3) | `studio_workspaces.id` (`CASCADE`), `studio_users.id` (`SET NULL`), `studio_subjects.id` (`SET NULL`) | **Yes** | `require_studio_auth` + `workspace_id` check |
| `studio_exam_questions` | `exam_id` (`String(64)`), `source_question_id` (`String(64)`) | `exam_id`: `False`; `source_question_id`: `True` | **Yes** (both) | `studio_generated_exams.id` (`CASCADE`), `questions.id` (`SET NULL`) | Via `exam_id` | `GeneratedExam.workspace_id == auth.workspace_id` |
| `studio_exam_attempts` | `workspace_id` (`String(80)`), `user_id` (`String(64)`), `exam_id` (`String(64)`) | `workspace_id`/`exam_id`: `False`; `user_id`: `True` | **Yes** (all 3) | `studio_workspaces.id` (`CASCADE`), `studio_users.id` (`SET NULL`), `studio_generated_exams.id` (`CASCADE`) | **Yes** | `require_studio_auth` + `workspace_id` check |
| `studio_submitted_answers` | `attempt_id` (`String(64)`), `question_id` (`String(64)`) | `attempt_id`: `False`; `question_id`: `True` | **Yes** (both) | `studio_exam_attempts.id` (`CASCADE`), `studio_exam_questions.id` (`SET NULL`) | Via `attempt_id` | `ExamAttempt.workspace_id == auth.workspace_id` |
| `studio_evaluation_results` | `attempt_id` (`String(64)`), `question_id` (`String(64)`), `submitted_answer_id` | `attempt_id`/`question_id`: `False`; `submitted_answer_id`: `True` | **Yes** (all 3) | `studio_exam_attempts.id` (`CASCADE`), `studio_exam_questions.id` (`CASCADE`), `studio_submitted_answers.id` (`SET NULL`) | Via `attempt_id` | `ExamAttempt.workspace_id == auth.workspace_id` |
| `studio_evaluation_audit_logs` | `evaluation_id`, `attempt_id`, `actor_user_id` (`String(64)`) | `evaluation_id`/`attempt_id`: `False`; `actor_user_id`: `True` | **Yes** (all 3) | `studio_evaluation_results.id` (`CASCADE`), `studio_exam_attempts.id` (`CASCADE`), `studio_users.id` (`SET NULL`) | Via `attempt_id` | Workspace-verified evaluation routes (`routers/studio.py`) |
| `questions` | `user_id` (`String(64)`) | `True` (`NULL` = curated library) | **Yes** | `studio_users.id` (`CASCADE`) | No | Public `user_id IS NULL` routes; user mutations gated `503` |
| `formulas` | `user_id` (`String(64)`) | `True` (`NULL` = curated library) | **Yes** | `studio_users.id` (`CASCADE`) | No | Public `/formulas/library`; user mutations gated `503` |
| `revision_notes` | `user_id` (`String(64)`) | `True` (`NULL` = curated library) | **Yes** | `studio_users.id` (`CASCADE`) | No | AI generate stateless; user CRUD gated `503` |

### 4.4 Interview Mode & Shared Activity Tables

| Table | Owner Column(s) & Type | Nullable | Real FK Exists? | Referenced Table.PK (`ON DELETE`) | Workspace Scoped? | API Authz Enforcement |
|---|---|---|---|---|---|---|
| `interview_rounds` | None (catalog) | — | **No** | None (legacy unreferenced) | No | Public `/rounds` counts curated `questions` |
| `interview_sessions` | `user_id` (`String(64)`) | `False` | **Yes** | `studio_users.id` (`CASCADE`) | No | Fail-closed `503` via `require_authenticated_persistence()` |
| `resume_analyses` | `user_id` (`String(64)`) | `False` | **Yes** | `studio_users.id` (`CASCADE`) | No | Fail-closed `503` via `require_authenticated_persistence()` |
| `progress_entries` | `user_id` (`String(64)`) | `False` | **Yes** | `studio_users.id` (`CASCADE`) | No | Fail-closed `503` via `require_authenticated_persistence()` |

### 4.5 Infrastructure & Quota Tables

| Table | Owner Column(s) & Type | Nullable | Real FK Exists? | Referenced Table.PK (`ON DELETE`) | Workspace Scoped? | API Authz Enforcement |
|---|---|---|---|---|---|---|
| `studio_background_jobs` | `workspace_id` (`String(80)`), `user_id` (`String(64)`) | `workspace_id`: `False`; `user_id`: `True` | **Yes** (both) | `studio_workspaces.id` (`CASCADE`), `studio_users.id` (`SET NULL`) | **Yes** | `BackgroundJob.workspace_id == auth.workspace_id` |
| `studio_ai_usage_ledger` | `user_id` (`String(64)`), `workspace_id` (`String(80)`), `client_ip_hash` | `True` | **No** *(Intentional)* | Retained independently for billing/quota audit trail after deletions | Optional | Internal `ai_quota_service.py` only |
| `studio_idempotency_records` | `scope_key` (`String(120)`) | `False` | **No** *(Intentional)* | Ephemeral TTL-scoped dedup cache (`UNIQUE(scope_key, operation, idempotency_key)`) | Encoded in `scope_key` | Internal `idempotency_service.py` only |

---

## 5. Observed Verification Commands & Results

1. **Alembic CLI Migration Progression, Downgrade, and Re-Upgrade on Empty Disposable SQLite DB (`disposable_alembic_cli.db`):**
   ```powershell
   $env:DATABASE_URL="sqlite:///./disposable_alembic_cli.db"
   .\venv\Scripts\alembic.exe upgrade 001_exam_studio_hardening
   .\venv\Scripts\alembic.exe upgrade 002_central_architecture
   .\venv\Scripts\alembic.exe upgrade head
   .\venv\Scripts\alembic.exe downgrade 002_central_architecture
   .\venv\Scripts\alembic.exe upgrade head
   .\venv\Scripts\alembic.exe downgrade base
   .\venv\Scripts\alembic.exe upgrade head
   .\venv\Scripts\alembic.exe current
   ```
   - **Result:** Exit code `0`. Final revision: `003_readiness_remediation (head)`. Disposable DB removed cleanly afterward.

2. **Full Automated Backend Suite (`PRAGMA foreign_keys=ON` enabled globally in `tests/conftest.py`):**
   ```powershell
   .\venv\Scripts\python.exe -m pytest -v
   ```
   - **Result:** **`38 passed, 1 warning in 9.80s`** (0 failed, 0 skipped), covering:
     - `test_alembic_upgrade_downgrade_and_reupgrade_cycle`: step-by-step `001 -> 002 -> 003`, all 35 tables, all FKs/indexes, `String(64)` column types, nullability checks, downgrades (`002`, `001`, `base`), and clean re-upgrade.
     - `test_003_rejects_orphaned_legacy_records_without_silent_deletion`: proves `003` aborts cleanly without deleting/orphaning rows when `NULL`/unlinked private `user_id` exists, then upgrades cleanly once linked to a valid `StudioUser`.
     - `test_audit_retention_curated_null_and_fk_deletes_enforced`: proves curated `Question`/`Formula`/`RevisionNote` accept `user_id=None`, private `Question` cascades on user deletion (never leaking as `NULL`), `Note` deletion sets `Annotation.note_id=NULL`, actor deletion retains `EvaluationAuditLog` & `BackgroundJob` (`actor_user_id`/`user_id = NULL`), workspace deletion cascades `BackgroundJob`, and `Bookmark(user_id=None)` raises `IntegrityError`.
     - `test_startup_init_db_skips_competing_runner_when_alembic_present`: proves FastAPI `init_db()` leaves `alembic_version` intact without creating `anvil_schema_migrations`.
     - Full Reading, Exam, Interview, Studio auth/CSRF/workspace isolation, PYQ pattern extraction, quota/idempotency, and AI fail-closed regression tests (`test_crud.py`, `test_modes.py`, `test_studio.py`, `test_hardening.py`, `test_pyq_patterns.py`, `test_exam_ai.py`, `test_ai.py`, `test_health.py`).

3. **PostgreSQL Validation Status:**
   - **Pending:** PostgreSQL (`psql` / `pg_ctl` / `initdb`) and `docker` are unavailable on this workstation, so PostgreSQL server execution could not be performed locally.

---

## 6. Safe Procedure for Controlled Reset of Neon `development` Branch

> **Scope Restriction:** Execute ONLY on the Neon **`development`** branch after explicit authorization. **Never** touch `production` or `development-backup`.

1. **Confirm Target Branch & Backup:** Verify the connection endpoint belongs strictly to Neon `development`. Create a Neon checkpoint/snapshot (e.g., `pre-central-reset-<date>`) before dropping legacy tables.
2. **Stop Competing Connections:** Stop any backend/worker processes targeting Neon `development`.
3. **Reset `public` Schema & Run Alembic (`001 -> 002 -> 003`):**
   ```sql
   DROP SCHEMA public CASCADE;
   CREATE SCHEMA public;
   GRANT ALL ON SCHEMA public TO CURRENT_USER;
   ```
   Then from `Anvil/backend/` with `DATABASE_URL` pointing to Neon `development`:
   ```bash
   alembic upgrade head
   alembic current
   ```
4. **Verify PostgreSQL Schema Parity (First Live PostgreSQL Gate):**
   - Confirm `alembic current` reports `003_readiness_remediation (head)` and `information_schema.tables` has **35 tables** (34 application tables + `alembic_version`) and zero `anvil_schema_migrations`.
   - Inspect `pg_constraint` foreign keys (`CONF` / `ON DELETE CASCADE` / `SET NULL`) and indexes (`ix_annotations_note_id`, `ix_studio_evaluation_audit_logs_actor_user_id`, `ix_studio_users_anvil_id`).
5. **Seed Curated Library & Smoke Test:** Seed curated `questions`/`formulas`/`revision_notes` (`user_id IS NULL`), start the backend (`ENVIRONMENT=development`), and verify `/health/ready`, `/api/exam/formulas/library`, `/api/studio/auth/register` (`ANV-...` creation), and `503` fail-closed responses on un-migrated legacy CRUD routes.
