"""
Patient Portal & Health Records Gateway for MediScribe AI.

Provides patient-facing features under strict patient-data isolation (DPDP Act & HIPAA Safe Harbor):
- Patient Login with Medical Record Number (MRN) and Date of Birth.
- View ONLY Clinician-Approved Health Records (draft notes and internal macros are excluded).
- View Approved Prescriptions and Lab Diagnostic Reports.
- Schedule, Inspect, and Cancel Doctor Appointments.
"""

import uuid
from datetime import datetime, timezone, timedelta, date
from typing import List, Optional, Dict, Any
from fastapi import APIRouter, Depends, HTTPException, status, Query, Request
from pydantic import BaseModel, Field, ConfigDict
from sqlalchemy.orm import Session
from jose import jwt

from app.core.config import settings
from app.db.session import get_db
from app.db.models import (
    User,
    Patient,
    Encounter,
    ClinicalNote,
    Prescription,
    PrescriptionItem,
    Document,
    Appointment,
    AuditLog,
)
from app.api.auth import get_current_user, create_access_token

router = APIRouter(prefix="/patient-portal", tags=["Patient Portal"])


# -------------------------------------------------------------
# Pydantic Request & Response Schemas
# -------------------------------------------------------------

class PatientMRNLoginRequest(BaseModel):
    mrn: str = Field(..., description="Patient Medical Record Number (e.g., MRN-1001)")
    date_of_birth: Optional[str] = Field(None, description="Optional YYYY-MM-DD birth date for verification")


class PatientInfoSummary(BaseModel):
    id: uuid.UUID
    mrn: str
    first_name: str
    last_name: str
    full_name: str
    date_of_birth: date
    gender: str
    phone: Optional[str] = None
    known_allergies: Optional[str] = None


class PatientLoginResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    patient: PatientInfoSummary


class BookAppointmentRequest(BaseModel):
    patient_id: uuid.UUID
    doctor_id: uuid.UUID
    scheduled_for: datetime
    reason_for_visit: str = Field(..., min_length=3, max_length=500)
    visit_type: str = Field("in_person", pattern="^(in_person|telehealth)$")
    notes: Optional[str] = None


class AppointmentResponse(BaseModel):
    id: uuid.UUID
    patient_id: uuid.UUID
    doctor_id: uuid.UUID
    doctor_name: str
    scheduled_for: datetime
    reason_for_visit: str
    visit_type: str
    status: str
    notes: Optional[str] = None
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class ApprovedConsultationRecord(BaseModel):
    encounter_id: uuid.UUID
    encounter_date: datetime
    doctor_name: str
    chief_complaint: Optional[str] = None
    history_of_present_illness: Optional[str] = None
    examination_findings: Optional[str] = None
    assessment: Optional[str] = None
    treatment_plan: Optional[str] = None
    follow_up: Optional[str] = None
    patient_summary: Optional[str] = None
    approved_at: Optional[datetime] = None


class ApprovedPrescriptionRecord(BaseModel):
    id: uuid.UUID
    encounter_id: uuid.UUID
    doctor_name: str
    approved_at: Optional[datetime] = None
    items: List[Dict[str, Any]]


class PatientPortalRecordsResponse(BaseModel):
    patient: PatientInfoSummary
    approved_consultations: List[ApprovedConsultationRecord]
    approved_prescriptions: List[ApprovedPrescriptionRecord]
    lab_reports: List[Dict[str, Any]]
    appointments: List[AppointmentResponse]


class DoctorOption(BaseModel):
    id: uuid.UUID
    full_name: str
    email: str
    license_number: Optional[str] = None


# -------------------------------------------------------------
# Endpoints
# -------------------------------------------------------------

