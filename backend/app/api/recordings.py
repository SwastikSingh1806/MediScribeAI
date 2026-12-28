import os
import time
import uuid
import json
import shutil
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, status, UploadFile, File, Form, Request, Response, WebSocket, WebSocketDisconnect
from sqlalchemy.orm import Session

from app.core.config import settings
from app.db.session import get_db
from app.db.models import Encounter, AudioAsset, User
from app.core.security import get_current_user, record_audit
from app.services.storage import get_storage_service, StorageError
from app.services.export_utils import export_live_recording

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
            status_code=status.HTTP_409_CONFLICT,
            detail="Patient consent has not been granted. Audio capture and processing are prohibited."
        )

    # Pre-flight disk space capacity check
    from app.services.storage_cleaner import StorageCleanerService
    has_space, free_mb = StorageCleanerService.check_disk_space_available(min_free_mb=100.0)
    if not has_space:
        raise HTTPException(
            status_code=status.HTTP_507_INSUFFICIENT_STORAGE,
            detail=f"Storage volume capacity critically low ({free_mb:.1f} MB free). Cannot accept upload."
        )

    # Validate file extension
    ext = os.path.splitext(file.filename or "")[1].lower()
    if ext not in ALLOWED_AUDIO_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported audio format '{ext}'. Allowed formats: {list(ALLOWED_AUDIO_EXTENSIONS)}"
        )

    # Read and upload file to private storage
    content = await file.read()
    storage_svc = get_storage_service()
    try:
        storage_key, bytes_read = storage_svc.upload_file(
            bucket="audio",
            content=content,
            filename=file.filename or "recording.webm",
            content_type=file.content_type or "audio/webm",
            custom_key=f"{encounter_id}_{uuid.uuid4()}{ext}"
        )
    except StorageError as e:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(e)
        )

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

    # Auto-export recording copy if enabled in upload
    export_live_recording(content, encounter_id, file.filename or "recording.webm")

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
            status_code=status.HTTP_409_CONFLICT,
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
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Patient consent not granted.")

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

    assembled_bytes = bytearray()
    for c_file in chunk_files:
        with open(c_file, "rb") as infile:
            assembled_bytes.extend(infile.read())

    # Clean temporary chunk folder
    shutil.rmtree(recording_dir, ignore_errors=True)

    storage_key = f"{encounter_id}_{recording_id}.webm"
    storage_svc = get_storage_service()
    try:
        storage_key, total_bytes = storage_svc.upload_file(
            bucket="audio",
            content=bytes(assembled_bytes),
            filename=original_filename,
            content_type="audio/webm",
            custom_key=storage_key
        )
    except StorageError as e:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(e)
        )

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

    # Auto-export recording copy if enabled
    export_live_recording(bytes(assembled_bytes), encounter_id, original_filename)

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
        "duration_seconds": audio_asset.duration_seconds,
        "storage_mode": "stored privately on the server",
        "status": audio_asset.status
    }


@router.get("/{encounter_id}/recordings")
def get_encounter_recording_info(
    encounter_id: uuid.UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    encounter = db.query(Encounter).filter(Encounter.id == encounter_id).first()
    if not encounter:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Encounter not found")

    if current_user.role == "doctor" and encounter.doctor_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")

    asset = db.query(AudioAsset).filter(AudioAsset.encounter_id == encounter_id).order_by(AudioAsset.created_at.desc()).first()
    if not asset:
        return {"has_audio": False}

    return {
        "has_audio": True,
        "id": str(asset.id),
        "filename": asset.original_filename,
        "size_bytes": asset.file_size_bytes,
        "duration_seconds": asset.duration_seconds,
        "created_at": asset.created_at.isoformat()
    }


@router.get("/{encounter_id}/recordings/audio")
def stream_encounter_audio(
    encounter_id: uuid.UUID,
    token: Optional[str] = None,
    request: Request = None,
    db: Session = Depends(get_db)
):
    from jose import jwt, JWTError

    # Resolve token from Authorization header or ?token= query param
    jwt_token = None
    if request:
        auth_header = request.headers.get("Authorization")
        if auth_header and auth_header.startswith("Bearer "):
            jwt_token = auth_header.split(" ")[1]
    if not jwt_token and token:
        jwt_token = token

    if not jwt_token:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required")

    from app.core.security import is_token_jti_revoked
    try:
        payload = jwt.decode(jwt_token, settings.JWT_SECRET_KEY, algorithms=[settings.JWT_ALGORITHM])
        if payload.get("type") != "access" or is_token_jti_revoked(payload.get("jti")):
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or revoked token")
        user_id_str = payload.get("sub")
        if not user_id_str:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token")
        user_id = uuid.UUID(user_id_str)
    except (JWTError, ValueError):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Could not validate credentials")

    current_user = db.query(User).filter(User.id == user_id, User.is_active == True).first()
    if not current_user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found")

    encounter = db.query(Encounter).filter(Encounter.id == encounter_id).first()
    if not encounter:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Encounter not found")

    if current_user.role == "doctor" and encounter.doctor_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")

    asset = db.query(AudioAsset).filter(AudioAsset.encounter_id == encounter_id).order_by(AudioAsset.created_at.desc()).first()
    if not asset:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="No audio recording found for this encounter")

    storage_svc = get_storage_service()
    try:
        data = storage_svc.download_file("audio", asset.storage_key)
    except StorageError:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Audio file not found in storage")

    file_size = len(data)
    range_header = request.headers.get("Range") if request else None

    if range_header and range_header.startswith("bytes="):
        try:
            byte_range = range_header[6:].strip()
            parts = byte_range.split("-")
            start = int(parts[0]) if parts[0] else 0
            end = int(parts[1]) if len(parts) > 1 and parts[1] else file_size - 1
            if start < file_size and end < file_size and start <= end:
                chunk = data[start:end+1]
                headers = {
                    "Content-Range": f"bytes {start}-{end}/{file_size}",
                    "Accept-Ranges": "bytes",
                    "Content-Length": str(len(chunk)),
                    "Content-Disposition": f'inline; filename="{asset.original_filename}"'
                }
                return Response(
                    content=chunk,
                    status_code=206,
                    media_type=asset.mime_type or "audio/webm",
                    headers=headers
                )
        except Exception:
            pass

    headers = {
        "Content-Length": str(file_size),
        "Accept-Ranges": "bytes",
        "Content-Disposition": f'inline; filename="{asset.original_filename}"'
    }
    return Response(
        content=data,
        status_code=200,
        media_type=asset.mime_type or "audio/webm",
        headers=headers
    )


