"""
Unified Clinical Intelligence Suite API for MediScribe AI.

Reuses existing mediscribe.* tables, LabReportParserService, DrugSafetyService,
and SIMPLE_MEDICAL_GLOSSARY with zero duplicate tables or migrations:
- Smart Medical Report Comparison (multi-report trends + simple explanation + doctor review)
- Patient-Friendly Medical Translator (EN / HI / KN + doctor-approved instructions + warning)
- AI Follow-up Intelligence (date extraction from approved notes, missed follow-ups, in-app notify)
- Smart Clinical Error Detection (incomplete/inconsistent notes, allergy conflicts, missing Rx, DDI suggestions)
- Doctor Productivity Assistant (daily overview, pending notes/Rx, appointments, missed follow-ups, activity)
"""

import re
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.security import record_audit, require_role
from app.db.models import (
    Appointment,
    AuditLog,
    ClinicalNote,
    Document,
    Encounter,
    FollowUpReminder,
    Patient,
    Prescription,
    PrescriptionItem,
    Transcript,
    User,
)
from app.db.session import get_db
from app.services.drug_safety import get_drug_safety_service
from app.services.lab_report_parser import LabReportParserService
from app.services.medical_agent import SIMPLE_MEDICAL_GLOSSARY

router = APIRouter(prefix="/clinical-suite", tags=["Unified Clinical AI Suite"])

TRANSLATOR_WARNING = (
    "These simplified explanations are educational only and are NOT a replacement for a qualified doctor's advice. "
    "Always follow your licensed physician's instructions."
)

TRANSLATOR_PREFIX = {
    "en": "Simple-language explanation",
    "hi": "सरल भाषा में व्याख्या (हिन्दी)",
    "kn": "ಸರಳ ಭಾಷೆಯಲ್ಲಿ ವಿವರಣೆ (ಕನ್ನಡ)",
}

HI_TERM_MAP = {
    "hba1c": "पिछले 2-3 महीनों का औसत ब्लड शुगर स्तर (सामान्य: 5.7% से कम)।",
    "creatinine": "किडनी द्वारा छानने वाला अपशिष्ट पदार्थ; बढ़ा हुआ स्तर किडनी की कार्यक्षमता की जांच दर्शाता है।",
    "egfr": "किडनी रक्त को कितनी अच्छी तरह छान रही है इसका अनुमान (60 से अधिक सामान्य)।",
    "hypertension": "उच्च रक्तचाप (हाई ब्लड प्रेशर)।",
    "leukocytosis": "बढ़ी हुई सफेद रक्त कोशिकाएं (WBC), अक्सर संक्रमण या सूजन का संकेत।",
    "anemia": "कम हीमोग्लोबिन या लाल रक्त कोशिकाएं, जिससे थकान हो सकती है।",
    "fever": "बुखार (शरीर का तापमान सामान्य से अधिक होना)।",
    "cholesterol": "रक्त में वसा का स्तर; अधिक होने पर हृदय जोखिम बढ़ता है।",
    "potassium": "दिल और मांसपेशियों की सही कार्यप्रणाली के लिए आवश्यक खनिज।",
}

