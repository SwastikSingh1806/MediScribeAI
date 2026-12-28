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
from jose import JWTError, jwt

from app.core.config import settings
from app.core.security import (
    oauth2_scheme,
    check_rate_limit,
    record_audit,
    require_role,
    revoke_token_jti,
    is_token_jti_revoked,
)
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

router = APIRouter(prefix="/patient-portal", tags=["Patient Portal"])


# -------------------------------------------------------------
# Pydantic Request & Response Schemas
# -------------------------------------------------------------

class PatientMRNLoginRequest(BaseModel):
    mrn: str = Field(..., min_length=1, description="Patient Medical Record Number (e.g., MRN-1001)")
    date_of_birth: str = Field(..., description="YYYY-MM-DD birth date for verification")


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

def _create_patient_access_token(data: Dict[str, Any], expires_delta: timedelta) -> str:
    to_encode = data.copy()
    expire = datetime.now(timezone.utc) + expires_delta
    to_encode.update({"exp": expire, "jti": str(uuid.uuid4()), "type": "patient_access"})
    return jwt.encode(to_encode, settings.JWT_SECRET_KEY, algorithm=settings.JWT_ALGORITHM)


def require_portal_actor(
    token: str = Depends(oauth2_scheme),
    db: Session = Depends(get_db)
) -> Dict[str, Any]:
    """
    Requires a valid Bearer JWT from either:
    - a patient portal session (type='patient_access', role='patient'), OR
    - an active staff session (type='access', role in ['doctor', 'admin']).
    """
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate credentials",
        headers={"WWW-Authenticate": "Bearer"},
    )
    try:
        payload = jwt.decode(token, settings.JWT_SECRET_KEY, algorithms=[settings.JWT_ALGORITHM])
    except JWTError:
        raise credentials_exception

    if is_token_jti_revoked(payload.get("jti")):
        raise credentials_exception

    token_type = payload.get("type")
    role = payload.get("role")

    if token_type == "patient_access" and role == "patient":
        patient_id_str = payload.get("patient_id")
        if not patient_id_str:
            raise credentials_exception
        try:
            patient_uuid = uuid.UUID(patient_id_str)
        except ValueError:
            raise credentials_exception
        patient = db.query(Patient).filter(Patient.id == patient_uuid).first()
        if not patient:
            raise credentials_exception
        return {"role": "patient", "patient_id": patient.id, "patient_mrn": patient.mrn, "user": None}

    if token_type == "access" and role in ("doctor", "admin"):
        user_id_str = payload.get("sub")
        if not user_id_str:
            raise credentials_exception
        try:
            user_uuid = uuid.UUID(user_id_str)
        except ValueError:
            raise credentials_exception
        user = db.query(User).filter(User.id == user_uuid, User.is_active == True).first()
        if not user or user.role not in ("doctor", "admin"):
            raise credentials_exception
        return {"role": user.role, "patient_id": None, "patient_mrn": None, "user": user}

    raise credentials_exception


@router.post("/auth/login-mrn", response_model=PatientLoginResponse)
def patient_login_with_mrn(
    payload: PatientMRNLoginRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    """
    Authenticates a patient using their Hospital MRN and Date of Birth.
    Issues a scoped JWT token (type='patient_access') for the Patient Portal.
    """
    ip = request.client.host if request and request.client else "127.0.0.1"
    check_rate_limit(f"portal_login:{ip}", max_requests=10, window_seconds=60)

    clean_mrn = payload.mrn.strip()
    try:
        req_dob = date.fromisoformat(payload.date_of_birth.strip())
    except ValueError:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid date_of_birth format. Expected YYYY-MM-DD."
        )

    patient = db.query(Patient).filter(Patient.mrn.ilike(clean_mrn)).first()
    if not patient or patient.date_of_birth != req_dob:
        record_audit(
            db=db,
            user=None,
            action="PORTAL_LOGIN_FAILED",
            resource_type="PATIENT",
            resource_id=clean_mrn,
            request=request,
            details={"reason": "Invalid MRN or date of birth"}
        )
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid MRN or date of birth."
        )

    # Create scoped patient token valid for 24 hours (cannot be used on staff endpoints)
    token_data = {
        "sub": str(patient.id),
        "role": "patient",
        "patient_id": str(patient.id),
        "mrn": patient.mrn,
        "full_name": f"{patient.first_name} {patient.last_name}"
    }
    access_token = _create_patient_access_token(token_data, expires_delta=timedelta(hours=24))

    record_audit(
        db=db,
        user=None,
        action="PORTAL_LOGIN_SUCCESS",
        resource_type="PATIENT",
        resource_id=str(patient.id),
        request=request,
        details={"patient_mrn": patient.mrn}
    )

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
    actor: Dict[str, Any] = Depends(require_portal_actor),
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
    current_user: User = Depends(require_role(["doctor", "admin"])),
    db: Session = Depends(get_db)
):
    """Returns registered patients visible to the authenticated doctor (assigned only) or admin."""
    query = db.query(Patient)
    if current_user.role == "doctor":
        query = query.filter(Patient.assigned_doctor_id == current_user.id)
    patients = query.order_by(Patient.last_name.asc()).limit(50).all()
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


