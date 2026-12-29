import uuid
import json
import hashlib
from datetime import datetime, timezone
from typing import List, Optional, Dict, Any
from fastapi import APIRouter, Depends, HTTPException, status, BackgroundTasks, Request, Response
from sqlalchemy.orm import Session
from sqlalchemy.orm.attributes import flag_modified
from pydantic import BaseModel

from app.db.session import get_db
from app.db.models import Encounter, Transcript, ClinicalNote, Prescription, PrescriptionItem, Patient, User, AudioAsset, Document
from app.schemas.clinical_note import ClinicalNoteResponse, ClinicalNoteUpdate
from app.core.security import get_current_user, record_audit, require_role, check_rate_limit
from app.services.transcription import get_transcription_service
from app.services.summarization import get_summarization_service
from app.services.pdf_export import PDFExportService
from app.services.export_utils import export_live_conversation, export_llm_summary
from app.services.billing_coder import BillingCoderService
from app.services.fhir_exporter import FHIRExporterService
from app.services.doctor_macros import DoctorMacroService
from app.workers.tasks import create_job, update_job, get_job

router = APIRouter(tags=["Clinical Notes & Transcripts"])


class SummarizeEncounterRequest(BaseModel):
    provider: Optional[str] = None
    model: Optional[str] = None


class ConfirmBillingRequest(BaseModel):
    selected_icd10: List[Dict[str, Any]]
    selected_cpt: Dict[str, Any]
    doctor_notes: Optional[str] = None


class MacroExpandRequest(BaseModel):
    text: str


def calculate_note_integrity_hash(note: ClinicalNote) -> str:
    summary_str = json.dumps(note.summary_json or {}, sort_keys=True)
    payload = f"{note.encounter_id}|{note.version}|{note.chief_complaint or ''}|{note.history_of_present_illness or ''}|{note.assessment or ''}|{note.treatment_plan or ''}|{summary_str}"
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()



class TranscriptUpdateRequest(BaseModel):
    raw_text: str
    segments: Optional[List[Dict[str, Any]]] = None


class JobStatusResponse(BaseModel):
    job_id: str
    type: str
    status: str
    progress: int
    result: Optional[Any] = None
    error: Optional[str] = None


@router.post("/encounters/{encounter_id}/transcribe")
def start_transcription_job(
    encounter_id: uuid.UUID,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    request: Request = None
):
    # Stage H Security: Rate limit AI transcription requests
    ip = request.client.host if request and request.client else "127.0.0.1"
    check_rate_limit(f"ai_transcribe:{ip}", max_requests=30, window_seconds=60)

    encounter = db.query(Encounter).filter(Encounter.id == encounter_id).first()
    if not encounter:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Encounter not found")

    if current_user.role == "doctor" and encounter.doctor_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")

    # Consent check
    if encounter.consent_status != "granted":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Consent must be 'granted' before recording or processing starts."
        )

    job_id = create_job("TRANSCRIPTION", {"encounter_id": str(encounter_id)})

    def run_transcription_task(jid: str, enc_id: uuid.UUID):
        from app.db.session import SessionLocal
        task_db = SessionLocal()
        try:
            update_job(jid, status="processing", progress=25)
            # Find audio asset or use synthetic fallback
            asset = task_db.query(AudioAsset).filter(AudioAsset.encounter_id == enc_id).order_by(AudioAsset.created_at.desc()).first()
            audio_path = asset.storage_key if asset else "dummy_audio.webm"

            update_job(jid, progress=50)
            service = get_transcription_service()
            transcription_res = service.transcribe(audio_path)

            update_job(jid, progress=85)
            # Save or update transcript
            # Versioning: increment version if transcript exists
            latest = task_db.query(Transcript).filter(Transcript.encounter_id == enc_id).order_by(Transcript.version.desc()).first()
            new_version = (latest.version + 1) if latest else 1

            if latest:
                latest.is_current = False

            transcript = Transcript(
                id=uuid.uuid4(),
                encounter_id=enc_id,
                version=new_version,
                audio_asset_id=asset.id if asset else None,
                raw_text=transcription_res["raw_text"],
                segments_json=transcription_res["segments"],
                is_current=True
            )
            task_db.add(transcript)
            task_db.commit()

            # Auto-export conversation and prompt if enabled
            export_live_conversation(enc_id, transcript, task_db)

            update_job(jid, status="completed", progress=100, result={"transcript_id": str(transcript.id), "version": new_version})
        except Exception as e:
            update_job(jid, status="failed", error=str(e))
        finally:
            task_db.close()

    background_tasks.add_task(run_transcription_task, job_id, encounter_id)

    record_audit(
        db=db,
        user=current_user,
        action="START_TRANSCRIPTION_JOB",
        resource_type="ENCOUNTER",
        resource_id=str(encounter_id),
        request=request,
        details={"job_id": job_id}
    )

    return {"job_id": job_id, "status": "pending", "message": "Transcription job queued successfully"}


