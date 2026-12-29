from pathlib import Path
import re
import secrets
from typing import List, Union
from pydantic import field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_ROOT = Path(__file__).resolve().parents[2]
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
    ENVIRONMENT: str = "development"
    DEBUG: bool = True

    # Database. SQLite is a development-only default; production refuses to start on it.
    DATABASE_URL: str = "sqlite:///./anvil.db"
    # Optional non-pooled URL used by Alembic only.
    DIRECT_DATABASE_URL: str = ""

    # Security & JWT
    SECRET_KEY: str = ""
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

    # Outgoing mail. Without SMTP_HOST, development writes messages to backend/.dev-outbox.
    SMTP_HOST: str = ""
    SMTP_PORT: int = 587
    SMTP_USERNAME: str = ""
    SMTP_PASSWORD: str = ""
    SMTP_FROM: str = ""

    # AI Configuration (No mock data: if not provided, AI endpoints return clean 503)
    AI_API_KEY: str = ""
    AI_PROVIDER: str = "gemini"
    AI_MODEL: str = "gemini-3.6-flash"

    @property
    def is_production(self) -> bool:
        return self.ENVIRONMENT.strip().lower() == "production"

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

    @model_validator(mode="after")
    def check_environment(self) -> "Settings":
        self.SECRET_KEY = self.SECRET_KEY.strip()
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
