"""Add AI Exam Studio and the study tables, owned by ANVIL ID accounts.

Studio had its own accounts (`studio_users`). It now uses `users`, so there is one account per person.
Missing tables are created. Studio tables that already exist are completed in place. No table is
dropped and no row is deleted: `studio_users` and `studio_refresh_tokens` stay, unused. The migration
stops with an explanation if they, or Studio data without an owner, need a human decision.

Revision ID: 0003_studio_on_anvil_id
Revises: 0002_identity_integrity
Create Date: 2026-12-29
"""
from alembic import op
import sqlalchemy as sa

revision = "0003_studio_on_anvil_id"
down_revision = "0002_identity_integrity"
branch_labels = None
depends_on = None


def _tables() -> list:
    """The new tables as of this revision, parents first."""
    metadata = sa.MetaData()
    for name in ("users", "notes", "flashcards", "questions"):
        sa.Table(name, metadata, sa.Column("id", sa.String(64), primary_key=True))
    sa.Table(
        "studio_ai_usage_ledger",
        metadata,
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("user_id", sa.String(64), nullable=True),
        sa.Column("workspace_id", sa.String(80), nullable=True),
        sa.Column("client_ip_hash", sa.String(64), nullable=True),
        sa.Column("operation_type", sa.String(64), nullable=False),
        sa.Column("provider", sa.String(64), nullable=False),
        sa.Column("model", sa.String(120), nullable=False),
        sa.Column("input_tokens", sa.Integer(), nullable=True),
        sa.Column("output_tokens", sa.Integer(), nullable=True),
        sa.Column("total_tokens", sa.Integer(), nullable=True),
        sa.Column("estimated_cost_usd", sa.Float(), nullable=True),
        sa.Column("request_id", sa.String(80), nullable=True),
        sa.Column("processing_ms", sa.Integer(), nullable=True),
        sa.Column("status", sa.String(32), nullable=False, server_default="reserved"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
        sa.Index("ix_ai_ledger_ip_op_created", "client_ip_hash", "operation_type", "created_at"),
        sa.Index("ix_ai_ledger_user_op_created", "user_id", "operation_type", "created_at"),
        sa.Index("ix_studio_ai_usage_ledger_client_ip_hash", "client_ip_hash"),
        sa.Index("ix_studio_ai_usage_ledger_created_at", "created_at"),
        sa.Index("ix_studio_ai_usage_ledger_operation_type", "operation_type"),
        sa.Index("ix_studio_ai_usage_ledger_request_id", "request_id"),
        sa.Index("ix_studio_ai_usage_ledger_status", "status"),
        sa.Index("ix_studio_ai_usage_ledger_user_id", "user_id"),
        sa.Index("ix_studio_ai_usage_ledger_workspace_id", "workspace_id"),
    )
    sa.Table(
        "studio_idempotency_records",
        metadata,
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("scope_key", sa.String(120), nullable=False),
        sa.Column("operation", sa.String(80), nullable=False),
        sa.Column("idempotency_key", sa.String(160), nullable=False),
        sa.Column("request_hash", sa.String(64), nullable=False),
        sa.Column("status", sa.String(32), nullable=False, server_default="in_progress"),
        sa.Column("response_status", sa.Integer(), nullable=True),
        sa.Column("response_body", sa.JSON(), nullable=True),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
        sa.UniqueConstraint("scope_key", "operation", "idempotency_key", name="uq_idemp_scope_op_key"),
        sa.Index("ix_idemp_expires", "expires_at"),
        sa.Index("ix_studio_idempotency_records_operation", "operation"),
        sa.Index("ix_studio_idempotency_records_scope_key", "scope_key"),
    )
    sa.Table(
        "application_audit_logs",
        metadata,
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("actor_user_id", sa.String(64), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("workspace_id", sa.String(80), nullable=True),
        sa.Column("event_type", sa.String(64), nullable=False),
        sa.Column("target_type", sa.String(64), nullable=True),
        sa.Column("target_id", sa.String(80), nullable=True),
        sa.Column("ip_hash", sa.String(64), nullable=True),
        sa.Column("details_json", sa.JSON(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
        sa.Index("ix_app_audit_actor_created", "actor_user_id", "created_at"),
        sa.Index("ix_app_audit_event_created", "event_type", "created_at"),
        sa.Index("ix_application_audit_logs_actor_user_id", "actor_user_id"),
        sa.Index("ix_application_audit_logs_event_type", "event_type"),
        sa.Index("ix_application_audit_logs_workspace_id", "workspace_id"),
    )
    sa.Table(
        "flashcard_decks",
        metadata,
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("user_id", sa.String(64), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("source_mode", sa.String(32), nullable=False, server_default="reading"),
        sa.Column("is_default", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
        sa.UniqueConstraint("user_id", "title", name="uq_flashcard_deck_user_title"),
        sa.Index("ix_flashcard_decks_user_id", "user_id"),
    )
    sa.Table(
        "reading_sources",
        metadata,
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("user_id", sa.String(64), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("canonical_url", sa.String(1000), nullable=False),
        sa.Column("domain", sa.String(255), nullable=True),
        sa.Column("title", sa.String(500), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_visited_at", sa.DateTime(timezone=True), nullable=True),
        sa.UniqueConstraint("user_id", "canonical_url", name="uq_reading_source_user_url"),
        sa.Index("ix_reading_sources_domain", "domain"),
        sa.Index("ix_reading_sources_user_id", "user_id"),
    )
    sa.Table(
        "studio_workspaces",
        metadata,
        sa.Column("id", sa.String(80), primary_key=True),
        sa.Column("name", sa.String(200), nullable=False, server_default="Personal Workspace"),
        sa.Column("owner_user_id", sa.String(64), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
        sa.Index("ix_studio_workspaces_owner_user_id", "owner_user_id"),
    )
    sa.Table(
        "user_preferences",
        metadata,
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("user_id", sa.String(64), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("default_mode", sa.String(32), nullable=False, server_default="exam"),
        sa.Column("theme", sa.String(16), nullable=False, server_default="dark"),
        sa.Column("accent_color", sa.String(32), nullable=False, server_default="#34D399"),
        sa.Column("default_pomodoro_focus_min", sa.Integer(), nullable=False, server_default="25"),
        sa.Column("default_pomodoro_break_min", sa.Integer(), nullable=False, server_default="5"),
        sa.Column("preferences_json", sa.JSON(), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
        sa.Index("ix_user_preferences_user_id", "user_id", unique=True),
    )
    sa.Table(
        "studio_background_jobs",
        metadata,
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("workspace_id", sa.String(80), sa.ForeignKey("studio_workspaces.id", ondelete="CASCADE"), nullable=False),
        sa.Column("user_id", sa.String(64), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("job_type", sa.String(64), nullable=False),
        sa.Column("status", sa.String(32), nullable=False, server_default="queued"),
        sa.Column("progress_pct", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("stage", sa.String(120), nullable=False, server_default="Queued"),
        sa.Column("payload", sa.JSON(), nullable=True),
        sa.Column("result_data", sa.JSON(), nullable=True),
        sa.Column("error_code", sa.String(64), nullable=True),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.Column("attempts_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("max_attempts", sa.Integer(), nullable=False, server_default="2"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Index("ix_bg_job_ws_status", "workspace_id", "status", "created_at"),
        sa.Index("ix_studio_background_jobs_job_type", "job_type"),
        sa.Index("ix_studio_background_jobs_status", "status"),
        sa.Index("ix_studio_background_jobs_user_id", "user_id"),
        sa.Index("ix_studio_background_jobs_workspace_id", "workspace_id"),
    )
    sa.Table(
        "studio_subjects",
        metadata,
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("workspace_id", sa.String(80), sa.ForeignKey("studio_workspaces.id", ondelete="CASCADE"), nullable=False),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("code", sa.String(64), nullable=True),
        sa.Column("university", sa.String(200), nullable=True),
        sa.Column("course", sa.String(200), nullable=True),
        sa.Column("semester", sa.String(64), nullable=True),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
        sa.Index("ix_studio_subj_ws_created", "workspace_id", "created_at"),
        sa.Index("ix_studio_subjects_name", "name"),
        sa.Index("ix_studio_subjects_workspace_id", "workspace_id"),
    )
    sa.Table(
        "studio_workspace_members",
        metadata,
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("workspace_id", sa.String(80), sa.ForeignKey("studio_workspaces.id", ondelete="CASCADE"), nullable=False),
        sa.Column("user_id", sa.String(64), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("role", sa.String(32), nullable=False, server_default="owner"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
        sa.UniqueConstraint("workspace_id", "user_id", name="uq_studio_ws_member"),
        sa.Index("ix_studio_workspace_members_user_id", "user_id"),
        sa.Index("ix_studio_workspace_members_workspace_id", "workspace_id"),
        sa.Index("ix_studio_ws_member_lookup", "user_id", "workspace_id"),
    )
    sa.Table(
        "flashcard_reviews",
        metadata,
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("flashcard_id", sa.String(64), sa.ForeignKey("flashcards.id", ondelete="CASCADE"), nullable=False),
        sa.Column("user_id", sa.String(64), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("rating", sa.Integer(), nullable=False),
        sa.Column("previous_interval", sa.Integer(), nullable=True),
        sa.Column("new_interval", sa.Integer(), nullable=False),
        sa.Column("previous_ease", sa.Float(), nullable=True),
        sa.Column("new_ease", sa.Float(), nullable=False),
        sa.Column("next_review_date", sa.DateTime(timezone=True), nullable=False),
        sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Index("ix_fc_review_user_reviewed", "user_id", "reviewed_at"),
        sa.Index("ix_flashcard_reviews_flashcard_id", "flashcard_id"),
        sa.Index("ix_flashcard_reviews_user_id", "user_id"),
    )
    sa.Table(
        "studio_generated_exams",
        metadata,
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("workspace_id", sa.String(80), sa.ForeignKey("studio_workspaces.id", ondelete="CASCADE"), nullable=False),
        sa.Column("subject_id", sa.String(64), sa.ForeignKey("studio_subjects.id", ondelete="SET NULL"), nullable=True),
        sa.Column("created_by_user_id", sa.String(64), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("subject_name", sa.String(200), nullable=True),
        sa.Column("title", sa.String(255), nullable=False),
        sa.Column("mode", sa.String(48), nullable=True),
        sa.Column("total_marks", sa.Integer(), nullable=False),
        sa.Column("duration_minutes", sa.Integer(), nullable=False),
        sa.Column("difficulty", sa.String(32), nullable=True),
        sa.Column("question_count", sa.Integer(), nullable=False),
        sa.Column("source_resource_ids", sa.JSON(), nullable=True),
        sa.Column("sections_meta", sa.JSON(), nullable=True),
        sa.Column("include_pyq_inspired", sa.Boolean(), nullable=True),
        sa.Column("marking_scheme_confirmed", sa.Boolean(), nullable=True),
        sa.Column("marking_scheme_note", sa.Text(), nullable=True),
        sa.Column("status", sa.String(32), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
        sa.Index("ix_studio_exam_ws_created", "workspace_id", "created_at"),
        sa.Index("ix_studio_generated_exams_created_by_user_id", "created_by_user_id"),
        sa.Index("ix_studio_generated_exams_subject_id", "subject_id"),
        sa.Index("ix_studio_generated_exams_workspace_id", "workspace_id"),
    )
    sa.Table(
        "studio_resources",
        metadata,
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("workspace_id", sa.String(80), sa.ForeignKey("studio_workspaces.id", ondelete="CASCADE"), nullable=False),
        sa.Column("subject_id", sa.String(64), sa.ForeignKey("studio_subjects.id", ondelete="SET NULL"), nullable=True),
        sa.Column("uploaded_by_user_id", sa.String(64), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("filename", sa.String(255), nullable=False),
        sa.Column("storage_key", sa.String(500), nullable=False),
        sa.Column("mime_type", sa.String(120), nullable=True),
        sa.Column("file_size_bytes", sa.Integer(), nullable=True),
        sa.Column("upload_status", sa.String(32), nullable=False, server_default="uploaded"),
        sa.Column("scan_status", sa.String(32), nullable=False, server_default="not_scanned"),
        sa.Column("resource_type", sa.String(48), nullable=True),
        sa.Column("university", sa.String(200), nullable=True),
        sa.Column("course", sa.String(200), nullable=True),
        sa.Column("semester", sa.String(64), nullable=True),
        sa.Column("exam_year", sa.Integer(), nullable=True),
        sa.Column("exam_type", sa.String(64), nullable=True),
        sa.Column("paper_code", sa.String(64), nullable=True),
        sa.Column("page_count", sa.Integer(), nullable=True),
        sa.Column("extraction_status", sa.String(32), nullable=True),
        sa.Column("extraction_warnings", sa.JSON(), nullable=True),
        sa.Column("extracted_chapters", sa.JSON(), nullable=True),
        sa.Column("extracted_questions", sa.JSON(), nullable=True),
        sa.Column("extracted_text_excerpt", sa.Text(), nullable=True),
        sa.Column("metadata_confirmed", sa.Boolean(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
        sa.UniqueConstraint("storage_key"),
        sa.Index("ix_studio_res_ws_subj_created", "workspace_id", "subject_id", "created_at"),
        sa.Index("ix_studio_resources_exam_year", "exam_year"),
        sa.Index("ix_studio_resources_resource_type", "resource_type"),
        sa.Index("ix_studio_resources_subject_id", "subject_id"),
        sa.Index("ix_studio_resources_uploaded_by_user_id", "uploaded_by_user_id"),
        sa.Index("ix_studio_resources_workspace_id", "workspace_id"),
    )
    sa.Table(
        "syllabus_chapters",
        metadata,
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("subject_id", sa.String(64), sa.ForeignKey("studio_subjects.id", ondelete="CASCADE"), nullable=False),
        sa.Column("workspace_id", sa.String(80), sa.ForeignKey("studio_workspaces.id", ondelete="CASCADE"), nullable=False),
        sa.Column("title", sa.String(255), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("order_index", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
        sa.Index("ix_syl_chap_subj_order", "subject_id", "order_index"),
        sa.Index("ix_syllabus_chapters_subject_id", "subject_id"),
        sa.Index("ix_syllabus_chapters_workspace_id", "workspace_id"),
    )
    sa.Table(
        "pomodoro_sessions",
        metadata,
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("workspace_id", sa.String(80), sa.ForeignKey("studio_workspaces.id", ondelete="CASCADE"), nullable=False),
        sa.Column("user_id", sa.String(64), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("subject_id", sa.String(64), sa.ForeignKey("studio_subjects.id", ondelete="SET NULL"), nullable=True),
        sa.Column("chapter_id", sa.String(64), sa.ForeignKey("syllabus_chapters.id", ondelete="SET NULL"), nullable=True),
        sa.Column("focus_title", sa.String(255), nullable=True),
        sa.Column("preset", sa.String(32), nullable=False, server_default="25_5"),
        sa.Column("planned_minutes", sa.Integer(), nullable=False, server_default="25"),
        sa.Column("actual_seconds", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("ended_at", sa.DateTime(timezone=True), nullable=True),
        sa.Index("ix_pomodoro_sessions_chapter_id", "chapter_id"),
        sa.Index("ix_pomodoro_sessions_subject_id", "subject_id"),
        sa.Index("ix_pomodoro_sessions_user_id", "user_id"),
        sa.Index("ix_pomodoro_sessions_workspace_id", "workspace_id"),
        sa.Index("ix_pomodoro_ws_ended", "workspace_id", "ended_at"),
    )
    sa.Table(
        "studio_exam_attempts",
        metadata,
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("workspace_id", sa.String(80), sa.ForeignKey("studio_workspaces.id", ondelete="CASCADE"), nullable=False),
        sa.Column("user_id", sa.String(64), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("exam_id", sa.String(64), sa.ForeignKey("studio_generated_exams.id", ondelete="CASCADE"), nullable=False),
        sa.Column("status", sa.String(48), nullable=True),
        sa.Column("submission_mode", sa.String(32), nullable=True),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("duration_seconds", sa.Integer(), nullable=False, server_default="3600"),
        sa.Column("deadline_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("submitted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("time_spent_seconds", sa.Integer(), nullable=True),
        sa.Column("version", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("last_error", sa.Text(), nullable=True),
        sa.Column("answer_sheet_storage_key", sa.String(500), nullable=True),
        sa.Column("answer_sheet_filename", sa.String(255), nullable=True),
        sa.Column("answer_sheet_page_count", sa.Integer(), nullable=True),
        sa.Column("total_awarded_marks", sa.Float(), nullable=True),
        sa.Column("max_marks", sa.Float(), nullable=True),
        sa.Column("percentage", sa.Float(), nullable=True),
        sa.Column("overall_feedback", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
        sa.Index("ix_studio_att_ws_exam_status", "workspace_id", "exam_id", "status"),
        sa.Index("ix_studio_exam_attempts_exam_id", "exam_id"),
        sa.Index("ix_studio_exam_attempts_status", "status"),
        sa.Index("ix_studio_exam_attempts_user_id", "user_id"),
        sa.Index("ix_studio_exam_attempts_workspace_id", "workspace_id"),
    )
    sa.Table(
        "studio_exam_questions",
        metadata,
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("exam_id", sa.String(64), sa.ForeignKey("studio_generated_exams.id", ondelete="CASCADE"), nullable=False),
        sa.Column("source_question_id", sa.String(64), sa.ForeignKey("questions.id", ondelete="SET NULL"), nullable=True),
        sa.Column("order_index", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("question_number", sa.String(32), nullable=False),
        sa.Column("section_name", sa.String(120), nullable=True),
        sa.Column("question_text", sa.Text(), nullable=False),
        sa.Column("question_type", sa.String(48), nullable=True),
        sa.Column("marks", sa.Integer(), nullable=False),
        sa.Column("topic", sa.String(160), nullable=True),
        sa.Column("chapter", sa.String(160), nullable=True),
        sa.Column("difficulty", sa.String(32), nullable=True),
        sa.Column("rubric_points", sa.JSON(), nullable=True),
        sa.Column("model_answer_outline", sa.Text(), nullable=True),
        sa.Column("source_provenance", sa.JSON(), nullable=True),
        sa.Column("evaluation_supported", sa.Boolean(), nullable=True),
        sa.Column("evaluation_support_note", sa.String(255), nullable=True),
        sa.Index("ix_studio_exam_questions_exam_id", "exam_id"),
        sa.Index("ix_studio_exam_questions_source_question_id", "source_question_id"),
        sa.Index("ix_studio_exam_questions_topic", "topic"),
    )
    sa.Table(
        "syllabus_topics",
        metadata,
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("chapter_id", sa.String(64), sa.ForeignKey("syllabus_chapters.id", ondelete="CASCADE"), nullable=False),
        sa.Column("workspace_id", sa.String(80), sa.ForeignKey("studio_workspaces.id", ondelete="CASCADE"), nullable=False),
        sa.Column("title", sa.String(255), nullable=False),
        sa.Column("completed", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("completed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("order_index", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.Index("ix_syl_top_chap_order", "chapter_id", "order_index"),
        sa.Index("ix_syllabus_topics_chapter_id", "chapter_id"),
        sa.Index("ix_syllabus_topics_workspace_id", "workspace_id"),
    )
    sa.Table(
        "studio_submitted_answers",
        metadata,
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("attempt_id", sa.String(64), sa.ForeignKey("studio_exam_attempts.id", ondelete="CASCADE"), nullable=False),
        sa.Column("question_id", sa.String(64), sa.ForeignKey("studio_exam_questions.id", ondelete="SET NULL"), nullable=True),
        sa.Column("detected_question_label", sa.String(64), nullable=True),
        sa.Column("typed_answer", sa.Text(), nullable=True),
        sa.Column("ocr_extracted_text", sa.Text(), nullable=True),
        sa.Column("source_pages", sa.JSON(), nullable=True),
        sa.Column("ocr_confidence", sa.String(32), nullable=True),
        sa.Column("mapping_confidence", sa.String(32), nullable=True),
        sa.Column("needs_review", sa.Boolean(), nullable=True),
        sa.Column("is_marked_for_review", sa.Boolean(), nullable=True),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
        sa.Index("ix_studio_submitted_answers_attempt_id", "attempt_id"),
        sa.Index("ix_studio_submitted_answers_question_id", "question_id"),
    )
    sa.Table(
        "studio_evaluation_results",
        metadata,
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("attempt_id", sa.String(64), sa.ForeignKey("studio_exam_attempts.id", ondelete="CASCADE"), nullable=False),
        sa.Column("question_id", sa.String(64), sa.ForeignKey("studio_exam_questions.id", ondelete="CASCADE"), nullable=False),
        sa.Column("submitted_answer_id", sa.String(64), sa.ForeignKey("studio_submitted_answers.id", ondelete="SET NULL"), nullable=True),
        sa.Column("max_marks", sa.Float(), nullable=False),
        sa.Column("awarded_marks", sa.Float(), nullable=False),
        sa.Column("confidence", sa.String(32), nullable=True),
        sa.Column("conceptual_correctness", sa.Text(), nullable=True),
        sa.Column("important_points_covered", sa.JSON(), nullable=True),
        sa.Column("missing_concepts", sa.JSON(), nullable=True),
        sa.Column("explanation_quality", sa.Text(), nullable=True),
        sa.Column("relevance_to_question", sa.Text(), nullable=True),
        sa.Column("answer_structure", sa.Text(), nullable=True),
        sa.Column("technical_terminology", sa.Text(), nullable=True),
        sa.Column("factual_errors", sa.JSON(), nullable=True),
        sa.Column("improvement_suggestions", sa.JSON(), nullable=True),
        sa.Column("rubric_breakdown", sa.JSON(), nullable=True),
        sa.Column("ai_disclaimer", sa.String(300), nullable=True),
        sa.Column("ai_provider", sa.String(64), nullable=True),
        sa.Column("ai_model", sa.String(120), nullable=True),
        sa.Column("evaluation_version", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("student_override_marks", sa.Float(), nullable=True),
        sa.Column("student_challenge_note", sa.Text(), nullable=True),
        sa.Column("evaluated_at", sa.DateTime(timezone=True), nullable=True),
        sa.Index("ix_studio_evaluation_results_attempt_id", "attempt_id"),
        sa.Index("ix_studio_evaluation_results_question_id", "question_id"),
    )
    sa.Table(
        "studio_evaluation_audit_logs",
        metadata,
        sa.Column("id", sa.String(64), primary_key=True),
        sa.Column("evaluation_id", sa.String(64), sa.ForeignKey("studio_evaluation_results.id", ondelete="SET NULL"), nullable=True),
        sa.Column("attempt_id", sa.String(64), sa.ForeignKey("studio_exam_attempts.id", ondelete="CASCADE"), nullable=False),
        sa.Column("actor_user_id", sa.String(64), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("actor_role", sa.String(32), nullable=False, server_default="system"),
        sa.Column("action", sa.String(48), nullable=False),
        sa.Column("previous_marks", sa.Float(), nullable=True),
        sa.Column("new_marks", sa.Float(), nullable=True),
        sa.Column("reason", sa.Text(), nullable=True),
        sa.Column("ai_provider", sa.String(64), nullable=True),
        sa.Column("ai_model", sa.String(120), nullable=True),
        sa.Column("evaluation_version", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
        sa.Index("ix_eval_audit_lookup", "evaluation_id", "created_at"),
        sa.Index("ix_studio_evaluation_audit_logs_actor_user_id", "actor_user_id"),
        sa.Index("ix_studio_evaluation_audit_logs_attempt_id", "attempt_id"),
        sa.Index("ix_studio_evaluation_audit_logs_evaluation_id", "evaluation_id"),
    )
    existing = {"users", "notes", "flashcards", "questions"}
    return [t for t in metadata.sorted_tables if t.name not in existing]


# Links added to tables from earlier revisions: table, column, target, whether the column is new.
LINKS = (
    ("notes", "source_id", "reading_sources", True),
    ("flashcards", "deck_ref_id", "flashcard_decks", True),
    ("annotations", "note_id", "notes", False),
)

NAMING = {"fk": "%(table_name)s_%(column_0_name)s_fkey"}


def _count(bind, sql: str) -> int:
    return bind.execute(sa.text(sql)).scalar_one()


def _preflight(bind, tables: list) -> None:
    present = set(sa.inspect(bind).get_table_names())
    problems = []
    if "studio_users" in present:
        accounts = _count(bind, "SELECT count(*) FROM studio_users")
        if accounts:
            problems.append(f"studio_users: {accounts} separate Studio account(s) must be matched to ANVIL IDs")
    for table in tables:
        if table.name not in present:
            continue
        for column in table.columns:
            target = next((fk.column.table.name for fk in column.foreign_keys), None)
            if target != "studio_workspaces":
                continue
            missing = (
                "" if target not in present else f" AND NOT EXISTS (SELECT 1 FROM {target} p WHERE p.id = c.{column.name})"
            )
            ownerless = _count(bind, f"SELECT count(*) FROM {table.name} c WHERE c.{column.name} IS NOT NULL{missing}")
            if ownerless:
                problems.append(f"{table.name}: {ownerless} row(s) belong to a workspace that does not exist")
    if problems:
        raise RuntimeError("Migration stopped, nothing was changed. Resolve first: " + "; ".join(problems))


def _complete_existing(bind, table: sa.Table) -> None:
    """Bring a table created by an older Studio build up to this revision."""
    inspector = sa.inspect(bind)
    columns = {c["name"]: c for c in inspector.get_columns(table.name)}
    foreign_keys = {tuple(fk["constrained_columns"]): fk for fk in inspector.get_foreign_keys(table.name)}

    with op.batch_alter_table(table.name, naming_convention=NAMING) as batch:
        for column in table.columns:
            if column.name not in columns:
                batch.add_column(
                    sa.Column(
                        column.name,
                        column.type,
                        nullable=column.nullable,
                        server_default=column.server_default.arg if column.server_default is not None else None,
                    )
                )
            elif (
                bind.dialect.name == "postgresql"
                and isinstance(column.type, sa.DateTime)
                and not columns[column.name]["type"].timezone
            ):
                # Older builds stored exam deadlines in UTC without saying so.
                batch.alter_column(
                    column.name, type_=column.type, postgresql_using=f"{column.name} AT TIME ZONE 'UTC'"
                )
            elif column.nullable and not columns[column.name]["nullable"]:
                batch.alter_column(column.name, existing_type=columns[column.name]["type"], nullable=True)
            for wanted in column.foreign_keys:
                name = f"{table.name}_{column.name}_fkey"
                target = wanted.column.table.name
                current = foreign_keys.get((column.name,))
                if current:
                    if (current["referred_table"], current["options"].get("ondelete")) == (target, wanted.ondelete):
                        continue
                    batch.drop_constraint(current["name"] or name, type_="foreignkey")
                batch.create_foreign_key(name, target, [column.name], ["id"], ondelete=wanted.ondelete)

        unique = {tuple(u["column_names"]) for u in inspector.get_unique_constraints(table.name)}
        for constraint in table.constraints:
            if isinstance(constraint, sa.UniqueConstraint):
                names = tuple(c.name for c in constraint.columns)
                if names not in unique:
                    batch.create_unique_constraint(constraint.name or f"{table.name}_{'_'.join(names)}_key", list(names))

    present = {i["name"] for i in sa.inspect(bind).get_indexes(table.name)}
    for index in sorted(table.indexes, key=lambda i: i.name):
        if index.name not in present:
            op.create_index(index.name, table.name, [c.name for c in index.columns], unique=index.unique)


def upgrade() -> None:
    bind = op.get_bind()
    tables = _tables()
    _preflight(bind, tables)

    # Existing accounts are all students. Staff roles are granted by hand.
    with op.batch_alter_table("users") as batch:
        batch.add_column(sa.Column("role", sa.String(32), nullable=False, server_default="student"))

    present = set(sa.inspect(bind).get_table_names())
    for table in tables:
        if table.name in present:
            _complete_existing(bind, table)
        else:
            table.create(bind)

    # --- links from earlier tables ---------------------------------------------------------
    with op.batch_alter_table("notes") as batch:
        batch.add_column(sa.Column("note_id", sa.String(64), nullable=True))
    # Highlights can point at a note that was deleted since. The highlight stays, the dead link goes.
    bind.execute(
        sa.text(
            "UPDATE annotations SET note_id = NULL WHERE note_id IS NOT NULL "
            "AND NOT EXISTS (SELECT 1 FROM notes n WHERE n.id = annotations.note_id)"
        )
    )
    for table, column, target, is_new in LINKS:
        with op.batch_alter_table(table) as batch:
            if is_new:
                batch.add_column(sa.Column(column, sa.String(64), nullable=True))
            batch.create_foreign_key(f"{table}_{column}_fkey", target, [column], ["id"], ondelete="SET NULL")
        op.create_index(f"ix_{table}_{column}", table, [column])


def downgrade() -> None:
    """Undo the links and the role. The Studio tables are kept, because they hold people's work."""
    for table, column, _, is_new in reversed(LINKS):
        op.drop_index(f"ix_{table}_{column}", table_name=table)
        with op.batch_alter_table(table, naming_convention=NAMING) as batch:
            batch.drop_constraint(f"{table}_{column}_fkey", type_="foreignkey")
            if is_new:
                batch.drop_column(column)
    with op.batch_alter_table("notes") as batch:
        batch.drop_column("note_id")
    with op.batch_alter_table("users") as batch:
        batch.drop_column("role")
