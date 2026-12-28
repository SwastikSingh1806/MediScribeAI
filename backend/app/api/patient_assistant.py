"""
Patient Portal Personal Health Assistant API for MediScribe AI.

Extends /api/v1/patient-portal with:
- Download approved prescriptions & uploaded medical reports
- Upload medical reports (validated via StorageService magic bytes + size limits)
- Plain-language AI health document explanation (always labeled educational, non-diagnostic)
- Combined medicine & appointment reminders
- Secure doctor-patient messaging (portal_messages)
- Family member profiles with explicit consent (family_members)
"""

import uuid
from datetime import date, datetime, timezone
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, File, HTTPException, Request, Response, UploadFile, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.api.patient_portal import require_portal_actor
from app.core.security import record_audit
from app.db.models import (
    Appointment,
    Document,
    Encounter,
    FamilyMemberProfile,
    FollowUpReminder,
    Patient,
    PortalMessage,
    Prescription,
    PrescriptionItem,
    User,
)
from app.db.session import get_db
from app.services.storage import StorageError, get_storage_service

router = APIRouter(prefix="/patient-portal", tags=["Patient Personal Health Assistant"])


class SendMessageRequest(BaseModel):
    doctor_id: Optional[uuid.UUID] = None
    patient_id: Optional[uuid.UUID] = None
    body: str = Field(..., min_length=1, max_length=2000)


class FamilyMemberCreateRequest(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=255)
    relationship_type: str = Field(..., min_length=2, max_length=64)
    date_of_birth: str = Field(..., description="YYYY-MM-DD")
    gender: str = Field("other", max_length=32)
    known_allergies: Optional[str] = None
    consent_granted: bool = False


class FamilyConsentUpdateRequest(BaseModel):
    consent_status: str = Field(..., pattern="^(pending|granted|revoked)$")


def _require_patient(actor: Dict[str, Any]) -> uuid.UUID:
    if actor["role"] != "patient" or not actor["patient_id"]:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Patient session required for this endpoint.",
        )
    return actor["patient_id"]


# ------------------------------------------------------------------
# 1. Download Prescriptions & Reports
# ------------------------------------------------------------------

@router.get("/prescriptions/{rx_id}/download")
def download_approved_prescription(
    rx_id: uuid.UUID,
    request: Request,
    actor: Dict[str, Any] = Depends(require_portal_actor),
    db: Session = Depends(get_db),
):
    patient_id = _require_patient(actor)
    rx = db.query(Prescription).filter(Prescription.id == rx_id).first()
    if not rx:
        raise HTTPException(status_code=404, detail="Prescription not found.")

    enc = db.query(Encounter).filter(Encounter.id == rx.encounter_id).first()
    if not enc or enc.patient_id != patient_id:
        raise HTTPException(status_code=403, detail="Forbidden: Prescription does not belong to you.")
    if rx.status != "approved":
        raise HTTPException(status_code=403, detail="Only doctor-approved prescriptions can be downloaded.")

    patient = db.query(Patient).filter(Patient.id == patient_id).first()
    doc = db.query(User).filter(User.id == enc.doctor_id).first()
    items = db.query(PrescriptionItem).filter(PrescriptionItem.prescription_id == rx.id).all()

    lines = [
        "MEDISCRIBE AI — APPROVED PRESCRIPTION SUMMARY",
        f"Patient: {patient.first_name} {patient.last_name} ({patient.mrn})" if patient else f"Patient ID: {patient_id}",
        f"Prescribing Doctor: {doc.full_name if doc else 'Attending Physician'}",
        f"Version: v{rx.version} | Status: {rx.status.upper()}",
        f"Date: {(rx.approved_at or rx.created_at).isoformat() if (rx.approved_at or rx.created_at) else 'N/A'}",
        "",
        "MEDICATION ORDERS:",
    ]
    for idx, it in enumerate(items, 1):
        parts = [it.medicine_name, it.dose, it.route, it.frequency, it.duration]
        lines.append(f"{idx}. " + " | ".join(p for p in parts if p))
        if it.instructions:
            lines.append(f"   Instructions: {it.instructions}")
    lines.append("")
    lines.append("Note: Official prescription issued exclusively by the licensed physician.")

    record_audit(
        db=db,
        user=None,
        action="PATIENT_DOWNLOAD_PRESCRIPTION",
        resource_type="PRESCRIPTION",
        resource_id=str(rx.id),
        request=request,
        details={"patient_id": str(patient_id)},
    )
    content = "\n".join(lines).encode("utf-8")
    return Response(
        content=content,
        media_type="text/plain; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="prescription_{rx.id}.txt"'},
    )