@router.get("/jobs/{job_id}", response_model=JobStatusResponse)
def get_job_status(
    job_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    job = get_job(job_id)
    if not job:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Job not found")
    enc_id = job.get("encounter_id") if isinstance(job, dict) else getattr(job, "encounter_id", None)
    if enc_id and current_user.role == "doctor":
        enc = db.query(Encounter).filter(Encounter.id == uuid.UUID(str(enc_id))).first()
        if enc and enc.doctor_id != current_user.id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")
    return job


@router.get("/encounters/{encounter_id}/transcript")
def get_encounter_transcript(
    encounter_id: uuid.UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    encounter = db.query(Encounter).filter(Encounter.id == encounter_id).first()
    if not encounter:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Encounter not found")

    if current_user.role == "doctor" and encounter.doctor_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")

    transcript = db.query(Transcript).filter(
        Transcript.encounter_id == encounter_id,
        Transcript.is_current == True
    ).first()

    if not transcript:
        return {"has_transcript": False, "raw_text": "", "segments": []}

    return {
        "has_transcript": True,
        "id": str(transcript.id),
        "version": transcript.version,
        "raw_text": transcript.raw_text,
        "segments": transcript.segments_json,
        "created_at": transcript.created_at.isoformat()
    }


@router.patch("/encounters/{encounter_id}/transcript")
def update_transcript(
    encounter_id: uuid.UUID,
    update_data: TranscriptUpdateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    request: Request = None
):
    encounter = db.query(Encounter).filter(Encounter.id == encounter_id).first()
    if not encounter:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Encounter not found")

    if current_user.role == "doctor" and encounter.doctor_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")

    current_transcript = db.query(Transcript).filter(
        Transcript.encounter_id == encounter_id,
        Transcript.is_current == True
    ).first()

    new_version = (current_transcript.version + 1) if current_transcript else 1
    if current_transcript:
        current_transcript.is_current = False

    segments = update_data.segments if update_data.segments is not None else (current_transcript.segments_json if current_transcript else [])
    
    new_transcript = Transcript(
        id=uuid.uuid4(),
        encounter_id=encounter_id,
        version=new_version,
        raw_text=update_data.raw_text,
        segments_json=segments,
        is_current=True
    )
    db.add(new_transcript)
    db.commit()

    # Auto-export updated conversation and prompt if enabled
    export_live_conversation(encounter_id, new_transcript, db)

    record_audit(
        db=db,
        user=current_user,
        action="EDIT_TRANSCRIPT_VERSION",
        resource_type="TRANSCRIPT",
        resource_id=str(new_transcript.id),
        request=request,
        details={"new_version": new_version}
    )

    return {
        "id": str(new_transcript.id),
        "version": new_version,
        "raw_text": new_transcript.raw_text,
        "segments": new_transcript.segments_json
    }


@router.post("/encounters/{encounter_id}/export-conversation")
def trigger_export_conversation(
    encounter_id: uuid.UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    request: Request = None
):
    """
    Manually triggers exporting the current encounter's conversation transcript
    and LLM prompt template to the outputs folder.
    """
    encounter = db.query(Encounter).filter(Encounter.id == encounter_id).first()
    if not encounter:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Encounter not found")

    if current_user.role == "doctor" and encounter.doctor_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")

    transcript = db.query(Transcript).filter(
        Transcript.encounter_id == encounter_id,
        Transcript.is_current == True
    ).first()

    if not transcript:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="No transcript available to export")

    res = export_live_conversation(encounter_id, transcript, db)
    if not res:
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail="Failed to export conversation")

    record_audit(
        db=db,
        user=current_user,
        action="EXPORT_CONVERSATION_TO_OUTPUTS",
        resource_type="TRANSCRIPT",
        resource_id=str(transcript.id),
        request=request,
        details={"paths": res}
    )

    return {
        "status": "success",
        "message": "Conversation and LLM prompt exported successfully to outputs folder",
        "files": res
    }


class SegmentSpeakerUpdateRequest(BaseModel):
    speaker: str  # "doctor" | "patient"


@router.patch("/transcripts/{transcript_id}/segments/{segment_id}/speaker")
def update_segment_speaker(
    transcript_id: uuid.UUID,
    segment_id: str,
    update_data: SegmentSpeakerUpdateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role(["doctor"])),
    request: Request = None
):
    transcript = db.query(Transcript).filter(Transcript.id == transcript_id).first()
    if not transcript:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Transcript not found")

    encounter = db.query(Encounter).filter(Encounter.id == transcript.encounter_id).first()
    if encounter.doctor_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")

    new_speaker = update_data.speaker.strip().lower()
    if new_speaker not in ["doctor", "patient"]:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid speaker role. Allowed values: 'doctor', 'patient'"
        )

    segments = list(transcript.segments_json or [])
    found = False
    for s in segments:
        if str(s.get("id")) == str(segment_id):
            s["speaker"] = new_speaker
            found = True
            break

    if not found:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Segment '{segment_id}' not found in transcript")

    from sqlalchemy.orm.attributes import flag_modified
    transcript.segments_json = segments
    flag_modified(transcript, "segments_json")
    db.commit()
    db.refresh(transcript)

    record_audit(
        db=db,
        user=current_user,
        action="CORRECT_SEGMENT_SPEAKER",
        resource_type="TRANSCRIPT_SEGMENT",
        resource_id=f"{transcript_id}:{segment_id}",
        request=request,
        details={"segment_id": segment_id, "speaker": new_speaker}
    )

    return {
        "id": str(transcript.id),
        "version": transcript.version,
        "segments": transcript.segments_json
    }


@router.post("/encounters/{encounter_id}/notes/generate")
@router.post("/encounters/{encounter_id}/generate-notes")
def generate_clinical_notes(
    encounter_id: uuid.UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    request: Request = None
):
    # Stage H Security: Rate limit note generation requests
    ip = request.client.host if request and request.client else "127.0.0.1"
    check_rate_limit(f"ai_generate_note:{ip}", max_requests=30, window_seconds=60)

    encounter = db.query(Encounter).filter(Encounter.id == encounter_id).first()
    if not encounter:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Encounter not found")

    if current_user.role == "doctor" and encounter.doctor_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")

    # NON-NEGOTIABLE RULE 5: Consent must be 'granted' before processing patient information
    if encounter.consent_status != "granted":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Consent must be 'granted' before recording or processing starts."
        )

    # Fetch transcript
    transcript = db.query(Transcript).filter(
        Transcript.encounter_id == encounter_id,
        Transcript.is_current == True
    ).first()

    segments = transcript.segments_json if transcript else []
    patient = db.query(Patient).filter(Patient.id == encounter.patient_id).first()

    summarizer = get_summarization_service()
    extracted = summarizer.generate_clinical_note(segments, patient_allergies=patient.known_allergies if patient else None)

    # Save note draft (Version increment)
    latest_note = db.query(ClinicalNote).filter(ClinicalNote.encounter_id == encounter_id).order_by(ClinicalNote.version.desc()).first()
    note_version = (latest_note.version + 1) if latest_note else 1

    is_mock = transcript.is_mock if transcript else False

    clinical_note = ClinicalNote(
        id=uuid.uuid4(),
        encounter_id=encounter_id,
        version=note_version,
        status="draft",
        is_mock=is_mock,
        chief_complaint=extracted.chief_complaint.value if extracted.chief_complaint else None,
        history_of_present_illness=extracted.history_of_present_illness.value if extracted.history_of_present_illness else None,
        medical_history=extracted.medical_history.value if extracted.medical_history else None,
        allergies=extracted.allergies.value if extracted.allergies else None,
        current_medications=extracted.current_medications.value if extracted.current_medications else None,
        examination_findings=extracted.examination_findings.value if extracted.examination_findings else None,
        assessment=extracted.assessment.value if extracted.assessment else None,
        treatment_plan=extracted.treatment_plan.value if extracted.treatment_plan else None,
        follow_up=extracted.follow_up.value if extracted.follow_up else None,
        summary_json=extracted.model_dump()
    )
    db.add(clinical_note)

    # Create prescription draft
    latest_rx = db.query(Prescription).filter(Prescription.encounter_id == encounter_id).order_by(Prescription.version.desc()).first()
    rx_version = (latest_rx.version + 1) if latest_rx else 1

    prescription = Prescription(
        id=uuid.uuid4(),
        encounter_id=encounter_id,
        version=rx_version,
        status="draft",
        is_mock=is_mock,
        notes="AI-generated prescription draft from consultation plan"
    )
    db.add(prescription)

    for rx_item in extracted.prescriptions:
        item_row = PrescriptionItem(
            id=uuid.uuid4(),
            prescription_id=prescription.id,
            medicine_name=rx_item.medicine_name,
            strength=rx_item.strength,
            dose=rx_item.dose,
            route=rx_item.route,
            frequency=rx_item.frequency,
            duration=rx_item.duration,
            quantity=rx_item.quantity,
            instructions=rx_item.instructions,
            has_missing_fields=rx_item.has_missing_fields,
            missing_fields_flag=rx_item.missing_fields_flag,
            source_segment_ids=rx_item.source_segment_ids,
            source_segment_id=rx_item.source_segment_id,
            exact_quote=rx_item.exact_quote,
            start_time=rx_item.start_time,
            end_time=rx_item.end_time,
            status=rx_item.status,
            confidence=rx_item.confidence
        )
        db.add(item_row)

    db.commit()
    db.refresh(clinical_note)

    try:
        export_llm_summary(encounter_id, clinical_note, extracted, db)
    except Exception:
        pass

    record_audit(
        db=db,
        user=current_user,
        action="GENERATE_CLINICAL_NOTE_DRAFT",
        resource_type="CLINICAL_NOTE",
        resource_id=str(clinical_note.id),
        request=request,
        details={"version": note_version}
    )

    return ClinicalNoteResponse.model_validate(clinical_note)


