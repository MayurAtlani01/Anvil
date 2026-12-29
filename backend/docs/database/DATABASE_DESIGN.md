# ANVIL — Central Database Design

> **Since the ANVIL ID merge:** the shared identity table is `users`. `studio_users` and `studio_refresh_tokens` below
> no longer exist, and revisions `001`-`004` were replaced by `0003_studio_on_anvil_id`. The rest of this document applies
> with `users` in their place.

**Target Database:** Neon PostgreSQL (`postgresql+psycopg`) with full SQLite compatibility for local automated test suites (`pytest`).  
**Design Principle:** One shared user identity (`studio_users` with stable `anvil_id`), one workspace authorization model (`studio_workspaces` + `studio_workspace_members`), and cleanly separated **Reading**, **Exam**, and **Interview** domains.

---

## 1. Domain Overview

1. **Core Platform (`Core`):** Shared user identity, user profile/preferences, refresh sessions, workspaces, memberships, file upload registry, AI usage ledger, idempotency records, background jobs, and application audit logs.
2. **Reading Mode (`Reading`):** Canonical source documents, reading notes, annotations linked cleanly to notes/users, flashcard decks, flashcards, and immutable SM-2 flashcard review logs.
3. **Exam Mode & AI Exam Studio (`Exam`):** Curated & personal formulas/questions, syllabus subjects/chapters/topics (relational hierarchy), uploaded study resources (with `upload_status`/`scan_status`), generated exams & frozen question snapshots, server-timed exam attempts, submitted answers, AI evaluations & immutable audit trail, and Pomodoro study sessions.
4. **Interview Mode (`Interview`):** Shared-identity links on existing `interview_sessions` and `resume_analyses`, extensible without altering teammate contracts until Interview requirements are finalized.

---

## 2. Core Platform Tables

### `studio_users` (Shared ANVIL User Identity)
- **Purpose:** Canonical authentication and identity table shared across Chrome Extension, ANVIL Web, Reading, Exam, and Interview modes.
- **Columns:**
  - `id`: `VARCHAR(64)` PK (`susr_...`)
  - `anvil_id`: `VARCHAR(32)` **UNIQUE, NOT NULL, INDEXED** (`ANV-XXXXXXXXXXXX`) — satisfies Reading Mode & cross-product stable ID requirements
  - `email`: `VARCHAR(255)` **UNIQUE, NOT NULL, INDEXED** (stored lowercase trimmed)
  - `full_name`: `VARCHAR(200)` **NOT NULL**
  - `password_hash`: `VARCHAR(500)` **NOT NULL** (Argon2id or RFC 7914 `scrypt` only)
  - `role`: `VARCHAR(32)` **NOT NULL** (`student` | `instructor` | `admin`)
  - `account_status`: `VARCHAR(32)` **NOT NULL** (`active` | `suspended` | `deleted`)
  - `is_active`: `BOOLEAN` **NOT NULL** (retained for compatibility)
  - `created_at`, `updated_at`: `TIMESTAMPTZ` **NOT NULL**

### `user_preferences`
- **Purpose:** Stores user theme, default mode, preferred study timers, and AI/accessibility preferences.
- **Columns:** `id` PK, `user_id` **FK → `studio_users.id` ON DELETE CASCADE, UNIQUE**, `default_mode` (`reading`|`exam`|`interview`), `theme` (`dark`|`light`), `accent_color`, `default_pomodoro_focus_min`, `default_pomodoro_break_min`, `preferences_json` (JSON/JSONB for extensible UI settings), `updated_at`.

### `studio_refresh_tokens`
- **Purpose:** Stateful refresh token rotation and reuse detection.
- **Columns:** `id` PK, `user_id` **FK → `studio_users.id` ON DELETE CASCADE**, `token_hash` UNIQUE, `family_id` INDEXED, `expires_at`, `revoked_at`, `created_at`.

### `studio_workspaces` & `studio_workspace_members`
- **Purpose:** Server-verified multi-tenant ownership boundary. Every private Studio entity carries `workspace_id` validated via membership lookup.
- **Constraints:** `UNIQUE(workspace_id, user_id)`, indexes on `(user_id, workspace_id)`, `owner_user_id` **FK → `studio_users.id` ON DELETE CASCADE**.