@router.get("/records", response_model=PatientPortalRecordsResponse)
def get_patient_health_records(
    request: Request,
    patient_id: Optional[uuid.UUID] = Query(None, description="Patient ID to query (required for doctor/admin)"),
    actor: Dict[str, Any] = Depends(require_portal_actor),
    db: Session = Depends(get_db)
):
    """
    Retrieves complete personal health records for a patient:
    - ONLY approved clinical consultation notes and discharge plans.
    - ONLY approved prescriptions.
    - Lab test reports and biomarker findings.
    - Past and upcoming scheduled appointments.
    Strict Isolation: Patients can only read their own records; doctors only their assigned patients.
    """
    role = actor["role"]
    if role == "patient":
        if patient_id is not None and patient_id != actor["patient_id"]:
            record_audit(
                db=db,
                user=None,
                action="PORTAL_ACCESS_DENIED",
                resource_type="PATIENT",
                resource_id=str(patient_id),
                request=request,
                details={"reason": "Patient attempted cross-patient access", "actor_mrn": actor["patient_mrn"]}
            )
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied: Patients can only view their own records."
            )
        target_id = actor["patient_id"]
    else:
        if patient_id is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Query parameter 'patient_id' is required for doctor and admin requests."
            )
        target_id = patient_id

    patient = db.query(Patient).filter(Patient.id == target_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found.")

    if role == "doctor" and patient.assigned_doctor_id != actor["user"].id:
        record_audit(
            db=db,
            user=actor["user"],
            action="PORTAL_ACCESS_DENIED",
            resource_type="PATIENT",
            resource_id=str(patient.id),
            request=request,
            details={"reason": "Doctor not assigned to patient"}
        )
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access denied: You are not the assigned physician for this patient."
        )

    if role == "admin":
        if not getattr(actor["user"], "can_access_clinical_records", False):
            record_audit(
                db=db,
                user=actor["user"],
                action="ADMIN_CLINICAL_ACCESS_DENIED",
                resource_type="PATIENT",
                resource_id=str(patient.id),
                request=request,
                details={"reason": "Administrator lacks explicit clinical record access permission"}
            )
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied: Administrators require explicit clinical record access permission."
            )
        record_audit(
            db=db,
            user=actor["user"],
            action="ADMIN_CLINICAL_RECORD_ACCESS",
            resource_type="PATIENT",
            resource_id=str(patient.id),
            request=request,
            details={"patient_mrn": patient.mrn}
        )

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
    request: Request,
    actor: Dict[str, Any] = Depends(require_portal_actor),
    db: Session = Depends(get_db),
):
    """
    Schedules an appointment between a patient and an attending physician.
    Requires authenticated patient (self only), assigned doctor, or admin.
    """
    role = actor["role"]
    if role == "patient" and payload.patient_id != actor["patient_id"]:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access denied: Patients can only book appointments for themselves."
        )

    patient = db.query(Patient).filter(Patient.id == payload.patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found.")

    if role == "doctor" and patient.assigned_doctor_id != actor["user"].id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access denied: You are not the assigned physician for this patient."
        )

    doctor = db.query(User).filter(User.id == payload.doctor_id, User.role == "doctor", User.is_active == True).first()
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

    # Record audit log attributed to the actual caller
    record_audit(
        db=db,
        user=actor["user"],
        action="BOOK_PATIENT_APPOINTMENT",
        resource_type="APPOINTMENT",
        resource_id=str(appointment.id),
        request=request,
        details={
            "actor_role": role,
            "patient_mrn": patient.mrn,
            "doctor_id": str(doctor.id),
            "scheduled_for": scheduled_utc.isoformat(),
            "visit_type": payload.visit_type
        }
    )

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
    request: Request,
    actor: Dict[str, Any] = Depends(require_portal_actor),
    db: Session = Depends(get_db)
):
    """Cancels a scheduled patient appointment. Authorized for the patient, assigned doctor, or admin."""
    appointment = db.query(Appointment).filter(Appointment.id == appointment_id).first()
    if not appointment:
        raise HTTPException(status_code=404, detail="Appointment not found.")

    role = actor["role"]
    if role == "patient" and appointment.patient_id != actor["patient_id"]:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access denied: Patients can only cancel their own appointments."
        )
    if role == "doctor":
        patient = db.query(Patient).filter(Patient.id == appointment.patient_id).first()
        is_appt_doctor = appointment.doctor_id == actor["user"].id
        is_assigned_doctor = patient is not None and patient.assigned_doctor_id == actor["user"].id
        if not (is_appt_doctor or is_assigned_doctor):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access denied: You are not authorized to cancel this appointment."
            )

    appointment.status = "cancelled"
    db.commit()
    db.refresh(appointment)

    record_audit(
        db=db,
        user=actor["user"],
        action="CANCEL_PATIENT_APPOINTMENT",
        resource_type="APPOINTMENT",
        resource_id=str(appointment.id),
        request=request,
        details={"actor_role": role, "patient_id": str(appointment.patient_id)}
    )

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


