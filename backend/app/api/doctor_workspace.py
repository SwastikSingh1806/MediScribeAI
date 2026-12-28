"""
Doctor Portal Workspace API for MediScribe AI.

Provides doctor-exclusive endpoints (strictly isolated to the attending doctor's
assigned patients) that complement existing consultation, AI note, prescription,
DDI, OCR/DIP, and ML analytics endpoints:
- Doctor Appointment Scheduling (list / create / update status)
- Follow-Up Reminders (list / create / mark completed)
- Patient Medical History Timeline (chronological unified clinical view)
- Doctor Approval & HMAC-SHA256 Digital Signature Attestation
"""

import hashlib
import hmac
import json
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import record_audit, require_role
from app.db.models import (
    Appointment,
    ClinicalNote,
    Document,
    Encounter,
    FollowUpReminder,
    Patient,
    Prescription,
    PrescriptionItem,
    User,
)
from app.db.session import get_db

router = APIRouter(prefix="/doctor", tags=["Doctor Clinical Workspace"])


class DoctorAppointmentCreateRequest(BaseModel):
    patient_id: uuid.UUID
    scheduled_for: datetime
    reason_for_visit: str = Field(..., min_length=3, max_length=500)
    visit_type: str = Field("in_person", pattern="^(in_person|telehealth)$")
    notes: Optional[str] = None


class DoctorAppointmentStatusRequest(BaseModel):
    status: str = Field(..., pattern="^(scheduled|completed|cancelled)$")


class DoctorReminderCreateRequest(BaseModel):
    encounter_id: uuid.UUID
    instruction: str = Field(..., min_length=3, max_length=1000)
    timeframe_text: Optional[str] = Field(None, max_length=128)
    due_date: Optional[datetime] = None


class DoctorReminderUpdateRequest(BaseModel):
    is_completed: bool


class DigitalSignatureRequest(BaseModel):
    typed_signature: str = Field(..., min_length=2, max_length=255)
    attestation_confirmed: bool = True
    license_number: Optional[str] = Field(None, max_length=100)


def _compute_note_sha256(note: ClinicalNote) -> str:
    canonical = json.dumps(
        {
            "note_id": str(note.id),
            "encounter_id": str(note.encounter_id),
            "version": note.version,
            "chief_complaint": note.chief_complaint or "",
            "history_of_present_illness": note.history_of_present_illness or "",
            "examination_findings": note.examination_findings or "",
            "assessment": note.assessment or "",
            "treatment_plan": note.treatment_plan or "",
            "follow_up": note.follow_up or "",
        },
        sort_keys=True,
    )
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


# ------------------------------------------------------------------
# 1. Appointment Scheduling (Doctor Side)
# ------------------------------------------------------------------

@router.get("/appointments", response_model=List[Dict[str, Any]])
def list_doctor_appointments(
    current_doctor: User = Depends(require_role(["doctor"])),
    db: Session = Depends(get_db),
):
    rows = (
        db.query(Appointment, Patient)
        .join(Patient, Appointment.patient_id == Patient.id)
        .filter(Appointment.doctor_id == current_doctor.id)
        .order_by(Appointment.scheduled_for.asc())
        .all()
    )
    return [
        {
            "id": str(a.id),
            "patient_id": str(a.patient_id),
            "patient_name": f"{p.first_name} {p.last_name}",
            "patient_mrn": p.mrn,
            "scheduled_for": a.scheduled_for.isoformat(),
            "reason_for_visit": a.reason_for_visit,
            "visit_type": a.visit_type,
            "status": a.status,
            "notes": a.notes,
        }
        for a, p in rows
    ]


