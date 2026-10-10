import uuid
import json
import hashlib
from datetime import datetime, timezone
from typing import List, Optional, Dict, Any
from fastapi import APIRouter, Depends, HTTPException, status, BackgroundTasks, Request, Response
from sqlalchemy.orm import Session
from pydantic import BaseModel

from app.core.config import settings
from app.db.session import get_db
from app.db.models import Encounter, Transcript, ClinicalNote, Prescription, PrescriptionItem, Patient, User, AudioAsset
from app.schemas.clinical_note import ClinicalNoteResponse, ClinicalNoteUpdate
from app.core.security import get_current_user, record_audit, require_role
from app.services.transcription import get_transcription_service
from app.services.summarization import get_summarization_service
from app.services.pdf_export import PDFExportService
from app.workers.tasks import create_job, update_job, get_job

router = APIRouter(tags=["Clinical Notes & Transcripts"])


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
    encounter = db.query(Encounter).filter(Encounter.id == encounter_id).first()
    if not encounter:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Encounter not found")

    if current_user.role == "doctor" and encounter.doctor_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")

    # Consent check
    if encounter.consent_status != "granted":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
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
def get_job_status(job_id: str):
    job = get_job(job_id)
    if not job:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Job not found")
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
def generate_clinical_notes(
    encounter_id: uuid.UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    request: Request = None
):
    encounter = db.query(Encounter).filter(Encounter.id == encounter_id).first()
    if not encounter:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Encounter not found")

    if current_user.role == "doctor" and encounter.doctor_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")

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
