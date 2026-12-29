-- Structure-only snapshot of the live Neon schema BEFORE Alembic (2026-12-29). Contains no data.

CREATE TABLE anvil_schema_migrations (
	version VARCHAR(120) NOT NULL, 
	applied_at TIMESTAMP WITHOUT TIME ZONE DEFAULT CURRENT_TIMESTAMP, 
	CONSTRAINT anvil_schema_migrations_pkey PRIMARY KEY (version)
);

CREATE TABLE interview_rounds (
	id VARCHAR(64) NOT NULL, 
	title VARCHAR(255) NOT NULL, 
	category VARCHAR(64) NOT NULL, 
	description TEXT NOT NULL, 
	estimated_duration_min INTEGER, 
	difficulty VARCHAR(32), 
	icon_name VARCHAR(64), 
	CONSTRAINT interview_rounds_pkey PRIMARY KEY (id)
);

CREATE INDEX ix_interview_rounds_category ON interview_rounds (category);

CREATE TABLE studio_ai_usage_ledger (
	id VARCHAR(64) NOT NULL, 
	user_id VARCHAR(64), 
	workspace_id VARCHAR(80), 
	client_ip_hash VARCHAR(64), 
	operation_type VARCHAR(64) NOT NULL, 
	provider VARCHAR(64) NOT NULL, 
	model VARCHAR(120) NOT NULL, 
	input_tokens INTEGER, 
	output_tokens INTEGER, 
	total_tokens INTEGER, 
	estimated_cost_usd DOUBLE PRECISION, 
	request_id VARCHAR(80), 
	processing_ms INTEGER, 
	status VARCHAR(32) NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE, 
	updated_at TIMESTAMP WITH TIME ZONE, 
	CONSTRAINT studio_ai_usage_ledger_pkey PRIMARY KEY (id)
);

CREATE INDEX ix_ai_ledger_ip_op_created ON studio_ai_usage_ledger (client_ip_hash, operation_type, created_at);

CREATE INDEX ix_ai_ledger_user_op_created ON studio_ai_usage_ledger (user_id, operation_type, created_at);

CREATE INDEX ix_studio_ai_usage_ledger_client_ip_hash ON studio_ai_usage_ledger (client_ip_hash);

CREATE INDEX ix_studio_ai_usage_ledger_created_at ON studio_ai_usage_ledger (created_at);

CREATE INDEX ix_studio_ai_usage_ledger_operation_type ON studio_ai_usage_ledger (operation_type);

CREATE INDEX ix_studio_ai_usage_ledger_request_id ON studio_ai_usage_ledger (request_id);

CREATE INDEX ix_studio_ai_usage_ledger_status ON studio_ai_usage_ledger (status);

CREATE INDEX ix_studio_ai_usage_ledger_user_id ON studio_ai_usage_ledger (user_id);

CREATE INDEX ix_studio_ai_usage_ledger_workspace_id ON studio_ai_usage_ledger (workspace_id);

CREATE TABLE studio_background_jobs (
	id VARCHAR(64) NOT NULL, 
	workspace_id VARCHAR(80) NOT NULL, 
	user_id VARCHAR(64), 
	job_type VARCHAR(64) NOT NULL, 
	status VARCHAR(32) NOT NULL, 
	progress_pct INTEGER NOT NULL, 
	stage VARCHAR(120) NOT NULL, 
	payload JSON, 
	result_data JSON, 
	error_code VARCHAR(64), 
	error_message TEXT, 
	attempts_count INTEGER NOT NULL, 
	max_attempts INTEGER NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE, 
	started_at TIMESTAMP WITH TIME ZONE, 
	completed_at TIMESTAMP WITH TIME ZONE, 
	CONSTRAINT studio_background_jobs_pkey PRIMARY KEY (id)
);

CREATE INDEX ix_bg_job_ws_status ON studio_background_jobs (workspace_id, status, created_at);

CREATE INDEX ix_studio_background_jobs_job_type ON studio_background_jobs (job_type);

CREATE INDEX ix_studio_background_jobs_status ON studio_background_jobs (status);

CREATE INDEX ix_studio_background_jobs_user_id ON studio_background_jobs (user_id);

CREATE INDEX ix_studio_background_jobs_workspace_id ON studio_background_jobs (workspace_id);

