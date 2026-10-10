import uuid
from datetime import datetime, timezone
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, status, Request
from sqlalchemy.orm import Session
from pydantic import BaseModel

from app.db.session import get_db
from app.db.models import Encounter, Prescription, PrescriptionItem, Patient, User
from app.schemas.prescription import PrescriptionResponse, PrescriptionItemResponse
from app.core.security import get_current_user, record_audit, require_role

router = APIRouter(tags=["Prescriptions"])


class PrescriptionApprovalRequest(BaseModel):
    acknowledge_warnings: bool = False


@router.get("/encounters/{encounter_id}/prescriptions", response_model=List[PrescriptionResponse])
def get_encounter_prescriptions(
    encounter_id: uuid.UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    encounter = db.query(Encounter).filter(Encounter.id == encounter_id).first()
    if not encounter:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Encounter not found")

    if current_user.role == "doctor" and encounter.doctor_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")

    prescriptions = db.query(Prescription).filter(Prescription.encounter_id == encounter_id).order_by(Prescription.version.desc()).all()
    return [PrescriptionResponse.model_validate(p) for p in prescriptions]


@router.post("/prescriptions/{prescription_id}/approve", response_model=PrescriptionResponse)
def approve_prescription(
    prescription_id: uuid.UUID,
    approval_data: PrescriptionApprovalRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role(["doctor"])),
    request: Request = None
):
    # NON-NEGOTIABLE RULE 6: Only an authorised doctor can approve a prescription
    prescription = db.query(Prescription).filter(Prescription.id == prescription_id).with_for_update().first()
    if not prescription:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Prescription not found")

    encounter = db.query(Encounter).filter(Encounter.id == prescription.encounter_id).first()
    if encounter.doctor_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: Only the attending doctor can approve this prescription"
        )

    if prescription.status == "approved":
        return PrescriptionResponse.model_validate(prescription)

    # Check for blocking warnings or missing fields
    items = db.query(PrescriptionItem).filter(PrescriptionItem.prescription_id == prescription.id).all()
    blocking_warnings = []
    patient = db.query(Patient).filter(Patient.id == encounter.patient_id).first()
    patient_allergies = (patient.known_allergies or "").lower() if patient else ""

    for item in items:
        if item.has_missing_fields:
            blocking_warnings.append(f"Incomplete medication order: {item.medicine_name} is missing required dose or frequency.")
        if "penicillin" in patient_allergies and any(beta in item.medicine_name.lower() for beta in ["amoxicillin", "penicillin", "ampicillin"]):
            blocking_warnings.append(f"ALLERGY WARNING: {item.medicine_name} conflicts with patient reported penicillin sensitivity.")

    if blocking_warnings and not approval_data.acknowledge_warnings:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "message": "Prescription has unresolved safety warnings. Explicit doctor acknowledgment required to proceed.",
                "warnings": blocking_warnings
            }
        )

    prescription.status = "approved"
    prescription.approved_by_id = current_user.id
    prescription.approved_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(prescription)

    record_audit(
        db=db,
        user=current_user,
        action="APPROVE_PRESCRIPTION",
        resource_type="PRESCRIPTION",
        resource_id=str(prescription.id),
        request=request,
        details={
            "version": prescription.version,
            "acknowledged_warnings": approval_data.acknowledge_warnings,
            "item_count": len(items)
        }
    )

    return PrescriptionResponse.model_validate(prescription)