KN_TERM_MAP = {
    "hba1c": "ಕಳೆದ 2-3 ತಿಂಗಳ ಸರಾಸರಿ ರಕ್ತದ ಸಕ್ಕರೆ ಮಟ್ಟ (ಸಾಮಾನ್ಯ: 5.7% ಕ್ಕಿಂತ ಕಡಿಮೆ).",
    "creatinine": "ಕಿಡ್ನಿ ಶೋಧಿಸುವ ತ್ಯಾಜ್ಯ ಪದಾರ್ಥ; ಹೆಚ್ಚಿನ ಮಟ್ಟ ಕಿಡ್ನಿ ಕಾರ್ಯಕ್ಷಮತೆಯ ಪರಿಶೀಲನೆಗೆ ಸೂಚಿಸುತ್ತದೆ.",
    "egfr": "ಕಿಡ್ನಿ ರಕ್ತವನ್ನು ಎಷ್ಟು ಚೆನ್ನಾಗಿ ಶೋಧಿಸುತ್ತದೆ ಎಂಬ ಅಂದಾಜು (60 ಕ್ಕಿಂತ ಹೆಚ್ಚು ಸಾಮಾನ್ಯ).",
    "hypertension": "ಅಧಿಕ ರಕ್ತದೊತ್ತಡ (ಹೈ ಬಿಪಿ).",
    "leukocytosis": "ಹೆಚ್ಚಿದ ಬಿಳಿ ರಕ್ತ ಕಣಗಳು (WBC), ಸಾಮಾನ್ಯವಾಗಿ ಸೋಂಕು ಅಥವಾ ಉರಿಯೂತದ ಸೂಚನೆ.",
    "anemia": "ಕಡಿಮೆ ಹಿಮೋಗ್ಲೋಬಿನ್ ಅಥವಾ ಕೆಂಪು ರಕ್ತ ಕಣಗಳು, ಇದು ಆಯಾಸ ಉಂಟುಮಾಡಬಹುದು.",
    "fever": "ಜ್ವರ (ದೇಹದ ಉಷ್ಣತೆ ಸಾಮಾನ್ಯಕ್ಕಿಂತ ಹೆಚ್ಚು).",
    "cholesterol": "ರಕ್ತದಲ್ಲಿನ ಕೊಬ್ಬಿನ ಮಟ್ಟ; ಹೆಚ್ಚಾದರೆ ಹೃದಯದ ಅಪಾಯ ಹೆಚ್ಚುತ್ತದೆ.",
    "potassium": "ಹೃದಯ ಮತ್ತು ಸ್ನಾಯುಗಳ ಸರಿಯಾದ ಕೆಲಸಕ್ಕೆ ಅಗತ್ಯವಾದ ಖನಿಜ.",
}


class TranslateRequest(BaseModel):
    text: str = Field(..., min_length=2, max_length=3000)
    language: str = Field("en", pattern="^(en|hi|kn)$")
    use_llm: bool = False


class ReviewComparisonRequest(BaseModel):
    doctor_notes: str = Field(..., min_length=3, max_length=1000)


class NotifyFollowUpRequest(BaseModel):
    message: Optional[str] = Field(None, max_length=500)


def _assert_doctor_owns_patient(patient: Patient, doctor: User) -> None:
    if patient.assigned_doctor_id != doctor.id:
        raise HTTPException(status_code=403, detail="Forbidden: Patient is not assigned to you.")


def _classify_document_category(filename: str, text: str) -> str:
    blob = f"{filename} {text}".lower()
    if any(k in blob for k in ("hemoglobin", "wbc", "rbc", "platelets", "hba1c", "creatinine", "glucose", "cbc", "blood test", "lipid", "lab report")):
        return "lab_report"
    if any(k in blob for k in ("x-ray", "radiograph", "ct scan", "mri", "ultrasound", "consolidation", "radiology", "imaging")):
        return "imaging_report"
    if any(k in blob for k in ("discharge summary", "admission:", "hospital course", "inpatient")):
        return "discharge_summary"
    if any(k in blob for k in ("rx:", "prescribed", "tablet", "mg po", "twice daily", "prescription")):
        return "prescription"
    if any(k in blob for k in ("chief complaint", "assessment", "treatment plan", "physical exam")):
        return "clinical_note"
    return "other"


