import uuid
import pytest
from fastapi.testclient import TestClient
from app.main import app
from app.db.session import SessionLocal
from app.db.models import User, Encounter, Transcript, TranscriptionJob, AuditLog
from app.services.audio_handler import AudioHandler
from app.services.transcription import LanguageDetector, get_transcription_service
from app.services.clinical_extraction import ClinicalExtractor
from app.workers.tasks import create_job, update_job, get_job, _JOB_STORE

client = TestClient(app)


def get_doctor_token():
    resp = client.post("/api/v1/auth/login", json={
        "email": "doctor@mediscribe.local",
        "password": "Doctor123!"
    })
    return resp.json()["access_token"]


def test_audio_magic_byte_format_detection_and_rejection():
    """STAGE C - REQ 2: Audio format detected by content bytes, not extension; invalid binaries rejected."""
    # 1. Valid WebM magic bytes
    webm_bytes = b"\x1a\x45\xdf\xa3" + b"\x00" * 30
    is_valid, fmt, err = AudioHandler.detect_format_from_bytes(webm_bytes)
    assert is_valid is True
    assert fmt == "webm"
    assert err is None

    # 2. Valid WAV magic bytes
    wav_bytes = b"RIFF\x24\x00\x00\x00WAVEfmt \x10\x00\x00\x00"
    is_valid, fmt, err = AudioHandler.detect_format_from_bytes(wav_bytes)
    assert is_valid is True
    assert fmt == "wav"

    # 3. Disguised binary / Malware PE header pretending to be audio
    fake_exe_bytes = b"MZ\x90\x00\x03\x00\x00\x00\x04\x00\x00\x00\xff\xff"
    is_valid, fmt, err = AudioHandler.detect_format_from_bytes(fake_exe_bytes)
    assert is_valid is False
    assert "REJECTED" in err


def test_transcription_jobs_database_persistence():
    """STAGE C - REQ 2: Transcription jobs persist in database table and survive memory cache evictions."""
    enc_id = uuid.UUID("c0000000-0000-0000-0000-000000000001")
    job_id = create_job("TRANSCRIPTION", {"encounter_id": str(enc_id), "model_size": "base"})
    assert job_id is not None

    # Update progress
    update_job(job_id, status="processing", progress=50)

    # Verify job is persisted in PostgreSQL
    db = SessionLocal()
    try:
        db_job = db.query(TranscriptionJob).filter(TranscriptionJob.id == uuid.UUID(job_id)).first()
        assert db_job is not None
        assert db_job.status == "processing"
        assert db_job.progress == 50

        # Simulate in-memory server crash / cache eviction
        if job_id in _JOB_STORE:
            del _JOB_STORE[job_id]

        # Verify get_job recovers state directly from PostgreSQL
        recovered_job = get_job(job_id)
        assert recovered_job is not None
        assert recovered_job["status"] == "processing"
        assert recovered_job["progress"] == 50
    finally:
        db.close()


def test_speaker_tagging_one_tap_correction_endpoint():
    """STAGE C - REQ 3: One-tap speaker correction updates segment role and logs audit trail."""
    db = SessionLocal()
    token = get_doctor_token()
    headers = {"Authorization": f"Bearer {token}"}

    try:
        enc_id = uuid.UUID("c0000000-0000-0000-0000-000000000001")
        # Fetch current transcript
        transcript = db.query(Transcript).filter(Transcript.encounter_id == enc_id).first()
        assert transcript is not None
        transcript_id = str(transcript.id)
        segment_id = transcript.segments_json[0]["id"]
        initial_speaker = transcript.segments_json[0].get("speaker", "doctor")

        new_speaker = "patient" if initial_speaker.lower() == "doctor" else "doctor"

        # PATCH speaker role
        patch_res = client.patch(
            f"/api/v1/transcripts/{transcript_id}/segments/{segment_id}/speaker",
            headers=headers,
            json={"speaker": new_speaker}
        )
        assert patch_res.status_code == 200
        data = patch_res.json()
        target_seg = next(s for s in data["segments"] if s["id"] == segment_id)
        assert target_seg["speaker"] == new_speaker

        # Check audit log (most recent)
        audit = db.query(AuditLog).filter(
            AuditLog.action == "CORRECT_SEGMENT_SPEAKER",
            AuditLog.resource_id == f"{transcript_id}:{segment_id}"
        ).order_by(AuditLog.timestamp.desc()).first()
        assert audit is not None
        assert audit.details_json.get("speaker") == new_speaker
    finally:
        db.close()


def test_extraction_adheres_to_speaker_role():
    """STAGE C - REQ 3: Treatment/Prescription items require doctor role; patient statements become patient_suggested."""
    # Scenario A: Spoken by doctor -> stated_by_doctor
    doc_segments = [
        {"id": "seg-1", "speaker": "doctor", "text": "I prescribe Amoxicillin 500mg three times daily."}
    ]
    doc_extraction = ClinicalExtractor.extract_from_segments(doc_segments)
    assert len(doc_extraction.prescriptions) > 0
    assert doc_extraction.prescriptions[0].status == "stated_by_doctor"

    # Scenario B: Spoken by patient -> patient_suggested
    pat_segments = [
        {"id": "seg-1", "speaker": "patient", "text": "I prescribe Amoxicillin 500mg three times daily."}
    ]
    pat_extraction = ClinicalExtractor.extract_from_segments(pat_segments)
    assert len(pat_extraction.prescriptions) > 0
    assert pat_extraction.prescriptions[0].status == "patient_suggested"


def test_multilingual_and_code_switched_detection():
    """STAGE C - REQ 4: Detects English, Hindi, and code-switched Hindi-English with advisory warnings."""
    # 1. English
    en_lang, en_cs, en_warn = LanguageDetector.detect_segment_language("Patient presents with persistent cough for 4 days.")
    assert en_lang == "en"
    assert en_cs is False
    assert en_warn is None

    # 2. Pure Hindi (Devanagari)
    hi_lang, hi_cs, hi_warn = LanguageDetector.detect_segment_language("मुझे चार दिनों से बहुत तेज़ बुखार और खांसी है।")
    assert hi_lang == "hi"
    assert hi_cs is False

    # 3. Code-switched Hindi-English
    cs_text = "Doctor mujhe 4 din se khasi hai and no fever at all."
    cs_lang, cs_is_cs, cs_warn = LanguageDetector.detect_segment_language(cs_text)
    assert cs_lang == "hi-en"
    assert cs_is_cs is True
    assert "Code-switched" in cs_warn