@router.get("/ai/providers")
def get_ai_providers(current_user: User = Depends(get_current_user)):
    """Returns list of supported and active AI/LLM providers."""
    from app.services.llm_service import LLMService
    from app.core.config import settings
    return {
        "active_provider": getattr(settings, "LLM_PROVIDER", "openai").lower().strip(),
        "active_model": getattr(settings, "LLM_MODEL", "gpt-4o-mini"),
        "providers": LLMService.get_supported_providers()
    }


@router.get("/ai/status")
def get_ai_integration_status(current_user: User = Depends(get_current_user)):
    """
    Honest live readiness report for Speech-to-Text (Whisper), Clinical LLM, and OCR/PDF extraction.
    Never exposes API keys or secrets, and never reports unconfigured services as live.
    """
    import importlib.util
    from app.core.config import settings
    from app.services.llm_service import LLMService
    from app.services.ocr import OCRService

    # 1. Speech-to-Text
    tr_provider = (getattr(settings, "TRANSCRIPTION_PROVIDER", "mock") or "mock").lower().strip()
    whisper_installed = importlib.util.find_spec("faster_whisper") is not None
    if tr_provider == "whisper_local" and whisper_installed:
        tr_status = "ready"
        tr_msg = f"Local Faster-Whisper ({settings.WHISPER_MODEL_SIZE}) installed and ready."
    elif tr_provider == "mock" or settings.WHISPER_FALLBACK_TO_MOCK:
        tr_status = "fallback_only"
        tr_msg = "Transcription running in mock/fallback mode. Install faster-whisper and set TRANSCRIPTION_PROVIDER=whisper_local for real speech-to-text."
    else:
        tr_status = "unconfigured"
        tr_msg = "No speech-to-text provider is configured."

    # 2. LLM Summarization
    active_llm = (getattr(settings, "LLM_PROVIDER", "openai") or "openai").lower().strip()
    active_model = getattr(settings, "LLM_MODEL", "")
    active_llm_ok = LLMService.is_provider_configured(active_llm)
    providers = LLMService.get_supported_providers()
    if active_llm == "mock":
        llm_status = "fallback_only"
        llm_msg = "LLM set to offline deterministic mock mode. Set GEMINI_API_KEY, GROQ_API_KEY, or OPENAI_API_KEY for live LLM generation."
    elif active_llm_ok:
        llm_status = "ready"
        llm_msg = f"{active_llm.upper()} ({active_model}) API integration is configured."
    elif settings.LLM_FALLBACK_TO_MOCK:
        llm_status = "fallback_only"
        llm_msg = f"{active_llm.upper()} is not configured/reachable; falling back to offline deterministic mode."
    else:
        llm_status = "unconfigured"
        llm_msg = f"{active_llm.upper()} is not configured and fallback is disabled."

    # 3. OCR & PDF Extraction
    tess_ok = OCRService.is_tesseract_available()
    pypdf_ok = importlib.util.find_spec("pypdf") is not None
    if tess_ok and pypdf_ok:
        ocr_status = "ready"
        ocr_msg = "Live Tesseract-OCR for images and PyPDF text extraction for PDFs are both available."
    elif pypdf_ok and not tess_ok:
        ocr_status = "partial"
        ocr_msg = "Embedded PDF extraction (PyPDF) is live. Image OCR uses sample fallback because Tesseract-OCR binary is not installed."
    elif tess_ok:
        ocr_status = "partial"
        ocr_msg = "Image OCR (Tesseract) is live. Install pypdf for embedded PDF text extraction."
    else:
        ocr_status = "fallback_only"
        ocr_msg = "Neither Tesseract-OCR nor pypdf is installed; document extraction is in sample fallback mode."

    return {
        "transcription": {
            "provider": tr_provider,
            "model_size": settings.WHISPER_MODEL_SIZE,
            "faster_whisper_installed": whisper_installed,
            "fallback_to_mock": settings.WHISPER_FALLBACK_TO_MOCK,
            "status": tr_status,
            "message": tr_msg,
        },
        "llm": {
            "summarization_provider": settings.SUMMARIZATION_PROVIDER,
            "active_provider": active_llm,
            "active_model": active_model,
            "active_provider_configured": active_llm_ok,
            "fallback_to_mock": settings.LLM_FALLBACK_TO_MOCK,
            "status": llm_status,
            "message": llm_msg,
            "providers": providers,
        },
        "ocr": {
            "tesseract_available": tess_ok,
            "pypdf_installed": pypdf_ok,
            "image_ocr_mode": "live_tesseract" if tess_ok else "sample_fallback",
            "pdf_text_mode": "live_pypdf" if pypdf_ok else "unavailable",
            "status": ocr_status,
            "message": ocr_msg,
        },
    }


