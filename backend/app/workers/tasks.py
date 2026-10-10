import uuid
import time
from typing import Dict, Any, Optional
from datetime import datetime, timezone

# In-memory background task registry (easily swappable for Celery + Redis)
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
    return job_id


def get_job(job_id: str) -> Optional[Dict[str, Any]]:
    return _JOB_STORE.get(job_id)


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
