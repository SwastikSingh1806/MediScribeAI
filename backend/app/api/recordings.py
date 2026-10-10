import os
import uuid
import shutil
from typing import Dict, Any
from fastapi import APIRouter, Depends, HTTPException, status, UploadFile, File, Form, Request
from sqlalchemy.orm import Session

from app.core.config import settings
from app.db.session import get_db
from app.db.models import Encounter, AudioAsset, User
from app.core.security import get_current_user, record_audit

router = APIRouter(prefix="/encounters", tags=["Audio Recordings"])

ALLOWED_AUDIO_EXTENSIONS = {".wav", ".mp3", ".m4a", ".webm", ".ogg"}
ALLOWED_MIME_TYPES = {
    "audio/wav", "audio/x-wav", "audio/mp3", "audio/mpeg",
    "audio/m4a", "audio/x-m4a", "audio/webm", "audio/ogg",
    "video/webm"
}

# Temporary chunk storage directory
CHUNK_DIR = os.path.join(settings.STORAGE_DIR, "chunks")
os.makedirs(CHUNK_DIR, exist_ok=True)
os.makedirs(settings.STORAGE_DIR, exist_ok=True)


@router.post("/{encounter_id}/recordings/upload")
async def upload_audio_file(
    encounter_id: uuid.UUID,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    request: Request = None
):
    encounter = db.query(Encounter).filter(Encounter.id == encounter_id).first()
    if not encounter:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Encounter not found")

    if current_user.role == "doctor" and encounter.doctor_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")

    # NON-NEGOTIABLE RULE 5: Consent must be 'granted' before recording or processing starts
    if encounter.consent_status != "granted":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Patient consent has not been granted. Audio capture and processing are prohibited."
        )

    # Validate file extension
    ext = os.path.splitext(file.filename or "")[1].lower()
    if ext not in ALLOWED_AUDIO_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported audio format '{ext}'. Allowed formats: {list(ALLOWED_AUDIO_EXTENSIONS)}"
        )

    # Store file privately outside web root
    storage_key = f"{encounter_id}_{uuid.uuid4()}{ext}"
    dest_path = os.path.join(settings.STORAGE_DIR, storage_key)

    bytes_read = 0
    with open(dest_path, "wb") as buffer:
        while chunk := await file.read(1024 * 1024):  # 1MB chunks
            bytes_read += len(chunk)
            if bytes_read > settings.MAX_AUDIO_UPLOAD_MB * 1024 * 1024:
                os.remove(dest_path)
                raise HTTPException(
                    status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                    detail=f"File exceeds maximum allowed size of {settings.MAX_AUDIO_UPLOAD_MB}MB"
                )
            buffer.write(chunk)

    audio_asset = AudioAsset(
        id=uuid.uuid4(),
        encounter_id=encounter_id,
        storage_key=storage_key,
        original_filename=file.filename or "recording.webm",
        mime_type=file.content_type or "audio/webm",
        file_size_bytes=bytes_read,
        duration_seconds=60.0,  # approximate duration
        status="uploaded"
    )
    db.add(audio_asset)
    db.commit()
    db.refresh(audio_asset)

    record_audit(
        db=db,
        user=current_user,
        action="UPLOAD_AUDIO",
        resource_type="AUDIO_ASSET",
        resource_id=str(audio_asset.id),
        request=request,
        details={"filename": file.filename, "size_bytes": bytes_read}
    )

    return {
        "id": str(audio_asset.id),
        "encounter_id": str(encounter_id),
        "filename": audio_asset.original_filename,
        "size_bytes": audio_asset.file_size_bytes,
        "status": audio_asset.status
    }


@router.post("/{encounter_id}/recordings/chunks")
async def upload_audio_chunk(
    encounter_id: uuid.UUID,
    chunk_index: int = Form(...),
    total_chunks: int = Form(...),
    recording_id: str = Form(...),
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    encounter = db.query(Encounter).filter(Encounter.id == encounter_id).first()
    if not encounter:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Encounter not found")

    if current_user.role == "doctor" and encounter.doctor_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")

    # NON-NEGOTIABLE RULE 5: Consent check
    if encounter.consent_status != "granted":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Patient consent has not been granted. Recording is prohibited."
        )

    # Validate chunk ordering
    if chunk_index < 0 or chunk_index >= total_chunks:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid chunk index")

    recording_dir = os.path.join(CHUNK_DIR, recording_id)
    os.makedirs(recording_dir, exist_ok=True)

    chunk_path = os.path.join(recording_dir, f"chunk_{chunk_index:05d}.part")
    content = await file.read()
    with open(chunk_path, "wb") as f:
        f.write(content)

    return {
        "recording_id": recording_id,
        "chunk_index": chunk_index,
        "total_chunks": total_chunks,
        "received_bytes": len(content)
    }


@router.post("/{encounter_id}/recordings/complete")
async def complete_chunked_recording(
    encounter_id: uuid.UUID,
    recording_id: str = Form(...),
    total_chunks: int = Form(...),
    original_filename: str = Form("consultation_live.webm"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    request: Request = None
):
    encounter = db.query(Encounter).filter(Encounter.id == encounter_id).first()
    if not encounter:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Encounter not found")

    if current_user.role == "doctor" and encounter.doctor_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")

    if encounter.consent_status != "granted":
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Patient consent not granted.")

    recording_dir = os.path.join(CHUNK_DIR, recording_id)
    if not os.path.exists(recording_dir):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Recording chunks not found")

    # Verify all chunks exist
    chunk_files = []
    for i in range(total_chunks):
        c_path = os.path.join(recording_dir, f"chunk_{i:05d}.part")
        if not os.path.exists(c_path):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Missing chunk {i}. Upload incomplete."
            )
        chunk_files.append(c_path)

    storage_key = f"{encounter_id}_{recording_id}.webm"
    dest_path = os.path.join(settings.STORAGE_DIR, storage_key)

    total_bytes = 0
    with open(dest_path, "wb") as outfile:
        for c_file in chunk_files:
            with open(c_file, "rb") as infile:
                data = infile.read()
                total_bytes += len(data)
                outfile.write(data)

    # Clean temporary chunk folder
    shutil.rmtree(recording_dir, ignore_errors=True)

    audio_asset = AudioAsset(
        id=uuid.uuid4(),
        encounter_id=encounter_id,
        storage_key=storage_key,
        original_filename=original_filename,
        mime_type="audio/webm",
        file_size_bytes=total_bytes,
        duration_seconds=float(total_chunks * 5.0),
        status="uploaded"
    )
    db.add(audio_asset)
    db.commit()
    db.refresh(audio_asset)

    record_audit(
        db=db,
        user=current_user,
        action="COMPLETE_CHUNKED_AUDIO",
        resource_type="AUDIO_ASSET",
        resource_id=str(audio_asset.id),
        request=request,
        details={"recording_id": recording_id, "size_bytes": total_bytes}
    )

    return {
        "id": str(audio_asset.id),
        "encounter_id": str(encounter_id),
        "filename": audio_asset.original_filename,
        "size_bytes": audio_asset.file_size_bytes,
        "status": audio_asset.status
    }