@router.post("/encounters/{encounter_id}/summarize")
@router.post("/encounters/{encounter_id}/summarize-transcript")
def summarize_encounter_with_llm(
    encounter_id: uuid.UUID,
    payload: Optional[SummarizeEncounterRequest] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    request: Request = None
):
    """
    Summarizes doctor-patient conversation/transcript using LLM.
    Generates an executive consultation narrative summary AND grounded clinical SOAP note.
    """
    ip = request.client.host if request and request.client else "127.0.0.1"
    check_rate_limit(f"ai_summarize:{ip}", max_requests=30, window_seconds=60)

    encounter = db.query(Encounter).filter(Encounter.id == encounter_id).first()
    if not encounter:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Encounter not found")

    if current_user.role == "doctor" and encounter.doctor_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")

    # NON-NEGOTIABLE RULE 5: Consent must be granted
    if encounter.consent_status != "granted":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Consent must be 'granted' before recording or processing starts."
        )

    transcript = db.query(Transcript).filter(
        Transcript.encounter_id == encounter_id,
        Transcript.is_current == True
    ).first()

    segments = transcript.segments_json if transcript else []
    patient = db.query(Patient).filter(Patient.id == encounter.patient_id).first()

    req_provider = payload.provider if payload else None
    req_model = payload.model if payload else None

    from app.services.llm_service import get_llm_service
    llm_svc = get_llm_service()
    patient_name = f"{patient.first_name} {patient.last_name}".strip() if (patient and getattr(patient, "first_name", None)) else None
    extracted = llm_svc.summarize_transcript(
        segments=segments,
        patient_allergies=patient.known_allergies if patient else None,
        patient_name=patient_name,
        provider=req_provider,
        model=req_model
    )

    # Save note draft (Version increment)
    latest_note = db.query(ClinicalNote).filter(ClinicalNote.encounter_id == encounter_id).order_by(ClinicalNote.version.desc()).first()
    note_version = (latest_note.version + 1) if latest_note else 1
    is_mock = transcript.is_mock if transcript else False

    clinical_note = ClinicalNote(
        id=uuid.uuid4(),
        encounter_id=encounter_id,
        version=note_version,
        status="draft",
        is_mock=is_mock,
        chief_complaint=extracted.chief_complaint.value if extracted.chief_complaint else None,
        history_of_present_illness=extracted.history_of_present_illness.value if extracted.history_of_present_illness else None,
        medical_history=extracted.medical_history.value if extracted.medical_history else None,
        allergies=extracted.allergies.value if extracted.allergies else None,
        current_medications=extracted.current_medications.value if extracted.current_medications else None,
        examination_findings=extracted.examination_findings.value if extracted.examination_findings else None,
        assessment=extracted.assessment.value if extracted.assessment else None,
        treatment_plan=extracted.treatment_plan.value if extracted.treatment_plan else None,
        follow_up=extracted.follow_up.value if extracted.follow_up else None,
        summary_json=extracted.model_dump()
    )
    db.add(clinical_note)

    # Create prescription draft
    latest_rx = db.query(Prescription).filter(Prescription.encounter_id == encounter_id).order_by(Prescription.version.desc()).first()
    rx_version = (latest_rx.version + 1) if latest_rx else 1

    prescription = Prescription(
        id=uuid.uuid4(),
        encounter_id=encounter_id,
        version=rx_version,
        status="draft",
        is_mock=is_mock,
        notes="AI-generated prescription draft from consultation plan"
    )
    db.add(prescription)

    for rx_item in extracted.prescriptions:
        item_row = PrescriptionItem(
            id=uuid.uuid4(),
            prescription_id=prescription.id,
            medicine_name=rx_item.medicine_name,
            strength=rx_item.strength,
            dose=rx_item.dose,
            route=rx_item.route,
            frequency=rx_item.frequency,
            duration=rx_item.duration,
            quantity=rx_item.quantity,
            instructions=rx_item.instructions,
            has_missing_fields=rx_item.has_missing_fields,
            missing_fields_flag=rx_item.missing_fields_flag,
            source_segment_ids=rx_item.source_segment_ids,
            source_segment_id=rx_item.source_segment_id,
            exact_quote=rx_item.exact_quote,
            start_time=rx_item.start_time,
            end_time=rx_item.end_time,
            status=rx_item.status,
            confidence=rx_item.confidence
        )
        db.add(item_row)

    db.commit()
    db.refresh(clinical_note)

    try:
        export_llm_summary(encounter_id, clinical_note, extracted, db)
    except Exception:
        pass

    prov_used = extracted.provider_info.get("provider") if extracted.provider_info else None
    mod_used = extracted.provider_info.get("model") if extracted.provider_info else None

    record_audit(
        db=db,
        user=current_user,
        action="SUMMARIZE_CONVERSATION_LLM",
        resource_type="CLINICAL_NOTE",
        resource_id=str(clinical_note.id),
        request=request,
        details={
            "version": note_version,
            "provider": prov_used,
            "model": mod_used
        }
    )

    return {
        "note": ClinicalNoteResponse.model_validate(clinical_note),
        "conversation_summary": extracted.conversation_summary,
        "provider_info": extracted.provider_info
    }