@router.post("/appointments", response_model=Dict[str, Any], status_code=status.HTTP_201_CREATED)
def create_doctor_appointment(
    payload: DoctorAppointmentCreateRequest,
    request: Request,
    current_doctor: User = Depends(require_role(["doctor"])),
    db: Session = Depends(get_db),
):
    patient = db.query(Patient).filter(Patient.id == payload.patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found.")
    if patient.assigned_doctor_id != current_doctor.id:
        raise HTTPException(status_code=403, detail="Forbidden: Patient is not assigned to you.")

    scheduled_utc = (
        payload.scheduled_for.replace(tzinfo=timezone.utc)
        if payload.scheduled_for.tzinfo is None
        else payload.scheduled_for
    )
    if scheduled_utc < datetime.now(timezone.utc) - timedelta(minutes=5):
        raise HTTPException(status_code=400, detail="Appointment date must be in the future.")

    appt = Appointment(
        id=uuid.uuid4(),
        patient_id=patient.id,
        doctor_id=current_doctor.id,
        scheduled_for=scheduled_utc,
        reason_for_visit=payload.reason_for_visit.strip(),
        visit_type=payload.visit_type,
        status="scheduled",
        notes=payload.notes,
    )
    db.add(appt)
    db.commit()
    db.refresh(appt)

    record_audit(
        db=db,
        user=current_doctor,
        action="DOCTOR_APPOINTMENT_SCHEDULED",
        resource_type="APPOINTMENT",
        resource_id=str(appt.id),
        request=request,
        details={"patient_mrn": patient.mrn, "visit_type": appt.visit_type},
    )
    return {
        "id": str(appt.id),
        "patient_id": str(patient.id),
        "patient_name": f"{patient.first_name} {patient.last_name}",
        "patient_mrn": patient.mrn,
        "scheduled_for": appt.scheduled_for.isoformat(),
        "reason_for_visit": appt.reason_for_visit,
        "visit_type": appt.visit_type,
        "status": appt.status,
    }


@router.patch("/appointments/{appointment_id}/status", response_model=Dict[str, Any])
def update_doctor_appointment_status(
    appointment_id: uuid.UUID,
    payload: DoctorAppointmentStatusRequest,
    request: Request,
    current_doctor: User = Depends(require_role(["doctor"])),
    db: Session = Depends(get_db),
):
    appt = db.query(Appointment).filter(Appointment.id == appointment_id).first()
    if not appt:
        raise HTTPException(status_code=404, detail="Appointment not found.")
    if appt.doctor_id != current_doctor.id:
        raise HTTPException(status_code=403, detail="Forbidden: Not your appointment.")

    appt.status = payload.status
    db.commit()
    record_audit(
        db=db,
        user=current_doctor,
        action="DOCTOR_APPOINTMENT_STATUS_UPDATED",
        resource_type="APPOINTMENT",
        resource_id=str(appt.id),
        request=request,
        details={"status": payload.status},
    )
    return {"id": str(appt.id), "status": appt.status}


# ------------------------------------------------------------------
# 2. Follow-Up Reminders (Doctor Side)
# ------------------------------------------------------------------

@router.get("/follow-up-reminders", response_model=List[Dict[str, Any]])
def list_doctor_reminders(
    current_doctor: User = Depends(require_role(["doctor"])),
    db: Session = Depends(get_db),
):
    rows = (
        db.query(FollowUpReminder, Patient)
        .join(Patient, FollowUpReminder.patient_id == Patient.id)
        .filter(Patient.assigned_doctor_id == current_doctor.id)
        .order_by(FollowUpReminder.is_completed.asc(), FollowUpReminder.due_date.asc().nullslast())
        .all()
    )
    return [
        {
            "id": str(r.id),
            "encounter_id": str(r.encounter_id),
            "patient_id": str(r.patient_id),
            "patient_name": f"{p.first_name} {p.last_name}",
            "patient_mrn": p.mrn,
            "instruction": r.instruction,
            "timeframe_text": r.timeframe_text,
            "due_date": r.due_date.isoformat() if r.due_date else None,
            "status": r.status,
            "is_completed": r.is_completed,
        }
        for r, p in rows
    ]


@router.post("/follow-up-reminders", response_model=Dict[str, Any], status_code=status.HTTP_201_CREATED)
def create_doctor_reminder(
    payload: DoctorReminderCreateRequest,
    request: Request,
    current_doctor: User = Depends(require_role(["doctor"])),
    db: Session = Depends(get_db),
):
    enc = db.query(Encounter).filter(Encounter.id == payload.encounter_id).first()
    if not enc:
        raise HTTPException(status_code=404, detail="Encounter not found.")
    if enc.doctor_id != current_doctor.id:
        raise HTTPException(status_code=403, detail="Forbidden: Encounter not assigned to you.")

    reminder = FollowUpReminder(
        id=uuid.uuid4(),
        encounter_id=enc.id,
        patient_id=enc.patient_id,
        instruction=payload.instruction.strip(),
        timeframe_text=payload.timeframe_text,
        due_date=payload.due_date,
        status="scheduled",
        is_completed=False,
    )
    db.add(reminder)
    db.commit()
    db.refresh(reminder)

    record_audit(
        db=db,
        user=current_doctor,
        action="FOLLOW_UP_REMINDER_CREATED",
        resource_type="FOLLOW_UP_REMINDER",
        resource_id=str(reminder.id),
        request=request,
        details={"encounter_id": str(enc.id)},
    )
    return {
        "id": str(reminder.id),
        "encounter_id": str(reminder.encounter_id),
        "patient_id": str(reminder.patient_id),
        "instruction": reminder.instruction,
        "timeframe_text": reminder.timeframe_text,
        "due_date": reminder.due_date.isoformat() if reminder.due_date else None,
        "is_completed": reminder.is_completed,
    }


@router.patch("/follow-up-reminders/{reminder_id}", response_model=Dict[str, Any])
def update_doctor_reminder(
    reminder_id: uuid.UUID,
    payload: DoctorReminderUpdateRequest,
    request: Request,
    current_doctor: User = Depends(require_role(["doctor"])),
    db: Session = Depends(get_db),
):
    reminder = db.query(FollowUpReminder).filter(FollowUpReminder.id == reminder_id).first()
    if not reminder:
        raise HTTPException(status_code=404, detail="Follow-up reminder not found.")
    patient = db.query(Patient).filter(Patient.id == reminder.patient_id).first()
    if not patient or patient.assigned_doctor_id != current_doctor.id:
        raise HTTPException(status_code=403, detail="Forbidden.")

    reminder.is_completed = payload.is_completed
    reminder.status = "completed" if payload.is_completed else "scheduled"
    db.commit()

    record_audit(
        db=db,
        user=current_doctor,
        action="FOLLOW_UP_REMINDER_UPDATED",
        resource_type="FOLLOW_UP_REMINDER",
        resource_id=str(reminder.id),
        request=request,
        details={"is_completed": reminder.is_completed},
    )
    return {"id": str(reminder.id), "is_completed": reminder.is_completed, "status": reminder.status}


# ------------------------------------------------------------------
# 3. Patient Medical History Timeline
# ------------------------------------------------------------------

@router.get("/patients/{patient_id}/timeline", response_model=Dict[str, Any])
def get_patient_medical_timeline(
    patient_id: uuid.UUID,
    request: Request,
    search: Optional[str] = Query(None, max_length=128),
    event_type: Optional[str] = Query(None, description="Comma-separated event types"),
    sort: str = Query("desc", pattern="^(asc|desc)$"),
    important_only: bool = Query(False),
    date_from: Optional[str] = Query(None, description="YYYY-MM-DD"),
    date_to: Optional[str] = Query(None, description="YYYY-MM-DD"),
    current_doctor: User = Depends(require_role(["doctor"])),
    db: Session = Depends(get_db),
):
    patient = db.query(Patient).filter(Patient.id == patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found.")
    if patient.assigned_doctor_id != current_doctor.id:
        raise HTTPException(status_code=403, detail="Forbidden: Patient is not assigned to you.")

    events: List[Dict[str, Any]] = []

    # Important baseline health record: documented allergies
    if patient.known_allergies and patient.known_allergies.strip().lower() not in ("none", "nkda", "no known drug allergies"):
        events.append({
            "type": "health_record",
            "id": f"allergy-{patient.id}",
            "timestamp": patient.created_at.isoformat() if patient.created_at else None,
            "title": "Important Health Record: Documented Allergies",
            "detail": patient.known_allergies,
            "status": "active_alert",
            "important": True,
        })

    encounters = db.query(Encounter).filter(Encounter.patient_id == patient.id).all()
    enc_ids = [e.id for e in encounters]
    for e in encounters:
        events.append({
            "type": "encounter",
            "id": str(e.id),
            "timestamp": e.encounter_date.isoformat() if e.encounter_date else None,
            "title": f"Consultation ({e.status})",
            "detail": f"Consent: {e.consent_status}",
            "status": e.status,
            "important": e.status == "completed",
        })

    if enc_ids:
        notes = db.query(ClinicalNote).filter(ClinicalNote.encounter_id.in_(enc_ids)).all()
        for n in notes:
            sig = (n.summary_json or {}).get("digital_signature") if isinstance(n.summary_json, dict) else None
            origin_label = "Doctor-Approved" if n.status == "approved" else "AI Draft"
            events.append({
                "type": "clinical_note",
                "id": str(n.id),
                "timestamp": (n.approved_at or n.created_at).isoformat() if (n.approved_at or n.created_at) else None,
                "title": f"{origin_label} Note v{n.version}",
                "detail": n.chief_complaint or n.assessment or "Structured SOAP Note",
                "status": n.status,
                "signed": bool(sig),
                "important": n.status == "approved" or bool(sig),
            })

        rxs = db.query(Prescription).filter(Prescription.encounter_id.in_(enc_ids)).all()
        for rx in rxs:
            items = db.query(PrescriptionItem).filter(PrescriptionItem.prescription_id == rx.id).all()
            med_names = ", ".join(i.medicine_name for i in items) or "No line items"
            events.append({
                "type": "prescription",
                "id": str(rx.id),
                "timestamp": (rx.approved_at or rx.created_at).isoformat() if (rx.approved_at or rx.created_at) else None,
                "title": f"Prescription v{rx.version} ({rx.status})",
                "detail": med_names,
                "status": rx.status,
                "important": rx.status == "approved",
            })

    docs = db.query(Document).filter(Document.patient_id == patient.id).all()
    for d in docs:
        summary_data = d.summary_json if isinstance(d.summary_json, dict) else {}
        triage = str(summary_data.get("triage_level") or "").lower()
        is_critical_doc = triage in ("critical", "urgent", "abnormal")
        detail_bits = [f"OCR Status: {d.status}"]
        if summary_data.get("primary_root_cause"):
            detail_bits.append(f"Summary: {summary_data['primary_root_cause']}")
        events.append({
            "type": "document",
            "id": str(d.id),
            "timestamp": d.created_at.isoformat() if d.created_at else None,
            "title": f"Medical Report: {d.original_filename}",
            "detail": " • ".join(detail_bits),
            "status": d.status,
            "important": is_critical_doc,
        })

    appts = db.query(Appointment).filter(Appointment.patient_id == patient.id).all()
    for a in appts:
        events.append({
            "type": "appointment",
            "id": str(a.id),
            "timestamp": a.scheduled_for.isoformat() if a.scheduled_for else None,
            "title": f"Follow-Up Appointment ({a.visit_type})",
            "detail": a.reason_for_visit,
            "status": a.status,
            "important": a.status == "scheduled",
        })

    rems = db.query(FollowUpReminder).filter(FollowUpReminder.patient_id == patient.id).all()
    for r in rems:
        events.append({
            "type": "reminder",
            "id": str(r.id),
            "timestamp": (r.due_date or r.created_at).isoformat() if (r.due_date or r.created_at) else None,
            "title": f"Follow-Up Reminder ({'completed' if r.is_completed else 'scheduled'})",
            "detail": r.instruction,
            "status": r.status,
            "important": not r.is_completed,
        })

    # Compute counts before filtering so filter chips always display accurate totals
    type_counts: Dict[str, int] = {}
    for ev in events:
        t = ev["type"]
        type_counts[t] = type_counts.get(t, 0) + 1
    important_count = sum(1 for ev in events if ev.get("important"))

    # Apply filters
    filtered = events
    if event_type and event_type.strip():
        allowed_types = {t.strip().lower() for t in event_type.split(",") if t.strip()}
        filtered = [ev for ev in filtered if ev["type"] in allowed_types]
    if important_only:
        filtered = [ev for ev in filtered if ev.get("important")]
    if date_from and date_from.strip():
        df = date_from.strip()
        filtered = [ev for ev in filtered if (ev.get("timestamp") or "")[:10] >= df]
    if date_to and date_to.strip():
        dt = date_to.strip()
        filtered = [ev for ev in filtered if (ev.get("timestamp") or "")[:10] <= dt]
    if search and search.strip():
        q = search.strip().lower()
        filtered = [
            ev
            for ev in filtered
            if q in (ev.get("title") or "").lower()
            or q in (ev.get("detail") or "").lower()
            or q in (ev.get("status") or "").lower()
            or q in (ev.get("type") or "").lower()
        ]

    filtered.sort(key=lambda x: x.get("timestamp") or "", reverse=(sort == "desc"))

    record_audit(
        db=db,
        user=current_doctor,
        action="VIEW_PATIENT_TIMELINE",
        resource_type="PATIENT",
        resource_id=str(patient.id),
        request=request,
        details={"events_count": len(filtered), "total_count": len(events), "sort": sort},
    )
    return {
        "patient_id": str(patient.id),
        "patient_name": f"{patient.first_name} {patient.last_name}",
        "mrn": patient.mrn,
        "known_allergies": patient.known_allergies,
        "total_events": len(events),
        "important_count": important_count,
        "type_counts": type_counts,
        "sort": sort,
        "events": filtered,
    }


# ------------------------------------------------------------------
# 4. Doctor Approval & Digital Signature Attestation
# ------------------------------------------------------------------

@router.post("/clinical-notes/{note_id}/sign", response_model=Dict[str, Any])
def sign_clinical_note(
    note_id: uuid.UUID,
    payload: DigitalSignatureRequest,
    request: Request,
    current_doctor: User = Depends(require_role(["doctor"])),
    db: Session = Depends(get_db),
):
    if not payload.attestation_confirmed:
        raise HTTPException(status_code=400, detail="Attestation confirmation is required to digitally sign.")

    note = db.query(ClinicalNote).filter(ClinicalNote.id == note_id).with_for_update().first()
    if not note:
        raise HTTPException(status_code=404, detail="Clinical note not found.")

    enc = db.query(Encounter).filter(Encounter.id == note.encounter_id).first()
    if not enc or enc.doctor_id != current_doctor.id:
        raise HTTPException(status_code=403, detail="Forbidden: Only the attending physician can sign this note.")

    if note.is_mock:
        raise HTTPException(status_code=400, detail="Mock/sample clinical notes cannot be digitally signed.")

    signed_at = datetime.now(timezone.utc)
    note.status = "approved"
    note.approved_by_id = current_doctor.id
    note.approved_at = note.approved_at or signed_at

    content_hash = _compute_note_sha256(note)
    note.integrity_hash = content_hash

    sig_payload = f"{note.id}:{current_doctor.id}:{content_hash}:{signed_at.isoformat()}:{payload.typed_signature.strip()}"
    sig_hmac = hmac.new(
        settings.FILE_SIGNING_SECRET.encode("utf-8"),
        sig_payload.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()

    sig_record = {
        "signed_by_id": str(current_doctor.id),
        "signed_by_name": current_doctor.full_name,
        "typed_signature": payload.typed_signature.strip(),
        "license_number": payload.license_number or current_doctor.license_number,
        "signed_at": signed_at.isoformat(),
        "content_sha256": content_hash,
        "signature_hmac": sig_hmac,
        "attestation": "I attest that I have reviewed this AI-drafted clinical note and approve it as part of the patient record.",
    }

    summary = dict(note.summary_json) if isinstance(note.summary_json, dict) else {}
    summary["digital_signature"] = sig_record
    note.summary_json = summary

    db.commit()
    db.refresh(note)

    record_audit(
        db=db,
        user=current_doctor,
        action="DOCTOR_DIGITAL_SIGNATURE",
        resource_type="CLINICAL_NOTE",
        resource_id=str(note.id),
        request=request,
        details={"integrity_hash": content_hash, "signer_license": sig_record["license_number"]},
    )
    return {
        "note_id": str(note.id),
        "status": note.status,
        "integrity_hash": note.integrity_hash,
        "digital_signature": sig_record,
    }