@router.get("/{encounter_id}/recordings/signed-url")
def get_recording_signed_url(
    encounter_id: uuid.UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    request: Request = None
):
    """
    Generate short-lived signed URL for encounter audio after doctor ownership check.
    """
    encounter = db.query(Encounter).filter(Encounter.id == encounter_id).first()
    if not encounter:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Encounter not found")

    if current_user.role == "doctor" and encounter.doctor_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")

    asset = db.query(AudioAsset).filter(AudioAsset.encounter_id == encounter_id).order_by(AudioAsset.created_at.desc()).first()
    if not asset:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="No audio recording found for this encounter")

    storage_svc = get_storage_service()
    try:
        signed_url = storage_svc.get_signed_url("audio", asset.storage_key, expires_in_seconds=900)
    except StorageError as e:
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail=str(e))

    record_audit(
        db=db,
        user=current_user,
        action="GENERATE_SIGNED_AUDIO_URL",
        resource_type="AUDIO_ASSET",
        resource_id=str(asset.id),
        request=request,
        details={"expires_in_seconds": 900}
    )

    return {
        "audio_asset_id": str(asset.id),
        "signed_url": signed_url,
        "expires_at": int(time.time()) + 900
    }


@router.websocket("/{encounter_id}/recordings/ws-stream")
async def websocket_ambient_audio_stream(
    websocket: WebSocket,
    encounter_id: uuid.UUID,
    token: Optional[str] = None
):
    """
    Real-Time WebSocket Audio Streaming & Incremental Transcription Endpoint.
    Receives live PCM/WebM audio chunks or base64 JSON packets from the client,
    tracks speech events, and emits real-time partial and final transcripts.
    """
    from jose import jwt, JWTError
    from app.db.session import SessionLocal
    from app.services.transcription import get_transcription_service

    # 1. Authenticate JWT token
    jwt_token = token or websocket.query_params.get("token")
    if not jwt_token:
        auth_header = websocket.headers.get("authorization")
        if auth_header and auth_header.startswith("Bearer "):
            jwt_token = auth_header.split(" ")[1]

    if not jwt_token:
        await websocket.close(code=status.WS_1008_POLICY_VIOLATION, reason="Authentication token missing")
        return

    from app.core.security import is_token_jti_revoked
    try:
        payload = jwt.decode(jwt_token, settings.JWT_SECRET_KEY, algorithms=[settings.JWT_ALGORITHM])
        if payload.get("type") != "access" or is_token_jti_revoked(payload.get("jti")):
            await websocket.close(code=status.WS_1008_POLICY_VIOLATION, reason="Invalid or revoked token")
            return
        user_id_str = payload.get("sub")
        if not user_id_str:
            await websocket.close(code=status.WS_1008_POLICY_VIOLATION, reason="Invalid token subject")
            return
        user_id = uuid.UUID(user_id_str)
    except (JWTError, ValueError):
        await websocket.close(code=status.WS_1008_POLICY_VIOLATION, reason="Invalid credentials")
        return

    db = SessionLocal()
    try:
        current_user = db.query(User).filter(User.id == user_id, User.is_active == True).first()
        if not current_user:
            await websocket.close(code=status.WS_1008_POLICY_VIOLATION, reason="User inactive or not found")
            return

        encounter = db.query(Encounter).filter(Encounter.id == encounter_id).first()
        if not encounter:
            await websocket.close(code=status.WS_1008_POLICY_VIOLATION, reason="Encounter not found")
            return

        if current_user.role == "doctor" and encounter.doctor_id != current_user.id:
            await websocket.close(code=status.WS_1008_POLICY_VIOLATION, reason="Forbidden")
            return

        # NON-NEGOTIABLE RULE 5: Consent check
        if encounter.consent_status != "granted":
            await websocket.close(
                code=status.WS_1008_POLICY_VIOLATION,
                reason="Patient consent has not been granted. Audio streaming is prohibited."
            )
            return

        await websocket.accept()
        await websocket.send_json({
            "type": "connection_established",
            "encounter_id": str(encounter_id),
            "status": "ready",
            "message": "Real-time clinical audio stream connected. Ready for ambient audio input."
        })

        session_rec_id = f"ws_{uuid.uuid4().hex[:12]}"
        recording_dir = os.path.join(CHUNK_DIR, session_rec_id)
        os.makedirs(recording_dir, exist_ok=True)
        raw_buffer = bytearray()
        chunk_idx = 0

        seen_seqs = set()

        while True:
            # Handle incoming binary audio chunks or JSON control packets
            message = await websocket.receive()
            if "bytes" in message and message["bytes"]:
                chunk_bytes = message["bytes"]
                raw_buffer.extend(chunk_bytes)
                chunk_idx += 1

                # Incremental telemetry feedback
                if chunk_idx % 3 == 0:
                    await websocket.send_json({
                        "type": "audio_ack",
                        "seq": chunk_idx,
                        "buffered_bytes": len(raw_buffer),
                        "duration_approx": round(chunk_idx * 1.5, 1)
                    })

            elif "text" in message and message["text"]:
                try:
                    payload_json = json.loads(message["text"])
                except Exception:
                    payload_json = {}

                msg_type = payload_json.get("type")

                if msg_type == "ping":
                    # Heartbeat ping/pong keepalive
                    await websocket.send_json({
                        "type": "pong",
                        "timestamp": time.time(),
                        "seq": chunk_idx,
                        "buffered_bytes": len(raw_buffer)
                    })

                elif msg_type == "vad_pulse":
                    # Client-side VAD indicator (speech vs silence)
                    await websocket.send_json({
                        "type": "vad_ack",
                        "is_speech": payload_json.get("is_speech", True)
                    })

                elif msg_type == "audio_chunk_b64":
                    b64_data = payload_json.get("data", "")
                    seq = payload_json.get("seq")
                    # Deduplication guard for reconnected frames
                    if seq is not None:
                        if seq in seen_seqs:
                            continue
                        seen_seqs.add(seq)

                    if b64_data:
                        import base64
                        decoded = base64.b64decode(b64_data)
                        raw_buffer.extend(decoded)
                        chunk_idx += 1

                elif msg_type == "finish_stream":
                    # Finalize audio asset and trigger transcription
                    storage_svc = get_storage_service()
                    filename = payload_json.get("filename", "consultation_stream.webm")
                    storage_key = f"{encounter_id}_{session_rec_id}.webm"

                    storage_key, total_bytes = storage_svc.upload_file(
                        bucket="audio",
                        content=bytes(raw_buffer),
                        filename=filename,
                        content_type="audio/webm",
                        custom_key=storage_key
                    )

                    audio_asset = AudioAsset(
                        id=uuid.uuid4(),
                        encounter_id=encounter_id,
                        storage_key=storage_key,
                        original_filename=filename,
                        mime_type="audio/webm",
                        file_size_bytes=total_bytes,
                        duration_seconds=float(chunk_idx * 1.5),
                        status="uploaded"
                    )
                    db.add(audio_asset)
                    db.commit()
                    db.refresh(audio_asset)

                    export_live_recording(bytes(raw_buffer), encounter_id, filename)

                    transcription_svc = get_transcription_service()
                    trans_result = transcription_svc.transcribe(audio_asset.storage_key)

                    await websocket.send_json({
                        "type": "stream_completed",
                        "audio_asset_id": str(audio_asset.id),
                        "size_bytes": total_bytes,
                        "duration_seconds": audio_asset.duration_seconds,
                        "transcript": trans_result
                    })
                    break

    except WebSocketDisconnect:
        pass
    except Exception as e:
        logger.warning(f"WebSocket ambient stream exception: {e}")
        try:
            await websocket.send_json({"type": "stream_error", "detail": str(e)})
        except Exception:
            pass
    finally:
        shutil.rmtree(recording_dir, ignore_errors=True)
        db.close()