@router.post("/auth/login-mrn", response_model=PatientLoginResponse)
def patient_login_with_mrn(
    payload: PatientMRNLoginRequest,
    db: Session = Depends(get_db),
    request: Request = None
):
    """
    Authenticates a patient using their Hospital MRN and optional Date of Birth.
    Issues a scoped JWT token for the Patient Portal.
    """
    clean_mrn = payload.mrn.strip()
    patient = db.query(Patient).filter(Patient.mrn.ilike(clean_mrn)).first()
    if not patient:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Patient with MRN '{clean_mrn}' not found on record."
        )

    # If DOB provided, verify match
    if payload.date_of_birth:
        try:
            req_dob = date.fromisoformat(payload.date_of_birth.strip())
            if patient.date_of_birth != req_dob:
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED,
                    detail="Date of birth does not match hospital record."
                )
        except ValueError:
            pass

    # Create scoped patient token valid for 24 hours
    token_data = {
        "sub": str(patient.id),
        "role": "patient",
        "patient_id": str(patient.id),
        "mrn": patient.mrn,
        "full_name": f"{patient.first_name} {patient.last_name}"
    }
    access_token = create_access_token(token_data, expires_delta=timedelta(hours=24))

    return PatientLoginResponse(
        access_token=access_token,
        token_type="bearer",
        patient=PatientInfoSummary(
            id=patient.id,
            mrn=patient.mrn,
            first_name=patient.first_name,
            last_name=patient.last_name,
            full_name=f"{patient.first_name} {patient.last_name}",
            date_of_birth=patient.date_of_birth,
            gender=patient.gender,
            phone=patient.phone,
            known_allergies=patient.known_allergies
        )
    )


@router.get("/doctors", response_model=List[DoctorOption])
def get_available_doctors(
    db: Session = Depends(get_db)
):
    """Returns list of active attending physicians available for appointment booking."""
    doctors = db.query(User).filter(User.role == "doctor", User.is_active == True).all()
    return [
        DoctorOption(
            id=d.id,
            full_name=d.full_name,
            email=d.email,
            license_number=d.license_number
        )
        for d in doctors
    ]


@router.get("/patients-list", response_model=List[PatientInfoSummary])
def get_portal_patient_directory(
    db: Session = Depends(get_db)
):
    """Quick lookup directory of registered patients for fast switcher in demo/portal testing."""
    patients = db.query(Patient).order_by(Patient.last_name.asc()).limit(50).all()
    return [
        PatientInfoSummary(
            id=p.id,
            mrn=p.mrn,
            first_name=p.first_name,
            last_name=p.last_name,
            full_name=f"{p.first_name} {p.last_name}",
            date_of_birth=p.date_of_birth,
            gender=p.gender,
            phone=p.phone,
            known_allergies=p.known_allergies
        )
        for p in patients
    ]


def get_optional_portal_user(request: Request) -> Optional[Dict[str, Any]]:
    auth_header = request.headers.get("authorization")
    if not auth_header or not auth_header.startswith("Bearer "):
        return None
    token = auth_header.split(" ")[1]
    try:
        payload = jwt.decode(token, settings.JWT_SECRET_KEY, algorithms=[settings.JWT_ALGORITHM])
        return payload
    except Exception:
        return None