### Shared Infrastructure Tables
- **`studio_ai_usage_ledger`**: Transactional quota reservation & real token telemetry (`user_id`, `workspace_id`, `client_ip_hash`, `operation_type`, `provider`, `model`, token metrics, `status`: `reserved|completed|failed|released`). Index `(user_id, operation_type, created_at)`.
- **`studio_idempotency_records`**: `UNIQUE(scope_key, operation, idempotency_key)`, payload `request_hash`, cached HTTP response, TTL `expires_at`.
- **`studio_background_jobs`**: Durable job state (`queued|running|completed|failed|cancelled`), `workspace_id` (**FK → `studio_workspaces.id` ON DELETE CASCADE**), `user_id` (**FK → `studio_users.id` ON DELETE SET NULL**), `progress_pct`, `stage`, JSON payload/result, `attempts_count`, timestamps.
- **`application_audit_logs`**: Structured non-sensitive security audit events (`actor_user_id` **FK → `studio_users.id` ON DELETE SET NULL**, `workspace_id`, `event_type`, `target_type`, `target_id`, `ip_hash`, `details_json`, `created_at`).

---

## 3. Reading Mode Domain Tables

> Note: Legacy Reading/Exam/Interview routes remain fail-closed (`503`) via `require_authenticated_persistence()` until extension auth is rolled out, preserving full compatibility with `tests/test_crud.py` and `tests/test_modes.py`. All legacy user ownership columns are unified in `003_readiness_remediation` to `VARCHAR(64)` with `FK → studio_users.id ON DELETE CASCADE`.

- **`reading_sources`**: Canonical URL/document index per user (`id` PK, `user_id` **FK → `studio_users.id` ON DELETE CASCADE**, `canonical_url`, `domain`, `title`, `created_at`, `last_visited_at`, `UNIQUE(user_id, canonical_url)`).
- **`flashcard_decks`**: Named flashcard decks (`id` PK, `user_id` **FK → `studio_users.id` ON DELETE CASCADE**, `title`, `description`, `source_mode` default `'reading'`, `is_default`, timestamps, `UNIQUE(user_id, title)`).
- **`flashcard_reviews`**: Immutable SM-2 review history (`id` PK, `flashcard_id` **FK → `flashcards.id` ON DELETE CASCADE**, `user_id` **FK → `studio_users.id` ON DELETE CASCADE**, `rating` CHECK 1–5, `previous_interval`, `new_interval`, `previous_ease`, `new_ease`, `next_review_date`, `reviewed_at` INDEXED).
- **Unified Reading entities (`notes`, `annotations`, `bookmarks`, `flashcards`):**
  - `bookmarks`, `notes`, `annotations`, `flashcards`: Require `user_id` (`VARCHAR(64)`, **NOT NULL, FK → `studio_users.id` ON DELETE CASCADE**), plus `annotations.note_id` (**nullable, FK → `notes.id` ON DELETE SET NULL**, keeping standalone highlights intact if a linked note is deleted), `notes.source_id` (**FK → `reading_sources.id` ON DELETE SET NULL**), and `flashcards.deck_ref_id` (**FK → `flashcard_decks.id` ON DELETE SET NULL**).

---

## 4. Exam Mode & AI Exam Studio Domain Tables

### Syllabus & Study Organization
- **`studio_subjects`**: `id` PK, `workspace_id` **FK → `studio_workspaces.id` ON DELETE CASCADE**, `name`, `code`, `university`, `course`, `semester`, `description`, timestamps. Index `(workspace_id, created_at)`.
- **`syllabus_chapters`**: Relational chapters per subject (`id` PK, `subject_id` **FK → `studio_subjects.id` ON DELETE CASCADE**, `workspace_id` **FK → `studio_workspaces.id` ON DELETE CASCADE**, `title`, `description`, `order_index`, timestamps).
- **`syllabus_topics`**: Relational topics & completion progress per chapter (`id` PK, `chapter_id` **FK → `syllabus_chapters.id` ON DELETE CASCADE**, `workspace_id` **FK → `studio_workspaces.id` ON DELETE CASCADE**, `title`, `completed`, `completed_at`, `order_index`, `notes`).
- **`pomodoro_sessions`**: Focused study sessions linked to user/workspace/subject/chapter (`id` PK, `workspace_id` **FK → `studio_workspaces.id` ON DELETE CASCADE**, `user_id` **FK → `studio_users.id` ON DELETE CASCADE**, `subject_id` **FK → `studio_subjects.id` ON DELETE SET NULL**, `chapter_id` **FK → `syllabus_chapters.id` ON DELETE SET NULL**, `focus_title`, `preset`, `planned_minutes`, `actual_seconds`, `started_at`, `ended_at`).