def _parse_relative_due_date(text: str, base_dt: datetime) -> Tuple[Optional[datetime], Optional[str]]:
    lower = text.lower()
    iso_m = re.search(r"\b(\d{4}-\d{2}-\d{2})\b", text)
    if iso_m:
        try:
            d = datetime.fromisoformat(iso_m.group(1)).replace(tzinfo=timezone.utc)
            return d, iso_m.group(1)
        except ValueError:
            pass
    rel_m = re.search(r"\bin\s+(\d{1,3})\s*(days?|weeks?|months?)\b", lower)
    if rel_m:
        qty = int(rel_m.group(1))
        unit = rel_m.group(2)
        days = qty if unit.startswith("day") else qty * 7 if unit.startswith("week") else qty * 30
        return base_dt + timedelta(days=days), f"In {qty} {unit}"
    return None, None


# ------------------------------------------------------------------
# 1. Smart Medical Report Comparison (Multi-Report Trends + Review)
# ------------------------------------------------------------------

@router.get("/patients/{patient_id}/report-comparison", response_model=Dict[str, Any])
def get_report_comparison_trends(
    patient_id: uuid.UUID,
    request: Request,
    current_doctor: User = Depends(require_role(["doctor"])),
    db: Session = Depends(get_db),
):
    patient = db.query(Patient).filter(Patient.id == patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found.")
    _assert_doctor_owns_patient(patient, current_doctor)

    docs = (
        db.query(Document)
        .filter(Document.patient_id == patient.id)
        .order_by(Document.created_at.asc())
        .all()
    )

    series_map: Dict[str, List[Dict[str, Any]]] = {}
    categories: Dict[str, int] = {}
    reports_meta: List[Dict[str, Any]] = []

    for d in docs:
        cat = _classify_document_category(d.original_filename or "", d.extracted_text or "")
        categories[cat] = categories.get(cat, 0) + 1
        parsed = LabReportParserService.parse_report_text(d.extracted_text or "") if d.extracted_text else None
        date_str = d.created_at.isoformat() if d.created_at else None
        reports_meta.append({
            "id": str(d.id),
            "filename": d.original_filename,
            "category": cat,
            "date": date_str,
            "confidence_score": float(d.confidence_score) if d.confidence_score is not None else None,
            "tests_count": parsed.total_tests if parsed else 0,
            "out_of_range_count": parsed.out_of_range_count if parsed else 0,
        })
        if parsed and parsed.tests:
            for t in parsed.tests:
                series_map.setdefault(t.test_name, []).append({
                    "document_id": str(d.id),
                    "filename": d.original_filename,
                    "date": date_str,
                    "value": t.value,
                    "unit": t.unit,
                    "flag": t.flag,
                    "reference_range": t.reference_range,
                    "reference_low": t.reference_low,
                    "reference_high": t.reference_high,
                    "is_out_of_range": t.is_out_of_range,
                })

    trends: List[Dict[str, Any]] = []
    for test_name, points in sorted(series_map.items()):
        latest = points[-1]
        prev = points[-2] if len(points) >= 2 else None
        delta = round(latest["value"] - prev["value"], 3) if prev else None
        pct_change = round((delta / prev["value"]) * 100.0, 1) if (prev and prev["value"] != 0) else None
        if prev is None:
            explanation = f"{test_name} has 1 recorded value ({latest['value']} {latest['unit']}, {latest['flag']})."
        elif delta == 0:
            explanation = f"{test_name} remained unchanged at {latest['value']} {latest['unit']} ({latest['flag']})."
        else:
            verb = "increased" if delta > 0 else "decreased"
            explanation = (
                f"{test_name} {verb} from {prev['value']} to {latest['value']} {latest['unit']} "
                f"(change: {'+' if delta > 0 else ''}{delta}, {prev['flag']} → {latest['flag']})."
            )
            if latest["is_out_of_range"]:
                explanation += f" Latest result is outside reference range ({latest['reference_range']})."

        trends.append({
            "test_name": test_name,
            "unit": latest["unit"],
            "reference_range": latest["reference_range"],
            "reference_low": latest["reference_low"],
            "reference_high": latest["reference_high"],
            "latest_value": latest["value"],
            "latest_flag": latest["flag"],
            "previous_value": prev["value"] if prev else None,
            "delta": delta,
            "pct_change": pct_change,
            "is_out_of_range": latest["is_out_of_range"],
            "explanation": explanation,
            "points": points,
        })

    record_audit(
        db=db,
        user=current_doctor,
        action="VIEW_REPORT_COMPARISON_TRENDS",
        resource_type="PATIENT",
        resource_id=str(patient.id),
        request=request,
        details={"reports": len(docs), "markers": len(trends)},
    )
    return {
        "patient_id": str(patient.id),
        "patient_name": f"{patient.first_name} {patient.last_name}",
        "categories": categories,
        "reports": list(reversed(reports_meta)),
        "trends": trends,
        "disclaimer": "Automated comparison highlights numerical changes relative to supplied reference ranges; physician review is required.",
    }


@router.post("/patients/{patient_id}/report-comparison/review", response_model=Dict[str, Any])
def mark_report_comparison_reviewed(
    patient_id: uuid.UUID,
    payload: ReviewComparisonRequest,
    request: Request,
    current_doctor: User = Depends(require_role(["doctor"])),
    db: Session = Depends(get_db),
):
    patient = db.query(Patient).filter(Patient.id == patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found.")
    _assert_doctor_owns_patient(patient, current_doctor)

    reviewed_at = datetime.now(timezone.utc).isoformat()
    record_audit(
        db=db,
        user=current_doctor,
        action="DOCTOR_REVIEWED_REPORT_COMPARISON",
        resource_type="PATIENT",
        resource_id=str(patient.id),
        request=request,
        details={"doctor_notes": payload.doctor_notes.strip(), "reviewed_at": reviewed_at},
    )
    return {
        "patient_id": str(patient.id),
        "reviewed_by": current_doctor.full_name,
        "reviewed_at": reviewed_at,
        "doctor_notes": payload.doctor_notes.strip(),
    }


# ------------------------------------------------------------------
# 2. Patient-Friendly Medical Translator (EN / HI / KN)
# ------------------------------------------------------------------

@router.post("/translate", response_model=Dict[str, Any])
def translate_medical_text(
    payload: TranslateRequest,
    current_doctor: User = Depends(require_role(["doctor", "admin"])),
):
    lang = payload.language
    lower = payload.text.lower()

    term_explanations: List[Dict[str, str]] = []
    source_dict = HI_TERM_MAP if lang == "hi" else KN_TERM_MAP if lang == "kn" else SIMPLE_MEDICAL_GLOSSARY
    for term, desc in source_dict.items():
        if term in lower:
            term_explanations.append({"term": term.upper(), "simple_meaning": desc})

    header = TRANSLATOR_PREFIX[lang]
    if term_explanations:
        simplified = f"{header}:\n" + "\n".join(f"• {item['term']}: {item['simple_meaning']}" for item in term_explanations)
    else:
        simplified = (
            f"{header}: Key text preserved for patient review — \"{payload.text.strip()[:300]}\". "
            "No technical glossary terms matched automatically."
        )

    provider_used = "deterministic_medical_translator"
    if payload.use_llm:
        try:
            from app.services.llm_service import get_llm_service
            llm = get_llm_service()
            prov, mod = llm._resolve_provider_and_model(None, None)
            if prov != "mock" and llm.is_provider_configured(prov):
                lang_label = {"en": "English", "hi": "Hindi (हिन्दी)", "kn": "Kannada (ಕನ್ನಡ)"}[lang]
                sys_prompt = (
                    f"Translate and simplify the following medical text into easy-to-understand {lang_label}. "
                    "Do not diagnose or add new medical instructions."
                )
                out, res_prov, _ = llm.call_llm(sys_prompt, payload.text, provider=prov, model=mod, json_mode=False)
                if out:
                    simplified = out
                    provider_used = res_prov
        except Exception:
            pass

    return {
        "language": lang,
        "simplified_text": simplified,
        "matched_terms": term_explanations,
        "provider": provider_used,
        "warning": TRANSLATOR_WARNING,
    }


# ------------------------------------------------------------------
# 3. AI Follow-up Intelligence (Extract, Missed, Notify)
# ------------------------------------------------------------------

@router.post("/encounters/{encounter_id}/extract-follow-up", response_model=Dict[str, Any])
def extract_follow_up_from_approved_note(
    encounter_id: uuid.UUID,
    request: Request,
    current_doctor: User = Depends(require_role(["doctor"])),
    db: Session = Depends(get_db),
):
    enc = db.query(Encounter).filter(Encounter.id == encounter_id).first()
    if not enc:
        raise HTTPException(status_code=404, detail="Encounter not found.")
    if enc.doctor_id != current_doctor.id:
        raise HTTPException(status_code=403, detail="Forbidden.")

    approved_note = (
        db.query(ClinicalNote)
        .filter(ClinicalNote.encounter_id == encounter_id, ClinicalNote.status == "approved")
        .order_by(ClinicalNote.version.desc())
        .first()
    )
    if not approved_note:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A doctor-approved clinical note is required to extract follow-up dates.",
        )

    fu_text = (approved_note.follow_up or "").strip()
    if not fu_text:
        return {"extracted": False, "reason": "Approved note has no follow-up text."}

    base_dt = approved_note.approved_at or approved_note.created_at or datetime.now(timezone.utc)
    due_date, timeframe_text = _parse_relative_due_date(fu_text, base_dt)

    reminder = FollowUpReminder(
        id=uuid.uuid4(),
        encounter_id=enc.id,
        patient_id=enc.patient_id,
        instruction=fu_text,
        timeframe_text=timeframe_text,
        due_date=due_date,
        status="scheduled",
        is_completed=False,
    )
    db.add(reminder)
    db.commit()
    db.refresh(reminder)

    record_audit(
        db=db,
        user=current_doctor,
        action="FOLLOW_UP_EXTRACTED_FROM_APPROVED_NOTE",
        resource_type="FOLLOW_UP_REMINDER",
        resource_id=str(reminder.id),
        request=request,
        details={"note_id": str(approved_note.id), "timeframe": timeframe_text},
    )
    return {
        "extracted": True,
        "reminder_id": str(reminder.id),
        "instruction": reminder.instruction,
        "timeframe_text": reminder.timeframe_text,
        "due_date": reminder.due_date.isoformat() if reminder.due_date else None,
        "source_note_version": approved_note.version,
    }


@router.post("/follow-up-reminders/{reminder_id}/notify", response_model=Dict[str, Any])
def notify_patient_follow_up(
    reminder_id: uuid.UUID,
    payload: NotifyFollowUpRequest,
    request: Request,
    current_doctor: User = Depends(require_role(["doctor"])),
    db: Session = Depends(get_db),
):
    rem = db.query(FollowUpReminder).filter(FollowUpReminder.id == reminder_id).first()
    if not rem:
        raise HTTPException(status_code=404, detail="Follow-up reminder not found.")
    patient = db.query(Patient).filter(Patient.id == rem.patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found.")
    _assert_doctor_owns_patient(patient, current_doctor)

    notifs = list(patient.notifications_json or [])
    message = (payload.message or f"Follow-up reminder from Dr. {current_doctor.full_name}: {rem.instruction}").strip()
    notifs.insert(0, {
        "id": str(uuid.uuid4()),
        "type": "follow_up_reminder",
        "message": message,
        "created_at": datetime.now(timezone.utc).isoformat(),
        "read": False,
    })
    patient.notifications_json = notifs[:50]
    from sqlalchemy.orm.attributes import flag_modified
    flag_modified(patient, "notifications_json")
    db.commit()

    record_audit(
        db=db,
        user=current_doctor,
        action="PATIENT_FOLLOW_UP_NOTIFICATION_SENT",
        resource_type="FOLLOW_UP_REMINDER",
        resource_id=str(rem.id),
        request=request,
        details={"channel": "in_app_portal"},
    )
    return {
        "status": "sent",
        "channel": "in_app_portal",
        "external_sms_email_note": "In-app portal notification delivered. External SMS/email requires SMTP/Twilio provider credentials.",
    }


# ------------------------------------------------------------------
# 4. Smart Clinical Error Detection (Review Suggestions Only)
# ------------------------------------------------------------------

@router.get("/encounters/{encounter_id}/review-alerts", response_model=Dict[str, Any])
def get_smart_clinical_review_alerts(
    encounter_id: uuid.UUID,
    current_doctor: User = Depends(require_role(["doctor"])),
    db: Session = Depends(get_db),
):
    enc = db.query(Encounter).filter(Encounter.id == encounter_id).first()
    if not enc:
        raise HTTPException(status_code=404, detail="Encounter not found.")
    if enc.doctor_id != current_doctor.id:
        raise HTTPException(status_code=403, detail="Forbidden.")

    patient = db.query(Patient).filter(Patient.id == enc.patient_id).first()
    transcript = db.query(Transcript).filter(Transcript.encounter_id == encounter_id, Transcript.is_current == True).first()
    note = db.query(ClinicalNote).filter(ClinicalNote.encounter_id == encounter_id).order_by(ClinicalNote.version.desc()).first()
    rx = db.query(Prescription).filter(Prescription.encounter_id == encounter_id).order_by(Prescription.version.desc()).first()

    alerts: List[Dict[str, str]] = []

    if not note:
        alerts.append({"category": "incomplete_note", "severity": "high", "suggestion": "No clinical note created for this consultation yet."})
    else:
        for attr, label in [
            ("chief_complaint", "Chief complaint"),
            ("examination_findings", "Examination"),
            ("assessment", "Assessment"),
            ("treatment_plan", "Treatment plan"),
            ("follow_up", "Follow-up"),
        ]:
            if not getattr(note, attr, None):
                alerts.append({"category": "incomplete_note", "severity": "medium", "suggestion": f"Missing section: {label}."})

        # Inconsistency check: transcript mentions fever but note denies fever
        raw_t = (transcript.raw_text or "").lower() if transcript else ""
        note_blob = f"{note.chief_complaint or ''} {note.history_of_present_illness or ''} {note.assessment or ''}".lower()
        if ("has fever" in raw_t or "high fever" in raw_t) and ("no fever" in note_blob or "denies fever" in note_blob):
            alerts.append({
                "category": "inconsistent_information",
                "severity": "high",
                "suggestion": "Possible inconsistency: transcript reports fever while clinical note denies fever. Verify with patient.",
            })

    if rx:
        items = db.query(PrescriptionItem).filter(PrescriptionItem.prescription_id == rx.id).all()
        raw_items = [
            {
                "medicine_name": it.medicine_name,
                "strength": it.strength,
                "dose": it.dose,
                "route": it.route,
                "frequency": it.frequency,
                "duration": it.duration,
                "status": it.status,
                "confidence": it.confidence,
            }
            for it in items
        ]
        for it in items:
            missing = [lbl for lbl, v in (("dosage", it.dose), ("frequency", it.frequency), ("duration", it.duration)) if not v]
            if missing:
                alerts.append({
                    "category": "missing_prescription_field",
                    "severity": "high",
                    "suggestion": f"{it.medicine_name} is missing {', '.join(missing)}.",
                })
        safety_svc = get_drug_safety_service()
        eval_res = safety_svc.evaluate_prescription_safety(raw_items, patient_allergies=patient.known_allergies if patient else None)
        for bw in eval_res.get("blocking_warnings", []):
            alerts.append({"category": "allergy_or_safety_conflict", "severity": "critical", "suggestion": bw})
        for inter in eval_res.get("interactions", []):
            alerts.append({
                "category": "drug_interaction",
                "severity": str(inter.get("severity", "moderate")).lower(),
                "suggestion": f"{inter.get('title')} ({inter.get('drug_a')} + {inter.get('drug_b')}): {inter.get('actionable_guidance')}",
            })

    return {
        "encounter_id": str(encounter_id),
        "alerts_count": len(alerts),
        "alerts": alerts,
        "disclaimer": "Alerts are AI-assisted suggestions for licensed doctor review — NOT confirmed medical errors.",
    }


# ------------------------------------------------------------------
# 5. Doctor Productivity Assistant (Daily Overview & Missed Follow-ups)
# ------------------------------------------------------------------

@router.get("/productivity-summary", response_model=Dict[str, Any])
def get_doctor_productivity_summary(
    current_doctor: User = Depends(require_role(["doctor"])),
    db: Session = Depends(get_db),
):
    now = datetime.now(timezone.utc)
    today_start = now.replace(hour=0, minute=0, second=0, microsecond=0)

    enc_ids = [r[0] for r in db.query(Encounter.id).filter(Encounter.doctor_id == current_doctor.id).all()]
    today_consultations = (
        db.query(Encounter)
        .filter(Encounter.doctor_id == current_doctor.id, Encounter.encounter_date >= today_start)
        .count()
    )
    pending_notes = (
        db.query(ClinicalNote)
        .filter(ClinicalNote.encounter_id.in_(enc_ids), ClinicalNote.status == "draft")
        .count()
        if enc_ids
        else 0
    )
    pending_rxs = (
        db.query(Prescription)
        .filter(Prescription.encounter_id.in_(enc_ids), Prescription.status == "draft")
        .count()
        if enc_ids
        else 0
    )
    upcoming_appointments = (
        db.query(Appointment)
        .filter(
            Appointment.doctor_id == current_doctor.id,
            Appointment.status == "scheduled",
            Appointment.scheduled_for >= now,
        )
        .count()
    )
    missed_rows = (
        db.query(FollowUpReminder, Patient)
        .join(Patient, FollowUpReminder.patient_id == Patient.id)
        .filter(
            Patient.assigned_doctor_id == current_doctor.id,
            FollowUpReminder.is_completed == False,
            FollowUpReminder.due_date.isnot(None),
            FollowUpReminder.due_date < now,
        )
        .order_by(FollowUpReminder.due_date.asc())
        .all()
    )
    missed_follow_ups = [
        {
            "id": str(r.id),
            "patient_id": str(p.id),
            "patient_name": f"{p.first_name} {p.last_name}",
            "instruction": r.instruction,
            "due_date": r.due_date.isoformat() if r.due_date else None,
        }
        for r, p in missed_rows
    ]
    pending_follow_ups = (
        db.query(FollowUpReminder)
        .join(Patient, FollowUpReminder.patient_id == Patient.id)
        .filter(Patient.assigned_doctor_id == current_doctor.id, FollowUpReminder.is_completed == False)
        .count()
    )
    completed_follow_ups = (
        db.query(FollowUpReminder)
        .join(Patient, FollowUpReminder.patient_id == Patient.id)
        .filter(Patient.assigned_doctor_id == current_doctor.id, FollowUpReminder.is_completed == True)
        .count()
    )
    daily_audit_actions = (
        db.query(AuditLog)
        .filter(AuditLog.user_id == current_doctor.id, AuditLog.timestamp >= today_start)
        .count()
    )

    return {
        "generated_at": now.isoformat(),
        "today_consultations": today_consultations,
        "pending_draft_notes": pending_notes,
        "pending_draft_prescriptions": pending_rxs,
        "upcoming_appointments": upcoming_appointments,
        "pending_follow_ups": pending_follow_ups,
        "completed_follow_ups": completed_follow_ups,
        "missed_follow_ups_count": len(missed_follow_ups),
        "missed_follow_ups": missed_follow_ups,
        "daily_activity_count": daily_audit_actions,
    }
