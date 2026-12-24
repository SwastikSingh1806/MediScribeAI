import os
import json
from typing import List, Union
from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


_DEV_DEFAULT_JWT_SECRET = "mediscribe-super-secret-jwt-key-for-development-2026-secure-random-32bytes"
_DEV_DEFAULT_FILE_SIGNING_SECRET = "mediscribe-file-signing-hmac-key-2026-secure"
_DEV_DEFAULT_DB_PASSWORD = "visionscribe_secret"
_NON_PROD_ENVS = ("development", "dev", "local", "test", "testing")


class Settings(BaseSettings):
    APP_NAME: str = "MediScribe AI"
    ENVIRONMENT: str = "development"
    DEBUG: bool = False
    PORT: int = 8000

    # PostgreSQL Database URL
    DATABASE_URL: str = f"postgresql://visionscribe:{_DEV_DEFAULT_DB_PASSWORD}@localhost:5432/visionscribe_db"
    DB_SCHEMA: str = "mediscribe"

    # Security & JWT Auth
    JWT_SECRET_KEY: str = _DEV_DEFAULT_JWT_SECRET
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 1440
    REFRESH_TOKEN_EXPIRE_MINUTES: int = 10080
    FILE_SIGNING_SECRET: str = _DEV_DEFAULT_FILE_SIGNING_SECRET
    MAX_FAILED_LOGIN_ATTEMPTS: int = 5
    ACCOUNT_LOCKOUT_MINUTES: int = 15


    # AI Providers
    TRANSCRIPTION_PROVIDER: str = "mock"
    SUMMARIZATION_PROVIDER: str = "ensemble"
    WHISPER_MODEL_SIZE: str = "base"
    OPENAI_API_KEY: Union[str, None] = None
    GEMINI_API_KEY: Union[str, None] = None
    GROQ_API_KEY: Union[str, None] = None
    LLM_PROVIDER: str = "openai"  # "openai" | "gemini" | "groq" | "ollama"
    LLM_MODEL: str = "gpt-4o-mini"
    OLLAMA_BASE_URL: str = "http://localhost:11434/v1"
    WHISPER_FALLBACK_TO_MOCK: bool = True
    LLM_FALLBACK_TO_MOCK: bool = True
    LLM_TEMPERATURE: float = 0.1

    # Auto-Export Live Conversations & Audio to outputs/ folder
    AUTO_EXPORT_TO_OUTPUTS: bool = True
    OUTPUTS_DIR: str = "../outputs"

    # Supabase Configuration
    SUPABASE_URL: Union[str, None] = None
    SUPABASE_SERVICE_ROLE_KEY: Union[str, None] = None
    STORAGE_BACKEND: str = "local"  # "local" | "supabase"
    SUPABASE_BUCKET_AUDIO: str = "audio"
    SUPABASE_BUCKET_DOCUMENTS: str = "documents"
    SUPABASE_DB_PREPARED_STATEMENTS: bool = True  # Set False for transaction pooler (port 6543)

    # Storage
    STORAGE_DIR: str = "../storage/private_clinical_records"
    MAX_AUDIO_UPLOAD_MB: int = 100
    MAX_DOCUMENT_UPLOAD_MB: int = 25

    @field_validator("STORAGE_BACKEND", mode="before")
    def validate_storage_backend(cls, v: str) -> str:
        val = str(v).lower().strip()
        if val not in ("local", "supabase"):
            raise ValueError(f"Invalid STORAGE_BACKEND '{v}'. Must be either 'local' or 'supabase'.")
        return val

    @field_validator("DATABASE_URL", mode="after")
    def validate_database_url(cls, v: str) -> str:
        if not v or not v.strip():
            raise ValueError("DATABASE_URL cannot be empty.")
        # If connecting to Supabase and sslmode is not specified, enforce sslmode=require
        if "supabase.co" in v or "pooler.supabase.com" in v:
            if "sslmode=" not in v:
                delim = "&" if "?" in v else "?"
                v = f"{v}{delim}sslmode=require"
        return v

    @field_validator("STORAGE_DIR", mode="after")
    def resolve_storage_dir(cls, v: str) -> str:
        import os
        if not os.path.isabs(v):
            curr = os.path.abspath(os.path.dirname(__file__))
            repo_root = curr
            for _ in range(5):
                if os.path.exists(os.path.join(repo_root, "backend")) or os.path.exists(os.path.join(repo_root, "package.json")):
                    break
                parent = os.path.dirname(repo_root)
                if parent == repo_root:
                    break
                repo_root = parent
            clean_rel = v.replace("../", "").replace("..\\", "")
            return os.path.abspath(os.path.join(repo_root, clean_rel))
        return v

    @field_validator("OUTPUTS_DIR", mode="after")
    def resolve_outputs_dir(cls, v: str) -> str:
        import os
        if not os.path.isabs(v):
            curr = os.path.abspath(os.path.dirname(__file__))
            repo_root = curr
            for _ in range(5):
                if os.path.exists(os.path.join(repo_root, "backend")) or os.path.exists(os.path.join(repo_root, "package.json")):
                    break
                parent = os.path.dirname(repo_root)
                if parent == repo_root:
                    break
                repo_root = parent
            clean_rel = v.replace("../", "").replace("..\\", "")
            out_dir = os.path.abspath(os.path.join(repo_root, clean_rel))
        else:
            out_dir = v
        os.makedirs(out_dir, exist_ok=True)
        return out_dir

    from pydantic import model_validator

    @model_validator(mode="after")
    def validate_supabase_requirements(self):
        if self.STORAGE_BACKEND == "supabase":
            if not self.SUPABASE_URL or not self.SUPABASE_URL.strip():
                raise ValueError(
                    "Configuration Error: SUPABASE_URL is required when STORAGE_BACKEND='supabase'. "
                    "Set SUPABASE_URL in backend/.env (e.g., https://<project-ref>.supabase.co)."
                )
            if not (self.SUPABASE_URL.startswith("https://") or self.SUPABASE_URL.startswith("http://")):
                raise ValueError(
                    "Configuration Error: SUPABASE_URL must begin with https:// or http://."
                )
            if not self.SUPABASE_SERVICE_ROLE_KEY or not self.SUPABASE_SERVICE_ROLE_KEY.strip():
                raise ValueError(
                    "Configuration Error: SUPABASE_SERVICE_ROLE_KEY is required when STORAGE_BACKEND='supabase'. "
                    "Set SUPABASE_SERVICE_ROLE_KEY in backend/.env. (Do not expose this key to clients)."
                )
        return self

    @model_validator(mode="after")
    def validate_production_security(self):
        env = (self.ENVIRONMENT or "development").lower().strip()
        if env not in _NON_PROD_ENVS:
            if self.DEBUG:
                raise ValueError(
                    f"Configuration Error: DEBUG must be False when ENVIRONMENT='{self.ENVIRONMENT}'."
                )
            if not self.JWT_SECRET_KEY or self.JWT_SECRET_KEY == _DEV_DEFAULT_JWT_SECRET or len(self.JWT_SECRET_KEY) < 32:
                raise ValueError(
                    f"Configuration Error: JWT_SECRET_KEY must be set to a unique >=32-character secret when ENVIRONMENT='{self.ENVIRONMENT}'."
                )
            if not self.FILE_SIGNING_SECRET or self.FILE_SIGNING_SECRET == _DEV_DEFAULT_FILE_SIGNING_SECRET or len(self.FILE_SIGNING_SECRET) < 32:
                raise ValueError(
                    f"Configuration Error: FILE_SIGNING_SECRET must be set to a unique >=32-character secret when ENVIRONMENT='{self.ENVIRONMENT}'."
                )
            if _DEV_DEFAULT_DB_PASSWORD in (self.DATABASE_URL or ""):
                raise ValueError(
                    f"Configuration Error: DATABASE_URL must not use the default development password when ENVIRONMENT='{self.ENVIRONMENT}'."
                )
        return self

    # Safe inspection helper (never leaks secrets)
    def get_masked_database_url(self) -> str:
        import re
        if not self.DATABASE_URL:
            return ""
        return re.sub(r":([^:@]+)@", r":***@", self.DATABASE_URL)

    @property
    def is_supabase_db(self) -> bool:
        return "supabase.co" in self.DATABASE_URL or "pooler.supabase.com" in self.DATABASE_URL

    # CORS
    CORS_ORIGINS: Union[List[str], str] = [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:3000",
        "http://127.0.0.1:3000",
        "http://localhost:5174",
        "http://127.0.0.1:5174",
    ]

    @field_validator("CORS_ORIGINS", mode="before")
    def parse_cors_origins(cls, v):
        if isinstance(v, str):
            try:
                return json.loads(v)
            except Exception:
                return [origin.strip() for origin in v.split(",") if origin.strip()]
        return v

    model_config = SettingsConfigDict(
        env_file=(
            os.path.join(os.path.dirname(__file__), "..", "..", ".env"),
            "backend/.env",
            ".env"
        ),
        env_file_encoding="utf-8",
        extra="ignore"
    )


settings = Settings()
