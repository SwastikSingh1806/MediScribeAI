import uuid
import hashlib
from datetime import datetime, timezone
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, status, Request
from sqlalchemy.orm import Session
from pydantic import BaseModel

from app.db.session import get_db
from app.db.models import Encounter, Prescription, PrescriptionItem, Patient, User
from app.schemas.prescription import (
    PrescriptionResponse,
    PrescriptionItemResponse,
    PrescriptionApprovalRequest,
    CheckDDIRequest
)
from app.core.security import get_current_user, record_audit, require_role
from app.services.drug_safety import get_drug_safety_service

router = APIRouter(tags=["Prescriptions"])


def calculate_rx_integrity_hash(rx: Prescription, items: List[PrescriptionItem]) -> str:
    items_str = "|".join([f"{it.medicine_name}:{it.dose or ''}:{it.frequency or ''}" for it in items])
    payload = f"{rx.id}|{rx.version}|{items_str}"
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


class PrescriptionItemUpdateRequest(BaseModel):
    medicine_name: Optional[str] = None
    strength: Optional[str] = None
    dose: Optional[str] = None
    route: Optional[str] = None
    frequency: Optional[str] = None
    duration: Optional[str] = None
    quantity: Optional[str] = None
    instructions: Optional[str] = None
    status: Optional[str] = None
    confidence: Optional[str] = None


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

    patient = db.query(Patient).filter(Patient.id == encounter.patient_id).first()
    prescriptions = db.query(Prescription).filter(Prescription.encounter_id == encounter_id).order_by(Prescription.version.desc()).all()
    safety_svc = get_drug_safety_service()

    results = []
    for p in prescriptions:
        resp = PrescriptionResponse.model_validate(p)
        if p.status == "approved" and p.integrity_hash:
            computed = calculate_rx_integrity_hash(p, p.items)
            resp.is_tampered = (computed != p.integrity_hash)

        # Run safety evaluation on prescription items
        raw_items = [
            {
                "medicine_name": it.medicine_name,
                "strength": it.strength,
                "dose": it.dose,
                "route": it.route,
                "frequency": it.frequency,
                "duration": it.duration,
                "status": it.status,
                "confidence": it.confidence
            }
            for it in p.items
        ]
        # Collect prior active medications for multi-encounter safety checking
        prior_active_meds = []
        if patient:
            prior_prescriptions = db.query(Prescription).join(Encounter).filter(
                Encounter.patient_id == patient.id,
                Encounter.id != p.encounter_id,
                Prescription.status == "approved"
            ).all()
            for pr in prior_prescriptions:
                for pit in pr.items:
                    if pit.medicine_name:
                        prior_active_meds.append(pit.medicine_name)

        eval_res = safety_svc.evaluate_prescription_safety(
            raw_items,
            patient_allergies=patient.known_allergies if patient else None,
            current_active_medications=prior_active_meds
        )
        resp.blocking_warnings = eval_res["blocking_warnings"]
        resp.non_blocking_warnings = eval_res["non_blocking_warnings"]
        resp.has_blocking_warnings = len(eval_res["blocking_warnings"]) > 0
        resp.interactions = eval_res.get("interactions", [])

        # Annotate item candidate lists for UI
        ambig_map = {a["query"].lower(): a for a in eval_res["ambiguous_drugs"]}
        for it_resp in resp.items:
            m_lower = it_resp.medicine_name.lower()
            if m_lower in ambig_map:
                it_resp.is_ambiguous = True
                it_resp.candidate_medicines = ambig_map[m_lower]["candidates"]
                it_resp.warnings = [ambig_map[m_lower]["warning"]]

        results.append(resp)
    return results


