import uuid
from datetime import datetime, timezone
from typing import List, Optional, Dict, Any
from fastapi import APIRouter, Depends, HTTPException, status, Request, Response
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.db.models import User, Patient, Encounter, ClinicalNote, AudioAsset, Transcript, Prescription
from app.schemas.encounter import (
    EncounterCreate,
    EncounterResponse,
    ConsentUpdate,
    DashboardStats,
    DashboardSummaryResponse
)
from app.core.security import get_current_user, record_audit

router = APIRouter(prefix="/encounters", tags=["Encounters"])


class EncounterStatusUpdate(BaseModel):
    status: str


def _enrich_encounter_dict(enc: Encounter, db: Session) -> dict:
    p = db.query(Patient).filter(Patient.id == enc.patient_id).first()
    doc = db.query(User).filter(User.id == enc.doctor_id).first()
    note = db.query(ClinicalNote).filter(ClinicalNote.encounter_id == enc.id).order_by(ClinicalNote.version.desc()).first()
    
    age = None
    if p and p.date_of_birth:
        today = datetime.now(timezone.utc).date()
        age = today.year - p.date_of_birth.year - ((today.month, today.day) < (p.date_of_birth.month, p.date_of_birth.day))
    
    effective_status = enc.status
    if note and note.status == "draft":
        effective_status = "needs_review"
    elif note and note.status == "approved" or enc.status == "completed":
        effective_status = "approved"

    return {
        "id": str(enc.id),
        "patient_id": str(enc.patient_id),
        "doctor_id": str(enc.doctor_id),
        "patient_name": f"{p.first_name} {p.last_name}" if p else "Unknown",
        "mrn": p.mrn if p else "N/A",
        "patient_age": age,
        "patient_gender": p.gender if p else "Unknown",
        "reason_for_visit": note.chief_complaint if (note and note.chief_complaint) else "Routine Clinical Review",
        "doctor_name": doc.full_name if doc else "Assigned Physician",
        "encounter_date": enc.encounter_date.isoformat(),
        "consent_status": enc.consent_status,
        "status": enc.status,
        "effective_status": effective_status,
        "note_status": note.status if note else None,
        "started_at": enc.started_at.isoformat() if enc.started_at else None,
        "ended_at": enc.ended_at.isoformat() if enc.ended_at else None,
    }