@router.get("/encounters/{encounter_id}/notes", response_model=List[ClinicalNoteResponse])
def get_encounter_notes(
    encounter_id: uuid.UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    encounter = db.query(Encounter).filter(Encounter.id == encounter_id).first()
    if not encounter:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Encounter not found")

    if current_user.role == "doctor" and encounter.doctor_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")

    notes = db.query(ClinicalNote).filter(ClinicalNote.encounter_id == encounter_id).order_by(ClinicalNote.version.desc()).all()
    results = []
    for n in notes:
        resp = ClinicalNoteResponse.model_validate(n)
        if n.status == "approved" and n.integrity_hash:
            computed = calculate_note_integrity_hash(n)
            resp.is_tampered = (computed != n.integrity_hash)
        results.append(resp)
    return results


@router.patch("/clinical-notes/{note_id}", response_model=ClinicalNoteResponse)
def update_clinical_note(
    note_id: uuid.UUID,
    data: ClinicalNoteUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    request: Request = None
):
    note = db.query(ClinicalNote).filter(ClinicalNote.id == note_id).first()
    if not note:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Note not found")

    encounter = db.query(Encounter).filter(Encounter.id == note.encounter_id).first()
    if current_user.role == "doctor" and encounter.doctor_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")

    # NON-NEGOTIABLE RULE 1: Approved records are immutable; edits create a new version.
    if note.status == "approved":
        # Create version n+1 as a new draft
        new_note = ClinicalNote(
            id=uuid.uuid4(),
            encounter_id=note.encounter_id,
            version=note.version + 1,
            status="draft",
            is_mock=note.is_mock,
            chief_complaint=data.chief_complaint if data.chief_complaint is not None else note.chief_complaint,
            history_of_present_illness=data.history_of_present_illness if data.history_of_present_illness is not None else note.history_of_present_illness,
            medical_history=data.medical_history if data.medical_history is not None else note.medical_history,
            allergies=data.allergies if data.allergies is not None else note.allergies,
            current_medications=data.current_medications if data.current_medications is not None else note.current_medications,
            examination_findings=data.examination_findings if data.examination_findings is not None else note.examination_findings,
            assessment=data.assessment if data.assessment is not None else note.assessment,
            treatment_plan=data.treatment_plan if data.treatment_plan is not None else note.treatment_plan,
            follow_up=data.follow_up if data.follow_up is not None else note.follow_up,
            summary_json=note.summary_json
        )
        db.add(new_note)
        db.commit()
        db.refresh(new_note)

        record_audit(
            db=db,
            user=current_user,
            action="EDIT_APPROVED_NOTE_CREATING_NEW_VERSION",
            resource_type="CLINICAL_NOTE",
            resource_id=str(new_note.id),
            request=request,
            details={"prior_version": note.version, "new_version": new_note.version}
        )
        return ClinicalNoteResponse.model_validate(new_note)

    # Note is currently a draft; update directly
    for field, val in data.model_dump(exclude_unset=True).items():
        setattr(note, field, val)

    db.commit()
    db.refresh(note)

    record_audit(
        db=db,
        user=current_user,
        action="UPDATE_DRAFT_CLINICAL_NOTE",
        resource_type="CLINICAL_NOTE",
        resource_id=str(note.id),
        request=request
    )
    return ClinicalNoteResponse.model_validate(note)


def validate_note_citations(note: ClinicalNote, db: Session) -> None:
    """
    Part 3 Bug 1 & Non-Negotiable Safety Rule:
    A clinical note can ONLY be approved if:
    1. A valid source transcript exists for the encounter.
    2. All segment citations in summary_json and prescriptions match real segments in the transcript.
    Raises HTTPException 422 if either condition fails.
    """
    transcript = db.query(Transcript).filter(
        Transcript.encounter_id == note.encounter_id,
        Transcript.is_current == True
    ).first()
    if not transcript:
        transcript = db.query(Transcript).filter(
            Transcript.encounter_id == note.encounter_id
        ).order_by(Transcript.version.desc()).first()

    if not transcript:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Cannot approve clinical note: encounter has no source transcript record."
        )

    valid_segment_ids = set()
    if transcript.segments_json and isinstance(transcript.segments_json, list):
        for seg in transcript.segments_json:
            if isinstance(seg, dict) and "id" in seg:
                valid_segment_ids.add(str(seg["id"]).strip())

    cited_ids = set()
    summary = note.summary_json or {}
    for key, val in summary.items():
        if isinstance(val, dict):
            for sid in val.get("source_segment_ids") or []:
                if sid is not None:
                    cited_ids.add(str(sid).strip())
            if val.get("source_segment_id") is not None:
                cited_ids.add(str(val["source_segment_id"]).strip())
        elif isinstance(val, list):
            for item in val:
                if isinstance(item, dict):
                    for sid in item.get("source_segment_ids") or []:
                        if sid is not None:
                            cited_ids.add(str(sid).strip())
                    if item.get("source_segment_id") is not None:
                        cited_ids.add(str(item["source_segment_id"]).strip())

    rx_items = db.query(PrescriptionItem).join(Prescription).filter(
        Prescription.encounter_id == note.encounter_id
    ).all()
    for rxi in rx_items:
        for sid in rxi.source_segment_ids or []:
            if sid is not None:
                cited_ids.add(str(sid).strip())
        if rxi.source_segment_id is not None:
            cited_ids.add(str(rxi.source_segment_id).strip())

    missing = sorted(list(cited_ids - valid_segment_ids))
    if missing:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=f"Cannot approve clinical note: citations reference missing transcript segments: {missing}."
        )


@router.post("/clinical-notes/{note_id}/approve", response_model=ClinicalNoteResponse)
def approve_clinical_note(
    note_id: uuid.UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role(["doctor"])),
    request: Request = None
):
    # NON-NEGOTIABLE RULE 6: Only an authorised doctor can approve a note
    note = db.query(ClinicalNote).filter(ClinicalNote.id == note_id).with_for_update().first()
    if not note:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Note not found")

    encounter = db.query(Encounter).filter(Encounter.id == note.encounter_id).first()
    if encounter.doctor_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: Only the attending doctor can approve this note"
        )

    # Stage A Security Rule 7: Mock data can never be approved
    if note.is_mock:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Forbidden: Mock or sample clinical data cannot be approved as an official medical record."
        )

    # Part 3 Logic Bug 1: State machine requires transcript & valid source citations
    validate_note_citations(note, db)

    if note.status == "approved":
        return ClinicalNoteResponse.model_validate(note)

    note.status = "approved"
    note.approved_by_id = current_user.id
    note.approved_at = datetime.now(timezone.utc)
    note.integrity_hash = calculate_note_integrity_hash(note)
    db.commit()
    db.refresh(note)

    record_audit(
        db=db,
        user=current_user,
        action="APPROVE_CLINICAL_NOTE",
        resource_type="CLINICAL_NOTE",
        resource_id=str(note.id),
        request=request,
        details={"version": note.version, "approved_by": str(current_user.id), "integrity_hash": note.integrity_hash}
    )

    # Active Learning & HITL: Capture doctor revision feedback & DPO pair
    try:
        from app.services.active_learning import capture_doctor_feedback_if_enabled
        capture_doctor_feedback_if_enabled(db=db, note=note, doctor_id=current_user.id)
    except Exception as al_err:
        logger.warning(f"Active learning feedback logging skipped: {al_err}")

    return ClinicalNoteResponse.model_validate(note)


