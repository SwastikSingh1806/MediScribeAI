import uuid
from typing import Dict, Any, Optional
from datetime import datetime, timezone

_JOB_STORE: Dict[str, Dict[str, Any]] = {}


def create_job(job_type: str, metadata: Optional[Dict[str, Any]] = None) -> str:
    job_id = str(uuid.uuid4())
    _JOB_STORE[job_id] = {
        "job_id": job_id,
        "type": job_type,
        "status": "pending",  # pending, processing, completed, failed
        "progress": 0,
        "result": None,
        "error": None,
        "metadata": metadata or {},
        "created_at": datetime.now(timezone.utc).isoformat(),
        "updated_at": datetime.now(timezone.utc).isoformat()
    }

    # Persist in PostgreSQL transcription_jobs table
    if metadata and "encounter_id" in metadata:
        try:
            from app.db.session import SessionLocal
            from app.db.models import TranscriptionJob
            db = SessionLocal()
            enc_id = uuid.UUID(str(metadata["encounter_id"]))
            tj = TranscriptionJob(
                id=uuid.UUID(job_id),
                encounter_id=enc_id,
                status="pending",
                progress=0,
                model_size=metadata.get("model_size", "base")
            )
            db.add(tj)
            db.commit()
            db.close()
        except Exception:
            pass

    return job_id


def get_job(job_id: str) -> Optional[Dict[str, Any]]:
    # Check memory first
    if job_id in _JOB_STORE:
        return _JOB_STORE[job_id]

    # Query database for persistent job recovery across server restarts
    try:
        from app.db.session import SessionLocal
        from app.db.models import TranscriptionJob
        db = SessionLocal()
        tj = db.query(TranscriptionJob).filter(TranscriptionJob.id == uuid.UUID(job_id)).first()
        if tj:
            data = {
                "job_id": str(tj.id),
                "type": "TRANSCRIPTION",
                "status": tj.status,
                "progress": tj.progress,
                "result": tj.result_json,
                "error": tj.error_message,
                "metadata": {"encounter_id": str(tj.encounter_id)},
                "created_at": tj.created_at.isoformat() if tj.created_at else None,
                "updated_at": tj.updated_at.isoformat() if tj.updated_at else None
            }
            _JOB_STORE[job_id] = data
            db.close()
            return data
        db.close()
    except Exception:
        pass

    return None


def update_job(
    job_id: str,
    status: Optional[str] = None,
    progress: Optional[int] = None,
    result: Optional[Any] = None,
    error: Optional[str] = None
):
    if job_id in _JOB_STORE:
        if status:
            _JOB_STORE[job_id]["status"] = status
        if progress is not None:
            _JOB_STORE[job_id]["progress"] = progress
        if result is not None:
            _JOB_STORE[job_id]["result"] = result
        if error is not None:
            _JOB_STORE[job_id]["error"] = error
        _JOB_STORE[job_id]["updated_at"] = datetime.now(timezone.utc).isoformat()

    # Sync to PostgreSQL
    try:
        from app.db.session import SessionLocal
        from app.db.models import TranscriptionJob
        db = SessionLocal()
        tj = db.query(TranscriptionJob).filter(TranscriptionJob.id == uuid.UUID(job_id)).first()
        if tj:
            if status:
                tj.status = status
            if progress is not None:
                tj.progress = progress
            if result is not None:
                tj.result_json = result
            if error is not None:
                tj.error_message = error
            tj.updated_at = datetime.now(timezone.utc)
            db.commit()
        db.close()
    except Exception:
        pass
