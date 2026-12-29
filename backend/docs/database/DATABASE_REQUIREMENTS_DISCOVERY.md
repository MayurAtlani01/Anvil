# ANVIL — Complete Database Requirements & Architecture Discovery

> **Since the ANVIL ID merge:** the shared identity table is `users`. `studio_users` and `studio_refresh_tokens` below
> no longer exist, and revisions `001`-`004` were replaced by `0003_studio_on_anvil_id`. The rest of this document applies
> with `users` in their place.

**Discovery Date:** 2026-12-17  
**Repository Branch:** `Piushhh`  
**Validated PostgreSQL Schema Baseline:** Alembic revision `003_readiness_remediation` (verified on disposable Neon branch `pg-validation`: `34` application tables + `alembic_version`, `35` PKs, `53` FKs, `138` indexes, `6` UNIQUE constraints)  
**Scope & Restrictions Observed:** Read-only repository and architecture discovery. Zero source files, migrations, `.env` files, or databases were modified.

---

## 1. Executive Summary

ANVIL spans three learning domains—**Reading Mode**, **Exam Mode / AI Exam Studio**, and **Interview Mode**—across three client surfaces (`frontend/` Chrome Extension MV3, `web/` ANVIL Web SPA, and `anvil-website/` static marketing site) backed by one FastAPI + SQLAlchemy backend (`backend/app/`).

### Key Architectural Findings
1. **Asymmetric Backend Maturity:**
   - **AI Exam Studio (`web/` + `routers/studio.py` + `routers/studio_auth.py`)** has a complete multi-tenant PostgreSQL implementation: Argon2id/scrypt password hashing, short-lived JWT + rotating refresh tokens with reuse detection, CSRF protection, `StudioWorkspace` / `WorkspaceMember` authorization, `IdempotencyRecord`, `AIUsageLedger` quota reservation, `BackgroundJob` lifecycle, `FileStorageBackend`, immutable `GeneratedExamQuestion` paper snapshots, server-timed `ExamAttempt` CAS locks, and `EvaluationAuditLog`.
   - **Chrome Extension Persistence (Reading, Exam Extension features, Interview)** remains **offline-first (`chrome.storage.local` + `IndexedDB`)**, because all user-scoped legacy REST routes (`/api/bookmarks`, `/api/notes`, `/api/annotations`, `/api/flashcards`, `/api/progress`, `/api/interview/*` user routes, and `/api/exam/*` user routes) are fail-closed with HTTP `503` via `require_authenticated_persistence()` (`backend/app/dependencies/__init__.py`).
2. **Pre-Wired Cloud Tables Without Routers or Client Sync:**
   - Migration `002_central_architecture` added `user_preferences`, `application_audit_logs`, `reading_sources`, `flashcard_decks`, `flashcard_reviews`, `syllabus_chapters`, `syllabus_topics`, and `pomodoro_sessions`, and `003_readiness_remediation` linked all 10 legacy tables (`bookmarks`, `notes`, `annotations`, `flashcards`, `questions`, `formulas`, `revision_notes`, `interview_sessions`, `resume_analyses`, `progress_entries`) to `studio_users.id` (`String(64)`).
   - However, **no routers or sync endpoints exist yet** for `reading_sources`, `flashcard_decks`, `flashcard_reviews`, `syllabus_chapters`, `syllabus_topics`, `pomodoro_sessions`, or `user_preferences`, and the `503`-gated legacy routers do not yet pass or filter by `user_id`.
3. **Unlogged / Unmetered AI Surface Split:**
   - Exam/Studio AI calls (`exam.py`, `studio.py`, `job_service.py`) reserve and reconcile `AIUsageLedger` quotas and use `rate_limit("ai")`, whereas Reading & Interview AI endpoints in `routers/ai.py` (`/api/summarize`, `/api/explain`, `/api/translate`, `/api/flashcards/generate`, `/api/interview/evaluate`) have **no auth dependency, no rate limiter, and no `AIUsageLedger` tracking**.
4. **Rich Local Extension Exam Features Lack Cloud Schema Parity:**
   - Extension Exam Mode features built locally (`ExamQuiz`, `ExamQuizAttempt`, `ExamBankQuestion` 1–5 star rating + source URL, `ExamQuestionAttempt`, `RevisionNote` rich `headings`/`definitions`/`examples`, `Formula` bookmarks/syllabus links, and `PyqPatternReport` stored in `IndexedDB`) either exceed existing backend columns or have no cloud tables yet.

### Classification Key Used Throughout This Document
- **`IMPLEMENTED`**: Exists in working production/dev code paths today.
- **`PARTIALLY IMPLEMENTED`**: Exists in backend, frontend, or schema only, or relies on local/mock fallbacks or unmounted UI.
- **`PLANNED`**: Explicitly designed in `backend/docs/database/`, migrations (`002`/`003`), or schemas without active wiring.
- **`PROPOSED`**: Architectural recommendation for tomorrow's central schema design.
- **`NEEDS CONFIRMATION`**: Requires an explicit product/engineering decision from the owning team member.

---

## 2. Domain Discovery — Reading Mode

### 2.1 Feature Status Matrix