@router.get("/reports/{doc_id}/download")
def download_patient_report(
    doc_id: uuid.UUID,
    request: Request,
    actor: Dict[str, Any] = Depends(require_portal_actor),
    db: Session = Depends(get_db),
):
    patient_id = _require_patient(actor)
    document = db.query(Document).filter(Document.id == doc_id).first()
    if not document:
        raise HTTPException(status_code=404, detail="Medical report not found.")
    if document.patient_id != patient_id:
        raise HTTPException(status_code=403, detail="Forbidden: Report does not belong to you.")

    storage_svc = get_storage_service()
    try:
        raw_bytes = storage_svc.download_file("documents", document.storage_key)
    except StorageError:
        raise HTTPException(status_code=404, detail="Report file could not be retrieved from storage.")

    safe_name = document.original_filename.replace('"', "").replace("\n", "")
    record_audit(
        db=db,
        user=None,
        action="PATIENT_DOWNLOAD_REPORT",
        resource_type="DOCUMENT",
        resource_id=str(document.id),
        request=request,
        details={"patient_id": str(patient_id)},
    )
    return Response(
        content=raw_bytes,
        media_type="application/octet-stream",
        headers={"Content-Disposition": f'attachment; filename="{safe_name}"'},
    )


# ------------------------------------------------------------------
# 2. Upload Medical Reports
# ------------------------------------------------------------------

@router.post("/reports/upload", response_model=Dict[str, Any], status_code=status.HTTP_201_CREATED)
async def upload_patient_report(
    request: Request,
    file: UploadFile = File(...),
    actor: Dict[str, Any] = Depends(require_portal_actor),
    db: Session = Depends(get_db),
):
    patient_id = _require_patient(actor)
    content = await file.read()
    filename = file.filename or "medical_report.pdf"

    storage_svc = get_storage_service()
    try:
        storage_key, size_bytes = storage_svc.upload_file(
            bucket="documents",
            content=content,
            filename=filename,
            content_type=file.content_type or "application/octet-stream",
        )
    except StorageError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))

    document = Document(
        id=uuid.uuid4(),
        patient_id=patient_id,
        storage_key=storage_key,
        original_filename=filename,
        extracted_text=None,
        summary_json={"summary": f"Patient-uploaded report ({size_bytes} bytes). Ready for AI plain-language explanation.", "tests": []},
        status="uploaded",
    )
    db.add(document)
    db.commit()
    db.refresh(document)

    record_audit(
        db=db,
        user=None,
        action="PATIENT_UPLOAD_REPORT",
        resource_type="DOCUMENT",
        resource_id=str(document.id),
        request=request,
        details={"filename": filename, "size_bytes": size_bytes},
    )
    return {
        "id": str(document.id),
        "filename": document.original_filename,
        "status": document.status,
        "size_bytes": size_bytes,
        "created_at": document.created_at.isoformat() if document.created_at else None,
    }


# ------------------------------------------------------------------
# 3. AI Health Document Explanation (Educational, Non-Diagnostic)
# ------------------------------------------------------------------

