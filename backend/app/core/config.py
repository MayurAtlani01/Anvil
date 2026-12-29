from pathlib import Path
import re
import secrets
from typing import List, Union
from pydantic import field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_ROOT = Path(__file__).resolve().parents[2]
_CLOUDINARY_URL = re.compile(r"^cloudinary://[^:@/\s<>]+:[^:@/\s<>]+@[A-Za-z0-9_-]+$")
_EXTENSION_ID = re.compile(r"^[a-p]{32}$")


def _split(v: Union[str, List[str], None]) -> List[str]:
    items = v.split(",") if isinstance(v, str) else (v or [])
    return [str(i).strip() for i in items if str(i).strip()]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        # Absolute: a relative path is resolved from the working directory, so starting
        # uvicorn elsewhere would skip .env and silently fall back to SQLite.
        env_file=BACKEND_ROOT / ".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    PROJECT_NAME: str = "Anvil Learning Assistant API"
    VERSION: str = "1.0.0"
    ENVIRONMENT: str = "development"  # development | test | staging | production
    DEBUG: bool = True

    # Database. SQLite is a development-only default; production refuses to start on it.
    DATABASE_URL: str = "sqlite:///./anvil.db"
    # Optional non-pooled URL used by Alembic only.
    DIRECT_DATABASE_URL: str = ""
    DB_POOL_SIZE: int = 5
    DB_MAX_OVERFLOW: int = 10

    # Security & JWT
    SECRET_KEY: str = ""
    AUTH_SECRET_KEY: str = ""  # older name for SECRET_KEY, used only when SECRET_KEY is empty
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 15
    REFRESH_TOKEN_EXPIRE_DAYS: int = 30
    AUTH_CODE_EXPIRE_MINUTES: int = 5

    # OAuth Providers (optional; if unset, OAuth endpoints report unconfigured)
    GOOGLE_CLIENT_ID: str = ""
    GOOGLE_CLIENT_SECRET: str = ""
    GITHUB_CLIENT_ID: str = ""
    GITHUB_CLIENT_SECRET: str = ""

    # Website origin used in emailed links
    FRONTEND_URL: str = "http://localhost:3000"

    # Explicit website origins allowed by CORS
    CORS_ORIGINS: Union[str, List[str]] = [
        "http://localhost:5173",
        "http://localhost:3000",
        "http://127.0.0.1:5173",
        "http://127.0.0.1:3000",
        "https://anvil-nine-taupe.vercel.app",
    ]
    # Chrome extension IDs allowed to sign in. Empty = any extension ID, development only.
    EXTENSION_IDS: Union[str, List[str]] = []
    MAX_REQUEST_BODY_BYTES: int = 28 * 1024 * 1024  # 28 MB (PDF uploads <= 25 MB + multipart overhead)

    # Outgoing mail. Without SMTP_HOST, development writes messages to backend/.dev-outbox.
    SMTP_HOST: str = ""
    SMTP_PORT: int = 587
    SMTP_USERNAME: str = ""
    SMTP_PASSWORD: str = ""
    SMTP_FROM: str = ""

    # Redis & Rate Limiting
    REDIS_URL: str = ""
    RATE_LIMIT_ENABLED: bool = True
    # memory (dev/test only) | redis (required in production). Empty: redis when REDIS_URL is set.
    RATE_LIMIT_BACKEND: str = ""
    RATE_LIMIT_TRUSTED_PROXIES: Union[str, List[str]] = []
    VERCEL: str = ""  # Set to "1" by Vercel itself, which also sets the client address headers
    RATE_LIMIT_READ_PER_MIN: int = 120
    RATE_LIMIT_AI_PER_MIN: int = 15
    RATE_LIMIT_UPLOAD_PER_MIN: int = 20
    RATE_LIMIT_AUTH_PER_MIN: int = 20

    # AI Provider & Reliability (no mock data: without a key, AI endpoints return a clean 503)
    AI_API_KEY: str = ""
    AI_PROVIDER: str = "gemini"
    AI_MODEL: str = "gemini-3.6-flash"
    # Tried in order when AI_MODEL is overloaded or out of quota (Gemini only). Each has its own free quota.
    AI_FALLBACK_MODELS: str = "gemini-3.5-flash-lite,gemini-flash-lite-latest,gemini-3.1-flash-lite"
    AI_CUSTOM_BASE_URL: str = ""
    AI_TIMEOUT_CONNECT_SEC: float = 10.0
    AI_TIMEOUT_READ_SEC: float = 60.0
    AI_MAX_RETRIES: int = 2
    AI_MAX_CONCURRENT_REQUESTS: int = 5
    AI_MAX_OUTPUT_TOKENS: int = 16384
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
    AI_QUOTA_INTERVIEW_QUESTIONS_LIMIT: int = 20
    AI_QUOTA_RESUME_LIMIT: int = 15
    AI_QUOTA_LIVE_INTERVIEW_LIMIT: int = 5
    AI_QUOTA_LIVE_INTERVIEW_TURN_LIMIT: int = 40

    # Private File Storage & PDF Limits
    # local | cloudinary. Empty: cloudinary when CLOUDINARY_URL is set, otherwise local.
    STORAGE_BACKEND: str = ""
    CLOUDINARY_URL: str = ""  # cloudinary://<api key>:<api secret>@<cloud name>
    # Or the same three values one by one, as the dashboard lists them.
    CLOUDINARY_CLOUD_NAME: str = ""
    CLOUDINARY_API_KEY: str = ""
    CLOUDINARY_API_SECRET: str = ""
    CLOUDINARY_FOLDER: str = ""  # Empty: anvil-<ENVIRONMENT>, so environments never share files
    CLOUDINARY_MAX_FILE_MB: int = 10  # The free plan's limit for one raw file
    LOCAL_STORAGE_DIR: str = "./storage/exam_studio"
    MAX_STUDIO_PDF_MB: int = 25
    MAX_EXTRACTED_TEXT_CHARS: int = 250000
    STORAGE_RETENTION_DAYS: int = 90

    # Exam Lifecycle & Observability
    EXAM_GRACE_PERIOD_SECONDS: int = 120
    EXAM_SCAN_UPLOAD_MINUTES: int = 30  # extra time to scan and upload answers written on paper
    METRICS_ENABLED: bool = True
    METRICS_TOKEN: str = ""
    LOG_LEVEL: str = "INFO"

    @property
    def max_pdf_mb(self) -> int:
        """The largest PDF the configured storage accepts."""
        limit = max(1, self.MAX_STUDIO_PDF_MB)
        return min(limit, max(1, self.CLOUDINARY_MAX_FILE_MB)) if self.STORAGE_BACKEND == "cloudinary" else limit

    @property
    def is_production(self) -> bool:
        return self.ENVIRONMENT.strip().lower() in ("production", "prod", "staging")

    @field_validator("CORS_ORIGINS", mode="before")
    @classmethod
    def assemble_cors_origins(cls, v: Union[str, List[str]]) -> List[str]:
        origins = [o.rstrip("/") for o in _split(v)]
        if any("*" in o for o in origins):
            raise ValueError(
                "CORS_ORIGINS must list exact origins; wildcards are not allowed. "
                "Chrome extensions are configured with EXTENSION_IDS."
            )
        return origins

    @field_validator("EXTENSION_IDS", mode="before")
    @classmethod
    def assemble_extension_ids(cls, v: Union[str, List[str]]) -> List[str]:
        ids = _split(v)
        if any(not _EXTENSION_ID.match(i) for i in ids):
            raise ValueError("EXTENSION_IDS must be 32-character Chrome extension IDs (letters a-p).")
        return ids

    @field_validator("RATE_LIMIT_TRUSTED_PROXIES", mode="before")
    @classmethod
    def assemble_trusted_proxies(cls, v: Union[str, List[str], None]) -> List[str]:
        return _split(v)

    @field_validator("LOCAL_STORAGE_DIR")
    @classmethod
    def absolute_storage_dir(cls, v: str) -> str:
        # Same reason as env_file: uploads must not move with the working directory.
        return str(BACKEND_ROOT / v)

    @model_validator(mode="after")
    def check_environment(self) -> "Settings":
        self.SECRET_KEY = self.SECRET_KEY.strip() or self.AUTH_SECRET_KEY.strip()
        # Cloudinary's copy button includes the variable name.
        self.CLOUDINARY_URL = self.CLOUDINARY_URL.strip().removeprefix("CLOUDINARY_URL=").strip()
        parts = [
            v.strip() for v in (self.CLOUDINARY_API_KEY, self.CLOUDINARY_API_SECRET, self.CLOUDINARY_CLOUD_NAME)
        ]
        if not self.CLOUDINARY_URL and any(parts):
            self.CLOUDINARY_URL = "cloudinary://{}:{}@{}".format(*parts)
        self.STORAGE_BACKEND = self.STORAGE_BACKEND.strip().lower() or (
            "cloudinary" if self.CLOUDINARY_URL else "local"
        )
        if self.STORAGE_BACKEND == "cloudinary" and not _CLOUDINARY_URL.match(self.CLOUDINARY_URL):
            # Never echo the value: it contains the API secret.
            raise ValueError("CLOUDINARY_URL must look like cloudinary://<api key>:<api secret>@<cloud name>, or set "
                "CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET.")
        self.RATE_LIMIT_BACKEND = self.RATE_LIMIT_BACKEND.strip().lower() or (
            "redis" if self.REDIS_URL.strip() else "memory"
        )
        if self.SMTP_HOST.strip().lower() == "smtp.gmail.com":
            # Google shows app passwords in groups of four; the spaces are not part of them.
            self.SMTP_PASSWORD = "".join(self.SMTP_PASSWORD.split())
        self.CLOUDINARY_FOLDER = self.CLOUDINARY_FOLDER.strip(" /") or f"anvil-{self.ENVIRONMENT.strip().lower()}"
        if self.is_production:
            if len(self.SECRET_KEY) < 32:
                raise ValueError("SECRET_KEY of at least 32 characters is required in production.")
            if self.DATABASE_URL.startswith("sqlite"):
                raise ValueError("DATABASE_URL must point to PostgreSQL in production.")
        elif not self.SECRET_KEY:
            # Random per process: sessions end on restart, but no publicly known key is ever used.
            self.SECRET_KEY = secrets.token_urlsafe(48)
        return self


settings = Settings()


def validate_production_settings() -> None:
    """Fail fast at startup. Settings itself already checks the secret key, database and origins."""
    if not settings.is_production:
        return
    if settings.DEBUG:
        raise RuntimeError("DEBUG=True is forbidden when ENVIRONMENT is production/staging.")
    if settings.VERCEL == "1" and settings.STORAGE_BACKEND == "local":
        raise RuntimeError("Vercel keeps no files: set the CLOUDINARY_* variables.")
    if settings.RATE_LIMIT_ENABLED and settings.RATE_LIMIT_BACKEND.lower() != "redis":
        raise RuntimeError("RATE_LIMIT_BACKEND must be 'redis' in production.")
    if settings.RATE_LIMIT_ENABLED and not settings.REDIS_URL.strip():
        raise RuntimeError("REDIS_URL must be configured when RATE_LIMIT_BACKEND='redis' in production.")
