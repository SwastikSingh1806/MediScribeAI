import uuid
from datetime import datetime, timezone
from typing import List
from fastapi import APIRouter, Depends, HTTPException, status, Request
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.db.models import User, Patient, Encounter, ClinicalNote
from app.schemas.encounter import EncounterCreate, EncounterResponse, ConsentUpdate, DashboardStats
from app.core.security import get_current_user, record_audit

router = APIRouter(prefix="/encounters", tags=["Encounters"])


@router.get("/dashboard/stats", response_model=DashboardStats)
def get_dashboard_stats(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    query = db.query(Encounter)
    if current_user.role == "doctor":
        query = query.filter(Encounter.doctor_id == current_user.id)

    total_encounters = query.count()
    active_encounters = query.filter(Encounter.status.in_(["scheduled", "in_progress"])).count()
    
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

    # Recent encounters with patient name
    recent = query.order_by(Encounter.encounter_date.desc()).limit(10).all()
    recent_list = []
    for enc in recent:
        p = db.query(Patient).filter(Patient.id == enc.patient_id).first()
        recent_list.append({
            "id": str(enc.id),
            "patient_id": str(enc.patient_id),
            "patient_name": f"{p.first_name} {p.last_name}" if p else "Unknown",
            "mrn": p.mrn if p else "N/A",
            "encounter_date": enc.encounter_date.isoformat(),
            "consent_status": enc.consent_status,
            "status": enc.status
        })

    return DashboardStats(
        active_encounters_count=active_encounters,
        draft_notes_count=draft_notes_count,
        total_patients_count=patients_count,
        recent_encounters=recent_list
    )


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
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    request: Request = None
):
    # Verify patient existence & ownership
    patient = db.query(Patient).filter(Patient.id == data.patient_id).first()
    if not patient:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Patient not found")

    if current_user.role == "doctor" and patient.assigned_doctor_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: Cannot start consultation for another doctor's patient"
        )

    encounter = Encounter(
        id=uuid.uuid4(),
        patient_id=data.patient_id,
        doctor_id=current_user.id,
        encounter_date=datetime.now(timezone.utc),
        consent_status="pending",
        status="in_progress"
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
        details={"patient_id": str(patient.id), "doctor_id": str(current_user.id)}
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

    encounter.consent_status = consent_data.consent_status
    encounter.consent_timestamp = datetime.now(timezone.utc) if consent_data.consent_status == "granted" else None
    db.commit()
    db.refresh(encounter)

    record_audit(
        db=db,
        user=current_user,
        action="UPDATE_CONSENT",
        resource_type="ENCOUNTER",
        resource_id=str(encounter.id),
        request=request,
        details={"consent_status": encounter.consent_status}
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

    # Clean up audio assets from disk
    from app.db.models import AudioAsset
    from app.core.config import settings
    import os

    audio_assets = db.query(AudioAsset).filter(AudioAsset.encounter_id == encounter_id).all()
    for a in audio_assets:
        f_path = os.path.join(settings.STORAGE_DIR, a.storage_key)
        if os.path.exists(f_path):
            try:
                os.remove(f_path)
            except Exception:
                pass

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