| Feature | Classification | Codebase Evidence | Current Persistence & Gaps |
|---|---|---|---|
| **UI Shell & Mode Routing Split** | `PARTIALLY IMPLEMENTED` | `frontend/src/components/SidePanelShell.tsx:1742-1833` vs unused `frontend/src/modes/reading/ReadingView.tsx` (imported in `App.tsx:11` but unmounted) | `SidePanelShell` only renders Reading Flashcards even though it loads `notes` & `bookmarks` into state. Five content components (`ReadingHoverOverlay.tsx`, `SelectionToolbar.tsx`, `FloatingSummaryCard.tsx`, `FloatingSelectionSummary.tsx`, `HoverMeaningPopover.tsx`) are unmounted/orphaned; `FloatingFlashcardCreator.tsx` modal state is never opened. |
| **In-Page Highlights / Annotations** | `PARTIALLY IMPLEMENTED` | `content/index.tsx:174-183,387-388,463-513`, `annotationsService.ts`, `routers/annotations.py` | Local `anvil_annotations_data`; backend `annotations` table is `503`-gated. Highlight color is hardcoded `'yellow'`, `rangeInfo` offsets are never populated, and no UI exists to edit/delete/link `noteId`. |
| **Sticky Notes / Page Notes** | `PARTIALLY IMPLEMENTED` | `notesService.ts`, `useNotesStore.ts`, `components/Notes.tsx`, `routers/notes.py` | Local `anvil_notes_data`; backend `notes` table (`source_id -> reading_sources.id`) is `503`-gated. No Reading UI opens `showAddNotesModal` or renders `<Notes />`. |
| **Bookmarks** | `PARTIALLY IMPLEMENTED` | `bookmarksService.ts`, `useBookmarksStore.ts`, `routers/bookmarks.py` | Local `anvil_bookmarks_data` shared with Interview/Exam `QuestionCard` bookmarks; backend `bookmarks` table is `503`-gated. No `source_id` link. |
| **Flashcards & SM-2 Spaced Repetition** | `PARTIALLY IMPLEMENTED` | `ReadingContextualPopup.tsx:520-678`, `flashcardsService.ts`, `sm2_service.py`, `routers/flashcards.py` | Creation/flip/delete work in `anvil_flashcards_data`. SM-2 math exists in `useFlashcardsStore`, `flashcardsService`, and `sm2_service.py`, but **no SM-2 review rating UI is mounted**, `recordReview`/`update` do not sync local cache when online, and `routers/flashcards.py` overwrites SM-2 fields without writing `flashcard_reviews`. |
| **Flashcard Decks** | `PLANNED` | `models.py:448-461` (`flashcard_decks`), `Flashcard.deck_ref_id` | Table exists in PostgreSQL (`002`), defaults to string `deck_id='default'`, **zero API routes, schemas, or UI**. |
| **Canonical Reading Sources** | `PLANNED` | `models.py:433-445` (`reading_sources`), `Note.source_id` | Table exists in PostgreSQL (`002`) with `UNIQUE(user_id, canonical_url)`, **zero API routes, schemas, or UI**. |
| **Page & Selection Summaries** | `PARTIALLY IMPLEMENTED` | `routers/ai.py:20-25`, `aiService.ts:29-57`, `useReadingStore.ts:63-86` | Backend `POST /api/summarize` is stateless (no auth, no quota ledger). Side panel/context menu triggers are unwired; orphaned `FloatingSummaryCard` uses local heuristics. **No summary history table.** |
| **Word Meanings, Explain & Translate** | `IMPLEMENTED` (In-Page) | `ReadingContextualPopup.tsx`, `aiService.ts:59-236`, `routers/ai.py:28-42` | Dictionary lookups hit public `dictionaryapi.dev` / `datamuse.com`; Explain & Translate hit stateless `/api/explain` & `/api/translate` (or `mymemory`). **No lookup/vocabulary history persistence.** |
| **TTS / Read Aloud** | `IMPLEMENTED` (Browser-only) | `FloatingAudioPlayer.tsx`, `content/index.tsx:517-561` | Browser `speechSynthesis` truncated at 3,000 chars (`1.0x/1.25x/1.5x`). **No persisted speech rate, voice preference, or playback resume position.** |
| **Reading Progress & Analytics** | `PARTIALLY IMPLEMENTED` | `useReadingStore.ts:73-78`, `progressService.ts`, `routers/progress.py` | Only `generateSummary` (untriggered) emits `read_article`. No scroll depth, % read, or time-on-page tracking exists. |
| **Folders / Collections / Shareability** | `NEEDS CONFIRMATION` | Not present in `models.py`, `schemas/`, or `frontend/` | All Reading entities are strictly private `user_id`-scoped; no folders, collections, or sharing/public flags exist. |

### 2.2 Reading Storage Keys & Data Assumptions
- `chrome.storage.local` keys: `anvil_notes_data`, `anvil_annotations_data`, `anvil_bookmarks_data`, `anvil_flashcards_data`, `anvil_flashcards_updated`, `anvil_active_reading_feature`, `anvil_reading_focus`, `anvil_reading_mode`, `anvil_reading_hover`, `anvil_theme`, `anvil_accent_color`, `anvil_user_name`, `anvil_progress_data`, `anvil_api_config`.
- **Auth & Router Bugs to Fix Before Lifting `503`:** `routers/bookmarks.py`, `notes.py`, `annotations.py`, `flashcards.py`, and `progress.py` never inject `user_id` on `POST` and never filter `GET`/`PUT`/`DELETE` by `user_id`. Since `003` makes `user_id` `NOT NULL`, lifting `503` without `require_studio_auth` will fail writes with `IntegrityError` and leak records on reads. Additionally, local IDs (`note-*`, `bm-*`, `ann-*`, `fc-*`) will require offline-to-cloud reconciliation when signed in.

---

## 3. Domain Discovery — Exam Mode & AI Exam Studio

### 3.1 Dual Architecture: Chrome Extension Exam Mode vs ANVIL Web AI Exam Studio

#### A. Chrome Extension Exam Mode (Offline-First in `chrome.storage.local` + `IndexedDB`)
| Feature | Classification | Storage Key / Endpoint | Backend DB Parity Status |
|---|---|---|---|
| **Personal Syllabus Tracker** (`SyllabusSubject` → `Chapter` → `Topic`) | `IMPLEMENTED` (Local) / `PLANNED` (Cloud) | `anvil_exam_syllabus_data` (`examService.ts:21`, `types/exam.ts:3-37`) | Cloud tables `studio_subjects`, `syllabus_chapters`, `syllabus_topics` exist in PostgreSQL (`002`), **but no Extension sync API endpoints exist yet**; `studio.py` only exposes CRUD on `studio_subjects`. |
| **Pomodoro Study Timer & Sessions** (`PomodoroState`, `PomodoroSessionRecord`) | `IMPLEMENTED` (Local + MV3 Alarms) / `PLANNED` (Cloud) | `anvil_exam_pomodoro_state`, `anvil_exam_pomodoro_sessions`, alarm `anvil_exam_pomodoro_end` (`pomodoroEngine.ts:10-12`) | Cloud table `pomodoro_sessions` exists in PostgreSQL (`002`), **no FastAPI router/endpoint exists** to record or list Pomodoro sessions. |
| **Curated PYQ & Formula Libraries** | `IMPLEMENTED` | `GET /api/exam/pyqs/library`, `GET /api/exam/formulas/library` + caches `anvil_exam_library_pyqs_cache`, `anvil_exam_library_formulas_cache` | Backed by `questions` (`mode='exam'`, `user_id IS NULL`) and `formulas` (`user_id IS NULL`). |
| **Personal Formula Sheet** | `IMPLEMENTED` (Local) | `anvil_exam_formulas_data` (`types/index.ts:146-165`), recall mode | Backend `formulas` table lacks `subject_id`, `chapter_id`, `tags`, `is_bookmarked`, and `updated_at`; user routes on `exam.py` are `503`-gated. |
| **Personal Question Bank & Practice Attempts** (`ExamBankQuestion`, `ExamQuestionAttempt`) | `IMPLEMENTED` (Local) | `anvil_exam_question_bank`, `anvil_exam_question_attempts` (`types/exam.ts:97-124`) | Local model has `personalRating` (1–5), `subjectId`, `chapterId`, `examSourceName`, `sourceUrl`, `sourceTitle`, `personalNotes`, `solutionText`, plus separate practice attempts (`selfAssessment`). Backend `questions` lacks rating/source/personal notes, and **no question-attempt table exists** outside Studio mock exams. |
| **AI & Personal Revision Notes** (`ExamRevisionNoteGenerated` / `RevisionNote`) | `IMPLEMENTED` (Stateless AI + Local) | `POST /api/exam/revision-notes/generate` (`AIUsageLedger` metered), local `anvil_exam_revision_notes_data` | Local notes store `headings[]`, `definitions[]`, `importantConcepts[]`, `examples[]`, `subjectId`, `chapterId`, `sourceUrl`, `sourceTitle`. Backend `revision_notes` table lacks all of those rich columns; CRUD routes are `503`-gated. |
| **AI Quiz Generator & Attempts** (`ExamQuiz`, `ExamQuizAttempt`) | `IMPLEMENTED` (Stateless AI + Local) | `POST /api/exam/quiz/generate` (`AIUsageLedger` metered), local `anvil_exam_quizzes_data`, `anvil_exam_quiz_attempts` | **No backend tables or endpoints exist** for persisting generated quizzes or quiz attempts (`isAiGenerated`, `isVerified`, `answers` map, `scorePercent`). |
| **PYQ Pattern Explorer (Multi-PDF Analysis)** | `IMPLEMENTED` (Local IDB + Stateless Backend) | `POST /api/exam/pyq-patterns/extract-pdf`, `POST /api/exam/pyq-patterns/analyze`, `IndexedDB` `anvil_exam_pyq_explorer_db` + `anvil_exam_pyq_pattern_meta` | **No backend DB tables exist** for persisting `PyqPatternReport`, `PyqPaperDocument`, extracted batch questions, `PyqSimilarityGroup` (`exact|paraphrase|shared_concept`, `reviewStatus`), topic frequencies, or year trends. |
| **Selection Capture Bridge** | `IMPLEMENTED` (Local) | `anvil_exam_pending_capture` (`useExamStore.ts:517`, `ExamSelectionManager.tsx`) | Ephemeral client-side handoff state (`chrome.storage.local` only; does NOT belong in PostgreSQL). |