@router.post("/reports/{doc_id}/explain", response_model=Dict[str, Any])
def explain_patient_report(
    doc_id: uuid.UUID,
    request: Request,
    actor: Dict[str, Any] = Depends(require_portal_actor),
    db: Session = Depends(get_db),
):
    patient_id = _require_patient(actor)
    document = db.query(Document).filter(Document.id == doc_id).first()
    if not document:
        raise HTTPException(status_code=404, detail="Medical report not found.")
    if document.patient_id != patient_id:
        raise HTTPException(status_code=403, detail="Forbidden: Report does not belong to you.")

    summary_data = document.summary_json if isinstance(document.summary_json, dict) else {}
    tests = summary_data.get("tests") or []
    raw_text = (document.extracted_text or "").strip()

    key_points: List[str] = []
    if tests:
        for t in tests[:10]:
            name = t.get("test_name") or t.get("name") or "Lab marker"
            val = t.get("value")
            unit = t.get("unit") or ""
            flag = t.get("flag") or t.get("status") or "recorded"
            key_points.append(f"{name}: {val} {unit} ({flag})".strip())
    elif raw_text:
        snippet = raw_text[:400].replace("\n", " ").strip()
        key_points.append(f"Extracted content preview: {snippet}")
    else:
        key_points.append(
            f"Document '{document.original_filename}' is safely stored (status: {document.status}). "
            "Ask your care team to run OCR lab extraction so individual markers can be summarized."
        )

    abnormal_count = sum(
        1 for t in tests if str(t.get("flag") or "").lower() in ("high", "low", "critical", "abnormal")
    )
    overview = (
        f"This document contains {len(tests)} parsed lab marker(s), with {abnormal_count} flagged outside standard reference ranges."
        if tests
        else f"Plain-language summary generated for '{document.original_filename}'."
    )

    record_audit(
        db=db,
        user=None,
        action="PATIENT_REPORT_AI_EXPLAIN",
        resource_type="DOCUMENT",
        resource_id=str(document.id),
        request=request,
        details={"patient_id": str(patient_id), "test_count": len(tests)},
    )
    return {
        "document_id": str(document.id),
        "filename": document.original_filename,
        "overview": overview,
        "key_points": key_points,
        "disclaimer": "Educational explanation only — not a medical diagnosis. Always discuss lab results and next steps with your attending physician.",
    }


# ------------------------------------------------------------------
# 4. Medicine & Appointment Reminders
# ------------------------------------------------------------------

@router.get("/reminders", response_model=Dict[str, Any])
def get_patient_reminders(
    actor: Dict[str, Any] = Depends(require_portal_actor),
    db: Session = Depends(get_db),
):
    patient_id = _require_patient(actor)
    now = datetime.now(timezone.utc)

    upcoming_appts = (
        db.query(Appointment, User)
        .join(User, Appointment.doctor_id == User.id)
        .filter(Appointment.patient_id == patient_id, Appointment.status == "scheduled", Appointment.scheduled_for >= now)
        .order_by(Appointment.scheduled_for.asc())
        .all()
    )
    appt_reminders = [
        {
            "id": str(a.id),
            "doctor_name": d.full_name,
            "scheduled_for": a.scheduled_for.isoformat(),
            "visit_type": a.visit_type,
            "reason_for_visit": a.reason_for_visit,
        }
        for a, d in upcoming_appts
    ]

    approved_rxs = (
        db.query(Prescription, Encounter)
        .join(Encounter, Prescription.encounter_id == Encounter.id)
        .filter(Encounter.patient_id == patient_id, Prescription.status == "approved")
        .order_by(Prescription.created_at.desc())
        .all()
    )
    med_reminders: List[Dict[str, Any]] = []
    for rx, _enc in approved_rxs[:5]:
        items = db.query(PrescriptionItem).filter(PrescriptionItem.prescription_id == rx.id).all()
        for it in items:
            med_reminders.append({
                "id": str(it.id),
                "medicine_name": it.medicine_name,
                "dose": it.dose,
                "frequency": it.frequency or "Follow doctor instructions",
                "duration": it.duration,
                "instructions": it.instructions,
            })

    follow_ups = (
        db.query(FollowUpReminder)
        .filter(FollowUpReminder.patient_id == patient_id, FollowUpReminder.is_completed == False)
        .order_by(FollowUpReminder.due_date.asc().nullslast())
        .all()
    )
    follow_up_list = [
        {
            "id": str(r.id),
            "instruction": r.instruction,
            "timeframe_text": r.timeframe_text,
            "due_date": r.due_date.isoformat() if r.due_date else None,
        }
        for r in follow_ups
    ]

    return {
        "appointment_reminders": appt_reminders,
        "medicine_reminders": med_reminders,
        "follow_up_reminders": follow_up_list,
    }


