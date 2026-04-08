"""
Application configuration via environment variables.
Uses pydantic-settings for type-safe config with .env support.
"""
from typing import List

from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    # Database
    DATABASE_URL: str = "sqlite:///./roastlab.db"

    # Security
    API_KEY: str = "dev-api-key-change-me"
    GEMINI_API_KEY: str = ""

    # CORS
    CORS_ORIGINS: List[str] = ["http://localhost:8000", "http://127.0.0.1:8000"]

    # Backup
    BACKUP_DIR: str = "backups"
    BACKUP_HOUR: int = 3
    BACKUP_MINUTE: int = 0
    MAX_BACKUPS: int = 30

    model_config = {
        "env_file": ".env",
        "env_file_encoding": "utf-8",
        "case_sensitive": True,
    }


settings = Settings()
