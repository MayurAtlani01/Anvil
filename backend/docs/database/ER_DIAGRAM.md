# ANVIL — Central Entity-Relationship Diagram

> **Since the ANVIL ID merge:** the shared identity table is `users`. `studio_users` and `studio_refresh_tokens` below
> no longer exist, and revisions `001`-`004` were replaced by `0003_studio_on_anvil_id`. The rest of this document applies
> with `users` in their place.

This diagram covers the unified ANVIL database separated into **Core Platform**, **Reading Mode**, **Exam Mode & AI Exam Studio**, **Interview Mode**, and **Shared Infrastructure**.

```mermaid
erDiagram
    %% ==========================================
    %% CORE PLATFORM (Shared Identity & Tenancy)
    %% ==========================================
    STUDIO_USERS {
        string id PK
        string anvil_id UK
        string email UK
        string full_name
        string password_hash
        string role
        string account_status
        boolean is_active
    }
    USER_PREFERENCES {
        string id PK
        string user_id FK
        string default_mode
        string theme
        string accent_color
    }
    STUDIO_REFRESH_TOKENS {
        string id PK
        string user_id FK
        string token_hash UK
        string family_id
        datetime expires_at
        datetime revoked_at
    }
    STUDIO_WORKSPACES {
        string id PK
        string owner_user_id FK
        string name
    }
    STUDIO_WORKSPACE_MEMBERS {
        string id PK
        string workspace_id FK
        string user_id FK
        string role
    }
    APPLICATION_AUDIT_LOGS {
        string id PK
        string actor_user_id FK
        string workspace_id
        string event_type
        string target_type
        string target_id
    }

    STUDIO_USERS ||--o| USER_PREFERENCES : "configures"
    STUDIO_USERS ||--o{ STUDIO_REFRESH_TOKENS : "holds"
    STUDIO_USERS ||--o{ STUDIO_WORKSPACES : "owns"
    STUDIO_USERS ||--o{ STUDIO_WORKSPACE_MEMBERS : "joins"
    STUDIO_WORKSPACES ||--o{ STUDIO_WORKSPACE_MEMBERS : "has_members"
    STUDIO_USERS ||--o{ APPLICATION_AUDIT_LOGS : "triggers"

    STUDIO_BACKGROUND_JOBS {
        string id PK
        string workspace_id FK
        string user_id FK
        string job_type
        string status
    }
    STUDIO_WORKSPACES ||--o{ STUDIO_BACKGROUND_JOBS : "schedules"
    STUDIO_USERS |o--o{ STUDIO_BACKGROUND_JOBS : "initiates"

    %% ==========================================
    %% READING MODE DOMAIN
    %% ==========================================
    READING_SOURCES {
        string id PK
        string user_id FK
        string canonical_url
        string domain
        string title
    }
    FLASHCARD_DECKS {
        string id PK
        string user_id FK
        string title
        string source_mode
    }
    FLASHCARDS {
        string id PK
        string user_id FK
        string deck_id
        string deck_ref_id FK
        string source_mode
        float ease_factor
        datetime next_review_date
    }
    FLASHCARD_REVIEWS {
        string id PK
        string flashcard_id FK
        string user_id FK
        int rating
        int new_interval
        datetime reviewed_at
    }
    NOTES {
        string id PK
        string user_id FK
        string source_id FK
        string url
        text content
    }
    ANNOTATIONS {
        string id PK
        string user_id FK
        string note_id FK
        string url
        text text
    }
    BOOKMARKS {
        string id PK
        string user_id FK
        string content_type
        string content_id
        string url
    }

    STUDIO_USERS ||--o{ READING_SOURCES : "reads"
    STUDIO_USERS ||--o{ FLASHCARD_DECKS : "owns"
    STUDIO_USERS ||--o{ BOOKMARKS : "saves"
    STUDIO_USERS ||--o{ NOTES : "writes"
    STUDIO_USERS ||--o{ ANNOTATIONS : "highlights"
    STUDIO_USERS ||--o{ FLASHCARDS : "creates"
    FLASHCARD_DECKS ||--o{ FLASHCARDS : "groups"
    FLASHCARDS ||--o{ FLASHCARD_REVIEWS : "logs_history"
    STUDIO_USERS ||--o{ FLASHCARD_REVIEWS : "reviews"
    READING_SOURCES ||--o{ NOTES : "referenced_by"
    NOTES |o--o{ ANNOTATIONS : "linked_highlights"

    %% ==========================================
    %% EXAM MODE & AI EXAM STUDIO DOMAIN
    %% ==========================================
    STUDIO_SUBJECTS {
        string id PK
        string workspace_id FK
        string name
        string code
    }
    SYLLABUS_CHAPTERS {
        string id PK
        string subject_id FK
        string workspace_id FK
        string title
        int order_index
    }
    SYLLABUS_TOPICS {
        string id PK
        string chapter_id FK
        string workspace_id FK
        string title
        boolean completed
    }
    POMODORO_SESSIONS {
        string id PK
        string workspace_id FK
        string user_id FK
        string subject_id FK
        string chapter_id FK
        int actual_seconds
    }
    STUDIO_RESOURCES {
        string id PK
        string workspace_id FK
        string subject_id FK
        string uploaded_by_user_id FK
        string storage_key UK
        string upload_status
        string scan_status
        string extraction_status
    }
    STUDIO_GENERATED_EXAMS {
        string id PK
        string workspace_id FK
        string subject_id FK
        string created_by_user_id FK
        int total_marks
        int duration_minutes
    }
    STUDIO_EXAM_QUESTIONS {
        string id PK
        string exam_id FK
        string source_question_id FK
        string question_number
        int marks
    }
    STUDIO_EXAM_ATTEMPTS {
        string id PK
        string workspace_id FK
        string user_id FK
        string exam_id FK
        string status
        datetime deadline_at
        int version
        float percentage
    }
    STUDIO_SUBMITTED_ANSWERS {
        string id PK
        string attempt_id FK
        string question_id FK
        text typed_answer
        text ocr_extracted_text
    }
    STUDIO_EVALUATION_RESULTS {
        string id PK
        string attempt_id FK
        string question_id FK
        float max_marks
        float awarded_marks
        float student_override_marks
        int evaluation_version
    }
    STUDIO_EVALUATION_AUDIT_LOGS {
        string id PK
        string evaluation_id FK
        string attempt_id FK
        string actor_user_id FK
        string action
        float previous_marks
        float new_marks
    }
    QUESTIONS {
        string id PK
        string user_id FK
        string mode
        string category
        string subject
    }
    FORMULAS {
        string id PK
        string user_id FK
        string subject
        string topic
    }
    REVISION_NOTES {
        string id PK
        string user_id FK
        string subject
        string topic
    }

    STUDIO_USERS |o--o{ QUESTIONS : "optional_private_owner"
    STUDIO_USERS |o--o{ FORMULAS : "optional_private_owner"
    STUDIO_USERS |o--o{ REVISION_NOTES : "optional_private_owner"
    STUDIO_USERS |o--o{ STUDIO_EVALUATION_AUDIT_LOGS : "acts_on"
    STUDIO_WORKSPACES ||--o{ STUDIO_SUBJECTS : "organizes"
    STUDIO_SUBJECTS ||--o{ SYLLABUS_CHAPTERS : "contains"
    SYLLABUS_CHAPTERS ||--o{ SYLLABUS_TOPICS : "contains"
    STUDIO_SUBJECTS ||--o{ STUDIO_RESOURCES : "has_materials"
    STUDIO_WORKSPACES ||--o{ STUDIO_RESOURCES : "stores_meta"
    STUDIO_WORKSPACES ||--o{ STUDIO_GENERATED_EXAMS : "owns_exams"
    STUDIO_GENERATED_EXAMS ||--o{ STUDIO_EXAM_QUESTIONS : "snapshots"
    QUESTIONS |o--o{ STUDIO_EXAM_QUESTIONS : "optional_source"
    STUDIO_GENERATED_EXAMS ||--o{ STUDIO_EXAM_ATTEMPTS : "taken_in"
    STUDIO_EXAM_ATTEMPTS ||--o{ STUDIO_SUBMITTED_ANSWERS : "collects"
    STUDIO_EXAM_ATTEMPTS ||--o{ STUDIO_EVALUATION_RESULTS : "scored_by"
    STUDIO_EVALUATION_RESULTS ||--o{ STUDIO_EVALUATION_AUDIT_LOGS : "audits"
    STUDIO_SUBJECTS |o--o{ POMODORO_SESSIONS : "tracks"
    SYLLABUS_CHAPTERS |o--o{ POMODORO_SESSIONS : "focuses_on"

    %% ==========================================
    %% INTERVIEW MODE DOMAIN (Extensible Anchor)
    %% ==========================================
    INTERVIEW_SESSIONS {
        string id PK
        string user_id FK
        string round_id
        string status
    }
    RESUME_ANALYSES {
        string id PK
        string user_id FK
        string target_role
        int overall_fit_score
    }
    PROGRESS_ENTRIES {
        string id PK
        string user_id FK
        string mode
        string activity_type
    }

    STUDIO_USERS ||--o{ INTERVIEW_SESSIONS : "attempts"
    STUDIO_USERS ||--o{ RESUME_ANALYSES : "uploads"
    STUDIO_USERS ||--o{ PROGRESS_ENTRIES : "logs"
```
