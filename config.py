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

    # JWT Authentication
    JWT_SECRET_KEY: str = "change-me-in-production-roastlab-secret"
    JWT_ALGORITHM: str = "HS256"
    JWT_ACCESS_TOKEN_EXPIRE_MINUTES: int = 480  # 8시간 (근무시간)

    # CORS
    CORS_ORIGINS: List[str] = [
        "http://localhost:8000",
        "http://127.0.0.1:8000",
        "http://172.30.1.38:8000",
    ]

    # Weather (Open-Meteo, API 키 불필요)
    WEATHER_LAT: float = 37.55   # 인천 서구 부근
    WEATHER_LON: float = 126.68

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