# ------------------------------------------------------------------
# 5. Secure Doctor-Patient Messaging
# ------------------------------------------------------------------

@router.get("/messages", response_model=List[Dict[str, Any]])
def list_portal_messages(
    patient_id: Optional[uuid.UUID] = None,
    actor: Dict[str, Any] = Depends(require_portal_actor),
    db: Session = Depends(get_db),
):
    query = db.query(PortalMessage, User, Patient).join(User, PortalMessage.doctor_id == User.id).join(Patient, PortalMessage.patient_id == Patient.id)
    if actor["role"] == "patient":
        query = query.filter(PortalMessage.patient_id == actor["patient_id"])
    elif actor["role"] == "doctor":
        query = query.filter(PortalMessage.doctor_id == actor["user"].id)
        if patient_id:
            query = query.filter(PortalMessage.patient_id == patient_id)
    else:
        raise HTTPException(status_code=403, detail="Only patients and attending doctors can read messages.")

    rows = query.order_by(PortalMessage.created_at.asc()).all()
    return [
        {
            "id": str(m.id),
            "patient_id": str(m.patient_id),
            "patient_name": f"{p.first_name} {p.last_name}",
            "doctor_id": str(m.doctor_id),
            "doctor_name": d.full_name,
            "sender_role": m.sender_role,
            "body": m.body,
            "is_read": m.is_read,
            "created_at": m.created_at.isoformat() if m.created_at else None,
        }
        for m, d, p in rows
    ]


@router.post("/messages", response_model=Dict[str, Any], status_code=status.HTTP_201_CREATED)
def send_portal_message(
    payload: SendMessageRequest,
    request: Request,
    actor: Dict[str, Any] = Depends(require_portal_actor),
    db: Session = Depends(get_db),
):
    if actor["role"] == "patient":
        target_patient_id = actor["patient_id"]
        patient = db.query(Patient).filter(Patient.id == target_patient_id).first()
        target_doctor_id = payload.doctor_id or (patient.assigned_doctor_id if patient else None)
        if not target_doctor_id:
            raise HTTPException(status_code=400, detail="Please select a doctor to message.")
        sender_role = "patient"
    elif actor["role"] == "doctor":
        if not payload.patient_id:
            raise HTTPException(status_code=400, detail="patient_id is required when sending as a doctor.")
        patient = db.query(Patient).filter(Patient.id == payload.patient_id).first()
        if not patient or patient.assigned_doctor_id != actor["user"].id:
            raise HTTPException(status_code=403, detail="Forbidden: Patient is not assigned to you.")
        target_patient_id = patient.id
        target_doctor_id = actor["user"].id
        sender_role = "doctor"
    else:
        raise HTTPException(status_code=403, detail="Only patients and attending doctors can send messages.")

    doctor = db.query(User).filter(User.id == target_doctor_id, User.role == "doctor", User.is_active == True).first()
    if not doctor:
        raise HTTPException(status_code=404, detail="Doctor not found.")

    msg = PortalMessage(
        id=uuid.uuid4(),
        patient_id=target_patient_id,
        doctor_id=target_doctor_id,
        sender_role=sender_role,
        body=payload.body.strip(),
        is_read=False,
    )
    db.add(msg)
    db.commit()
    db.refresh(msg)

    record_audit(
        db=db,
        user=actor["user"],
        action="PORTAL_MESSAGE_SENT",
        resource_type="PORTAL_MESSAGE",
        resource_id=str(msg.id),
        request=request,
        details={"sender_role": sender_role, "patient_id": str(target_patient_id), "doctor_id": str(target_doctor_id)},
    )
    return {
        "id": str(msg.id),
        "patient_id": str(msg.patient_id),
        "doctor_id": str(msg.doctor_id),
        "doctor_name": doctor.full_name,
        "sender_role": msg.sender_role,
        "body": msg.body,
        "created_at": msg.created_at.isoformat() if msg.created_at else None,
    }