### Study Resources & Private File Metadata
- **`studio_resources`**: `id` PK, `workspace_id` **FK → `studio_workspaces.id` ON DELETE CASCADE**, `subject_id` **FK → `studio_subjects.id` ON DELETE SET NULL**, `uploaded_by_user_id` **FK → `studio_users.id` ON DELETE SET NULL**, `filename`, `storage_key` UNIQUE, `mime_type`, `file_size_bytes`, `upload_status` (`pending|uploaded|deleted`), `scan_status` (`not_scanned|clean|flagged`), `extraction_status` (`extracted|scanned|failed`), `resource_type`, `university`, `course`, `semester`, `exam_year`, `paper_code`, `page_count`, `extracted_chapters` JSON, `extracted_questions` JSON, `metadata_confirmed`.

### Mock Exams, Snapshots, Attempts, Answers & Audits
- **`studio_generated_exams`**: `id` PK, `workspace_id` **FK → `studio_workspaces.id` ON DELETE CASCADE**, `subject_id` **FK → `studio_subjects.id` ON DELETE SET NULL**, `created_by_user_id` **FK → `studio_users.id` ON DELETE SET NULL**, `title`, `mode`, `total_marks` (CHECK > 0), `duration_minutes` (CHECK > 0), `difficulty`, `question_count`, `source_resource_ids` JSON, `sections_meta` JSON, `marking_scheme_confirmed`.
- **`studio_exam_questions` (Immutable Paper Snapshots)**: `id` PK, `exam_id` **FK → `studio_generated_exams.id` ON DELETE CASCADE**, `source_question_id` **FK → `questions.id` ON DELETE SET NULL** (ensuring edited source PYQs never corrupt past generated papers), `order_index`, `question_number`, `question_text`, `question_type`, `marks` (CHECK > 0), `topic`, `chapter`, `rubric_points` JSON, `model_answer_outline`, `source_provenance` JSON, `evaluation_supported`.
- **`studio_exam_attempts`**: `id` PK, `workspace_id` **FK → `studio_workspaces.id` ON DELETE CASCADE**, `user_id` **FK → `studio_users.id` ON DELETE SET NULL**, `exam_id` **FK → `studio_generated_exams.id` ON DELETE CASCADE**, `status` FSM, `submission_mode`, `started_at`, `duration_seconds`, `deadline_at`, `submitted_at`, `time_spent_seconds`, `version` (optimistic CAS lock), `answer_sheet_storage_key`, `total_awarded_marks`, `max_marks`, `percentage`.
- **`studio_submitted_answers`**: `id` PK, `attempt_id` **FK → `studio_exam_attempts.id` ON DELETE CASCADE**, `question_id` **FK → `studio_exam_questions.id` ON DELETE SET NULL**, `typed_answer`, `ocr_extracted_text`, `source_pages` JSON, `ocr_confidence`, `mapping_confidence`, `needs_review`.
- **`studio_evaluation_results`**: `id` PK, `attempt_id` **FK → `studio_exam_attempts.id` ON DELETE CASCADE**, `question_id` **FK → `studio_exam_questions.id` ON DELETE CASCADE**, `submitted_answer_id` **FK → `studio_submitted_answers.id` ON DELETE SET NULL**, `max_marks`, `awarded_marks` (immutable AI score), `student_override_marks`, `student_challenge_note`, `evaluation_version`, rubric dimensions JSON.
- **`studio_evaluation_audit_logs`**: `id` PK, `evaluation_id` **FK → `studio_evaluation_results.id` ON DELETE CASCADE**, `attempt_id` **FK → `studio_exam_attempts.id` ON DELETE CASCADE**, `actor_user_id` **FK → `studio_users.id` ON DELETE SET NULL**, `action` (`ai_initial|student_dispute|reviewer_adjustment`), `previous_marks`, `new_marks`, `reason`, `evaluation_version`, `created_at`.

