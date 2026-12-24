from typing import Generator
from sqlalchemy import create_engine
from sqlalchemy.orm import declarative_base, sessionmaker, Session
from app.core.config import settings

connect_args = {}
engine_kwargs = {
    "pool_pre_ping": True,
    "echo": False
}

if "postgresql" in settings.DATABASE_URL:
    connect_args = {
        "options": f"-csearch_path={settings.DB_SCHEMA},public",
        "connect_timeout": 10
    }
    if settings.is_supabase_db or "sslmode=require" in settings.DATABASE_URL:
        connect_args["sslmode"] = "require"

    # Support PgBouncer transaction pooler (port 6543) by disabling prepared statements
    if not settings.SUPABASE_DB_PREPARED_STATEMENTS:
        connect_args["prepare_threshold"] = None
        engine_kwargs["execution_options"] = {"compiled_cache": None}

    # Sensible pool parameters for cloud database & session pooler
    engine_kwargs.update({
        "pool_size": 10,
        "max_overflow": 5,
        "pool_recycle": 300,  # 5 minutes recycling to drop stale socket connections
    })
elif "sqlite" in settings.DATABASE_URL:
    connect_args = {"check_same_thread": False}

engine = create_engine(
    settings.DATABASE_URL,
    connect_args=connect_args,
    **engine_kwargs
)

SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