# -------------------------------------------------------------
# Patient Email/Phone + Password Auth, Onboarding & Profile
# -------------------------------------------------------------

import secrets as _secrets
import time as _time
from sqlalchemy import or_ as _or
from app.core.security import get_password_hash, verify_password

_PATIENT_RESET_TOKENS: Dict[str, Dict[str, Any]] = {}


def _is_non_prod_env() -> bool:
    return (settings.ENVIRONMENT or "development").lower().strip() in ("development", "dev", "local", "test", "testing")


class PatientPasswordLoginRequest(BaseModel):
    identifier: str = Field(..., min_length=3, max_length=255, description="Registered email or phone number")
    password: str = Field(..., min_length=1, max_length=128)
    remember_me: bool = False


class PatientRegisterRequest(BaseModel):
    first_name: str = Field(..., min_length=1, max_length=128)
    last_name: str = Field(..., min_length=1, max_length=128)
    email: str = Field(..., min_length=5, max_length=255)
    phone: Optional[str] = Field(None, max_length=32)
    date_of_birth: str = Field(..., description="YYYY-MM-DD")
    gender: str = Field("other", max_length=32)
    password: str = Field(..., min_length=8, max_length=128)


class PatientProfileUpdateRequest(BaseModel):
    email: Optional[str] = Field(None, max_length=255)
    phone: Optional[str] = Field(None, max_length=32)
    emergency_contact: Optional[str] = Field(None, max_length=128)
    new_password: Optional[str] = Field(None, min_length=8, max_length=128)


class PatientForgotPasswordRequest(BaseModel):
    identifier: str = Field(..., min_length=3, max_length=255)


class PatientResetPasswordRequest(BaseModel):
    token: str = Field(..., min_length=10)
    new_password: str = Field(..., min_length=8, max_length=128)


def _patient_summary(patient: Patient) -> PatientInfoSummary:
    return PatientInfoSummary(
        id=patient.id,
        mrn=patient.mrn,
        first_name=patient.first_name,
        last_name=patient.last_name,
        full_name=f"{patient.first_name} {patient.last_name}",
        date_of_birth=patient.date_of_birth,
        gender=patient.gender,
        phone=patient.phone,
        known_allergies=patient.known_allergies,
    )