#### B. ANVIL Web — AI Exam Studio (`web/` + `routers/studio.py` + `routers/studio_auth.py`)
| Entity / Feature | Classification | Evidence | Ownership & Behaviour Notes |
|---|---|---|---|
| **Auth & Tenancy Foundation** | `IMPLEMENTED` | `routers/studio_auth.py`, `dependencies/studio_auth.py` | Full JWT + `HttpOnly` cookie + CSRF + refresh-token rotation/reuse revocation. Registration initializes `StudioUser` (`anvil_id`), `UserPreference`, personal `StudioWorkspace`, `WorkspaceMember(role='owner')`, and `ApplicationAuditLog`. **Missing:** email verification, password reset, profile update, account deletion endpoint, workspace member invite/remove endpoints. |
| **Subjects (`studio_subjects`)** | `IMPLEMENTED` | `studio.py:282-345` (`GET`, `POST`, `DELETE`) | Scoped to `workspace_id`. No `PATCH` subject endpoint; no Web UI or endpoint yet for chapters/topics inside Studio. |
| **Study Resources (`studio_resources` + Private PDF Storage)** | `IMPLEMENTED` | `studio.py:348-560` (`GET`, `POST /upload`, `PATCH`, `GET /file`, `DELETE`), `file_storage.py` | Stores opaque `storage_key` (`FileStorageBackend`), MIME/magic-byte/%PDF-/encryption/page-count checks (`pypdf`), `upload_status`, `scan_status` (`"not_scanned"` — ClamAV not integrated). **Scalability note:** `extracted_chapters` and `extracted_questions` are large JSON blobs on `studio_resources`. Only `LocalFileStorageBackend` is implemented (`S3/R2` adapter `PLANNED`). |
| **Generated Exams & Question Snapshots (`studio_generated_exams`, `studio_exam_questions`)** | `IMPLEMENTED` | `studio.py:566-810` (`GET`, `POST /generate`, `PATCH`, `DELETE`) | Freezes `question_text`, `marks`, `rubric_points`, `model_answer_outline`, `source_provenance` at generation time; `source_question_id` uses `ON DELETE SET NULL`. `reconcile_question_marks` guarantees exact total marks. Supports `Idempotency-Key`. |
| **Timed Exam Attempts (`studio_exam_attempts`) & Answers (`studio_submitted_answers`)** | `IMPLEMENTED` | `studio.py:815-1280` (`start`, `PUT /answers` autosave, `submit`, `POST /answer-sheet/upload`, `PATCH /mappings`) | Enforces `deadline_at` + grace period, optimistic locking (`version` CAS `409 Conflict`), state machine (`in_progress -> submitted -> handwritten_uploaded -> mapping_review -> evaluating -> evaluated`), `submission_mode` (`typed` / `handwritten_pdf`), OCR & mapping confidence flags. |
| **AI Evaluation & Immutable Audit Trail (`studio_evaluation_results`, `studio_evaluation_audit_logs`)** | `IMPLEMENTED` | `studio.py:1285-1665` (`POST /evaluate`, `POST /dispute`) | Preserves original AI `awarded_marks` separately from `student_override_marks`; writes audit trail (`ai_initial`, `student_dispute`, `reviewer_adjustment`) with `actor_user_id ON DELETE SET NULL`. **Note:** `dispute` route allows dispute/adjustment with `reason`; instructor review queues (`PROPOSED`) need confirmation if multi-user classrooms are built. |
| **Studio Analytics** | `IMPLEMENTED` | `studio.py:1806-1879` (`GET /analytics`), `web/src/pages/AnalyticsPage.tsx` | Computes real aggregates from `studio_subjects`, `studio_resources`, `studio_generated_exams`, `studio_exam_attempts`, and `studio_evaluation_results`. Isolated from Extension `ProgressEntry` analytics. |
| **Async Background Jobs (`studio_background_jobs`) & Idempotency (`studio_idempotency_records`)** | `IMPLEMENTED` | `job_service.py`, `studio_worker.py`, `idempotency_service.py`, `studio.py:1669-1804` | Redis queue push (`anvil:studio:jobs`) + FastAPI `BackgroundTasks` fallback when Redis unconfigured; `retry` & `cancel` routes; idempotency TTL cleanup helper. |
| **Web Client Settings (`web/src/pages/SettingsPage.tsx`)** | `PARTIALLY IMPLEMENTED` | `web/src/pages/SettingsPage.tsx`, `web/src/services/studioApi.ts` | Client stores workspace ID, API URL, access/refresh/CSRF tokens in `localStorage`. Does **not** call `UserPreference` DB table yet (`UserPreference` has no REST router). |

---

## 4. Domain Discovery — Interview Mode & Cross-Mode Progress

### 4.1 Feature Status Matrix

