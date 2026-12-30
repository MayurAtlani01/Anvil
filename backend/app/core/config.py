from typing import List, Union
from pydantic import field_validator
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
    ENVIRONMENT: str = "development"
    DEBUG: bool = True

    # Database
    DATABASE_URL: str = "postgresql+psycopg://postgres:postgres@localhost:5432/anvil_db"

    # CORS
    CORS_ORIGINS: Union[str, List[str]] = [
        "http://localhost:5173",
        "http://localhost:3000",
        "http://127.0.0.1:5173",
    ]

    # AI Configuration (No mock data: if not provided, AI endpoints return clean 503)
    AI_API_KEY: str = ""
    AI_PROVIDER: str = "gemini"
    AI_MODEL: str = "gemini-3.6-flash"

    # Dedicated Resume ATS AI Configuration (isolated from shared AI settings)
    RESUME_AI_API_KEY: str = ""
    RESUME_AI_PROVIDER: str = "gemini"
    RESUME_AI_MODEL: str = "gemini-3.8-flash"
    RESUME_AI_MAX_OUTPUT_TOKENS: int = 16384
    RESUME_AI_READ_TIMEOUT_SECONDS: float = 120.0

    @field_validator("CORS_ORIGINS", mode="before")
    @classmethod
    def assemble_cors_origins(cls, v: Union[str, List[str]]) -> List[str]:
        if isinstance(v, str):
            # Split comma-separated string
            return [i.strip() for i in v.split(",") if i.strip()]
        elif isinstance(v, (list, set)):
            return [str(i).strip() for i in v if str(i).strip()]
        return ["*"]


settings = Settings()
