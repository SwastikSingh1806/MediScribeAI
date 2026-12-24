class Settings(BaseSettings):
    # ...existing fields...
    SUPABASE_URL: str | None = None
    SUPABASE_SERVICE_ROLE_KEY: str | None = None
    STORAGE_BACKEND: str = "local"   # "local" or "supabase"
    SUPABASE_BUCKET_AUDIO: str = "audio"
    SUPABASE_BUCKET_DOCUMENTS: str = "documents"