### Curated vs Personal Exam Repositories (Existing `questions`, `formulas`, `revision_notes`)
- Retain `user_id` (`VARCHAR(64)`, **nullable, FK → `studio_users.id` ON DELETE CASCADE**): `user_id IS NULL` intentionally represents **public curated ANVIL library items** (`isLibrary=True`), while user-owned entries link strictly to `studio_users.id`. Using `ON DELETE CASCADE` guarantees user account deletion removes private rows instead of setting `user_id = NULL` and leaking private data into the public library.

---

## 5. Interview Mode & Shared Activity Tables

- **`interview_rounds`**: Retained untouched (legacy compatibility; current routes compute rounds dynamically from curated `questions` where `mode='interview'`).
- **`interview_sessions`**, **`resume_analyses`**, **`progress_entries`**: Require `user_id` (`VARCHAR(64)`, **NOT NULL, FK → `studio_users.id` ON DELETE CASCADE**); existing routes remain `503`-gated via `require_authenticated_persistence()` until Interview/extension authentication is finalized.

---

## 6. Deletion & Retention Policies

- **Account deletion:** Soft-deactivation via `account_status='deleted'` / `is_active=False` immediately revoking all `studio_refresh_tokens`; hard cascade delete cleans user-owned decks, preferences, and owned workspaces if GDPR purge is invoked.
- **Exam snapshot preservation:** `studio_exam_questions` stores copied question text, rubric, and marks, while `source_question_id` uses `ON DELETE SET NULL` so editing or deleting source questions never alters past attempts or evaluation reports.
- **PDF storage cleanup:** Deleting a `studio_resources` row removes the private PDF object via `FileStorageBackend.delete(storage_key)`. Uploaded files beyond `STORAGE_RETENTION_DAYS` (default 90 days) and orphaned files absent from `studio_resources` / `studio_exam_attempts` are purged via storage maintenance hooks.
- **Audit & Quota preservation:** `studio_ai_usage_ledger`, `application_audit_logs` (`actor_user_id` **ON DELETE SET NULL**), and `studio_evaluation_audit_logs` (`actor_user_id` **ON DELETE SET NULL**) avoid cascading user deletes so historical billing, security, and evaluation adjustment trails survive user deactivation.
- **Background jobs lifecycle:** `studio_background_jobs` cascades when its owning `studio_workspaces` row is deleted (`ON DELETE CASCADE`) while retaining job records if an individual user leaves (`user_id` **ON DELETE SET NULL**).

---

## 7. PostgreSQL (Neon) vs SQLite Compatibility Notes

| Concern | Neon PostgreSQL Production | SQLite Local Dev & Pytest |
|---|---|---|
| Row-level locking | `SELECT ... FOR UPDATE` (`with_for_update()`) active on quota & attempt rows | SQLite lacks `FOR UPDATE`; writes serialized by DB file lock + atomic SQL `UPDATE ... WHERE version = expected` CAS |
| Foreign key enforcement | Enforced natively | Requires `PRAGMA foreign_keys=ON` listener on SQLite engine connections when testing FK cascades |
| DDL alterations | Native `ALTER TABLE ... ADD CONSTRAINT` supported | SQLite cannot `ALTER TABLE ADD CONSTRAINT` directly; Alembic migrations use `batch_alter_table` or create new tables with FKs upfront |
| TLS / Connection pooling | Enforces `sslmode=require` + `pool_pre_ping=True` + `pool_recycle=300` | `check_same_thread=False`, no SSL |
| JSON columns | Maps to `JSON` / `JSONB` cleanly in SQLAlchemy 2.x | Serialized text `JSON` in SQLite |