| Feature | Classification | Codebase Evidence | Current Behaviour & Schema Gaps |
|---|---|---|---|
| **Curated Interview Question Bank** | `PARTIALLY IMPLEMENTED` | `routers/interview.py:133-165` (`GET /questions`), `interviewService.ts`, `SidePanelShell.tsx:1043-1284` | `GET /api/interview/questions` (ungated, `user_id IS NULL`) works if seeded, while `StorageInterviewService.getAllQuestions()` reads local `anvil_interview_questions_data` only. Custom `POST/PUT/DELETE` routes on `interview.py` are `503`-gated. |
| **Interview Rounds** | `PARTIALLY IMPLEMENTED` | `interview.py:262-294`, `models.py:150-159` (`interview_rounds`), `SidePanelShell.tsx:1455-1494` | **`interview_rounds` table is unreferenced** (`interview.py` dynamically aggregates `questions` counts). **4-way ID drift:** frontend uses `round-system-design`, `round-tech-depth`, `round-behavioral`; backend generates `round-system_design`, `round-technical`, `round-hr`; `SidePanelShell` hardcodes static counts (`5,4,4,3`). |
| **Live Mock Sessions & Text/Voice Input** | `PARTIALLY IMPLEMENTED` (UI fragmented; Voice `PLANNED`) | `SidePanelShell.tsx`, `FloatingInterviewCard.tsx`, unused `InterviewView.tsx`, `interview.py:301-571` | Three UI surfaces have divergent local state; backend routes are `503`-gated; `SessionStartRequest.difficulty` rejects `'all'` (`422`); `InterviewSession.questions`/`answers`/`overall_feedback` are unnormalized `JSON` blobs; `round_id` has no FK. Voice input is strictly placeholder text (`"Coming soon"`). |
| **AI Question Generation (Interview)** | `PARTIALLY IMPLEMENTED` (Backend only) | `interview.py:49-126`, `ai_service.py:391-429` | Backend endpoints exist (`503`-gated) and lack `AIUsageLedger` quota checks; **zero frontend callers**. |
| **AI Answer Evaluation** | `PARTIALLY IMPLEMENTED` | `ai.py:52-62` (`POST /api/interview/evaluate`), `interview.py:446-458`, `interviewService.ts:183-195` | `POST /api/interview/evaluate` has no auth or quota tracking. Local fallback uses word-count heuristic (`70 + wordCount * 1.5`) and `75`/`85` defaults; `useInterviewStore` inflates activity logs with hardcoded `score: 100`. |
| **Resume Upload & ATS Analysis** | `PARTIALLY IMPLEMENTED` | `interview.py:578-660`, `models.py:179-194`, `SidePanelShell.tsx:1627` | All 3 UIs send `fileContent: ''` and never upload binary PDFs via `FormData`; backend `extract_text_from_upload` has no PDF/DOCX parser; `ResumeAnalysis` has no `storage_key`, `mime_type`, `file_size_bytes`, or `FileStorageBackend` link, and stores 6 JSON arrays. |
| **Interview Stats & Cross-Mode Progress** | `PARTIALLY IMPLEMENTED` | `routers/interview.py:667-734`, `routers/progress.py`, `progressService.ts` | Backend `GET /api/interview/stats` & `/api/progress/*` are `503`-gated and never set `user_id` on `POST`. Frontend `useInterviewStore` omits `topic` metadata expected by `progress.py` `TopicPerformance`. |

---

## 5. Shared Identity & Platform Architecture Answers

Inspecting `models.py`, `studio_auth.py`, `dependencies/studio_auth.py`, `migrations/001–003`, `routers/ai.py`, `routers/exam.py`, `routers/studio.py`, `routers/interview.py`, and `routers/progress.py` answers the 9 core design questions:

1. **How one user identity works across all three modes:**  
   `StudioUser` (`studio_users.id` `String(64)` PK + unique `anvil_id` `String(32)` `ANV-XXXXXXXXXXXX`, normalized unique `email`, Argon2id/scrypt `password_hash`, `role`, `account_status`, `is_active`) is already the canonical identity table referenced by every foreign key in baseline `003_readiness_remediation` (Core, Reading, Exam/Studio, Interview, and `ProgressEntry`). Next step: allow Chrome Extension (`frontend/`) to authenticate via `/api/studio/auth/*` (or a thin extension auth flow issuing the same JWTs/refresh tokens against `studio_users`) instead of unauthenticated `apiFetch` calls.

2. **Globally shared platform entities:**  
   `studio_users`, `user_preferences`, `studio_refresh_tokens`, `application_audit_logs`, `studio_ai_usage_ledger`, `studio_idempotency_records`, `progress_entries` (cross-mode activity feed), plus public curated catalog items in `questions`, `formulas`, `revision_notes` (`user_id IS NULL`) and `interview_rounds` (if retained as global track catalog).

3. **Domain-specific entities:**  
   - *Reading:* `reading_sources`, `flashcard_decks`, `flashcards`, `flashcard_reviews`, `notes`, `annotations`, `bookmarks` (unless bookmarks also serve Interview/Exam PYQ references—currently shared `Bookmark.content_type` includes `'question' | 'formula'`).  
   - *Exam & Studio:* `studio_subjects`, `syllabus_chapters`, `syllabus_topics`, `pomodoro_sessions`, `studio_resources`, `studio_generated_exams`, `studio_exam_questions`, `studio_exam_attempts`, `studio_submitted_answers`, `studio_evaluation_results`, `studio_evaluation_audit_logs`, `studio_background_jobs` (+ planned extension tables for quizzes, question bank practice attempts, and PYQ pattern reports).  
   - *Interview:* `interview_rounds`, `interview_sessions`, `resume_analyses`.

4. **How workspace ownership should work (avoiding unnecessary `workspace_id`):**  
   - `StudioWorkspace` + `WorkspaceMember` should govern **workspace-tenanted collaborative/project entities** in AI Exam Studio (`studio_subjects`, `syllabus_chapters`, `syllabus_topics`, `studio_resources`, `studio_generated_exams`, `studio_exam_attempts`, `studio_background_jobs`, `pomodoro_sessions` if shared per study workspace).  
   - Personal Reading (`bookmarks`, `notes`, `annotations`, `flashcards`, `flashcard_decks`, `flashcard_reviews`, `reading_sources`), personal Interview (`interview_sessions`, `resume_analyses`), `user_preferences`, and personal `progress_entries` are **user-owned (`user_id`), NOT workspace-owned**, and should **NOT** be forced to carry `workspace_id` unless team-shared workspaces are explicitly desired for them (`NEEDS CONFIRMATION` for shared Reading decks / shared Syllabus).  
   - Every workspace-scoped endpoint MUST continue verifying `WorkspaceMember` membership server-side (`require_studio_auth`)—never trusting client headers alone.

5. **Records requiring strict `user_id NOT NULL` ownership:**  
   `user_preferences`, `studio_refresh_tokens`, `studio_workspaces` (`owner_user_id`), `studio_workspace_members`, `reading_sources`, `flashcard_decks`, `flashcards`, `flashcard_reviews`, `bookmarks`, `notes`, `annotations`, `interview_sessions`, `resume_analyses`, `progress_entries`, `pomodoro_sessions`.