@router.get("/dashboard/stats", response_model=DashboardStats)
def get_dashboard_stats(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    query = db.query(Encounter)
    if current_user.role == "doctor":
        query = query.filter(Encounter.doctor_id == current_user.id)

    active_encounters = query.filter(Encounter.status.in_(["scheduled", "awaiting_consent", "ready_to_record", "recording", "in_progress"])).count()
    
    # Draft notes count
    notes_query = db.query(ClinicalNote).join(Encounter, ClinicalNote.encounter_id == Encounter.id)
    if current_user.role == "doctor":
        notes_query = notes_query.filter(Encounter.doctor_id == current_user.id)
    draft_notes_count = notes_query.filter(ClinicalNote.status == "draft").count()

    # Patients count
    p_query = db.query(Patient)
    if current_user.role == "doctor":
        p_query = p_query.filter(Patient.assigned_doctor_id == current_user.id)
    patients_count = p_query.count()

    # Recent encounters with full patient context
    recent = query.order_by(Encounter.encounter_date.desc()).limit(20).all()
    recent_list = [_enrich_encounter_dict(enc, db) for enc in recent]

    return DashboardStats(
        active_encounters_count=active_encounters,
        draft_notes_count=draft_notes_count,
        total_patients_count=patients_count,
        recent_encounters=recent_list
    )


@router.get("/dashboard/summary", response_model=DashboardSummaryResponse)
def get_dashboard_summary(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Part 1 Bug 3: Real computed consultation duration from completed encounters.
    Never invents statistics. If < 2 completed records exist, returns 'Not enough data yet'.
    """
    query = db.query(Encounter)
    if current_user.role == "doctor":
        query = query.filter(Encounter.doctor_id == current_user.id)

    active_encounters = query.filter(Encounter.status.in_(["scheduled", "awaiting_consent", "ready_to_record", "recording", "in_progress"])).count()

    notes_query = db.query(ClinicalNote).join(Encounter, ClinicalNote.encounter_id == Encounter.id)
    if current_user.role == "doctor":
        notes_query = notes_query.filter(Encounter.doctor_id == current_user.id)
    draft_notes_count = notes_query.filter(ClinicalNote.status == "draft").count()

    p_query = db.query(Patient)
    if current_user.role == "doctor":
        p_query = p_query.filter(Patient.assigned_doctor_id == current_user.id)
    patients_count = p_query.count()

    # Compute duration from completed encounters
    completed_encounters = query.filter(Encounter.status == "completed").all()
    durations = []
    for enc in completed_encounters:
        if enc.started_at and enc.ended_at:
            dur = (enc.ended_at - enc.started_at).total_seconds() / 60.0
            if dur > 0:
                durations.append(dur)
        else:
            audio = db.query(AudioAsset).filter(AudioAsset.encounter_id == enc.id).first()
            if audio and audio.duration_seconds:
                durations.append(float(audio.duration_seconds) / 60.0)

    if len(durations) >= 2:
        avg_time = round(sum(durations) / len(durations), 1)
        has_enough = True
        msg = None
    else:
        avg_time = None
        has_enough = False
        msg = "Not enough data yet"

    recent = query.order_by(Encounter.encounter_date.desc()).limit(50).all()
    recent_list = [_enrich_encounter_dict(enc, db) for enc in recent]

    return DashboardSummaryResponse(
        active_encounters_count=active_encounters,
        draft_notes_count=draft_notes_count,
        total_patients_count=patients_count,
        avg_consultation_time_minutes=avg_time,
        has_enough_data=has_enough,
        message=msg,
        recent_encounters=recent_list
    )


@router.get("/history", response_model=List[Dict[str, Any]])
def get_consultation_history(
    patient_id: Optional[uuid.UUID] = None,
    limit: int = 50,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Retrieves full consultation history with audio metadata, transcript text,
    clinical SOAP notes, and executive summaries to hear and see past consultations.
    """
    query = db.query(Encounter)
    if current_user.role == "doctor":
        query = query.filter(Encounter.doctor_id == current_user.id)
    if patient_id:
        query = query.filter(Encounter.patient_id == patient_id)

    encounters = query.order_by(Encounter.encounter_date.desc()).limit(limit).all()
    history_items = []

    for enc in encounters:
        p = db.query(Patient).filter(Patient.id == enc.patient_id).first()
        doc = db.query(User).filter(User.id == enc.doctor_id).first()

        # Audio Asset
        audio = db.query(AudioAsset).filter(AudioAsset.encounter_id == enc.id).order_by(AudioAsset.created_at.desc()).first()

        # Current or latest transcript
        transcript = db.query(Transcript).filter(Transcript.encounter_id == enc.id, Transcript.is_current == True).order_by(Transcript.version.desc()).first()
        if not transcript:
            transcript = db.query(Transcript).filter(Transcript.encounter_id == enc.id).order_by(Transcript.version.desc()).first()

        # Clinical Note
        note = db.query(ClinicalNote).filter(ClinicalNote.encounter_id == enc.id).order_by(ClinicalNote.version.desc()).first()

        # Prescriptions
        rxs = db.query(Prescription).filter(Prescription.encounter_id == enc.id).order_by(Prescription.version.desc()).first()
        rx_items = []
        if rxs:
            for item in rxs.items:
                rx_items.append({
                    "medicine_name": item.medicine_name,
                    "dose": item.dose,
                    "frequency": item.frequency,
                    "duration": item.duration,
                    "instructions": item.instructions
                })

        # Executive conversation summary
        conversation_summary = None
        if note and note.summary_json and isinstance(note.summary_json, dict):
            conversation_summary = note.summary_json.get("conversation_summary")
        if not conversation_summary and note and note.assessment:
            conversation_summary = note.assessment

        history_items.append({
            "encounter_id": str(enc.id),
            "patient_id": str(enc.patient_id),
            "patient_name": f"{p.first_name} {p.last_name}" if p else "Unknown",
            "mrn": p.mrn if p else "N/A",
            "doctor_name": doc.full_name if doc else "Attending Physician",
            "encounter_date": enc.encounter_date.isoformat(),
            "status": enc.status,
            "consent_status": enc.consent_status,
            "has_audio": bool(audio),
            "audio_asset_id": str(audio.id) if audio else None,
            "duration_seconds": float(audio.duration_seconds) if audio and audio.duration_seconds else None,
            "audio_filename": audio.original_filename if audio else None,
            "has_transcript": bool(transcript and transcript.raw_text),
            "transcript_raw": transcript.raw_text if transcript else None,
            "transcript_segments": transcript.segments_json if transcript and transcript.segments_json else [],
            "has_note": bool(note),
            "chief_complaint": note.chief_complaint if note else None,
            "history_of_present_illness": note.history_of_present_illness if note else None,
            "examination_findings": note.examination_findings if note else None,
            "assessment": note.assessment if note else None,
            "treatment_plan": note.treatment_plan if note else None,
            "follow_up": note.follow_up if note else None,
            "conversation_summary": conversation_summary,
            "note_status": note.status if note else None,
            "note_version": note.version if note else None,
            "prescriptions": rx_items
        })

    return history_items


@router.get("", response_model=List[EncounterResponse])
def list_encounters(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    query = db.query(Encounter)
    if current_user.role == "doctor":
        query = query.filter(Encounter.doctor_id == current_user.id)
    return query.order_by(Encounter.encounter_date.desc()).all()


@router.post("", response_model=EncounterResponse, status_code=status.HTTP_201_CREATED)
def create_encounter(
    data: EncounterCreate,
    response: Response = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    request: Request = None
):
    # Part 1 Bug 1: Idempotency Key check - return existing row on duplicate
    if data.idempotency_key:
        existing = db.query(Encounter).filter(Encounter.idempotency_key == data.idempotency_key).first()
        if existing:
            if response:
                response.status_code = status.HTTP_200_OK
            return existing

    # Verify patient existence & ownership
    patient = db.query(Patient).filter(Patient.id == data.patient_id).first()
    if not patient:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Patient not found")

    if current_user.role == "doctor" and patient.assigned_doctor_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: Cannot start consultation for another doctor's patient"
        )

    # Part 1 Bug 2: Initial status must be 'awaiting_consent' when consent is pending
    encounter = Encounter(
        id=uuid.uuid4(),
        patient_id=data.patient_id,
        doctor_id=current_user.id,
        encounter_date=datetime.now(timezone.utc),
        consent_status="pending",
        status="awaiting_consent",
        idempotency_key=data.idempotency_key
    )
    db.add(encounter)
    db.commit()
    db.refresh(encounter)

    record_audit(
        db=db,
        user=current_user,
        action="CREATE_ENCOUNTER",
        resource_type="ENCOUNTER",
        resource_id=str(encounter.id),
        request=request,
        details={"patient_id": str(patient.id), "doctor_id": str(current_user.id), "idempotency_key": data.idempotency_key}
    )

    return encounter


@router.get("/{encounter_id}", response_model=EncounterResponse)
def get_encounter(
    encounter_id: uuid.UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    encounter = db.query(Encounter).filter(Encounter.id == encounter_id).first()
    if not encounter:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Encounter not found")

    if current_user.role == "doctor" and encounter.doctor_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: You cannot access another doctor's consultation encounter"
        )

    return encounter


@router.post("/{encounter_id}/consent", response_model=EncounterResponse)
def update_consent(
    encounter_id: uuid.UUID,
    consent_data: ConsentUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    request: Request = None
):
    if consent_data.consent_status not in ["granted", "revoked"]:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Consent status must be 'granted' or 'revoked'"
        )

    encounter = db.query(Encounter).filter(Encounter.id == encounter_id).first()
    if not encounter:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Encounter not found")

    if current_user.role == "doctor" and encounter.doctor_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")

    if consent_data.consent_status == "granted":
        encounter.consent_status = "granted"
        encounter.consent_timestamp = datetime.now(timezone.utc)
        if encounter.status == "awaiting_consent":
            encounter.status = "ready_to_record"
    else:
        encounter.consent_status = "revoked"
        encounter.consent_timestamp = None
        if encounter.status in ["ready_to_record", "recording", "in_progress"]:
            encounter.status = "awaiting_consent"

    db.commit()
    db.refresh(encounter)

    record_audit(
        db=db,
        user=current_user,
        action="UPDATE_CONSENT",
        resource_type="ENCOUNTER",
        resource_id=str(encounter.id),
        request=request,
        details={"consent_status": encounter.consent_status, "status": encounter.status}
    )

    return encounter


@router.patch("/{encounter_id}/status", response_model=EncounterResponse)
def update_encounter_status(
    encounter_id: uuid.UUID,
    status_data: EncounterStatusUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    request: Request = None
):
    """
    Part 1 Bug 2: Enforce consent-gated status transitions.
    Returns 409 Conflict if advancing to recording or in_progress without granted consent.
    """
    encounter = db.query(Encounter).filter(Encounter.id == encounter_id).first()
    if not encounter:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Encounter not found")

    if current_user.role == "doctor" and encounter.doctor_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")

    new_status = status_data.status.strip().lower()
    allowed_statuses = [
        "scheduled", "awaiting_consent", "ready_to_record", "recording",
        "in_progress", "completed", "cancelled", "failed"
    ]
    if new_status not in allowed_statuses:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid encounter status. Allowed values: {allowed_statuses}"
        )

    # Consent gate enforcement
    if new_status in ["recording", "in_progress"] and encounter.consent_status != "granted":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Cannot transition to recording or in_progress: informed patient consent is not granted."
        )

    now = datetime.now(timezone.utc)
    if new_status in ["recording", "in_progress"] and not encounter.started_at:
        encounter.started_at = now
    elif new_status == "completed" and not encounter.ended_at:
        encounter.ended_at = now

    encounter.status = new_status
    db.commit()
    db.refresh(encounter)

    record_audit(
        db=db,
        user=current_user,
        action="UPDATE_ENCOUNTER_STATUS",
        resource_type="ENCOUNTER",
        resource_id=str(encounter.id),
        request=request,
        details={"status": new_status}
    )

    return encounter


@router.delete("/{encounter_id}", status_code=status.HTTP_200_OK)
def delete_encounter(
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

    # Clean up audio assets from storage (local or Supabase)
    from app.services.storage import get_storage_service
    storage_svc = get_storage_service()

    audio_assets = db.query(AudioAsset).filter(AudioAsset.encounter_id == encounter_id).all()
    for a in audio_assets:
        storage_svc.delete_file("audio", a.storage_key)

    db.delete(encounter)
    db.commit()

    record_audit(
        db=db,
        user=current_user,
        action="DELETE_ENCOUNTER_DATA",
        resource_type="ENCOUNTER",
        resource_id=str(encounter_id),
        request=request,
        details={"deleted_by": str(current_user.id)}
    )

    return {"message": "Encounter and all associated records securely purged.", "id": str(encounter_id)}