@router.get("/clinical-notes/{note_id}/pdf")
def export_note_to_pdf(
    note_id: uuid.UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    request: Request = None
):
    note = db.query(ClinicalNote).filter(ClinicalNote.id == note_id).first()
    if not note:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Note not found")

    encounter = db.query(Encounter).filter(Encounter.id == note.encounter_id).first()
    if current_user.role == "doctor" and encounter.doctor_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")

    # RULE 1: Refuse export of unapproved drafts
    if note.status != "approved":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Forbidden: Cannot export unapproved clinical drafts to official PDF. Doctor approval required."
        )

    # Stage A Security Rule 7: Mock data can never be exported as real
    if note.is_mock:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Forbidden: Cannot export mock or sample clinical data to official PDF."
        )

    # Stage A Security Rule 5: Tamper verification
    if note.integrity_hash:
        computed_hash = calculate_note_integrity_hash(note)
        if computed_hash != note.integrity_hash:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="TAMPER DETECTED: Clinical note integrity hash does not match approved record content"
            )


    patient = db.query(Patient).filter(Patient.id == encounter.patient_id).first()
    doctor = db.query(User).filter(User.id == encounter.doctor_id).first()
    
    # Fetch prescription items for this encounter
    prescription = db.query(Prescription).filter(
        Prescription.encounter_id == encounter.id,
        Prescription.status == "approved"
    ).first()

    rx_items_list = []
    if prescription:
        items = db.query(PrescriptionItem).filter(PrescriptionItem.prescription_id == prescription.id).all()
        for it in items:
            rx_items_list.append({
                "medicine_name": it.medicine_name,
                "dose": it.dose,
                "strength": it.strength,
                "route": it.route,
                "frequency": it.frequency,
                "duration": it.duration,
                "instructions": it.instructions
            })

    pdf_bytes = PDFExportService.generate_clinical_record_pdf(
        patient_info={
            "first_name": patient.first_name if patient else "Unknown",
            "last_name": patient.last_name if patient else "Unknown",
            "mrn": patient.mrn if patient else "N/A",
            "date_of_birth": patient.date_of_birth if patient else "N/A",
            "gender": patient.gender if patient else "N/A",
            "known_allergies": patient.known_allergies if patient else "None",
            "phone": patient.phone if patient else "N/A"
        },
        doctor_info={
            "full_name": doctor.full_name if doctor else "Doctor",
            "license_number": doctor.license_number if doctor else "N/A"
        },
        note_info={
            "status": note.status,
            "version": note.version,
            "integrity_hash": note.integrity_hash,
            "approved_at": note.approved_at.strftime("%Y-%m-%d %H:%M UTC") if note.approved_at else "N/A",
            "chief_complaint": note.chief_complaint,
            "history_of_present_illness": note.history_of_present_illness,
            "examination_findings": note.examination_findings,
            "assessment": note.assessment,
            "treatment_plan": note.treatment_plan,
            "follow_up": note.follow_up
        },
        prescription_items=rx_items_list
    )

    record_audit(
        db=db,
        user=current_user,
        action="EXPORT_CLINICAL_RECORD_PDF",
        resource_type="CLINICAL_NOTE",
        resource_id=str(note.id),
        request=request
    )

    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="Clinical_Record_{patient.mrn}_v{note.version}.pdf"'}
    )


@router.get("/notes/templates")
def get_specialty_note_templates(
    current_user: User = Depends(get_current_user)
):
    """Stage G: Returns specialty clinical note templates for rapid documentation."""
    return [
        {
            "id": "gen_med",
            "name": "General Medicine (SOAP)",
            "specialty": "Internal Medicine",
            "sections": ["Chief Complaint", "HPI", "Medical History", "Allergies", "Physical Examination", "Assessment", "Treatment Plan", "Follow-Up"]
        },
        {
            "id": "cardio",
            "name": "Cardiology Consultation",
            "specialty": "Cardiology",
            "sections": ["Cardiac Symptoms", "NYHA Functional Class", "Cardiovascular History", "ECG & Telemetry", "Vital Signs & Auscultation", "Cardiovascular Assessment", "Hemodynamic Management Plan", "Cardiology Follow-Up"]
        },
        {
            "id": "pediatrics",
            "name": "Pediatric Assessment",
            "specialty": "Pediatrics",
            "sections": ["Presenting Symptoms", "Developmental Milestones", "Immunization Status", "Feeding & Nutrition", "Pediatric Physical Exam", "Growth & Diagnosis Assessment", "Pediatric Dosing & Plan", "Parent Guidance & Follow-Up"]
        },
        {
            "id": "pulmonology",
            "name": "Pulmonology & Asthma Evaluation",
            "specialty": "Pulmonology",
            "sections": ["Respiratory Symptoms", "Smoking & Exposure History", "Inhaler Technique & Adherence", "Chest Auscultation & SpO2", "Peak Flow & Spirometry", "Pulmonary Assessment", "Bronchodilator Action Plan", "Pulmonology Follow-Up"]
        },
        {
            "id": "ortho",
            "name": "Orthopedic & Musculoskeletal Exam",
            "specialty": "Orthopedics",
            "sections": ["Mechanism of Injury & Pain Scale", "Past Orthopedic Interventions", "Joint Range of Motion & Swelling", "Gait & Weight Bearing Status", "Radiograph Findings", "Orthopedic Assessment", "Immobilization & Physical Therapy Plan", "Orthopedic Follow-Up"]
        }
    ]


