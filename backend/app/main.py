import time
import uuid
from fastapi import FastAPI, Depends, Request
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.orm import Session
from sqlalchemy import text

from app.core.config import settings
from app.db.session import get_db, engine, Base
from app.core.observability import record_request_metric, logger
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
from app.api.admin import router as admin_router
from app.api.admin_system import router as admin_system_router
from app.api.medical_agent import router as agent_router
from app.api.patient_portal import router as patient_portal_router
from app.api.patient_assistant import router as patient_assistant_router
from app.api.doctor_workspace import router as doctor_workspace_router
from app.api.medical_memory import router as medical_memory_router
from app.api.consultation_intelligence import router as consultation_intelligence_router
from app.api.clinical_suite import router as clinical_suite_router

from contextlib import asynccontextmanager

_AUTO_CREATE_SCHEMA_ENVS = ("development", "dev", "local", "test", "testing")


@asynccontextmanager
async def lifespan(app: FastAPI):
    if (settings.ENVIRONMENT or "development").lower().strip() in _AUTO_CREATE_SCHEMA_ENVS:
        # In production, schema changes are managed exclusively via Alembic migrations.
        Base.metadata.create_all(bind=engine)
    from app.services.storage_cleaner import StorageCleanerService
    clean_stats = StorageCleanerService.clean_expired_chunks(max_age_hours=2.0)
    logger.info(f"Storage startup maintenance: cleaned {clean_stats['cleaned_directories']} orphaned chunk directories.")
    yield

app = FastAPI(
    title=settings.APP_NAME,
    version="1.0.0",
    description="MediScribe AI - College BCA Healthcare Documentation & Clinical Scribe Prototype",
    docs_url="/docs",
    redoc_url="/redoc",
    lifespan=lifespan
)

# Stage H Observability: Request ID and Timing Middleware (Zero PHI logged)
@app.middleware("http")
async def observability_and_request_id_middleware(request: Request, call_next):
    request_id = request.headers.get("X-Request-ID") or str(uuid.uuid4())
    request.state.request_id = request_id
    start_time = time.time()
    
    try:
        response = await call_next(request)
    except Exception as exc:
        duration_ms = (time.time() - start_time) * 1000
        logger.error(f"[{request_id[:8]}] Unhandled exception on {request.method} {request.url.path}: {exc}", exc_info=True)
        record_request_metric(500, request.method, request.url.path, duration_ms)
        from fastapi.responses import JSONResponse
        return JSONResponse(
            status_code=500,
            content={
                "detail": "An internal server error occurred. Our engineering and audit team has been notified.",
                "request_id": request_id,
                "status": "error"
            },
            headers={"X-Request-ID": request_id, "X-Process-Time": f"{duration_ms:.2f}ms"}
        )
    
    duration_ms = (time.time() - start_time) * 1000
    response.headers["X-Request-ID"] = request_id
    response.headers["X-Process-Time"] = f"{duration_ms:.2f}ms"
    
    # Record metric for admin dashboard
    record_request_metric(response.status_code, request.method, request.url.path, duration_ms)
    
    # Scrubbed logging - zero patient PHI, zero query params, zero request body
    logger.info(f"[{request_id[:8]}] {request.method} {request.url.path} -> {response.status_code} ({duration_ms:.2f}ms)")
    
    return response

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


@app.get("/ready", tags=["System"])
def readiness_check():
    """
    Readiness Probe:
    Verifies live database connectivity and storage service accessibility.
    Returns HTTP 200 when ready, HTTP 503 when degraded or disconnected.
    Never exposes secrets or credentials in output.
    """
    from fastapi.responses import JSONResponse
    from app.services.storage import get_storage_service

    db_ok = False
    db_details = {}
    try:
        with engine.connect() as conn:
            res = conn.execute(text("SELECT 1")).scalar()
            if res == 1:
                db_ok = True
                db_details = {"status": "connected"}
    except Exception as e:
        db_details = {"status": "disconnected", "error": "Database ping failed"}

    try:
        storage_svc = get_storage_service()
        storage_health = storage_svc.health_check()
        storage_ok = storage_health.get("status") in ("accessible", "ready")
    except Exception as e:
        storage_ok = False
        storage_health = {"status": "unreachable", "error": "Storage probe failed"}

    overall_ready = db_ok and storage_ok
    status_code = 200 if overall_ready else 503

    return JSONResponse(
        status_code=status_code,
        content={
            "status": "ready" if overall_ready else "not_ready",
            "database": db_details,
            "storage": storage_health,
            "storage_backend": settings.STORAGE_BACKEND,
            "is_supabase_db": settings.is_supabase_db
        }
    )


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
app.include_router(admin_router, prefix=api_v1_prefix)
app.include_router(admin_system_router, prefix=api_v1_prefix)
app.include_router(agent_router, prefix=api_v1_prefix)
app.include_router(patient_portal_router, prefix=api_v1_prefix)
app.include_router(patient_assistant_router, prefix=api_v1_prefix)
app.include_router(doctor_workspace_router, prefix=api_v1_prefix)
app.include_router(medical_memory_router, prefix=api_v1_prefix)
app.include_router(consultation_intelligence_router, prefix=api_v1_prefix)
app.include_router(clinical_suite_router, prefix=api_v1_prefix)


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("app.main:app", host="0.0.0.0", port=settings.PORT, reload=settings.DEBUG)