@router.post("/auth/register", response_model=PatientLoginResponse, status_code=status.HTTP_201_CREATED)
def register_patient_account(
    payload: PatientRegisterRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    ip = request.client.host if request and request.client else "127.0.0.1"
    check_rate_limit(f"patient_register:{ip}", max_requests=10, window_seconds=300)

    clean_email = payload.email.strip().lower()
    if "@" not in clean_email:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Please enter a valid email address.")

    try:
        dob = date.fromisoformat(payload.date_of_birth.strip())
    except ValueError:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid date_of_birth format. Expected YYYY-MM-DD.")

    if db.query(Patient).filter(Patient.email.ilike(clean_email)).first():
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="A patient account with this email already exists.")

    mrn = f"MRN-{_secrets.randbelow(900000) + 100000}"
    while db.query(Patient).filter(Patient.mrn == mrn).first():
        mrn = f"MRN-{_secrets.randbelow(900000) + 100000}"

    patient = Patient(
        id=uuid.uuid4(),
        assigned_doctor_id=None,
        mrn=mrn,
        first_name=payload.first_name.strip(),
        last_name=payload.last_name.strip(),
        date_of_birth=dob,
        gender=payload.gender.strip().lower() or "other",
        phone=payload.phone.strip() if payload.phone else None,
        email=clean_email,
        hashed_password=get_password_hash(payload.password),
        notifications_json=[
            {
                "id": str(uuid.uuid4()),
                "title": "Welcome to MediScribe AI Patient Portal",
                "message": f"Your personal health account ({mrn}) is ready.",
                "created_at": datetime.now(timezone.utc).isoformat(),
                "read": False,
            }
        ],
        is_synthetic=True,
    )
    db.add(patient)
    db.commit()
    db.refresh(patient)

    token = _create_patient_access_token(
        {
            "sub": str(patient.id),
            "role": "patient",
            "patient_id": str(patient.id),
            "mrn": patient.mrn,
            "full_name": f"{patient.first_name} {patient.last_name}",
        },
        expires_delta=timedelta(hours=24),
    )

    record_audit(
        db=db,
        user=None,
        action="PATIENT_REGISTERED",
        resource_type="PATIENT",
        resource_id=str(patient.id),
        request=request,
        details={"patient_mrn": patient.mrn, "email": clean_email},
    )

    return PatientLoginResponse(access_token=token, token_type="bearer", patient=_patient_summary(patient))


@router.post("/auth/login", response_model=PatientLoginResponse)
def patient_login_with_password(
    payload: PatientPasswordLoginRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    ip = request.client.host if request and request.client else "127.0.0.1"
    check_rate_limit(f"patient_login:{ip}", max_requests=10, window_seconds=60)

    ident = payload.identifier.strip()
    patient = db.query(Patient).filter(
        _or(Patient.email.ilike(ident), Patient.phone == ident)
    ).first()

    if not patient or not patient.hashed_password or not verify_password(payload.password, patient.hashed_password):
        record_audit(
            db=db,
            user=None,
            action="PATIENT_LOGIN_FAILED",
            resource_type="PATIENT",
            resource_id=ident,
            request=request,
            details={"reason": "Invalid credentials"},
        )
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email/phone or password.",
        )

    ttl = timedelta(days=30) if payload.remember_me else timedelta(hours=24)
    token = _create_patient_access_token(
        {
            "sub": str(patient.id),
            "role": "patient",
            "patient_id": str(patient.id),
            "mrn": patient.mrn,
            "full_name": f"{patient.first_name} {patient.last_name}",
        },
        expires_delta=ttl,
    )
    record_audit(
        db=db,
        user=None,
        action="PATIENT_LOGIN_SUCCESS",
        resource_type="PATIENT",
        resource_id=str(patient.id),
        request=request,
        details={"patient_mrn": patient.mrn, "remember_me": payload.remember_me},
    )
    return PatientLoginResponse(access_token=token, token_type="bearer", patient=_patient_summary(patient))


