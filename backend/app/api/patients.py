import uuid
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, status, Query, Request
from sqlalchemy.orm import Session
from sqlalchemy import or_

from app.db.session import get_db
from app.db.models import User, Patient, Encounter
from app.schemas.patient import PatientCreate, PatientResponse, PatientDetailResponse, EncounterTeaser
from app.core.security import get_current_user, record_audit

router = APIRouter(prefix="/patients", tags=["Patients"])


@router.get("", response_model=List[PatientResponse])
def list_patients(
    q: Optional[str] = Query(None, description="Search by name or MRN"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    request: Request = None
):
    query = db.query(Patient)

    # NON-NEGOTIABLE RULE 7: Doctors can only see their own assigned patients
    if current_user.role == "doctor":
        query = query.filter(Patient.assigned_doctor_id == current_user.id)

    if q:
        search_filter = or_(
            Patient.first_name.ilike(f"%{q}%"),
            Patient.last_name.ilike(f"%{q}%"),
            Patient.mrn.ilike(f"%{q}%")
        )
        query = query.filter(search_filter)

    patients = query.order_by(Patient.last_name).all()
    
    record_audit(
        db=db,
        user=current_user,
        action="LIST_PATIENTS",
        resource_type="PATIENT",
        resource_id="MULTIPLE",
        request=request,
        details={"query": q, "count": len(patients)}
    )

    return patients


@router.post("", response_model=PatientResponse, status_code=status.HTTP_201_CREATED)
def create_patient(
    patient_data: PatientCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    request: Request = None
):
    # Check MRN uniqueness
    existing = db.query(Patient).filter(Patient.mrn == patient_data.mrn).first()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Patient with MRN '{patient_data.mrn}' already exists"
        )

    # Assign doctor to current user if doctor, or unassigned if admin
    assigned_doctor_id = current_user.id if current_user.role == "doctor" else None

    patient = Patient(
        id=uuid.uuid4(),
        assigned_doctor_id=assigned_doctor_id,
        mrn=patient_data.mrn,
        first_name=patient_data.first_name,
        last_name=patient_data.last_name,
        date_of_birth=patient_data.date_of_birth,
        gender=patient_data.gender,
        phone=patient_data.phone,
        emergency_contact=patient_data.emergency_contact,
        known_allergies=patient_data.known_allergies
    )
    db.add(patient)
    db.commit()
    db.refresh(patient)

    record_audit(
        db=db,
        user=current_user,
        action="CREATE_PATIENT",
        resource_type="PATIENT",
        resource_id=str(patient.id),
        request=request,
        details={"mrn": patient.mrn, "assigned_doctor_id": str(assigned_doctor_id)}
    )

    return patient


@router.get("/{patient_id}", response_model=PatientDetailResponse)
def get_patient(
    patient_id: uuid.UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    request: Request = None
):
    patient = db.query(Patient).filter(Patient.id == patient_id).first()
    if not patient:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Patient not found")

    # NON-NEGOTIABLE RULE 7: Doctor cannot see another doctor's patient
    if current_user.role == "doctor" and patient.assigned_doctor_id != current_user.id:
        record_audit(
            db=db,
            user=current_user,
            action="UNAUTHORIZED_PATIENT_ACCESS_ATTEMPT",
            resource_type="PATIENT",
            resource_id=str(patient_id),
            request=request,
            details={"assigned_to": str(patient.assigned_doctor_id)}
        )
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: You do not have permission to access this patient's medical record"
        )

    # Administrators require explicit clinical-record permission before viewing sensitive patient records
    if current_user.role == "admin":
        if not getattr(current_user, "can_access_clinical_records", False):
            record_audit(
                db=db,
                user=current_user,
                action="ADMIN_CLINICAL_ACCESS_DENIED",
                resource_type="PATIENT",
                resource_id=str(patient_id),
                request=request,
                details={"reason": "Explicit clinical record access permission not granted"}
            )
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Forbidden: Administrators require explicit clinical record access permission."
            )
        record_audit(
            db=db,
            user=current_user,
            action="ADMIN_CLINICAL_RECORD_ACCESS",
            resource_type="PATIENT",
            resource_id=str(patient_id),
            request=request,
            details={"patient_mrn": patient.mrn}
        )

    encounters = db.query(Encounter).filter(Encounter.patient_id == patient.id).order_by(Encounter.encounter_date.desc()).all()
    teaser_list = [EncounterTeaser.model_validate(e) for e in encounters]

    record_audit(
        db=db,
        user=current_user,
        action="VIEW_PATIENT_RECORD",
        resource_type="PATIENT",
        resource_id=str(patient.id),
        request=request
    )

    res = PatientDetailResponse.model_validate(patient)
    res.encounters = teaser_list
    return res