@router.post("/notes/{note_id}/accept-high-confidence")
def accept_all_high_confidence_items(
    note_id: uuid.UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    request: Request = None
):
    """
    Stage G Doctor Speed: One-click acceptance of all high-confidence extracted note items.
    Low-confidence and uncertain items remain unconfirmed and require explicit review.
    """
    note = db.query(ClinicalNote).filter(ClinicalNote.id == note_id).first()
    if not note:
        raise HTTPException(status_code=404, detail="Clinical note not found")

    encounter = db.query(Encounter).filter(Encounter.id == note.encounter_id).first()
    if current_user.role == "doctor" and encounter.doctor_id != current_user.id:
        raise HTTPException(status_code=403, detail="Forbidden")

    if note.status == "approved":
        raise HTTPException(status_code=400, detail="Approved clinical notes are immutable")

    summary = dict(note.summary_json or {})
    accepted_count = 0

    for section_key, val in summary.items():
        if isinstance(val, dict):
            conf = val.get("confidence", "low")
            decision = val.get("decision")
            if conf == "high" or decision == "auto_accepted_draft":
                val["is_confirmed"] = True
                val["decision"] = "accepted"
                accepted_count += 1

    if "prescriptions" in summary and isinstance(summary["prescriptions"], list):
        for rx in summary["prescriptions"]:
            if isinstance(rx, dict):
                if rx.get("confidence") == "high" or rx.get("decision") == "auto_accepted_draft":
                    rx["is_confirmed"] = True
                    rx["decision"] = "accepted"
                    accepted_count += 1

    note.summary_json = summary
    flag_modified(note, "summary_json")
    db.commit()
    db.refresh(note)

    record_audit(
        db=db,
        user=current_user,
        action="ACCEPT_HIGH_CONFIDENCE_NOTE_ITEMS",
        resource_type="CLINICAL_NOTE",
        resource_id=str(note.id),
        request=request,
        details={"accepted_items_count": accepted_count}
    )

    return {
        "note_id": str(note.id),
        "status": note.status,
        "accepted_items_count": accepted_count,
        "message": f"Successfully accepted {accepted_count} high-confidence items. Low-confidence items require individual review."
    }


@router.post("/encounters/{encounter_id}/patient-summary")
def generate_patient_summary(
    encounter_id: uuid.UUID,
    language: str = "en",
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    request: Request = None
):
    """
    Stage G: Generates plain-language patient summary and medicine schedule
    strictly from APPROVED clinical note fields.
    Supports English ('en'), Hindi ('hi'), and Kannada ('kn').
    Stamped with 'FOR DOCTOR REVIEW BEFORE SHARING'.
    """
    from app.services.patient_summary import PatientSummaryService

    encounter = db.query(Encounter).filter(Encounter.id == encounter_id).first()
    if not encounter:
        raise HTTPException(status_code=404, detail="Encounter not found")

    if current_user.role == "doctor" and encounter.doctor_id != current_user.id:
        raise HTTPException(status_code=403, detail="Forbidden")

    # Fetch latest approved note
    note = db.query(ClinicalNote).filter(
        ClinicalNote.encounter_id == encounter_id,
        ClinicalNote.status == "approved"
    ).order_by(ClinicalNote.version.desc()).first()

    if not note:
        raise HTTPException(
            status_code=400,
            detail="SAFETY REQUIREMENT: Cannot generate patient summary for unapproved drafts. Doctor approval is strictly required before patient sharing."
        )

    if note.is_mock:
        raise HTTPException(
            status_code=400,
            detail="SAFETY REQUIREMENT: Cannot generate patient summary for mock or sample clinical data."
        )

    # Fetch latest approved prescription
    prescription = db.query(Prescription).filter(
        Prescription.encounter_id == encounter_id,
        Prescription.status == "approved"
    ).order_by(Prescription.version.desc()).first()

    summary_data = PatientSummaryService.generate_summary(
        note=note,
        prescription=prescription,
        language=language
    )

    record_audit(
        db=db,
        user=current_user,
        action="GENERATE_PATIENT_SUMMARY",
        resource_type="ENCOUNTER",
        resource_id=str(encounter_id),
        request=request,
        details={"language": language, "note_id": str(note.id)}
    )

    return summary_data


@router.post("/encounters/{encounter_id}/follow-up-reminders")
def create_follow_up_reminders(
    encounter_id: uuid.UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    request: Request = None
):
    """
    Stage G: Creates automated follow-up reminders parsed from APPROVED note follow-up instructions.
    """
    from app.services.patient_summary import PatientSummaryService

    encounter = db.query(Encounter).filter(Encounter.id == encounter_id).first()
    if not encounter:
        raise HTTPException(status_code=404, detail="Encounter not found")

    if current_user.role == "doctor" and encounter.doctor_id != current_user.id:
        raise HTTPException(status_code=403, detail="Forbidden")

    # Fetch latest approved note
    note = db.query(ClinicalNote).filter(
        ClinicalNote.encounter_id == encounter_id,
        ClinicalNote.status == "approved"
    ).order_by(ClinicalNote.version.desc()).first()

    if not note:
        raise HTTPException(
            status_code=400,
            detail="SAFETY REQUIREMENT: Follow-up reminders can only be created from approved clinical notes."
        )

    reminders = PatientSummaryService.extract_and_create_reminders(
        note=note,
        patient_id=encounter.patient_id,
        db=db
    )

    record_audit(
        db=db,
        user=current_user,
        action="CREATE_FOLLOW_UP_REMINDER",
        resource_type="ENCOUNTER",
        resource_id=str(encounter_id),
        request=request,
        details={"count": len(reminders)}
    )

    return {
        "encounter_id": str(encounter_id),
        "reminders_created": len(reminders),
        "reminders": reminders
    }


# =========================================================================
# ADVANCED CLINICAL BILLING & CODING (ICD-10-CM & AMA CPT MDM SUGGESTER)
# =========================================================================

