"""Deterministic baseline schema for Studio auth, workspaces, quotas, idempotency,
background jobs, exam integrity, audit logs, and legacy extension tables.

Revision ID: 001_exam_studio_hardening
Revises:
Create Date: 2026-12-17
"""

from alembic import op
import sqlalchemy as sa

revision = "001_exam_studio_hardening"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    existing_tables = set(inspector.get_table_names())

    # 1. Legacy extension-era baseline tables (pre-002 / pre-003 column shapes)
    if "bookmarks" not in existing_tables:
        op.create_table(
            "bookmarks",
            sa.Column("id", sa.String(64), primary_key=True),
            sa.Column("user_id", sa.String(36), nullable=True),
            sa.Column("title", sa.String(500), nullable=False),
            sa.Column("url", sa.Text(), nullable=False),
            sa.Column("snippet", sa.Text(), nullable=True),
            sa.Column("content_type", sa.String(32), nullable=False),
            sa.Column("content_id", sa.String(64), nullable=True),
            sa.Column("tags", sa.JSON(), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
        )
        op.create_index("ix_bookmarks_user_id", "bookmarks", ["user_id"])
        op.create_index("ix_bookmarks_content_type", "bookmarks", ["content_type"])
        op.create_index("ix_bookmarks_content_id", "bookmarks", ["content_id"])

    if "notes" not in existing_tables:
        op.create_table(
            "notes",
            sa.Column("id", sa.String(64), primary_key=True),
            sa.Column("user_id", sa.String(36), nullable=True),
            sa.Column("url", sa.Text(), nullable=False),
            sa.Column("page_title", sa.String(500), nullable=True),
            sa.Column("selection_text", sa.Text(), nullable=True),
            sa.Column("content", sa.Text(), nullable=False),
            sa.Column("note_id", sa.String(64), nullable=True),
            sa.Column("color", sa.String(32), nullable=True),
            sa.Column("tags", sa.JSON(), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
        )
        op.create_index("ix_notes_user_id", "notes", ["user_id"])
        op.create_index("ix_notes_url", "notes", ["url"])

    if "annotations" not in existing_tables:
        op.create_table(
            "annotations",
            sa.Column("id", sa.String(64), primary_key=True),
            sa.Column("user_id", sa.String(36), nullable=True),
            sa.Column("url", sa.Text(), nullable=False),
            sa.Column("text", sa.Text(), nullable=False),
            sa.Column("note_id", sa.String(64), nullable=True),
            sa.Column("color", sa.String(32), nullable=True),
            sa.Column("range_info", sa.JSON(), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
        )
        op.create_index("ix_annotations_user_id", "annotations", ["user_id"])
        op.create_index("ix_annotations_url", "annotations", ["url"])

    if "flashcards" not in existing_tables:
        op.create_table(
            "flashcards",
            sa.Column("id", sa.String(64), primary_key=True),
            sa.Column("user_id", sa.String(36), nullable=True),
            sa.Column("front", sa.Text(), nullable=False),
            sa.Column("back", sa.Text(), nullable=False),
            sa.Column("deck_id", sa.String(64), nullable=True),
            sa.Column("source_url", sa.Text(), nullable=True),
            sa.Column("source_mode", sa.String(32), nullable=True),
            sa.Column("content_type", sa.String(32), nullable=True),
            sa.Column("difficulty", sa.String(32), nullable=True),
            sa.Column("interval", sa.Integer(), nullable=True),
            sa.Column("repetition", sa.Integer(), nullable=True),
            sa.Column("ease_factor", sa.Float(), nullable=True),
            sa.Column("next_review_date", sa.DateTime(timezone=True), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
        )
        op.create_index("ix_flashcards_user_id", "flashcards", ["user_id"])
        op.create_index("ix_flashcards_deck_id", "flashcards", ["deck_id"])
        op.create_index("ix_flashcards_source_mode", "flashcards", ["source_mode"])
        op.create_index("ix_flashcards_next_review_date", "flashcards", ["next_review_date"])

    if "questions" not in existing_tables:
        op.create_table(
            "questions",
            sa.Column("id", sa.String(64), primary_key=True),
            sa.Column("user_id", sa.String(36), nullable=True),
            sa.Column("title", sa.String(500), nullable=False),
            sa.Column("prompt", sa.Text(), nullable=False),
            sa.Column("description", sa.Text(), nullable=True),
            sa.Column("mode", sa.String(32), nullable=False),
            sa.Column("category", sa.String(64), nullable=False),
            sa.Column("subject", sa.String(128), nullable=True),
            sa.Column("topic", sa.String(128), nullable=True),
            sa.Column("year", sa.Integer(), nullable=True),
            sa.Column("difficulty", sa.String(32), nullable=True),
            sa.Column("tags", sa.JSON(), nullable=True),
            sa.Column("hints", sa.JSON(), nullable=True),
            sa.Column("sample_answer", sa.Text(), nullable=True),
            sa.Column("rubrics", sa.JSON(), nullable=True),
            sa.Column("formulas", sa.JSON(), nullable=True),
            sa.Column("frequency_rank", sa.Integer(), nullable=True),
            sa.Column("options", sa.JSON(), nullable=True),
            sa.Column("correct_answer", sa.Text(), nullable=True),
            sa.Column("code_snippet", sa.Text(), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
        )
        op.create_index("ix_questions_user_id", "questions", ["user_id"])
        op.create_index("ix_questions_mode", "questions", ["mode"])
        op.create_index("ix_questions_category", "questions", ["category"])
        op.create_index("ix_questions_subject", "questions", ["subject"])
        op.create_index("ix_questions_topic", "questions", ["topic"])

    if "formulas" not in existing_tables:
        op.create_table(
            "formulas",
            sa.Column("id", sa.String(64), primary_key=True),
            sa.Column("user_id", sa.String(36), nullable=True),
            sa.Column("name", sa.String(255), nullable=False),
            sa.Column("subject", sa.String(128), nullable=False),
            sa.Column("topic", sa.String(128), nullable=False),
            sa.Column("formula", sa.Text(), nullable=False),
            sa.Column("explanation", sa.Text(), nullable=False),
            sa.Column("variables", sa.JSON(), nullable=True),
            sa.Column("example", sa.Text(), nullable=False),
            sa.Column("difficulty", sa.String(32), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
        )
        op.create_index("ix_formulas_user_id", "formulas", ["user_id"])
        op.create_index("ix_formulas_subject", "formulas", ["subject"])
        op.create_index("ix_formulas_topic", "formulas", ["topic"])

    if "revision_notes" not in existing_tables:
        op.create_table(
            "revision_notes",
            sa.Column("id", sa.String(64), primary_key=True),
            sa.Column("user_id", sa.String(36), nullable=True),
            sa.Column("title", sa.String(500), nullable=False),
            sa.Column("subject", sa.String(128), nullable=False),
            sa.Column("topic", sa.String(128), nullable=False),
            sa.Column("summary", sa.Text(), nullable=False),
            sa.Column("key_points", sa.JSON(), nullable=True),
            sa.Column("code_or_snippet", sa.Text(), nullable=True),
            sa.Column("important_formulas", sa.JSON(), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
        )
        op.create_index("ix_revision_notes_user_id", "revision_notes", ["user_id"])
        op.create_index("ix_revision_notes_subject", "revision_notes", ["subject"])
        op.create_index("ix_revision_notes_topic", "revision_notes", ["topic"])

    if "interview_rounds" not in existing_tables:
        op.create_table(
            "interview_rounds",
            sa.Column("id", sa.String(64), primary_key=True),
            sa.Column("title", sa.String(255), nullable=False),
            sa.Column("category", sa.String(64), nullable=False),
            sa.Column("description", sa.Text(), nullable=False),
            sa.Column("estimated_duration_min", sa.Integer(), nullable=True),
            sa.Column("difficulty", sa.String(32), nullable=True),
            sa.Column("icon_name", sa.String(64), nullable=True),
        )
        op.create_index("ix_interview_rounds_category", "interview_rounds", ["category"])

    if "interview_sessions" not in existing_tables:
        op.create_table(
            "interview_sessions",
            sa.Column("id", sa.String(64), primary_key=True),
            sa.Column("user_id", sa.String(36), nullable=True),
            sa.Column("round_id", sa.String(64), nullable=False),
            sa.Column("round_title", sa.String(255), nullable=False),
            sa.Column("status", sa.String(32), nullable=True),
            sa.Column("start_time", sa.DateTime(timezone=True), nullable=True),
            sa.Column("end_time", sa.DateTime(timezone=True), nullable=True),
            sa.Column("current_question_index", sa.Integer(), nullable=True),
            sa.Column("questions", sa.JSON(), nullable=True),
            sa.Column("answers", sa.JSON(), nullable=True),
            sa.Column("overall_feedback", sa.JSON(), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
        )
        op.create_index("ix_interview_sessions_user_id", "interview_sessions", ["user_id"])
        op.create_index("ix_interview_sessions_round_id", "interview_sessions", ["round_id"])

    if "resume_analyses" not in existing_tables:
        op.create_table(
            "resume_analyses",
            sa.Column("id", sa.String(64), primary_key=True),
            sa.Column("user_id", sa.String(36), nullable=True),
            sa.Column("file_name", sa.String(255), nullable=False),
            sa.Column("uploaded_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("overall_fit_score", sa.Integer(), nullable=True),
            sa.Column("target_role", sa.String(255), nullable=False),
            sa.Column("key_strengths", sa.JSON(), nullable=True),
            sa.Column("skill_gaps", sa.JSON(), nullable=True),
            sa.Column("recommended_rounds", sa.JSON(), nullable=True),
            sa.Column("matching_keywords", sa.JSON(), nullable=True),
            sa.Column("suggested_action_items", sa.JSON(), nullable=True),
            sa.Column("sample_questions", sa.JSON(), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
        )
        op.create_index("ix_resume_analyses_user_id", "resume_analyses", ["user_id"])

    if "progress_entries" not in existing_tables:
        op.create_table(
            "progress_entries",
            sa.Column("id", sa.String(64), primary_key=True),
            sa.Column("user_id", sa.String(36), nullable=True),
            sa.Column("date", sa.DateTime(timezone=True), nullable=True),
            sa.Column("mode", sa.String(32), nullable=False),
            sa.Column("activity_type", sa.String(64), nullable=False),
            sa.Column("score", sa.Integer(), nullable=True),
            sa.Column("duration_sec", sa.Integer(), nullable=True),
            sa.Column("metadata_json", sa.JSON(), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
        )
        op.create_index("ix_progress_entries_user_id", "progress_entries", ["user_id"])
        op.create_index("ix_progress_entries_date", "progress_entries", ["date"])
        op.create_index("ix_progress_entries_mode", "progress_entries", ["mode"])
        op.create_index("ix_progress_entries_activity_type", "progress_entries", ["activity_type"])

    # 2. Studio auth, workspace, exam lifecycle & hardening tables (pre-002 shapes)
    if "studio_users" not in existing_tables:
        op.create_table(
            "studio_users",
            sa.Column("id", sa.String(64), primary_key=True),
            sa.Column("email", sa.String(255), nullable=False),
            sa.Column("full_name", sa.String(200), nullable=False),
            sa.Column("password_hash", sa.String(500), nullable=False),
            sa.Column("role", sa.String(32), nullable=False, server_default="student"),
            sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
        )
        op.create_index("ix_studio_users_email", "studio_users", ["email"], unique=True)

    if "studio_refresh_tokens" not in existing_tables:
        op.create_table(
            "studio_refresh_tokens",
            sa.Column("id", sa.String(64), primary_key=True),
            sa.Column("user_id", sa.String(64), sa.ForeignKey("studio_users.id", ondelete="CASCADE"), nullable=False),
            sa.Column("token_hash", sa.String(128), nullable=False),
            sa.Column("family_id", sa.String(64), nullable=False),
            sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
        )
        op.create_index("ix_studio_refresh_tokens_user_id", "studio_refresh_tokens", ["user_id"])
        op.create_index("ix_studio_refresh_tokens_token_hash", "studio_refresh_tokens", ["token_hash"], unique=True)
        op.create_index("ix_studio_refresh_tokens_family_id", "studio_refresh_tokens", ["family_id"])

    if "studio_workspaces" not in existing_tables:
        op.create_table(
            "studio_workspaces",
            sa.Column("id", sa.String(80), primary_key=True),
            sa.Column("name", sa.String(200), nullable=False, server_default="Personal Workspace"),
            sa.Column("owner_user_id", sa.String(64), sa.ForeignKey("studio_users.id", ondelete="CASCADE"), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
        )
        op.create_index("ix_studio_workspaces_owner_user_id", "studio_workspaces", ["owner_user_id"])

    if "studio_workspace_members" not in existing_tables:
        op.create_table(
            "studio_workspace_members",
            sa.Column("id", sa.String(64), primary_key=True),
            sa.Column("workspace_id", sa.String(80), sa.ForeignKey("studio_workspaces.id", ondelete="CASCADE"), nullable=False),
            sa.Column("user_id", sa.String(64), sa.ForeignKey("studio_users.id", ondelete="CASCADE"), nullable=False),
            sa.Column("role", sa.String(32), nullable=False, server_default="owner"),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
            sa.UniqueConstraint("workspace_id", "user_id", name="uq_studio_ws_member"),
        )
        op.create_index("ix_studio_workspace_members_workspace_id", "studio_workspace_members", ["workspace_id"])
        op.create_index("ix_studio_workspace_members_user_id", "studio_workspace_members", ["user_id"])
        op.create_index("ix_studio_ws_member_lookup", "studio_workspace_members", ["user_id", "workspace_id"])

    if "studio_subjects" not in existing_tables:
        op.create_table(
            "studio_subjects",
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
        )
        op.create_index("ix_studio_subjects_workspace_id", "studio_subjects", ["workspace_id"])
        op.create_index("ix_studio_subjects_name", "studio_subjects", ["name"])
        op.create_index("ix_studio_subj_ws_created", "studio_subjects", ["workspace_id", "created_at"])

    if "studio_resources" not in existing_tables:
        op.create_table(
            "studio_resources",
            sa.Column("id", sa.String(64), primary_key=True),
            sa.Column("workspace_id", sa.String(80), sa.ForeignKey("studio_workspaces.id", ondelete="CASCADE"), nullable=False),
            sa.Column("subject_id", sa.String(64), sa.ForeignKey("studio_subjects.id", ondelete="SET NULL"), nullable=True),
            sa.Column("filename", sa.String(255), nullable=False),
            sa.Column("storage_key", sa.String(500), nullable=False),
            sa.Column("mime_type", sa.String(120), nullable=True),
            sa.Column("file_size_bytes", sa.Integer(), nullable=True),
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
            sa.UniqueConstraint("storage_key", name="uq_studio_resources_storage_key"),
        )
        op.create_index("ix_studio_resources_workspace_id", "studio_resources", ["workspace_id"])
        op.create_index("ix_studio_resources_subject_id", "studio_resources", ["subject_id"])
        op.create_index("ix_studio_resources_resource_type", "studio_resources", ["resource_type"])
        op.create_index("ix_studio_resources_exam_year", "studio_resources", ["exam_year"])
        op.create_index("ix_studio_res_ws_subj_created", "studio_resources", ["workspace_id", "subject_id", "created_at"])

    if "studio_generated_exams" not in existing_tables:
        op.create_table(
            "studio_generated_exams",
            sa.Column("id", sa.String(64), primary_key=True),
            sa.Column("workspace_id", sa.String(80), sa.ForeignKey("studio_workspaces.id", ondelete="CASCADE"), nullable=False),
            sa.Column("subject_id", sa.String(64), sa.ForeignKey("studio_subjects.id", ondelete="SET NULL"), nullable=True),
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
        )
        op.create_index("ix_studio_generated_exams_workspace_id", "studio_generated_exams", ["workspace_id"])
        op.create_index("ix_studio_generated_exams_subject_id", "studio_generated_exams", ["subject_id"])
        op.create_index("ix_studio_exam_ws_created", "studio_generated_exams", ["workspace_id", "created_at"])

    if "studio_exam_questions" not in existing_tables:
        op.create_table(
            "studio_exam_questions",
            sa.Column("id", sa.String(64), primary_key=True),
            sa.Column("exam_id", sa.String(64), sa.ForeignKey("studio_generated_exams.id", ondelete="CASCADE"), nullable=False),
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
        )
        op.create_index("ix_studio_exam_questions_exam_id", "studio_exam_questions", ["exam_id"])
        op.create_index("ix_studio_exam_questions_topic", "studio_exam_questions", ["topic"])

    if "studio_exam_attempts" not in existing_tables:
        op.create_table(
            "studio_exam_attempts",
            sa.Column("id", sa.String(64), primary_key=True),
            sa.Column("workspace_id", sa.String(80), sa.ForeignKey("studio_workspaces.id", ondelete="CASCADE"), nullable=False),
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
        )
        op.create_index("ix_studio_exam_attempts_workspace_id", "studio_exam_attempts", ["workspace_id"])
        op.create_index("ix_studio_exam_attempts_exam_id", "studio_exam_attempts", ["exam_id"])
        op.create_index("ix_studio_exam_attempts_status", "studio_exam_attempts", ["status"])
        op.create_index("ix_studio_att_ws_exam_status", "studio_exam_attempts", ["workspace_id", "exam_id", "status"])
    else:
        cols = {c["name"] for c in inspector.get_columns("studio_exam_attempts")}
        if "duration_seconds" not in cols:
            op.add_column("studio_exam_attempts", sa.Column("duration_seconds", sa.Integer(), nullable=False, server_default="3600"))
        if "deadline_at" not in cols:
            op.add_column("studio_exam_attempts", sa.Column("deadline_at", sa.DateTime(timezone=True), nullable=True))
        if "version" not in cols:
            op.add_column("studio_exam_attempts", sa.Column("version", sa.Integer(), nullable=False, server_default="1"))
        if "last_error" not in cols:
            op.add_column("studio_exam_attempts", sa.Column("last_error", sa.Text(), nullable=True))

    if "studio_submitted_answers" not in existing_tables:
        op.create_table(
            "studio_submitted_answers",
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
        )
        op.create_index("ix_studio_submitted_answers_attempt_id", "studio_submitted_answers", ["attempt_id"])
        op.create_index("ix_studio_submitted_answers_question_id", "studio_submitted_answers", ["question_id"])

    if "studio_evaluation_results" not in existing_tables:
        op.create_table(
            "studio_evaluation_results",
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
        )
        op.create_index("ix_studio_evaluation_results_attempt_id", "studio_evaluation_results", ["attempt_id"])
        op.create_index("ix_studio_evaluation_results_question_id", "studio_evaluation_results", ["question_id"])
    else:
        cols = {c["name"] for c in inspector.get_columns("studio_evaluation_results")}
        if "ai_provider" not in cols:
            op.add_column("studio_evaluation_results", sa.Column("ai_provider", sa.String(64), nullable=True))
        if "ai_model" not in cols:
            op.add_column("studio_evaluation_results", sa.Column("ai_model", sa.String(120), nullable=True))
        if "evaluation_version" not in cols:
            op.add_column("studio_evaluation_results", sa.Column("evaluation_version", sa.Integer(), nullable=False, server_default="1"))

    if "studio_evaluation_audit_logs" not in existing_tables:
        op.create_table(
            "studio_evaluation_audit_logs",
            sa.Column("id", sa.String(64), primary_key=True),
            sa.Column("evaluation_id", sa.String(64), sa.ForeignKey("studio_evaluation_results.id", ondelete="CASCADE"), nullable=False),
            sa.Column("attempt_id", sa.String(64), sa.ForeignKey("studio_exam_attempts.id", ondelete="CASCADE"), nullable=False),
            sa.Column("actor_user_id", sa.String(64), nullable=True),
            sa.Column("actor_role", sa.String(32), nullable=False, server_default="system"),
            sa.Column("action", sa.String(48), nullable=False),
            sa.Column("previous_marks", sa.Float(), nullable=True),
            sa.Column("new_marks", sa.Float(), nullable=True),
            sa.Column("reason", sa.Text(), nullable=True),
            sa.Column("ai_provider", sa.String(64), nullable=True),
            sa.Column("ai_model", sa.String(120), nullable=True),
            sa.Column("evaluation_version", sa.Integer(), nullable=False, server_default="1"),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=True),
        )
        op.create_index("ix_studio_evaluation_audit_logs_evaluation_id", "studio_evaluation_audit_logs", ["evaluation_id"])
        op.create_index("ix_studio_evaluation_audit_logs_attempt_id", "studio_evaluation_audit_logs", ["attempt_id"])
        op.create_index("ix_eval_audit_lookup", "studio_evaluation_audit_logs", ["evaluation_id", "created_at"])

    if "studio_ai_usage_ledger" not in existing_tables:
        op.create_table(
            "studio_ai_usage_ledger",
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
        )
        op.create_index("ix_studio_ai_usage_ledger_user_id", "studio_ai_usage_ledger", ["user_id"])
        op.create_index("ix_studio_ai_usage_ledger_workspace_id", "studio_ai_usage_ledger", ["workspace_id"])
        op.create_index("ix_studio_ai_usage_ledger_client_ip_hash", "studio_ai_usage_ledger", ["client_ip_hash"])
        op.create_index("ix_studio_ai_usage_ledger_operation_type", "studio_ai_usage_ledger", ["operation_type"])
        op.create_index("ix_studio_ai_usage_ledger_request_id", "studio_ai_usage_ledger", ["request_id"])
        op.create_index("ix_studio_ai_usage_ledger_status", "studio_ai_usage_ledger", ["status"])
        op.create_index("ix_studio_ai_usage_ledger_created_at", "studio_ai_usage_ledger", ["created_at"])
        op.create_index("ix_ai_ledger_user_op_created", "studio_ai_usage_ledger", ["user_id", "operation_type", "created_at"])
        op.create_index("ix_ai_ledger_ip_op_created", "studio_ai_usage_ledger", ["client_ip_hash", "operation_type", "created_at"])

    if "studio_idempotency_records" not in existing_tables:
        op.create_table(
            "studio_idempotency_records",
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
        )
        op.create_index("ix_studio_idempotency_records_scope_key", "studio_idempotency_records", ["scope_key"])
        op.create_index("ix_studio_idempotency_records_operation", "studio_idempotency_records", ["operation"])
        op.create_index("ix_idemp_expires", "studio_idempotency_records", ["expires_at"])

    if "studio_background_jobs" not in existing_tables:
        op.create_table(
            "studio_background_jobs",
            sa.Column("id", sa.String(64), primary_key=True),
            sa.Column("workspace_id", sa.String(80), nullable=False),
            sa.Column("user_id", sa.String(64), nullable=True),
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
        )
        op.create_index("ix_studio_background_jobs_workspace_id", "studio_background_jobs", ["workspace_id"])
        op.create_index("ix_studio_background_jobs_user_id", "studio_background_jobs", ["user_id"])
        op.create_index("ix_studio_background_jobs_job_type", "studio_background_jobs", ["job_type"])
        op.create_index("ix_studio_background_jobs_status", "studio_background_jobs", ["status"])
        op.create_index("ix_bg_job_ws_status", "studio_background_jobs", ["workspace_id", "status", "created_at"])


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    existing_tables = set(inspector.get_table_names())

    # Exact reverse dependency order for all 26 baseline tables
    for tbl in (
        "studio_background_jobs",
        "studio_idempotency_records",
        "studio_ai_usage_ledger",
        "studio_evaluation_audit_logs",
        "studio_evaluation_results",
        "studio_submitted_answers",
        "studio_exam_attempts",
        "studio_exam_questions",
        "studio_generated_exams",
        "studio_resources",
        "studio_subjects",
        "studio_workspace_members",
        "studio_workspaces",
        "studio_refresh_tokens",
        "studio_users",
        "progress_entries",
        "resume_analyses",
        "interview_sessions",
        "interview_rounds",
        "revision_notes",
        "formulas",
        "questions",
        "flashcards",
        "annotations",
        "notes",
        "bookmarks",
    ):
        if tbl in existing_tables:
            op.drop_table(tbl)
