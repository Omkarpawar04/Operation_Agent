"""Environment-based application configuration."""

from functools import lru_cache
from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    app_name: str = "resumeGen"
    environment: str = "development"

    database_url: str = "postgresql+psycopg://resumegen:resumegen@localhost:5432/resumegen"

    # Storage lives outside any publicly served frontend directory.
    storage_dir: Path = Path("./data/uploads")
    max_upload_bytes: int = 5 * 1024 * 1024
    # Resumes beyond this many extracted characters are rejected (guards LLM cost/abuse).
    max_extracted_chars: int = 60_000
    # Extracted text shorter than this is treated as "no extractable text" (e.g. scanned PDF).
    min_extracted_chars: int = 80

    # AI provider
    ai_provider: str = "gemini"
    gemini_api_key: str | None = Field(default=None, repr=False)
    gemini_model: str = "gemini-3.8-flash"
    ai_timeout_seconds: float = Field(default=60.0, ge=1.0, le=300.0)
    ai_max_retries: int = Field(default=2, ge=0, le=5)

    # CORS: explicit origins only.
    cors_origins: list[str] = ["http://localhost:5173"]


@lru_cache
def get_settings() -> Settings:
    return Settings()