6. **Records that may be public or curated (`user_id IS NULL`):**  
   `questions`, `formulas`, `revision_notes` (where `user_id IS NULL` denotes curated public ANVIL library items, and `ON DELETE CASCADE` protects privacy if a user who created private entries deletes their account). `interview_rounds` is a global track catalog (`user_id`-less).

7. **Account deletion & retention semantics:**  
   - **Soft delete / deactivation (`account_status = 'deleted'`, `is_active = False`):** Immediately revokes all `studio_refresh_tokens` and blocks login while preserving `application_audit_logs` and `studio_evaluation_audit_logs`. Note: no `POST /auth/delete-account` or `DELETE /me` endpoint exists yet (`PLANNED`).  
   - **Hard purge (`DELETE studio_users`):** Cascades private content (`user_preferences`, `studio_refresh_tokens`, `studio_workspaces` → subjects/syllabus/resources/exams/attempts/jobs, `reading_sources`, `flashcard_decks`, `flashcards`, `flashcard_reviews`, `bookmarks`, `notes`, `annotations`, `interview_sessions`, `resume_analyses`, `progress_entries`, private `questions`/`formulas`/`revision_notes`). Preserves `application_audit_logs`, `studio_evaluation_audit_logs` (`actor_user_id SET NULL`), and `studio_ai_usage_ledger` (decoupled IDs) for security & billing history. **Gap:** Deleting `StudioResource` rows via DB cascade alone does not delete underlying blobs from `FileStorageBackend`; hard purge must collect and delete `storage_key`s (`studio_resources` + `studio_exam_attempts.answer_sheet_storage_key` + any future resume files).

8. **Cross-domain analytics:**  
   Currently split across three disconnected places: (a) `progress_entries` / `routers/progress.py` (`503`-gated), (b) `routers/studio.py /analytics` (live SQL aggregation over `studio_exam_attempts` + `studio_evaluation_results`), and (c) local `chrome.storage.local` stats in Pomodoro, Quizzes, and Interview History. A unified central design can treat `progress_entries` as a clean cross-mode activity stream **supplemented by** real relational queries over `studio_evaluation_results`, `flashcard_reviews`, `pomodoro_sessions`, and normalized `interview_sessions` / quiz attempts—avoiding fake/hardcoded `score: 100` client writes.