CREATE TABLE studio_idempotency_records (
	id VARCHAR(64) NOT NULL, 
	scope_key VARCHAR(120) NOT NULL, 
	operation VARCHAR(80) NOT NULL, 
	idempotency_key VARCHAR(160) NOT NULL, 
	request_hash VARCHAR(64) NOT NULL, 
	status VARCHAR(32) NOT NULL, 
	response_status INTEGER, 
	response_body JSON, 
	expires_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE, 
	CONSTRAINT studio_idempotency_records_pkey PRIMARY KEY (id), 
	CONSTRAINT uq_idemp_scope_op_key UNIQUE NULLS DISTINCT (scope_key, operation, idempotency_key)
);

CREATE INDEX ix_idemp_expires ON studio_idempotency_records (expires_at);

CREATE INDEX ix_studio_idempotency_records_operation ON studio_idempotency_records (operation);

CREATE INDEX ix_studio_idempotency_records_scope_key ON studio_idempotency_records (scope_key);

CREATE TABLE studio_subjects (
	id VARCHAR(64) NOT NULL, 
	workspace_id VARCHAR(80) NOT NULL, 
	name VARCHAR(200) NOT NULL, 
	code VARCHAR(64), 
	university VARCHAR(200), 
	course VARCHAR(200), 
	semester VARCHAR(64), 
	description TEXT, 
	created_at TIMESTAMP WITH TIME ZONE, 
	updated_at TIMESTAMP WITH TIME ZONE, 
	CONSTRAINT studio_subjects_pkey PRIMARY KEY (id)
);

CREATE INDEX ix_studio_subjects_name ON studio_subjects (name);

CREATE INDEX ix_studio_subjects_workspace_id ON studio_subjects (workspace_id);

CREATE TABLE studio_users (
	id VARCHAR(64) NOT NULL, 
	email VARCHAR(255) NOT NULL, 
	full_name VARCHAR(200) NOT NULL, 
	password_hash VARCHAR(500) NOT NULL, 
	role VARCHAR(32) NOT NULL, 
	is_active BOOLEAN NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE, 
	updated_at TIMESTAMP WITH TIME ZONE, 
	CONSTRAINT studio_users_pkey PRIMARY KEY (id)
);

CREATE UNIQUE INDEX ix_studio_users_email ON studio_users (email);

CREATE TABLE users (
	id VARCHAR(36) NOT NULL, 
	email VARCHAR(255) NOT NULL, 
	hashed_password VARCHAR(255) NOT NULL, 
	full_name VARCHAR(255), 
	is_active BOOLEAN, 
	created_at TIMESTAMP WITH TIME ZONE, 
	updated_at TIMESTAMP WITH TIME ZONE, 
	CONSTRAINT users_pkey PRIMARY KEY (id)
);

CREATE UNIQUE INDEX ix_users_email ON users (email);

CREATE TABLE annotations (
	id VARCHAR(64) NOT NULL, 
	user_id VARCHAR(36), 
	url TEXT NOT NULL, 
	text TEXT NOT NULL, 
	note_id VARCHAR(64), 
	color VARCHAR(32), 
	range_info JSON, 
	created_at TIMESTAMP WITH TIME ZONE, 
	CONSTRAINT annotations_pkey PRIMARY KEY (id), 
	CONSTRAINT annotations_user_id_fkey FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE CASCADE
);

CREATE INDEX ix_annotations_url ON annotations (url);

CREATE INDEX ix_annotations_user_id ON annotations (user_id);