@router.get("/encounters/{encounter_id}/billing-codes")
def get_suggested_billing_codes(
    encounter_id: uuid.UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Automated ICD-10-CM and AMA CPT E&M Billing Code Suggester.
    Evaluates clinical note sections, prescription management, and diagnostic data
    to produce compliant coding recommendations with Medical Decision Making (MDM) scoring.
    """
    encounter = db.query(Encounter).filter(Encounter.id == encounter_id).first()
    if not encounter:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Encounter not found")

    if current_user.role == "doctor" and encounter.doctor_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")

    note = db.query(ClinicalNote).filter(ClinicalNote.encounter_id == encounter_id).order_by(ClinicalNote.version.desc()).first()
    if not note:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="No clinical note found for this encounter")

    # Count prescription items
    rx = db.query(Prescription).filter(Prescription.encounter_id == encounter_id).order_by(Prescription.version.desc()).first()
    rx_count = len(rx.items) if rx and rx.items else 0

    # Check for laboratory or imaging reports
    doc_count = db.query(Document).filter(Document.patient_id == encounter.patient_id).count()

    note_dict = {
        "chief_complaint": note.chief_complaint,
        "history_of_present_illness": note.history_of_present_illness,
        "examination_findings": note.examination_findings,
        "assessment": note.assessment,
        "treatment_plan": note.treatment_plan
    }

    billing_analysis = BillingCoderService.analyze_encounter_billing(
        note_dict=note_dict,
        prescription_count=rx_count,
        has_lab_or_imaging=doc_count > 0,
        is_new_patient=False
    )

    confirmed_billing = None
    if note.summary_json and isinstance(note.summary_json, dict):
        confirmed_billing = note.summary_json.get("confirmed_billing")

    return {
        "encounter_id": str(encounter_id),
        "note_id": str(note.id),
        "note_status": note.status,
        "is_confirmed": bool(confirmed_billing),
        "confirmed_billing": confirmed_billing,
        "analysis": billing_analysis.model_dump()
    }


@router.post("/encounters/{encounter_id}/billing-codes/confirm")
def confirm_billing_codes(
    encounter_id: uuid.UUID,
    payload: ConfirmBillingRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role(["doctor"])),
    request: Request = None
):
    """
    Attending physician confirmation and sign-off on ICD-10 diagnostic codes and CPT billing codes.
    Persists confirmed codes to the clinical record and writes an immutable audit log.
    """
    encounter = db.query(Encounter).filter(Encounter.id == encounter_id).first()
    if not encounter:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Encounter not found")

    if encounter.doctor_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden: Only attending doctor can confirm billing")

    note = db.query(ClinicalNote).filter(ClinicalNote.encounter_id == encounter_id).order_by(ClinicalNote.version.desc()).first()
    if not note:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="No clinical note found to attach billing")

    summary = dict(note.summary_json or {})
    summary["confirmed_billing"] = {
        "confirmed_at": datetime.now(timezone.utc).isoformat(),
        "confirmed_by_id": str(current_user.id),
        "confirmed_by_name": current_user.full_name,
        "selected_icd10": payload.selected_icd10,
        "selected_cpt": payload.selected_cpt,
        "doctor_notes": payload.doctor_notes
    }
    note.summary_json = summary
    flag_modified(note, "summary_json")
    db.commit()

    record_audit(
        db=db,
        user=current_user,
        action="CONFIRM_BILLING_CODES",
        resource_type="CLINICAL_NOTE",
        resource_id=str(note.id),
        request=request,
        details={
            "cpt_code": payload.selected_cpt.get("cpt_code"),
            "icd10_codes": [c.get("code") for c in payload.selected_icd10]
        }
    )

    return {
        "status": "success",
        "message": "Billing codes confirmed and saved to patient record.",
        "confirmed_billing": summary["confirmed_billing"]
    }


# =========================================================================
# HL7 FHIR R4 INTEROPERABILITY EXPORT
# =========================================================================

@router.get("/encounters/{encounter_id}/export/fhir")
def export_encounter_to_fhir(
    encounter_id: uuid.UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    request: Request = None
):
    """
    Exports the consultation encounter to a verified HL7 FHIR R4 JSON document bundle.
    Contains FHIR Composition, Patient, Practitioner, Encounter, Condition, MedicationRequest,
    and Observation resources.
    """
    encounter = db.query(Encounter).filter(Encounter.id == encounter_id).first()
    if not encounter:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Encounter not found")

    if current_user.role == "doctor" and encounter.doctor_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")

    patient = db.query(Patient).filter(Patient.id == encounter.patient_id).first()
    doctor = db.query(User).filter(User.id == encounter.doctor_id).first()
    note = db.query(ClinicalNote).filter(ClinicalNote.encounter_id == encounter_id).order_by(ClinicalNote.version.desc()).first()
    rx = db.query(Prescription).filter(Prescription.encounter_id == encounter_id).order_by(Prescription.version.desc()).first()

    # Get confirmed billing or run auto-suggester
    icd_list = []
    cpt_info = None
    if note:
        if note.summary_json and "confirmed_billing" in note.summary_json:
            cb = note.summary_json["confirmed_billing"]
            icd_list = cb.get("selected_icd10", [])
            cpt_info = cb.get("selected_cpt")
        else:
            sug = BillingCoderService.analyze_encounter_billing(
                note_dict={
                    "chief_complaint": note.chief_complaint,
                    "assessment": note.assessment,
                    "treatment_plan": note.treatment_plan
                },
                prescription_count=len(rx.items) if rx and rx.items else 0
            )
            icd_list = [c.model_dump() for c in sug.icd10_suggestions]
            cpt_info = sug.cpt_suggestion.model_dump()

    # Gather lab observations
    docs = db.query(Document).filter(Document.patient_id == patient.id).all()
    lab_obs = []
    for d in docs:
        if d.summary_json and "exact_metrics" in d.summary_json:
            for m in d.summary_json["exact_metrics"]:
                lab_obs.append({
                    "test_name": m.get("metric_name", m.get("test_name")),
                    "value": m.get("numeric_value", m.get("value")),
                    "unit": m.get("unit", ""),
                    "flag": "HIGH" if m.get("is_out_of_range") else "NORMAL"
                })

    bundle = FHIRExporterService.generate_fhir_bundle(
        encounter=encounter,
        patient=patient,
        doctor=doctor,
        clinical_note=note,
        prescription_items=rx.items if rx else [],
        lab_tests=lab_obs,
        icd10_codes=icd_list,
        cpt_code=cpt_info
    )

    record_audit(
        db=db,
        user=current_user,
        action="EXPORT_HL7_FHIR_R4",
        resource_type="ENCOUNTER",
        resource_id=str(encounter_id),
        request=request,
        details={"bundle_id": bundle.get("id"), "resources_count": bundle.get("total")}
    )

    bundle_json_str = json.dumps(bundle, indent=2)
    filename = f"fhir_bundle_{encounter_id}.json"

    return Response(
        content=bundle_json_str,
        media_type="application/fhir+json",
        headers={
            "Content-Disposition": f"attachment; filename={filename}"
        }
    )


# =========================================================================
# CLINICAL DOT-PHRASES & DOCTOR MACROS
# =========================================================================

@router.get("/doctor/macros")
def list_doctor_macros(
    current_user: User = Depends(get_current_user)
):
    """
    Returns clinical macros and dot-phrases (.htn, .dm2, .normexam, etc.)
    available for clinical note generation.
    """
    macros = DoctorMacroService.get_macros_for_doctor(str(current_user.id))
    return {
        "doctor_id": str(current_user.id),
        "total_macros": len(macros),
        "macros": macros
    }


@router.post("/doctor/macros/expand")
def expand_doctor_macros(
    payload: MacroExpandRequest,
    current_user: User = Depends(get_current_user)
):
    """
    Expands dot-phrases within note text.
    """
    expanded = DoctorMacroService.expand_text_macros(payload.text)
    return {
        "original_text": payload.text,
        "expanded_text": expanded,
        "has_expanded": expanded != payload.text
    }