9. **Cross-mode AI usage tracking:**  
   Currently `AIUsageLedger` (`reserve_ai_quota` / `reconcile_ai_quota`) is enforced on `exam.py` (`revision-notes/generate`, `quiz/generate`, `pyq-patterns/analyze`) and `studio.py` + `job_service.py` (`mock_exam`, `ocr`, `evaluation`), but **completely bypassed** in `routers/ai.py` (`summarize`, `explain`, `translate`, `flashcards/generate`, `interview/evaluate`) and `routers/interview.py` (`generate-questions`, `resume/analyze`). Central policy should extract real token counts from Gemini/OpenAI responses (currently `reconcile_ai_quota` is passed `None` for token counts in several places? Let's note verifying actual token telemetry extraction!) and funnel **all** AI endpoints across Reading, Exam, and Interview through `AIUsageLedger` + `rate_limit("ai")` (using `client_ip_hash` when anonymous/stateless, and `user_id` + `workspace_id` when signed in).

---

## 6. Database Audit (`003_readiness_remediation` Baseline)

### 6.1 Validated Existing Schema Inventory (34 Application Tables)

| Group | Table | PK | Foreign Keys (`ON DELETE`) | Unique Constraints / Key Indexes | Nullability & Notes |
|---|---|---|---|---|---|
| **Core** | `studio_users` | `id` (`String(64)`) | — | `anvil_id` (`String(32)` UQ), `email` (`String(255)` UQ) | All identity cols `NOT NULL`. |
| **Core** | `user_preferences` | `id` (`String(64)`) | `user_id -> studio_users.id` (`CASCADE`) | `user_id` UQ | No API router yet (`PLANNED`). |
| **Core** | `studio_refresh_tokens` | `id` (`String(64)`) | `user_id -> studio_users.id` (`CASCADE`) | `token_hash` UQ, `ix_*_family_id` | Supports rotation + reuse revocation. |
| **Core** | `studio_workspaces` | `id` (`String(80)`) | `owner_user_id -> studio_users.id` (`CASCADE`) | `ix_*_owner_user_id` | Root multi-tenant Studio boundary. |
| **Core** | `studio_workspace_members` | `id` (`String(64)`) | `workspace_id -> studio_workspaces.id` (`CASCADE`), `user_id -> studio_users.id` (`CASCADE`) | `uq_studio_ws_member(workspace_id, user_id)`, `ix_studio_ws_member_lookup` | Server-side tenant membership verification. |
| **Core** | `application_audit_logs` | `id` (`String(64)`) | `actor_user_id -> studio_users.id` (`SET NULL`) | `ix_app_audit_actor_created`, `ix_app_audit_event_created` | `actor_user_id`, `workspace_id` nullable; retains audit if actor/ws deleted. |
| **Reading** | `reading_sources` | `id` (`String(64)`) | `user_id -> studio_users.id` (`CASCADE`) | `uq_reading_source_user_url(user_id, canonical_url)` | Canonical page tracking; no router yet. |
| **Reading** | `flashcard_decks` | `id` (`String(64)`) | `user_id -> studio_users.id` (`CASCADE`) | `uq_flashcard_deck_user_title(user_id, title)` | Named decks; no router yet. |
| **Reading** | `flashcard_reviews` | `id` (`String(64)`) | `flashcard_id -> flashcards.id` (`CASCADE`), `user_id -> studio_users.id` (`CASCADE`) | `ix_fc_review_user_reviewed` | Immutable SM-2 review history; unused by `routers/flashcards.py`. |
| **Reading** | `bookmarks` | `id` (`String(64)`) | `user_id -> studio_users.id` (`CASCADE`) | `ix_bookmarks_*` | `user_id` `NOT NULL`; `503`-gated; router omits `user_id`. |
| **Reading** | `notes` | `id` (`String(64)`) | `user_id -> studio_users.id` (`CASCADE`), `source_id -> reading_sources.id` (`SET NULL`) | `ix_notes_source_id`, `ix_notes_url` | `user_id` `NOT NULL`; has vestigial unlinked `note_id` col; `503`-gated. |
| **Reading** | `annotations` | `id` (`String(64)`) | `user_id -> studio_users.id` (`CASCADE`), `note_id -> notes.id` (`SET NULL`) | `ix_annotations_note_id`, `ix_annotations_url` | `user_id` `NOT NULL`; `503`-gated. |
| **Reading** | `flashcards` | `id` (`String(64)`) | `user_id -> studio_users.id` (`CASCADE`), `deck_ref_id -> flashcard_decks.id` (`SET NULL`) | `ix_flashcards_deck_ref_id`, `ix_flashcards_next_review_date` | `user_id` `NOT NULL`; legacy `deck_id` string coexists with `deck_ref_id`; `503`-gated. |
| **Exam/Studio** | `studio_subjects` | `id` (`String(64)`) | `workspace_id -> studio_workspaces.id` (`CASCADE`) | `ix_studio_subj_ws_created` | `workspace_id` `NOT NULL`. |
| **Exam** | `syllabus_chapters` | `id` (`String(64)`) | `subject_id -> studio_subjects.id` (`CASCADE`), `workspace_id -> studio_workspaces.id` (`CASCADE`) | `ix_syl_chap_subj_order` | No router yet; duplicates Extension local syllabus shape cleanly. |
| **Exam** | `syllabus_topics` | `id` (`String(64)`) | `chapter_id -> syllabus_chapters.id` (`CASCADE`), `workspace_id -> studio_workspaces.id` (`CASCADE`) | `ix_syl_top_chap_order` | No router yet. |
| **Exam** | `pomodoro_sessions` | `id` (`String(64)`) | `workspace_id` (`CASCADE`), `user_id` (`CASCADE`), `subject_id` (`SET NULL`), `chapter_id` (`SET NULL`) | `ix_pomodoro_ws_ended` | No router yet. |
| **Studio** | `studio_resources` | `id` (`String(64)`) | `workspace_id` (`CASCADE`), `subject_id` (`SET NULL`), `uploaded_by_user_id` (`SET NULL`) | `uq_studio_resources_storage_key`, `ix_studio_res_ws_subj_created` | Stores `extracted_chapters` & `extracted_questions` as `JSON`. |
| **Studio** | `studio_generated_exams` | `id` (`String(64)`) | `workspace_id` (`CASCADE`), `subject_id` (`SET NULL`), `created_by_user_id` (`SET NULL`) | `ix_studio_exam_ws_created` | Snapshot header; `source_resource_ids`/`sections_meta` JSON. |
| **Studio** | `studio_exam_questions` | `id` (`String(64)`) | `exam_id -> studio_generated_exams.id` (`CASCADE`), `source_question_id -> questions.id` (`SET NULL`) | `ix_studio_exam_questions_exam_id`, `ix_studio_exam_questions_topic` | Immutable exam paper question snapshot. |
| **Studio** | `studio_exam_attempts` | `id` (`String(64)`) | `workspace_id` (`CASCADE`), `user_id` (`SET NULL`), `exam_id` (`CASCADE`) | `ix_studio_att_ws_exam_status` | Timed deadline, `version` CAS, `answer_sheet_storage_key`. |
| **Studio** | `studio_submitted_answers` | `id` (`String(64)`) | `attempt_id` (`CASCADE`), `question_id` (`SET NULL`) | `ix_studio_submitted_answers_attempt_id` | Typed + OCR extracted answer text + mapping flags. |
| **Studio** | `studio_evaluation_results` | `id` (`String(64)`) | `attempt_id` (`CASCADE`), `question_id` (`CASCADE`), `submitted_answer_id` (`SET NULL`) | `ix_studio_evaluation_results_attempt_id` | Preserves `awarded_marks` separately from `student_override_marks`. |
| **Studio** | `studio_evaluation_audit_logs` | `id` (`String(64)`) | `evaluation_id` (`CASCADE`), `attempt_id` (`CASCADE`), `actor_user_id` (`SET NULL`) | `ix_eval_audit_lookup` | Immutable AI/dispute/override trail (`actor_user_id` survives user delete). |
| **Shared Bank** | `questions` | `id` (`String(64)`) | `user_id -> studio_users.id` (`CASCADE`) | `ix_questions_mode`, `category`, `subject`, `topic`, `user_id` | `user_id` **nullable** (`NULL` = curated library); overloaded across Interview & Exam. |
| **Exam** | `formulas` | `id` (`String(64)`) | `user_id -> studio_users.id` (`CASCADE`) | `ix_formulas_subject`, `topic`, `user_id` | `user_id` **nullable** (`NULL` = curated library); lacks bookmark/tags/syllabus links. |
| **Exam** | `revision_notes` | `id` (`String(64)`) | `user_id -> studio_users.id` (`CASCADE`) | `ix_revision_notes_subject`, `topic`, `user_id` | `user_id` **nullable** (`NULL` = curated library); lacks rich headings/definitions/source_url. |
| **Interview** | `interview_rounds` | `id` (`String(64)`) | None | `ix_interview_rounds_category` | **Unused** by `routers/interview.py`; candidate for removal or activation. |
| **Interview** | `interview_sessions` | `id` (`String(64)`) | `user_id -> studio_users.id` (`CASCADE`) | `ix_interview_sessions_round_id`, `user_id` | `user_id` `NOT NULL`; `questions`/`answers`/`overall_feedback` untyped JSON; no FK on `round_id`. |
| **Interview** | `resume_analyses` | `id` (`String(64)`) | `user_id -> studio_users.id` (`CASCADE`) | `ix_resume_analyses_user_id` | `user_id` `NOT NULL`; 6 JSON list columns; no file `storage_key`. |
| **Cross-Mode** | `progress_entries` | `id` (`String(64)`) | `user_id -> studio_users.id` (`CASCADE`) | `ix_progress_entries_date`, `mode`, `activity_type`, `user_id` | `user_id` `NOT NULL`; `503`-gated; router omits `user_id`. |
| **Infra** | `studio_background_jobs` | `id` (`String(64)`) | `workspace_id -> studio_workspaces.id` (`CASCADE`), `user_id -> studio_users.id` (`SET NULL`) | `ix_bg_job_ws_status` | Durable async job queue & progress tracker. |
| **Infra** | `studio_ai_usage_ledger` | `id` (`String(64)`) | Intentionally no FK | `ix_ai_ledger_user_op_created`, `ix_ai_ledger_ip_op_created` | Survives user/workspace deletes; unused by Reading & Interview AI routes. |
| **Infra** | `studio_idempotency_records` | `id` (`String(64)`) | Intentionally no FK | `uq_idemp_scope_op_key`, `ix_idemp_expires` | TTL cache for non-duplicate mutations; needs periodic purge job. |

### 6.2 Audit Findings: Inconsistencies, Duplication, Scalability & Breaking Risks
1. **Duplicate / Overlapping Concepts:**
   - Syllabus subjects (`SyllabusSubject` in Chrome storage vs `StudioSubject` + `SyllabusChapter` + `SyllabusTopic` in Postgres).
   - Exam questions (`Question` overloaded across `mode='exam'|'interview'`, `ExamBankQuestion` in Chrome storage, `PyqExtractedQuestion` in `IndexedDB`/`StudioResource.extracted_questions` JSON, `GeneratedExamQuestion` in Studio).
   - User notes (`notes` in Reading Mode vs `revision_notes` in Exam Mode — keep distinct or unify cleanly, do not mix silently).
   - Flashcard deck link (`Flashcard.deck_id` string vs `Flashcard.deck_ref_id` FK) and `Note.note_id` vestigial column.
   - URL filtering inconsistency: `Notes.url` / `Annotations.url` substring-filtered via `.contains(...)` instead of canonicalizing into `ReadingSource`.
2. **Router/Code Incompatibilities If `503` Were Lifted Today (Guaranteed Breakage Risks):**
   - `bookmarks.py`, `notes.py`, `annotations.py`, `flashcards.py`, `progress.py`, `interview.py` (`start_session`, `analyze_resume_text`), and `exam.py` (`create_pyq`, `create_formula`, `create_revision_note`) do **not** read an authenticated user or assign `user_id` on `INSERT` (`IntegrityError` on `NOT NULL` tables; silent cross-user leakage on `GET`/`DELETE`).
   - `SessionStartRequest.difficulty` rejects `'all'` with `422` despite `interview.py` handling `'all'`.
   - `routers/flashcards.py` skips writing `FlashcardReview` rows when updating SM-2 metrics.
   - No cleanup/purge scheduler exists for expired `studio_idempotency_records`, old `studio_refresh_tokens`, or `STUDIO_RETENTION_DAYS` orphaned files.
3. **Scalability Concerns:**
   - Large JSON payloads (`StudioResource.extracted_questions`, `InterviewSession.questions`/`answers`, `StudioIdempotencyRecord.response_body`) limit SQL-level analytics and bloat row sizes; in PostgreSQL, `JSONB` (with optional GIN/normalized child tables) outperforms plain `JSON`.
   - Append-only logs (`studio_ai_usage_ledger`, `application_audit_logs`, `progress_entries`, `flashcard_reviews`) will grow unboundedly without retention/archival policies or composite time indexes (`(workspace_id, created_at)` etc.).
   - `studio_subjects`, `syllabus_chapters`, `syllabus_topics`, `studio_generated_exams` lack pagination (`LIMIT`/`OFFSET` or cursor) on list queries in `studio.py` (`GET /subjects`, `GET /resources`, `GET /exams`, `GET /attempts` fetch `.all()`).
   - `studio_background_jobs` lacks an automated reaper for stale `"running"` jobs left behind by worker crashes.

---

## 7. Consolidated Design Input for Tomorrow

### 7.1 Complete Proposed & Existing Entity Inventory
- **Existing (`003`, Keep/Refine):** `studio_users`, `user_preferences`, `studio_refresh_tokens`, `studio_workspaces`, `studio_workspace_members`, `application_audit_logs`, `reading_sources`, `flashcard_decks`, `flashcards`, `flashcard_reviews`, `notes`, `annotations`, `bookmarks`, `studio_subjects`, `syllabus_chapters`, `syllabus_topics`, `pomodoro_sessions`, `studio_resources`, `studio_generated_exams`, `studio_exam_questions`, `studio_exam_attempts`, `studio_submitted_answers`, `studio_evaluation_results`, `studio_evaluation_audit_logs`, `questions`, `formulas`, `revision_notes`, `interview_rounds`, `interview_sessions`, `resume_analyses`, `progress_entries`, `studio_background_jobs`, `studio_ai_usage_ledger`, `studio_idempotency_records`.
- **Proposed Additions for Full Cloud Sync (All Extension & Interview Gaps):**
  - *Exam Extension Sync:* `exam_quizzes` + `exam_quiz_questions` + `exam_quiz_attempts` (`PROPOSED`), `exam_bank_question_attempts` (`PROPOSED`), `pyq_pattern_batches` + `pyq_pattern_questions` + `pyq_similarity_groups` (`PROPOSED` if saving PYQ Explorer reports to cloud).
  - *Formula & Revision Note Extensions:* Additive columns (`subject_id`, `chapter_id`, `tags`, `is_bookmarked`, `updated_at` on `formulas`; `subject_id`, `chapter_id`, `headings_json`, `definitions_json`, `important_concepts_json`, `examples_json`, `source_url`, `source_title`, `updated_at` on `revision_notes`; `personal_rating`, `source_url`, `source_title`, `personal_notes`, `subject_id`, `chapter_id` on user-owned `questions` or dedicated `exam_question_bank_items` table — **`NEEDS CONFIRMATION`**).
  - *Interview Normalization:* `interview_session_questions`, `interview_session_answers` (normalized out of `InterviewSession` JSON blobs — **`NEEDS CONFIRMATION`**), plus `storage_key`, `mime_type`, `file_size_bytes` on `resume_analyses` (`PROPOSED`).
  - *Reading Additions:* `reading_word_lookups` / `reading_summaries` / `reading_progress_states` (if server persistence is desired — **`NEEDS CONFIRMATION`**).

### 7.2 Suggested Constraints, Indexes & PostgreSQL Adjustments
- Migrate PostgreSQL `JSON` columns containing queried arrays/dicts (e.g., `tags`, `extracted_questions`, `metadata_json`, `rubric_breakdown`) to **`JSONB`** with `GIN` indexes where filtered, preserving SQLite `JSON` fallback cleanly via `JSON().with_variant(JSONB(), "postgresql")`.
- Add `CHECK` constraints (presently `0` exist in PostgreSQL `pg-validation`): `total_marks > 0`, `duration_minutes > 0`, `marks > 0`, `rating BETWEEN 1 AND 5`, `personal_rating BETWEEN 1 AND 5`, `awarded_marks >= 0`, `actual_seconds >= 0`, `progress_pct BETWEEN 0 AND 100`.
- Enforce composite unique constraints cleanly: `UNIQUE(attempt_id, question_id)` on `studio_evaluation_results` (for latest active version or include `evaluation_version`), `UNIQUE(attempt_id, question_id)` on `studio_submitted_answers` where mapped, `UNIQUE(user_id, source_url)` or normalized lookup indexes on `notes`/`bookmarks`/`annotations`.
- Drop vestigial `notes.note_id` and deprecate string `flashcards.deck_id` once `deck_ref_id` router support ships (if confirmed by Reading team).

### 7.3 File Storage & AI Telemetry Requirements
- Keep **all binary PDFs, handwritten scans, and uploaded resumes out of PostgreSQL**, referencing them solely via `storage_key` on `FileStorageBackend` (implementing S3 / Cloudflare R2 adapter for production alongside `LocalFileStorageBackend`).
- Add `upload_status`, `scan_status` (integrating real AV scanning before production upload exposure), `mime_type`, `file_size_bytes`, and `storage_key` to `resume_analyses` if resumes are persisted.
- Capture real provider token counts (`input_tokens`, `output_tokens`, `total_tokens`) and `operation_type` in `AIUsageLedger` across **all** Reading (`summarize`, `explain`, `translate`, `flashcard_gen`), Exam (`revision_note`, `quiz`, `pyq_analyze`, `mock_exam`, `ocr`, `evaluation`), and Interview (`interview_qgen`, `interview_eval`, `resume_ats`) endpoints.

---

## 8. Team-Wise Open Questions (Needs Confirmation Tomorrow)

### Reading Mode Team
1. Which Reading UI is canonical (`SidePanelShell` vs unmounted `ReadingView`), and are the 5 orphaned content files (`ReadingHoverOverlay`, `SelectionToolbar`, `FloatingSummaryCard`, `FloatingSelectionSummary`, `HoverMeaningPopover`) obsolete or planned?
2. Should `ai/summarize`, `explain`, dictionary lookups, translations, reading progress (% / scroll / active time), and TTS rate/position be persisted to PostgreSQL (`reading_summaries`, `reading_word_lookups`), or remain ephemeral/local?
3. Will Reading Mode adopt `studio_users` / `/api/studio/auth/*` JWTs so `503` gates on `bookmarks`, `notes`, `annotations`, `flashcards`, and `progress` can be replaced safely, and how should offline `chrome.storage.local` data merge on first sign-in?
4. Do you want CRUD endpoints for `flashcard_decks`, automatic writes to `flashcard_reviews`, `Annotation.note_id` / `Bookmark` linking to `ReadingSource`, or shared/collaborative decks (`workspace_id` / visibility)?

### Exam Mode / AI Exam Studio Team
1. Should Extension Exam Mode (`Syllabus`, `Pomodoro`, `Formula Sheet`, `Question Bank + Ratings`, `Revision Notes`, `AI Quizzes`, `PYQ Pattern Reports`) sync bidirectionally to PostgreSQL when signed in via `studio_users`, or stay local-first with explicit cloud sync?
2. Should Personal Question Bank (`ExamBankQuestion`) stay inside the overloaded `questions` table or split into a clean Exam-specific table separating Exam Bank questions (`personal_rating`, `source_url`, `attempts`) from Interview questions (`interview_rounds` categories)?
3. Do you want `PYQ Pattern Explorer` multi-PDF reports (`PyqPatternReport`, `PyqSimilarityGroup`) persisted in PostgreSQL, or is keeping batch analyses inside `StudioResource` + `GeneratedExam` sufficient?
4. Should AI Exam Studio add multi-user workspace collaboration (invite/remove `WorkspaceMember`, instructor review endpoints for disputed evaluations) and cursor pagination on `GET /subjects`, `resources`, `exams`, `attempts`?

### Interview Mode Team
1. Which Interview UI is canonical (`SidePanelShell` vs `FloatingInterviewCard` vs unmounted `InterviewView`), and should `useInterviewStore` become the single state owner?
2. Should `interview_rounds` DB table be seeded/activated as the source of truth and mismatched IDs (`round-system-design` vs `round-system_design`, `round-tech-depth` vs `round-technical`, `round-behavioral` vs `round-hr`) normalized?
3. Do you want `InterviewSession.questions`/`answers` normalized into relational child tables (`interview_session_questions`, `interview_session_answers`) and `ResumeAnalysis` arrays normalized, plus `FileStorageBackend` + real PDF/DOCX extraction for uploaded resumes?
4. Is voice input (`SpeechRecognition`/audio) still planned for v1, or should the placeholder UI be removed?

### Platform & Security (Shared Decision)
1. Will Chrome Extension users sign in with the exact same `StudioUser` account (`/api/studio/auth/*`), storing JWT Bearer tokens in `chrome.storage.local`, and should `routers/ai.py` require authentication or metered IP/account quotas via `AIUsageLedger`?
2. Do we support self-service account deactivation/export/hard-delete (`DELETE /api/studio/auth/me` with `FileStorageBackend` blob cleanup)?

---

## 9. Recommended Next Steps for Tomorrow's Final Database Design Session

1. Resolve the 14 `NEEDS CONFIRMATION` questions above in a short alignment pass with Reading, Exam, and Interview owners.
2. Freeze the final target ER model (`JSONB` upgrades, `CHECK` constraints, approved Exam Extension / Interview normalized tables, `questions` split or column additions, and deprecated column removals).
3. Decide auth & `AIUsageLedger` scoping for `routers/ai.py` and the extension sync APIs before lifting any `503` persistence gates.
4. Draft clean SQLAlchemy models + final reset/baseline migration plan for Neon `development` (and verify with PostgreSQL tests against `pg-validation` first).

---

## 10. Files & Areas Inspected (Strictly Read-Only)

- **Backend App & Migrations:** `backend/app/db/models.py`, `backend/app/db/database.py`, `backend/app/db/migrations.py`, `backend/app/core/config.py`, `backend/app/core/security.py`, `backend/app/dependencies/__init__.py`, `backend/app/dependencies/studio_auth.py`, `backend/app/routers/{ai,annotations,bookmarks,exam,flashcards,health,interview,notes,progress,studio,studio_auth}.py`, `backend/app/schemas/{ai,annotations,bookmarks,exam,flashcards,interview,notes,progress,studio}.py`, `backend/app/services/{ai_quota_service,ai_service,exam_studio_service,file_storage,idempotency_service,job_service,sm2_service}.py`, `backend/app/workers/studio_worker.py`, `backend/alembic/versions/{001_exam_studio_hardening,002_central_architecture,003_readiness_remediation}.py`.
- **Extension Frontend (`frontend/src/`):** `app/App.tsx`, `background/index.ts`, `types/{index,exam}.ts`, `store/{useModeStore,useReadingStore,useBookmarksStore,useFlashcardsStore,useNotesStore,useThemeStore,useExamStore,useInterviewStore,useProgressStore}.ts`, `services/api/*`, `services/storage/*`, `components/{SidePanelShell,SideSectionNav,Notes,Flashcard,FlashcardReview,QuestionCard,Progress,PopupShell}.tsx`, `content/*`, `modes/{reading/ReadingView.tsx,interview/InterviewView.tsx,exam/**}`.
- **ANVIL Web & Marketing Site:** `web/src/types/studio.ts`, `web/src/services/studioApi.ts`, `web/src/pages/{SettingsPage,AnalyticsPage,PyqExplorerPage}.tsx`, `anvil-website/src/App.tsx`.
- **Database Docs & Tests:** `backend/docs/database/{DATABASE_AUDIT,DATABASE_DESIGN,DATABASE_DECISIONS,ER_DIAGRAM,RESET_READINESS}.md`, `backend/tests/{conftest,test_crud,test_modes,test_database_architecture,test_hardening,test_studio}.py`, `README.md`.
- **Intentionally NOT Inspected / Untouched:** `backend/.env` secret values, binary `.db` files (`test_anvil.db`, `load_test_anvil.db`), `anvil-website` presentational components (no DB dependencies), and remote Neon databases (`development`, `development-backup`, `production`, `pg-validation`).