@router.put("/prescription-items/{item_id}", response_model=PrescriptionItemResponse)
def update_prescription_item(
    item_id: uuid.UUID,
    item_data: PrescriptionItemUpdateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role(["doctor"])),
    request: Request = None
):
    item = db.query(PrescriptionItem).filter(PrescriptionItem.id == item_id).first()
    if not item:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Prescription item not found")

    prescription = db.query(Prescription).filter(Prescription.id == item.prescription_id).first()
    encounter = db.query(Encounter).filter(Encounter.id == prescription.encounter_id).first()
    if encounter.doctor_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")

    # RULE 1: Approved records are immutable
    if prescription.status == "approved":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Forbidden: Cannot edit items of an approved prescription. Approved records are immutable."
        )

    # Apply doctor corrections
    if item_data.medicine_name is not None:
        item.medicine_name = item_data.medicine_name.strip()
    if item_data.strength is not None:
        item.strength = item_data.strength.strip()
    if item_data.dose is not None:
        item.dose = item_data.dose.strip()
    if item_data.route is not None:
        item.route = item_data.route.strip()
    if item_data.frequency is not None:
        item.frequency = item_data.frequency.strip()
    if item_data.duration is not None:
        item.duration = item_data.duration.strip()
    if item_data.quantity is not None:
        item.quantity = item_data.quantity.strip()
    if item_data.instructions is not None:
        item.instructions = item_data.instructions.strip()
    if item_data.status is not None:
        item.status = item_data.status.strip()
    if item_data.confidence is not None:
        item.confidence = item_data.confidence.strip()

    # Recalculate missing fields flag
    item.has_missing_fields = not bool(item.dose and item.frequency and item.duration)
    if not item.has_missing_fields:
        item.missing_fields_flag = None

    db.commit()
    db.refresh(item)

    record_audit(
        db=db,
        user=current_user,
        action="UPDATE_PRESCRIPTION_ITEM",
        resource_type="PRESCRIPTION_ITEM",
        resource_id=str(item.id),
        request=request,
        details={"medicine_name": item.medicine_name, "dose": item.dose}
    )

    return PrescriptionItemResponse.model_validate(item)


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

    # Stage A Security Rule 7: Mock data can never be approved
    if prescription.is_mock:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Forbidden: Mock or sample prescription data cannot be approved as an official medical record."
        )

    if prescription.status == "approved":
        return PrescriptionResponse.model_validate(prescription)

    items = db.query(PrescriptionItem).filter(PrescriptionItem.prescription_id == prescription.id).all()
    patient = db.query(Patient).filter(Patient.id == encounter.patient_id).first()
    patient_allergies = patient.known_allergies if patient else None

    # Comprehensive Drug Safety Checks via DrugSafetyService
    safety_svc = get_drug_safety_service()
    raw_items = [
        {
            "medicine_name": it.medicine_name,
            "strength": it.strength,
            "dose": it.dose,
            "route": it.route,
            "frequency": it.frequency,
            "duration": it.duration,
            "status": it.status,
            "confidence": it.confidence
        }
        for it in items
    ]
    # Collect prior active medications for multi-encounter safety checking
    prior_active_meds = []
    if patient:
        prior_prescriptions = db.query(Prescription).join(Encounter).filter(
            Encounter.patient_id == patient.id,
            Encounter.id != prescription.encounter_id,
            Prescription.status == "approved"
        ).all()
        for pr in prior_prescriptions:
            for pit in pr.items:
                if pit.medicine_name:
                    prior_active_meds.append(pit.medicine_name)

    eval_res = safety_svc.evaluate_prescription_safety(
        raw_items,
        patient_allergies=patient_allergies,
        current_active_medications=prior_active_meds
    )

    blocking_warnings = list(eval_res["blocking_warnings"])
    non_blocking_warnings = list(eval_res["non_blocking_warnings"])

    # Also check unverified low-confidence quote items
    for item in items:
        if item.confidence == "low":
            blocking_warnings.append(f"LOW CONFIDENCE EVIDENCE: '{item.medicine_name}' has unverified quote citations. Explicit confirmation required.")

    # STAGE B RULE 4: Blocking warnings prevent approval unless explicitly acknowledged with a typed reason
    if blocking_warnings:
        if not approval_data.acknowledge_warnings:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail={
                    "message": "Prescription has unresolved safety warnings. Explicit doctor acknowledgment required to proceed.",
                    "warnings": blocking_warnings,
                    "blocking_warnings": blocking_warnings,
                    "non_blocking_warnings": non_blocking_warnings
                }
            )

        # Doctor chose to acknowledge: MUST provide a typed clinical reason >= 10 chars
        if not approval_data.acknowledgment_reason or len(approval_data.acknowledgment_reason.strip()) < 10:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="A detailed clinical acknowledgment reason (minimum 10 characters) is strictly required to override blocking safety warnings."
            )

    prescription.status = "approved"
    prescription.approved_by_id = current_user.id
    prescription.approved_at = datetime.now(timezone.utc)
    prescription.integrity_hash = calculate_rx_integrity_hash(prescription, items)
    db.commit()
    db.refresh(prescription)

    audit_action = "APPROVE_PRESCRIPTION_WITH_OVERRIDE" if (blocking_warnings and approval_data.acknowledge_warnings) else "APPROVE_PRESCRIPTION"

    record_audit(
        db=db,
        user=current_user,
        action=audit_action,
        resource_type="PRESCRIPTION",
        resource_id=str(prescription.id),
        request=request,
        details={
            "version": prescription.version,
            "approved_by": str(current_user.id),
            "acknowledged_warnings": approval_data.acknowledge_warnings,
            "acknowledgment_reason": approval_data.acknowledgment_reason if approval_data.acknowledge_warnings else None,
            "overridden_warnings": blocking_warnings if approval_data.acknowledge_warnings else [],
            "integrity_hash": prescription.integrity_hash
        }
    )

    resp = PrescriptionResponse.model_validate(prescription)
    resp.blocking_warnings = blocking_warnings
    resp.non_blocking_warnings = non_blocking_warnings
    resp.has_blocking_warnings = len(blocking_warnings) > 0
    resp.interactions = eval_res.get("interactions", [])
    return resp


@router.post("/encounters/{encounter_id}/check-ddi")
def check_encounter_drug_interactions(
    encounter_id: uuid.UUID,
    body: CheckDDIRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Real-time Drug-Drug Interaction (DDI) endpoint.
    Evaluates list of medications against the clinical contraindication matrix.
    """
    encounter = db.query(Encounter).filter(Encounter.id == encounter_id).first()
    if not encounter:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Encounter not found")

    if current_user.role == "doctor" and encounter.doctor_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")

    safety_svc = get_drug_safety_service()
    interactions = safety_svc.check_drug_drug_interactions(body.medicines)

    has_contraindication = any(i["severity"] == "CONTRAINDICATED" for i in interactions)
    has_major = any(i["severity"] == "MAJOR" for i in interactions)

    return {
        "encounter_id": str(encounter_id),
        "total_medicines_checked": len(body.medicines),
        "interactions_count": len(interactions),
        "has_contraindications": has_contraindication,
        "has_major_interactions": has_major,
        "interactions": interactions
    }