@router.post("/auth/forgot-password")
def patient_forgot_password(
    payload: PatientForgotPasswordRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    ip = request.client.host if request and request.client else "127.0.0.1"
    check_rate_limit(f"patient_forgot:{ip}", max_requests=10, window_seconds=300)

    now = _time.time()
    for k in [k for k, v in _PATIENT_RESET_TOKENS.items() if v["expires_at"] <= now]:
        _PATIENT_RESET_TOKENS.pop(k, None)

    ident = payload.identifier.strip()
    patient = db.query(Patient).filter(
        _or(Patient.email.ilike(ident), Patient.phone == ident)
    ).first()
    dev_token = None
    if patient:
        tok = _secrets.token_urlsafe(24)
        _PATIENT_RESET_TOKENS[tok] = {"patient_id": str(patient.id), "expires_at": now + 900}
        if _is_non_prod_env():
            dev_token = tok

    resp: Dict[str, Any] = {
        "message": "If a patient account matches those details, reset instructions have been issued."
    }
    if dev_token:
        resp["dev_reset_token"] = dev_token
    return resp


@router.post("/auth/reset-password")
def patient_reset_password(
    payload: PatientResetPasswordRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    now = _time.time()
    entry = _PATIENT_RESET_TOKENS.pop(payload.token, None)
    if not entry or entry["expires_at"] <= now:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Reset token is invalid or expired.")

    patient = db.query(Patient).filter(Patient.id == uuid.UUID(entry["patient_id"])).first()
    if not patient:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Patient account not found.")

    patient.hashed_password = get_password_hash(payload.new_password)
    db.commit()
    record_audit(
        db=db,
        user=None,
        action="PATIENT_PASSWORD_RESET",
        resource_type="PATIENT",
        resource_id=str(patient.id),
        request=request,
        details={"patient_mrn": patient.mrn},
    )
    return {"message": "Password reset successfully."}


@router.get("/profile")
def get_patient_profile(
    actor: Dict[str, Any] = Depends(require_portal_actor),
    db: Session = Depends(get_db),
):
    if actor["role"] != "patient":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Patient session required.")
    patient = db.query(Patient).filter(Patient.id == actor["patient_id"]).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found.")

    assigned_doctor = None
    if patient.assigned_doctor_id:
        doc = db.query(User).filter(User.id == patient.assigned_doctor_id).first()
        if doc:
            assigned_doctor = {
                "id": str(doc.id),
                "full_name": doc.full_name,
                "email": doc.email,
                "license_number": doc.license_number,
            }

    return {
        "id": str(patient.id),
        "mrn": patient.mrn,
        "first_name": patient.first_name,
        "last_name": patient.last_name,
        "full_name": f"{patient.first_name} {patient.last_name}",
        "date_of_birth": str(patient.date_of_birth),
        "gender": patient.gender,
        "email": patient.email,
        "phone": patient.phone,
        "emergency_contact": patient.emergency_contact,
        "known_allergies": patient.known_allergies,
        "assigned_doctor": assigned_doctor,
        "notifications": patient.notifications_json or [],
    }


@router.patch("/profile")
def update_patient_profile(
    payload: PatientProfileUpdateRequest,
    request: Request,
    actor: Dict[str, Any] = Depends(require_portal_actor),
    db: Session = Depends(get_db),
):
    if actor["role"] != "patient":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Patient session required.")
    patient = db.query(Patient).filter(Patient.id == actor["patient_id"]).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found.")

    if payload.email is not None:
        clean_email = payload.email.strip().lower()
        if clean_email and "@" not in clean_email:
            raise HTTPException(status_code=400, detail="Invalid email format.")
        existing = db.query(Patient).filter(Patient.email.ilike(clean_email), Patient.id != patient.id).first()
        if existing:
            raise HTTPException(status_code=409, detail="Email is already used by another account.")
        patient.email = clean_email or None
    if payload.phone is not None:
        patient.phone = payload.phone.strip() or None
    if payload.emergency_contact is not None:
        patient.emergency_contact = payload.emergency_contact.strip() or None
    if payload.new_password:
        patient.hashed_password = get_password_hash(payload.new_password)

    db.commit()
    db.refresh(patient)
    record_audit(
        db=db,
        user=None,
        action="PATIENT_PROFILE_UPDATED",
        resource_type="PATIENT",
        resource_id=str(patient.id),
        request=request,
        details={"patient_mrn": patient.mrn},
    )
    return {"message": "Profile updated successfully.", "email": patient.email, "phone": patient.phone, "emergency_contact": patient.emergency_contact}


@router.post("/auth/logout")
def patient_logout(
    request: Request,
    token: str = Depends(oauth2_scheme),
    actor: Dict[str, Any] = Depends(require_portal_actor),
    db: Session = Depends(get_db),
):
    """Revokes the active patient portal JWT server-side."""
    try:
        payload = jwt.decode(token, settings.JWT_SECRET_KEY, algorithms=[settings.JWT_ALGORITHM])
        revoke_token_jti(payload.get("jti"), payload.get("exp"))
    except JWTError:
        pass
    record_audit(
        db=db,
        user=actor["user"],
        action="PATIENT_LOGOUT",
        resource_type="PATIENT",
        resource_id=str(actor["patient_id"] or ""),
        request=request,
        details={"role": actor["role"]},
    )
    return {"message": "Signed out and session token revoked."}
