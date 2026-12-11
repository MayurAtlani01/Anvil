from app.core.config import Settings


def test_resume_ai_settings_defaults(monkeypatch):
    """Resume AI settings expose expected defaults when env vars are unset."""
    monkeypatch.delenv("RESUME_AI_API_KEY", raising=False)
    monkeypatch.delenv("RESUME_AI_PROVIDER", raising=False)
    monkeypatch.delenv("RESUME_AI_MODEL", raising=False)

    isolated = Settings(_env_file=None)

    assert isolated.RESUME_AI_API_KEY == ""
    assert isolated.RESUME_AI_PROVIDER == "gemini"
    assert isolated.RESUME_AI_MODEL == "gemini-3.8-flash"


def test_resume_ai_settings_load_from_env_file(tmp_path, monkeypatch):
    """Resume AI settings load values from an .env file."""
    monkeypatch.delenv("RESUME_AI_API_KEY", raising=False)
    monkeypatch.delenv("RESUME_AI_PROVIDER", raising=False)
    monkeypatch.delenv("RESUME_AI_MODEL", raising=False)

    env_file = tmp_path / ".env"
    env_file.write_text(
        "\n".join([
            "RESUME_AI_API_KEY=dummy-resume-key",
            "RESUME_AI_PROVIDER=gemini",
            "RESUME_AI_MODEL=gemini-3.8-flash",
        ]),
        encoding="utf-8",
    )

    isolated = Settings(_env_file=env_file)

    assert isolated.RESUME_AI_API_KEY == "dummy-resume-key"
    assert isolated.RESUME_AI_PROVIDER == "gemini"
    assert isolated.RESUME_AI_MODEL == "gemini-3.8-flash"


def test_resume_ai_env_vars_override_defaults(monkeypatch):
    """Environment variables override Resume AI defaults."""
    monkeypatch.setenv("RESUME_AI_API_KEY", "override-key")
    monkeypatch.setenv("RESUME_AI_PROVIDER", "custom-provider")
    monkeypatch.setenv("RESUME_AI_MODEL", "gemini-custom-model")

    isolated = Settings(_env_file=None)

    assert isolated.RESUME_AI_API_KEY == "override-key"
    assert isolated.RESUME_AI_PROVIDER == "custom-provider"
    assert isolated.RESUME_AI_MODEL == "gemini-custom-model"


def test_shared_ai_settings_remain_isolated_when_resume_ai_changes(monkeypatch):
    """Changing Resume AI settings does not alter existing shared AI settings."""
    monkeypatch.setenv("AI_API_KEY", "shared-key")
    monkeypatch.setenv("AI_PROVIDER", "gemini")
    monkeypatch.setenv("AI_MODEL", "gemini-3.6-flash")

    monkeypatch.setenv("RESUME_AI_API_KEY", "resume-only-key")
    monkeypatch.setenv("RESUME_AI_PROVIDER", "resume-provider")
    monkeypatch.setenv("RESUME_AI_MODEL", "gemini-3.8-flash-custom")

    isolated = Settings(_env_file=None)

    assert isolated.AI_API_KEY == "shared-key"
    assert isolated.AI_PROVIDER == "gemini"
    assert isolated.AI_MODEL == "gemini-3.6-flash"
    assert isolated.RESUME_AI_API_KEY == "resume-only-key"
    assert isolated.RESUME_AI_PROVIDER == "resume-provider"
    assert isolated.RESUME_AI_MODEL == "gemini-3.8-flash-custom"


def test_empty_resume_ai_api_key_allows_startup(monkeypatch):
    """An empty RESUME_AI_API_KEY does not prevent Settings initialization."""
    monkeypatch.setenv("RESUME_AI_API_KEY", "")

    isolated = Settings(_env_file=None)

    assert isolated.RESUME_AI_API_KEY == ""
    assert isolated.RESUME_AI_PROVIDER == "gemini"
    assert isolated.RESUME_AI_MODEL == "gemini-3.8-flash"