CREATE TABLE authorization_codes (
	id VARCHAR(36) NOT NULL, 
	code_hash VARCHAR(128) NOT NULL, 
	user_id VARCHAR(36) NOT NULL, 
	client_id VARCHAR(128) NOT NULL, 
	redirect_uri TEXT NOT NULL, 
	code_challenge VARCHAR(255) NOT NULL, 
	code_challenge_method VARCHAR(16) NOT NULL, 
	state VARCHAR(255) NOT NULL, 
	expires_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	consumed_at TIMESTAMP WITH TIME ZONE, 
	created_at TIMESTAMP WITH TIME ZONE, 
	CONSTRAINT authorization_codes_pkey PRIMARY KEY (id), 
	CONSTRAINT authorization_codes_user_id_fkey FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX ix_authorization_codes_code_hash ON authorization_codes (code_hash);

CREATE INDEX ix_authorization_codes_user_id ON authorization_codes (user_id);

CREATE TABLE bookmarks (
	id VARCHAR(64) NOT NULL, 
	user_id VARCHAR(36), 
	title VARCHAR(500) NOT NULL, 
	url TEXT NOT NULL, 
	snippet TEXT, 
	content_type VARCHAR(32) NOT NULL, 
	content_id VARCHAR(64), 
	tags JSON, 
	created_at TIMESTAMP WITH TIME ZONE, 
	CONSTRAINT bookmarks_pkey PRIMARY KEY (id), 
	CONSTRAINT bookmarks_user_id_fkey FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE CASCADE
);

CREATE INDEX ix_bookmarks_content_id ON bookmarks (content_id);

CREATE INDEX ix_bookmarks_content_type ON bookmarks (content_type);

CREATE INDEX ix_bookmarks_user_id ON bookmarks (user_id);

CREATE TABLE email_verification_tokens (
	id VARCHAR(36) NOT NULL, 
	user_id VARCHAR(36) NOT NULL, 
	token_hash VARCHAR(128) NOT NULL, 
	expires_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	used_at TIMESTAMP WITH TIME ZONE, 
	created_at TIMESTAMP WITH TIME ZONE, 
	CONSTRAINT email_verification_tokens_pkey PRIMARY KEY (id), 
	CONSTRAINT email_verification_tokens_user_id_fkey FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX ix_email_verification_tokens_token_hash ON email_verification_tokens (token_hash);

CREATE INDEX ix_email_verification_tokens_user_id ON email_verification_tokens (user_id);

CREATE TABLE flashcards (
	id VARCHAR(64) NOT NULL, 
	user_id VARCHAR(36), 
	front TEXT NOT NULL, 
	back TEXT NOT NULL, 
	deck_id VARCHAR(64), 
	source_url TEXT, 
	source_mode VARCHAR(32), 
	content_type VARCHAR(32), 
	difficulty VARCHAR(32), 
	interval INTEGER, 
	repetition INTEGER, 
	ease_factor DOUBLE PRECISION, 
	next_review_date TIMESTAMP WITH TIME ZONE, 
	created_at TIMESTAMP WITH TIME ZONE, 
	updated_at TIMESTAMP WITH TIME ZONE, 
	CONSTRAINT flashcards_pkey PRIMARY KEY (id), 
	CONSTRAINT flashcards_user_id_fkey FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE CASCADE
);

CREATE INDEX ix_flashcards_deck_id ON flashcards (deck_id);

CREATE INDEX ix_flashcards_next_review_date ON flashcards (next_review_date);

CREATE INDEX ix_flashcards_source_mode ON flashcards (source_mode);

CREATE INDEX ix_flashcards_user_id ON flashcards (user_id);

CREATE TABLE formulas (
	id VARCHAR(64) NOT NULL, 
	user_id VARCHAR(36), 
	name VARCHAR(255) NOT NULL, 
	subject VARCHAR(128) NOT NULL, 
	topic VARCHAR(128) NOT NULL, 
	formula TEXT NOT NULL, 
	explanation TEXT NOT NULL, 
	variables JSON, 
	example TEXT NOT NULL, 
	difficulty VARCHAR(32), 
	created_at TIMESTAMP WITH TIME ZONE, 
	CONSTRAINT formulas_pkey PRIMARY KEY (id), 
	CONSTRAINT formulas_user_id_fkey FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE SET NULL
);

CREATE INDEX ix_formulas_subject ON formulas (subject);

CREATE INDEX ix_formulas_topic ON formulas (topic);

CREATE INDEX ix_formulas_user_id ON formulas (user_id);

CREATE TABLE interview_sessions (
	id VARCHAR(64) NOT NULL, 
	user_id VARCHAR(36), 
	round_id VARCHAR(64) NOT NULL, 
	round_title VARCHAR(255) NOT NULL, 
	status VARCHAR(32), 
	start_time TIMESTAMP WITH TIME ZONE, 
	end_time TIMESTAMP WITH TIME ZONE, 
	current_question_index INTEGER, 
	questions JSON, 
	answers JSON, 
	overall_feedback JSON, 
	created_at TIMESTAMP WITH TIME ZONE, 
	CONSTRAINT interview_sessions_pkey PRIMARY KEY (id), 
	CONSTRAINT interview_sessions_user_id_fkey FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE CASCADE
);

CREATE INDEX ix_interview_sessions_round_id ON interview_sessions (round_id);

CREATE INDEX ix_interview_sessions_user_id ON interview_sessions (user_id);

CREATE TABLE notes (
	id VARCHAR(64) NOT NULL, 
	user_id VARCHAR(36), 
	url TEXT NOT NULL, 
	page_title VARCHAR(500), 
	selection_text TEXT, 
	content TEXT NOT NULL, 
	color VARCHAR(32), 
	tags JSON, 
	created_at TIMESTAMP WITH TIME ZONE, 
	updated_at TIMESTAMP WITH TIME ZONE, 
	CONSTRAINT notes_pkey PRIMARY KEY (id), 
	CONSTRAINT notes_user_id_fkey FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE CASCADE
);

CREATE INDEX ix_notes_url ON notes (url);

CREATE INDEX ix_notes_user_id ON notes (user_id);

CREATE TABLE oauth_accounts (
	id VARCHAR(36) NOT NULL, 
	user_id VARCHAR(36) NOT NULL, 
	provider VARCHAR(32) NOT NULL, 
	provider_account_id VARCHAR(255) NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE, 
	CONSTRAINT oauth_accounts_pkey PRIMARY KEY (id), 
	CONSTRAINT oauth_accounts_user_id_fkey FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE CASCADE, 
	CONSTRAINT uq_oauth_provider_account UNIQUE NULLS DISTINCT (provider, provider_account_id)
);

CREATE INDEX ix_oauth_accounts_provider ON oauth_accounts (provider);

CREATE INDEX ix_oauth_accounts_user_id ON oauth_accounts (user_id);

CREATE TABLE password_reset_tokens (
	id VARCHAR(36) NOT NULL, 
	user_id VARCHAR(36) NOT NULL, 
	token_hash VARCHAR(128) NOT NULL, 
	expires_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	used_at TIMESTAMP WITH TIME ZONE, 
	created_at TIMESTAMP WITH TIME ZONE, 
	CONSTRAINT password_reset_tokens_pkey PRIMARY KEY (id), 
	CONSTRAINT password_reset_tokens_user_id_fkey FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX ix_password_reset_tokens_token_hash ON password_reset_tokens (token_hash);

CREATE INDEX ix_password_reset_tokens_user_id ON password_reset_tokens (user_id);

CREATE TABLE progress_entries (
	id VARCHAR(64) NOT NULL, 
	user_id VARCHAR(36), 
	date TIMESTAMP WITH TIME ZONE, 
	mode VARCHAR(32) NOT NULL, 
	activity_type VARCHAR(64) NOT NULL, 
	score INTEGER, 
	duration_sec INTEGER, 
	metadata_json JSON, 
	created_at TIMESTAMP WITH TIME ZONE, 
	CONSTRAINT progress_entries_pkey PRIMARY KEY (id), 
	CONSTRAINT progress_entries_user_id_fkey FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE CASCADE
);

CREATE INDEX ix_progress_entries_activity_type ON progress_entries (activity_type);

CREATE INDEX ix_progress_entries_date ON progress_entries (date);

CREATE INDEX ix_progress_entries_mode ON progress_entries (mode);

CREATE INDEX ix_progress_entries_user_id ON progress_entries (user_id);

CREATE TABLE questions (
	id VARCHAR(64) NOT NULL, 
	user_id VARCHAR(36), 
	title VARCHAR(500) NOT NULL, 
	prompt TEXT NOT NULL, 
	description TEXT, 
	mode VARCHAR(32) NOT NULL, 
	category VARCHAR(64) NOT NULL, 
	subject VARCHAR(128), 
	topic VARCHAR(128), 
	year INTEGER, 
	difficulty VARCHAR(32), 
	tags JSON, 
	hints JSON, 
	sample_answer TEXT, 
	rubrics JSON, 
	formulas JSON, 
	frequency_rank INTEGER, 
	options JSON, 
	correct_answer TEXT, 
	code_snippet TEXT, 
	created_at TIMESTAMP WITH TIME ZONE, 
	CONSTRAINT questions_pkey PRIMARY KEY (id), 
	CONSTRAINT questions_user_id_fkey FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE SET NULL
);

CREATE INDEX ix_questions_category ON questions (category);

CREATE INDEX ix_questions_mode ON questions (mode);

CREATE INDEX ix_questions_subject ON questions (subject);

CREATE INDEX ix_questions_topic ON questions (topic);

CREATE INDEX ix_questions_user_id ON questions (user_id);

CREATE TABLE refresh_tokens (
	id VARCHAR(36) NOT NULL, 
	user_id VARCHAR(36) NOT NULL, 
	token_hash VARCHAR(128) NOT NULL, 
	family_id VARCHAR(64) NOT NULL, 
	platform VARCHAR(32) NOT NULL, 
	device_info VARCHAR(255), 
	expires_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	revoked_at TIMESTAMP WITH TIME ZONE, 
	created_at TIMESTAMP WITH TIME ZONE, 
	CONSTRAINT refresh_tokens_pkey PRIMARY KEY (id), 
	CONSTRAINT refresh_tokens_user_id_fkey FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE CASCADE
);

CREATE INDEX ix_refresh_tokens_family_id ON refresh_tokens (family_id);

CREATE UNIQUE INDEX ix_refresh_tokens_token_hash ON refresh_tokens (token_hash);

CREATE INDEX ix_refresh_tokens_user_id ON refresh_tokens (user_id);

CREATE TABLE resume_analyses (
	id VARCHAR(64) NOT NULL, 
	user_id VARCHAR(36), 
	file_name VARCHAR(255) NOT NULL, 
	uploaded_at TIMESTAMP WITH TIME ZONE, 
	overall_fit_score INTEGER, 
	target_role VARCHAR(255) NOT NULL, 
	key_strengths JSON, 
	skill_gaps JSON, 
	recommended_rounds JSON, 
	matching_keywords JSON, 
	suggested_action_items JSON, 
	sample_questions JSON, 
	created_at TIMESTAMP WITH TIME ZONE, 
	CONSTRAINT resume_analyses_pkey PRIMARY KEY (id), 
	CONSTRAINT resume_analyses_user_id_fkey FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE SET NULL
);

CREATE INDEX ix_resume_analyses_user_id ON resume_analyses (user_id);

CREATE TABLE revision_notes (
	id VARCHAR(64) NOT NULL, 
	user_id VARCHAR(36), 
	title VARCHAR(500) NOT NULL, 
	subject VARCHAR(128) NOT NULL, 
	topic VARCHAR(128) NOT NULL, 
	summary TEXT NOT NULL, 
	key_points JSON, 
	code_or_snippet TEXT, 
	important_formulas JSON, 
	created_at TIMESTAMP WITH TIME ZONE, 
	CONSTRAINT revision_notes_pkey PRIMARY KEY (id), 
	CONSTRAINT revision_notes_user_id_fkey FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE SET NULL
);

CREATE INDEX ix_revision_notes_subject ON revision_notes (subject);

CREATE INDEX ix_revision_notes_topic ON revision_notes (topic);

CREATE INDEX ix_revision_notes_user_id ON revision_notes (user_id);

CREATE TABLE studio_generated_exams (
	id VARCHAR(64) NOT NULL, 
	workspace_id VARCHAR(80) NOT NULL, 
	subject_id VARCHAR(64), 
	subject_name VARCHAR(200), 
	title VARCHAR(255) NOT NULL, 
	mode VARCHAR(48), 
	total_marks INTEGER NOT NULL, 
	duration_minutes INTEGER NOT NULL, 
	difficulty VARCHAR(32), 
	question_count INTEGER NOT NULL, 
	source_resource_ids JSON, 
	sections_meta JSON, 
	include_pyq_inspired BOOLEAN, 
	marking_scheme_confirmed BOOLEAN, 
	marking_scheme_note TEXT, 
	status VARCHAR(32), 
	created_at TIMESTAMP WITH TIME ZONE, 
	CONSTRAINT studio_generated_exams_pkey PRIMARY KEY (id), 
	CONSTRAINT studio_generated_exams_subject_id_fkey FOREIGN KEY(subject_id) REFERENCES studio_subjects (id) ON DELETE SET NULL
);

CREATE INDEX ix_studio_generated_exams_subject_id ON studio_generated_exams (subject_id);

CREATE INDEX ix_studio_generated_exams_workspace_id ON studio_generated_exams (workspace_id);

CREATE TABLE studio_refresh_tokens (
	id VARCHAR(64) NOT NULL, 
	user_id VARCHAR(64) NOT NULL, 
	token_hash VARCHAR(128) NOT NULL, 
	family_id VARCHAR(64) NOT NULL, 
	expires_at TIMESTAMP WITH TIME ZONE NOT NULL, 
	revoked_at TIMESTAMP WITH TIME ZONE, 
	created_at TIMESTAMP WITH TIME ZONE, 
	CONSTRAINT studio_refresh_tokens_pkey PRIMARY KEY (id), 
	CONSTRAINT studio_refresh_tokens_user_id_fkey FOREIGN KEY(user_id) REFERENCES studio_users (id) ON DELETE CASCADE
);

CREATE INDEX ix_studio_refresh_tokens_family_id ON studio_refresh_tokens (family_id);

CREATE UNIQUE INDEX ix_studio_refresh_tokens_token_hash ON studio_refresh_tokens (token_hash);

CREATE INDEX ix_studio_refresh_tokens_user_id ON studio_refresh_tokens (user_id);

CREATE TABLE studio_resources (
	id VARCHAR(64) NOT NULL, 
	workspace_id VARCHAR(80) NOT NULL, 
	subject_id VARCHAR(64), 
	filename VARCHAR(255) NOT NULL, 
	storage_key VARCHAR(500) NOT NULL, 
	mime_type VARCHAR(120), 
	file_size_bytes INTEGER, 
	resource_type VARCHAR(48), 
	university VARCHAR(200), 
	course VARCHAR(200), 
	semester VARCHAR(64), 
	exam_year INTEGER, 
	exam_type VARCHAR(64), 
	paper_code VARCHAR(64), 
	page_count INTEGER, 
	extraction_status VARCHAR(32), 
	extraction_warnings JSON, 
	extracted_chapters JSON, 
	extracted_questions JSON, 
	extracted_text_excerpt TEXT, 
	metadata_confirmed BOOLEAN, 
	created_at TIMESTAMP WITH TIME ZONE, 
	updated_at TIMESTAMP WITH TIME ZONE, 
	CONSTRAINT studio_resources_pkey PRIMARY KEY (id), 
	CONSTRAINT studio_resources_subject_id_fkey FOREIGN KEY(subject_id) REFERENCES studio_subjects (id) ON DELETE SET NULL
);

CREATE INDEX ix_studio_resources_exam_year ON studio_resources (exam_year);

CREATE INDEX ix_studio_resources_resource_type ON studio_resources (resource_type);

CREATE INDEX ix_studio_resources_subject_id ON studio_resources (subject_id);

CREATE INDEX ix_studio_resources_workspace_id ON studio_resources (workspace_id);

CREATE TABLE studio_workspaces (
	id VARCHAR(80) NOT NULL, 
	name VARCHAR(200) NOT NULL, 
	owner_user_id VARCHAR(64) NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE, 
	CONSTRAINT studio_workspaces_pkey PRIMARY KEY (id), 
	CONSTRAINT studio_workspaces_owner_user_id_fkey FOREIGN KEY(owner_user_id) REFERENCES studio_users (id) ON DELETE CASCADE
);

CREATE INDEX ix_studio_workspaces_owner_user_id ON studio_workspaces (owner_user_id);

CREATE TABLE user_profiles (
	user_id VARCHAR(36) NOT NULL, 
	display_name VARCHAR(255), 
	avatar_url TEXT, 
	preferences JSON, 
	created_at TIMESTAMP WITH TIME ZONE, 
	updated_at TIMESTAMP WITH TIME ZONE, 
	CONSTRAINT user_profiles_pkey PRIMARY KEY (user_id), 
	CONSTRAINT user_profiles_user_id_fkey FOREIGN KEY(user_id) REFERENCES users (id) ON DELETE CASCADE
);

CREATE TABLE studio_exam_attempts (
	id VARCHAR(64) NOT NULL, 
	workspace_id VARCHAR(80) NOT NULL, 
	exam_id VARCHAR(64) NOT NULL, 
	status VARCHAR(48), 
	submission_mode VARCHAR(32), 
	started_at TIMESTAMP WITH TIME ZONE, 
	submitted_at TIMESTAMP WITH TIME ZONE, 
	time_spent_seconds INTEGER, 
	answer_sheet_storage_key VARCHAR(500), 
	answer_sheet_filename VARCHAR(255), 
	answer_sheet_page_count INTEGER, 
	total_awarded_marks DOUBLE PRECISION, 
	max_marks DOUBLE PRECISION, 
	percentage DOUBLE PRECISION, 
	overall_feedback TEXT, 
	created_at TIMESTAMP WITH TIME ZONE, 
	updated_at TIMESTAMP WITH TIME ZONE, 
	duration_seconds INTEGER DEFAULT 3600 NOT NULL, 
	deadline_at TIMESTAMP WITHOUT TIME ZONE, 
	version INTEGER DEFAULT 1 NOT NULL, 
	last_error TEXT, 
	CONSTRAINT studio_exam_attempts_pkey PRIMARY KEY (id), 
	CONSTRAINT studio_exam_attempts_exam_id_fkey FOREIGN KEY(exam_id) REFERENCES studio_generated_exams (id) ON DELETE CASCADE
);

CREATE INDEX ix_studio_exam_attempts_exam_id ON studio_exam_attempts (exam_id);

CREATE INDEX ix_studio_exam_attempts_status ON studio_exam_attempts (status);

CREATE INDEX ix_studio_exam_attempts_workspace_id ON studio_exam_attempts (workspace_id);

CREATE TABLE studio_exam_questions (
	id VARCHAR(64) NOT NULL, 
	exam_id VARCHAR(64) NOT NULL, 
	order_index INTEGER NOT NULL, 
	question_number VARCHAR(32) NOT NULL, 
	section_name VARCHAR(120), 
	question_text TEXT NOT NULL, 
	question_type VARCHAR(48), 
	marks INTEGER NOT NULL, 
	topic VARCHAR(160), 
	chapter VARCHAR(160), 
	difficulty VARCHAR(32), 
	rubric_points JSON, 
	model_answer_outline TEXT, 
	source_provenance JSON, 
	evaluation_supported BOOLEAN, 
	evaluation_support_note VARCHAR(255), 
	CONSTRAINT studio_exam_questions_pkey PRIMARY KEY (id), 
	CONSTRAINT studio_exam_questions_exam_id_fkey FOREIGN KEY(exam_id) REFERENCES studio_generated_exams (id) ON DELETE CASCADE
);

CREATE INDEX ix_studio_exam_questions_exam_id ON studio_exam_questions (exam_id);

CREATE INDEX ix_studio_exam_questions_topic ON studio_exam_questions (topic);

CREATE TABLE studio_workspace_members (
	id VARCHAR(64) NOT NULL, 
	workspace_id VARCHAR(80) NOT NULL, 
	user_id VARCHAR(64) NOT NULL, 
	role VARCHAR(32) NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE, 
	CONSTRAINT studio_workspace_members_pkey PRIMARY KEY (id), 
	CONSTRAINT studio_workspace_members_user_id_fkey FOREIGN KEY(user_id) REFERENCES studio_users (id) ON DELETE CASCADE, 
	CONSTRAINT studio_workspace_members_workspace_id_fkey FOREIGN KEY(workspace_id) REFERENCES studio_workspaces (id) ON DELETE CASCADE, 
	CONSTRAINT uq_studio_ws_member UNIQUE NULLS DISTINCT (workspace_id, user_id)
);

CREATE INDEX ix_studio_workspace_members_user_id ON studio_workspace_members (user_id);

CREATE INDEX ix_studio_workspace_members_workspace_id ON studio_workspace_members (workspace_id);

CREATE INDEX ix_studio_ws_member_lookup ON studio_workspace_members (user_id, workspace_id);

CREATE TABLE studio_submitted_answers (
	id VARCHAR(64) NOT NULL, 
	attempt_id VARCHAR(64) NOT NULL, 
	question_id VARCHAR(64), 
	detected_question_label VARCHAR(64), 
	typed_answer TEXT, 
	ocr_extracted_text TEXT, 
	source_pages JSON, 
	ocr_confidence VARCHAR(32), 
	mapping_confidence VARCHAR(32), 
	needs_review BOOLEAN, 
	is_marked_for_review BOOLEAN, 
	updated_at TIMESTAMP WITH TIME ZONE, 
	CONSTRAINT studio_submitted_answers_pkey PRIMARY KEY (id), 
	CONSTRAINT studio_submitted_answers_attempt_id_fkey FOREIGN KEY(attempt_id) REFERENCES studio_exam_attempts (id) ON DELETE CASCADE, 
	CONSTRAINT studio_submitted_answers_question_id_fkey FOREIGN KEY(question_id) REFERENCES studio_exam_questions (id) ON DELETE SET NULL
);

CREATE INDEX ix_studio_submitted_answers_attempt_id ON studio_submitted_answers (attempt_id);

CREATE INDEX ix_studio_submitted_answers_question_id ON studio_submitted_answers (question_id);

CREATE TABLE studio_evaluation_results (
	id VARCHAR(64) NOT NULL, 
	attempt_id VARCHAR(64) NOT NULL, 
	question_id VARCHAR(64) NOT NULL, 
	submitted_answer_id VARCHAR(64), 
	max_marks DOUBLE PRECISION NOT NULL, 
	awarded_marks DOUBLE PRECISION NOT NULL, 
	confidence VARCHAR(32), 
	conceptual_correctness TEXT, 
	important_points_covered JSON, 
	missing_concepts JSON, 
	explanation_quality TEXT, 
	relevance_to_question TEXT, 
	answer_structure TEXT, 
	technical_terminology TEXT, 
	factual_errors JSON, 
	improvement_suggestions JSON, 
	rubric_breakdown JSON, 
	ai_disclaimer VARCHAR(300), 
	student_override_marks DOUBLE PRECISION, 
	student_challenge_note TEXT, 
	evaluated_at TIMESTAMP WITH TIME ZONE, 
	ai_provider VARCHAR(64), 
	ai_model VARCHAR(120), 
	evaluation_version INTEGER DEFAULT 1 NOT NULL, 
	CONSTRAINT studio_evaluation_results_pkey PRIMARY KEY (id), 
	CONSTRAINT studio_evaluation_results_attempt_id_fkey FOREIGN KEY(attempt_id) REFERENCES studio_exam_attempts (id) ON DELETE CASCADE, 
	CONSTRAINT studio_evaluation_results_question_id_fkey FOREIGN KEY(question_id) REFERENCES studio_exam_questions (id) ON DELETE CASCADE, 
	CONSTRAINT studio_evaluation_results_submitted_answer_id_fkey FOREIGN KEY(submitted_answer_id) REFERENCES studio_submitted_answers (id) ON DELETE SET NULL
);

CREATE INDEX ix_studio_evaluation_results_attempt_id ON studio_evaluation_results (attempt_id);

CREATE INDEX ix_studio_evaluation_results_question_id ON studio_evaluation_results (question_id);

CREATE TABLE studio_evaluation_audit_logs (
	id VARCHAR(64) NOT NULL, 
	evaluation_id VARCHAR(64) NOT NULL, 
	attempt_id VARCHAR(64) NOT NULL, 
	actor_user_id VARCHAR(64), 
	actor_role VARCHAR(32) NOT NULL, 
	action VARCHAR(48) NOT NULL, 
	previous_marks DOUBLE PRECISION, 
	new_marks DOUBLE PRECISION, 
	reason TEXT, 
	ai_provider VARCHAR(64), 
	ai_model VARCHAR(120), 
	evaluation_version INTEGER NOT NULL, 
	created_at TIMESTAMP WITH TIME ZONE, 
	CONSTRAINT studio_evaluation_audit_logs_pkey PRIMARY KEY (id), 
	CONSTRAINT studio_evaluation_audit_logs_attempt_id_fkey FOREIGN KEY(attempt_id) REFERENCES studio_exam_attempts (id) ON DELETE CASCADE, 
	CONSTRAINT studio_evaluation_audit_logs_evaluation_id_fkey FOREIGN KEY(evaluation_id) REFERENCES studio_evaluation_results (id) ON DELETE CASCADE
);

CREATE INDEX ix_eval_audit_lookup ON studio_evaluation_audit_logs (evaluation_id, created_at);

CREATE INDEX ix_studio_evaluation_audit_logs_attempt_id ON studio_evaluation_audit_logs (attempt_id);

CREATE INDEX ix_studio_evaluation_audit_logs_evaluation_id ON studio_evaluation_audit_logs (evaluation_id);