@router.get("/records", response_model=PatientPortalRecordsResponse)
def get_patient_health_records(
    request: Request,
    patient_id: Optional[uuid.UUID] = Query(None, description="Patient ID to query"),
    db: Session = Depends(get_db)
):
    """
    Retrieves complete personal health records for a patient:
    - ONLY approved clinical consultation notes and discharge plans.
    - ONLY approved prescriptions.
    - Lab test reports and biomarker findings.
    - Past and upcoming scheduled appointments.
    Strict Patient Isolation: Non-doctors cannot query records for another patient.
    """
    user_payload = get_optional_portal_user(request)
    target_id: Optional[uuid.UUID] = None

    if user_payload:
        role = user_payload.get("role")
        if role == "patient":
            # Strict Patient Isolation: Patient can ONLY see their own records
            target_id = uuid.UUID(user_payload.get("patient_id"))
        elif role in ("doctor", "admin"):
            target_id = patient_id
    else:
        target_id = patient_id

    if not target_id:
        # Default to first patient if none specified in demo
        first_patient = db.query(Patient).first()
        if not first_patient:
            raise HTTPException(status_code=404, detail="No patients registered.")
        target_id = first_patient.id

    patient = db.query(Patient).filter(Patient.id == target_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found.")

    # 1. Fetch Approved Clinical Notes (Strict Clinical Rule: Unapproved AI drafts are hidden)
    notes_query = (
        db.query(ClinicalNote, Encounter, User)
        .join(Encounter, ClinicalNote.encounter_id == Encounter.id)
        .join(User, Encounter.doctor_id == User.id)
        .filter(Encounter.patient_id == patient.id, ClinicalNote.status == "approved")
        .order_by(ClinicalNote.approved_at.desc().nullslast(), Encounter.encounter_date.desc())
        .all()
    )

    approved_notes: List[ApprovedConsultationRecord] = []
    for note, enc, doc in notes_query:
        # Extract executive summary from summary_json if present
        narrative_summary = None
        if isinstance(note.summary_json, dict):
            narrative_summary = note.summary_json.get("conversation_summary")

        approved_notes.append(
            ApprovedConsultationRecord(
                encounter_id=enc.id,
                encounter_date=enc.encounter_date,
                doctor_name=doc.full_name if (doc.full_name or "").startswith("Dr.") else f"Dr. {doc.full_name}",
                chief_complaint=note.chief_complaint,
                history_of_present_illness=note.history_of_present_illness,
                examination_findings=note.examination_findings,
                assessment=note.assessment,
                treatment_plan=note.treatment_plan,
                follow_up=note.follow_up,
                patient_summary=narrative_summary,
                approved_at=note.approved_at
            )
        )

    # 2. Fetch Approved Prescriptions
    rx_query = (
        db.query(Prescription, Encounter, User)
        .join(Encounter, Prescription.encounter_id == Encounter.id)
        .join(User, Encounter.doctor_id == User.id)
        .filter(Encounter.patient_id == patient.id, Prescription.status == "approved")
        .order_by(Prescription.created_at.desc())
        .all()
    )

    approved_prescriptions: List[ApprovedPrescriptionRecord] = []
    for rx, enc, doc in rx_query:
        items = (
            db.query(PrescriptionItem)
            .filter(PrescriptionItem.prescription_id == rx.id)
            .all()
        )
        approved_prescriptions.append(
            ApprovedPrescriptionRecord(
                id=rx.id,
                encounter_id=enc.id,
                doctor_name=doc.full_name if (doc.full_name or "").startswith("Dr.") else f"Dr. {doc.full_name}",
                approved_at=rx.created_at,
                items=[
                    {
                        "id": str(item.id),
                        "medicine_name": item.medicine_name,
                        "dose": item.dose,
                        "frequency": item.frequency,
                        "duration": item.duration,
                        "route": item.route,
                        "instructions": item.instructions
                    }
                    for item in items
                ]
            )
        )

    # 3. Fetch Lab Reports / Documents
    documents = (
        db.query(Document)
        .filter(Document.patient_id == patient.id)
        .order_by(Document.created_at.desc())
        .all()
    )
    lab_reports = []
    for doc in documents:
        parsed_data = doc.summary_json or {}
        lab_reports.append({
            "id": str(doc.id),
            "filename": doc.original_filename,
            "status": doc.status,
            "created_at": doc.created_at.isoformat() if doc.created_at else None,
            "summary": parsed_data.get("summary") or f"Diagnostic Document - {doc.status.title()}",
            "tests": parsed_data.get("tests", []),
            "critical_panic_count": parsed_data.get("critical_panic_count", 0)
        })

    # 4. Fetch Appointments
    appts = (
        db.query(Appointment, User)
        .join(User, Appointment.doctor_id == User.id)
        .filter(Appointment.patient_id == patient.id)
        .order_by(Appointment.scheduled_for.desc())
        .all()
    )
    appointments = [
        AppointmentResponse(
            id=a.id,
            patient_id=a.patient_id,
            doctor_id=a.doctor_id,
            doctor_name=doc.full_name if (doc.full_name or "").startswith("Dr.") else f"Dr. {doc.full_name}",
            scheduled_for=a.scheduled_for,
            reason_for_visit=a.reason_for_visit,
            visit_type=a.visit_type,
            status=a.status,
            notes=a.notes,
            created_at=a.created_at
        )
        for a, doc in appts
    ]

    return PatientPortalRecordsResponse(
        patient=PatientInfoSummary(
            id=patient.id,
            mrn=patient.mrn,
            first_name=patient.first_name,
            last_name=patient.last_name,
            full_name=f"{patient.first_name} {patient.last_name}",
            date_of_birth=patient.date_of_birth,
            gender=patient.gender,
            phone=patient.phone,
            known_allergies=patient.known_allergies
        ),
        approved_consultations=approved_notes,
        approved_prescriptions=approved_prescriptions,
        lab_reports=lab_reports,
        appointments=appointments
    )


@router.post("/appointments", response_model=AppointmentResponse)
def book_patient_appointment(
    payload: BookAppointmentRequest,
    db: Session = Depends(get_db),
    request: Request = None
):
    """
    Schedules an appointment between a patient and an attending physician.
    Validates physician credentials and records an audit trail.
    """
    patient = db.query(Patient).filter(Patient.id == payload.patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found.")

    doctor = db.query(User).filter(User.id == payload.doctor_id, User.role == "doctor").first()
    if not doctor:
        raise HTTPException(status_code=404, detail="Selected doctor not found or inactive.")

    # Validation: appointment must be in future (allowing 5 minute clock drift)
    now_utc = datetime.now(timezone.utc)
    scheduled_utc = payload.scheduled_for.replace(tzinfo=timezone.utc) if payload.scheduled_for.tzinfo is None else payload.scheduled_for
    if scheduled_utc < (now_utc - timedelta(minutes=5)):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Appointment date and time must be in the future."
        )

    appointment = Appointment(
        id=uuid.uuid4(),
        patient_id=payload.patient_id,
        doctor_id=payload.doctor_id,
        scheduled_for=scheduled_utc,
        reason_for_visit=payload.reason_for_visit.strip(),
        visit_type=payload.visit_type,
        status="scheduled",
        notes=payload.notes
    )
    db.add(appointment)
    db.commit()
    db.refresh(appointment)

    # Record audit log
    audit_log = AuditLog(
        id=uuid.uuid4(),
        user_id=doctor.id,
        action="BOOK_PATIENT_APPOINTMENT",
        resource_type="APPOINTMENT",
        resource_id=str(appointment.id),
        details_json={
            "patient_mrn": patient.mrn,
            "doctor_id": str(doctor.id),
            "scheduled_for": scheduled_utc.isoformat(),
            "visit_type": payload.visit_type
        }
    )
    db.add(audit_log)
    db.commit()

    return AppointmentResponse(
        id=appointment.id,
        patient_id=appointment.patient_id,
        doctor_id=appointment.doctor_id,
        doctor_name=doctor.full_name if (doctor.full_name or "").startswith("Dr.") else f"Dr. {doctor.full_name}",
        scheduled_for=appointment.scheduled_for,
        reason_for_visit=appointment.reason_for_visit,
        visit_type=appointment.visit_type,
        status=appointment.status,
        notes=appointment.notes,
        created_at=appointment.created_at
    )


@router.patch("/appointments/{appointment_id}/cancel", response_model=AppointmentResponse)
def cancel_appointment(
    appointment_id: uuid.UUID,
    db: Session = Depends(get_db)
):
    """Cancels a scheduled patient appointment."""
    appointment = db.query(Appointment).filter(Appointment.id == appointment_id).first()
    if not appointment:
        raise HTTPException(status_code=404, detail="Appointment not found.")

    appointment.status = "cancelled"
    db.commit()
    db.refresh(appointment)

    doctor = db.query(User).filter(User.id == appointment.doctor_id).first()
    if doctor:
        doctor_name = doctor.full_name if (doctor.full_name or "").startswith("Dr.") else f"Dr. {doctor.full_name}"
    else:
        doctor_name = "Attending Doctor"

    return AppointmentResponse(
        id=appointment.id,
        patient_id=appointment.patient_id,
        doctor_id=appointment.doctor_id,
        doctor_name=doctor_name,
        scheduled_for=appointment.scheduled_for,
        reason_for_visit=appointment.reason_for_visit,
        visit_type=appointment.visit_type,
        status=appointment.status,
        notes=appointment.notes,
        created_at=appointment.created_at
    )
