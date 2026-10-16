import json
from typing import List, Union
from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    APP_NAME: str = "MediScribe AI"
    ENVIRONMENT: str = "development"
    DEBUG: bool = True
    PORT: int = 8000

    # PostgreSQL Database URL
    DATABASE_URL: str = "postgresql://visionscribe:visionscribe_secret@localhost:5432/visionscribe_db"
    DB_SCHEMA: str = "mediscribe"

    # Security & JWT Auth
    JWT_SECRET_KEY: str = "mediscribe-super-secret-jwt-key-for-development-2026-secure-random-32bytes"
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 1440
    REFRESH_TOKEN_EXPIRE_MINUTES: int = 10080
    FILE_SIGNING_SECRET: str = "mediscribe-file-signing-hmac-key-2026-secure"
    MAX_FAILED_LOGIN_ATTEMPTS: int = 5
    ACCOUNT_LOCKOUT_MINUTES: int = 15


    # AI Providers
    TRANSCRIPTION_PROVIDER: str = "mock"
    SUMMARIZATION_PROVIDER: str = "ensemble"
    WHISPER_MODEL_SIZE: str = "base"

    # Storage
    STORAGE_DIR: str = "../storage/private_clinical_records"
    MAX_AUDIO_UPLOAD_MB: int = 100

    @field_validator("STORAGE_DIR", mode="after")
    def resolve_storage_dir(cls, v: str) -> str:
        import os
        if not os.path.isabs(v):
            repo_root = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
            clean_rel = v.replace("../", "").replace("..\\", "")
            return os.path.abspath(os.path.join(repo_root, clean_rel))
        return v

    # CORS
    CORS_ORIGINS: Union[List[str], str] = ["http://localhost:5173", "http://127.0.0.1:5173"]

    @field_validator("CORS_ORIGINS", mode="before")
    def parse_cors_origins(cls, v):
        if isinstance(v, str):
            try:
                return json.loads(v)
            except Exception:
                return [origin.strip() for origin in v.split(",") if origin.strip()]
        return v

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore"
    )


settings = Settings()
