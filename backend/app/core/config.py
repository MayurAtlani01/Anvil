import secrets
from typing import List, Union
from pydantic import field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    PROJECT_NAME: str = "Anvil Learning Assistant API"
    VERSION: str = "1.0.0"
    ENVIRONMENT: str = "development"  # development | test | staging | production
    DEBUG: bool = True

    # Database
    DATABASE_URL: str = "postgresql+psycopg://postgres:postgres@localhost:5432/anvil_db"
    DB_POOL_SIZE: int = 5
    DB_MAX_OVERFLOW: int = 10

    # CORS
    CORS_ORIGINS: Union[str, List[str]] = [
        "http://localhost:5173",
        "http://localhost:3000",
        "http://127.0.0.1:5173",
    ]
    MAX_REQUEST_BODY_BYTES: int = 28 * 1024 * 1024  # 28 MB (PDF uploads <= 25 MB + multipart overhead)

    # Studio Authentication & Sessions (distinct from extension public routes)
    AUTH_SECRET_KEY: str = ""
    SECRET_KEY: str = ""
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 15
    REFRESH_TOKEN_EXPIRE_DAYS: int = 14
    AUTH_COOKIE_SECURE: bool = False
    AUTH_COOKIE_SAMESITE: str = "lax"
    # Explicit dev-only header bypass (MUST be false in production; disabled by default)
    AUTH_DEV_ALLOW_HEADER_BYPASS: bool = False

    # Redis & Rate Limiting
    REDIS_URL: str = ""
    RATE_LIMIT_ENABLED: bool = True
    RATE_LIMIT_BACKEND: str = "memory"  # memory (dev/test only) | redis (required in production)
    RATE_LIMIT_TRUSTED_PROXIES: Union[str, List[str]] = []
    RATE_LIMIT_READ_PER_MIN: int = 120
    RATE_LIMIT_AI_PER_MIN: int = 15
    RATE_LIMIT_UPLOAD_PER_MIN: int = 20
    RATE_LIMIT_AUTH_PER_MIN: int = 20

    # AI Provider & Reliability
    AI_API_KEY: str = ""
    AI_PROVIDER: str = "gemini"
    AI_MODEL: str = "gemini-3.6-flash"
    AI_CUSTOM_BASE_URL: str = ""
    AI_TIMEOUT_CONNECT_SEC: float = 10.0
    AI_TIMEOUT_READ_SEC: float = 60.0
    AI_MAX_RETRIES: int = 2
    AI_MAX_CONCURRENT_REQUESTS: int = 5
    AI_MAX_OUTPUT_TOKENS: int = 4096
    AI_CIRCUIT_BREAKER_THRESHOLD: int = 5
    AI_CIRCUIT_BREAKER_RECOVERY_SEC: int = 60

    # AI Quotas (rolling window hours)
    AI_QUOTA_ENABLED: bool = True
    AI_QUOTA_WINDOW_HOURS: int = 24
    AI_QUOTA_QUIZ_LIMIT: int = 40
    AI_QUOTA_REVISION_NOTE_LIMIT: int = 40
    AI_QUOTA_PYQ_ANALYZE_LIMIT: int = 20
    AI_QUOTA_MOCK_EXAM_LIMIT: int = 15
    AI_QUOTA_OCR_LIMIT: int = 40
    AI_QUOTA_EVALUATION_LIMIT: int = 30
    AI_QUOTA_SUMMARIZE_LIMIT: int = 40
    AI_QUOTA_EXPLAIN_LIMIT: int = 40
    AI_QUOTA_TRANSLATE_LIMIT: int = 40
    AI_QUOTA_FLASHCARDS_LIMIT: int = 40
    AI_QUOTA_INTERVIEW_EVALUATE_LIMIT: int = 40

    # Private File Storage & PDF Limits
    STORAGE_BACKEND: str = "local"
    LOCAL_STORAGE_DIR: str = "./storage/exam_studio"
    MAX_STUDIO_PDF_MB: int = 25
    MAX_EXTRACTED_TEXT_CHARS: int = 250000
    STORAGE_RETENTION_DAYS: int = 90

    # Exam Lifecycle & Observability
    EXAM_GRACE_PERIOD_SECONDS: int = 120
    METRICS_ENABLED: bool = True
    METRICS_TOKEN: str = ""
    LOG_LEVEL: str = "INFO"

    @field_validator("CORS_ORIGINS", mode="before")
    @classmethod
    def assemble_cors_origins(cls, v: Union[str, List[str]]) -> List[str]:
        if isinstance(v, str):
            return [i.strip() for i in v.split(",") if i.strip()]
        elif isinstance(v, (list, set)):
            return [str(i).strip() for i in v if str(i).strip()]
        return ["http://localhost:5173"]

    @field_validator("RATE_LIMIT_TRUSTED_PROXIES", mode="before")
    @classmethod
    def assemble_trusted_proxies(cls, v: Union[str, List[str]]) -> List[str]:
        if isinstance(v, str):
            return [i.strip() for i in v.split(",") if i.strip()]
        elif isinstance(v, (list, set, tuple)):
            return [str(i).strip() for i in v if str(i).strip()]
        return []

    @model_validator(mode="after")
    def resolve_legacy_secret_compat(self) -> "Settings":
        # Safe compatibility: honor legacy SECRET_KEY only when AUTH_SECRET_KEY is unset and >= 32 chars
        if not self.AUTH_SECRET_KEY.strip() and self.SECRET_KEY.strip():
            if len(self.SECRET_KEY.strip()) >= 32:
                self.AUTH_SECRET_KEY = self.SECRET_KEY.strip()
        return self

    @property
    def is_production(self) -> bool:
        return self.ENVIRONMENT.strip().lower() in ("production", "prod", "staging")


settings = Settings()

# In non-production only, ensure a per-process ephemeral signing secret if AUTH_SECRET_KEY is unset
# so no hardcoded secret ever lives in source control. Production fails startup validation without one.
if not settings.AUTH_SECRET_KEY and not settings.is_production:
    settings.AUTH_SECRET_KEY = secrets.token_urlsafe(48)


def validate_production_settings() -> None:
    """Fail fast on unsafe configuration in production/staging environments."""
    if not settings.is_production:
        return
    if settings.DEBUG:
        raise RuntimeError("DEBUG=True is forbidden when ENVIRONMENT is production/staging.")
    if not settings.AUTH_SECRET_KEY or len(settings.AUTH_SECRET_KEY.strip()) < 32:
        raise RuntimeError("AUTH_SECRET_KEY (>= 32 chars) must be set in production.")
    if settings.AUTH_DEV_ALLOW_HEADER_BYPASS:
        raise RuntimeError("AUTH_DEV_ALLOW_HEADER_BYPASS must be false in production.")
    if settings.RATE_LIMIT_ENABLED and settings.RATE_LIMIT_BACKEND.lower() != "redis":
        raise RuntimeError("RATE_LIMIT_BACKEND must be 'redis' in production.")
    if settings.RATE_LIMIT_ENABLED and not settings.REDIS_URL.strip():
        raise RuntimeError("REDIS_URL must be configured when RATE_LIMIT_BACKEND='redis' in production.")
    if any(origin == "*" for origin in settings.CORS_ORIGINS):
        raise RuntimeError("Wildcard '*' CORS_ORIGINS is forbidden in production.")