# ------------------------------------------------------------------
# 6. Family Member Profiles with Explicit Consent
# ------------------------------------------------------------------

@router.get("/family-members", response_model=List[Dict[str, Any]])
def list_family_members(
    actor: Dict[str, Any] = Depends(require_portal_actor),
    db: Session = Depends(get_db),
):
    patient_id = _require_patient(actor)
    members = (
        db.query(FamilyMemberProfile)
        .filter(FamilyMemberProfile.primary_patient_id == patient_id)
        .order_by(FamilyMemberProfile.created_at.desc())
        .all()
    )
    return [
        {
            "id": str(m.id),
            "full_name": m.full_name,
            "relationship_type": m.relationship_type,
            "date_of_birth": str(m.date_of_birth),
            "gender": m.gender,
            "known_allergies": m.known_allergies,
            "consent_status": m.consent_status,
            "consent_timestamp": m.consent_timestamp.isoformat() if m.consent_timestamp else None,
        }
        for m in members
    ]


@router.post("/family-members", response_model=Dict[str, Any], status_code=status.HTTP_201_CREATED)
def add_family_member(
    payload: FamilyMemberCreateRequest,
    request: Request,
    actor: Dict[str, Any] = Depends(require_portal_actor),
    db: Session = Depends(get_db),
):
    patient_id = _require_patient(actor)
    try:
        dob = date.fromisoformat(payload.date_of_birth.strip())
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid date_of_birth format. Expected YYYY-MM-DD.")

    consent_status = "granted" if payload.consent_granted else "pending"
    member = FamilyMemberProfile(
        id=uuid.uuid4(),
        primary_patient_id=patient_id,
        full_name=payload.full_name.strip(),
        relationship_type=payload.relationship_type.strip(),
        date_of_birth=dob,
        gender=payload.gender.strip().lower() or "other",
        known_allergies=payload.known_allergies.strip() if payload.known_allergies else None,
        consent_status=consent_status,
        consent_timestamp=datetime.now(timezone.utc) if payload.consent_granted else None,
    )
    db.add(member)
    db.commit()
    db.refresh(member)

    record_audit(
        db=db,
        user=None,
        action="FAMILY_MEMBER_ADDED",
        resource_type="FAMILY_MEMBER",
        resource_id=str(member.id),
        request=request,
        details={"primary_patient_id": str(patient_id), "consent_status": consent_status},
    )
    return {
        "id": str(member.id),
        "full_name": member.full_name,
        "relationship_type": member.relationship_type,
        "date_of_birth": str(member.date_of_birth),
        "gender": member.gender,
        "known_allergies": member.known_allergies,
        "consent_status": member.consent_status,
        "consent_timestamp": member.consent_timestamp.isoformat() if member.consent_timestamp else None,
    }


@router.patch("/family-members/{member_id}/consent", response_model=Dict[str, Any])
def update_family_member_consent(
    member_id: uuid.UUID,
    payload: FamilyConsentUpdateRequest,
    request: Request,
    actor: Dict[str, Any] = Depends(require_portal_actor),
    db: Session = Depends(get_db),
):
    patient_id = _require_patient(actor)
    member = db.query(FamilyMemberProfile).filter(FamilyMemberProfile.id == member_id).first()
    if not member:
        raise HTTPException(status_code=404, detail="Family member profile not found.")
    if member.primary_patient_id != patient_id:
        raise HTTPException(status_code=403, detail="Forbidden: Family member does not belong to your account.")

    member.consent_status = payload.consent_status
    member.consent_timestamp = datetime.now(timezone.utc)
    db.commit()
    db.refresh(member)

    record_audit(
        db=db,
        user=None,
        action="FAMILY_CONSENT_UPDATED",
        resource_type="FAMILY_MEMBER",
        resource_id=str(member.id),
        request=request,
        details={"consent_status": payload.consent_status},
    )
    return {
        "id": str(member.id),
        "consent_status": member.consent_status,
        "consent_timestamp": member.consent_timestamp.isoformat() if member.consent_timestamp else None,
    }
