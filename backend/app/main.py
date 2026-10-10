from fastapi import FastAPI, Depends
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.orm import Session
from sqlalchemy import text

from app.core.config import settings
from app.db.session import get_db, engine, Base
from app.api.auth import router as auth_router
from app.api.patients import router as patients_router
from app.api.encounters import router as encounters_router
from app.api.recordings import router as recordings_router
from app.api.notes import router as notes_router
from app.api.prescriptions import router as prescriptions_router
from app.api.documents import router as documents_router
from app.api.audit import router as audit_router
from app.api.ml_classifier import router as ml_router
from app.api.analytics import router as analytics_router

# Ensure tables are mapped
Base.metadata.create_all(bind=engine)

app = FastAPI(
    title=settings.APP_NAME,
    version="1.0.0",
    description="MediScribe AI - College BCA Healthcare Documentation & Clinical Scribe Prototype",
    docs_url="/docs",
    redoc_url="/redoc"
)

# CORS Middleware (strictly localhost:5173 for security)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health", tags=["System"])
def health_check(db: Session = Depends(get_db)):
    db_status = "connected"
    try:
        db.execute(text("SELECT 1"))
    except Exception as e:
        db_status = f"error: {str(e)}"

    return {
        "status": "healthy",
        "service": settings.APP_NAME,
        "version": "1.0.0",
        "database": db_status,
        "transcription_provider": settings.TRANSCRIPTION_PROVIDER,
        "summarization_provider": settings.SUMMARIZATION_PROVIDER
    }


# Include API v1 Routers
api_v1_prefix = "/api/v1"
app.include_router(auth_router, prefix=api_v1_prefix)
app.include_router(patients_router, prefix=api_v1_prefix)
app.include_router(encounters_router, prefix=api_v1_prefix)
app.include_router(recordings_router, prefix=api_v1_prefix)
app.include_router(notes_router, prefix=api_v1_prefix)
app.include_router(prescriptions_router, prefix=api_v1_prefix)
app.include_router(documents_router, prefix=api_v1_prefix)
app.include_router(audit_router, prefix=api_v1_prefix)
app.include_router(ml_router, prefix=api_v1_prefix)
app.include_router(analytics_router, prefix=api_v1_prefix)


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("app.main:app", host="0.0.0.0", port=settings.PORT, reload=settings.DEBUG)
