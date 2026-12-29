"""
AI Consultation Intelligence API for MediScribe AI.

Analyzes an encounter's consultation transcript, clinical notes, prescriptions,
and follow-up reminders to:
- Detect important symptoms (with negation awareness)
- Organize identified medical terms into structured note buckets
- Identify missing information across the 7 structured note sections & Rx items
- Generate a concise, grounded, non-diagnostic consultation summary
- Extract follow-up instructions STRICTLY from doctor-approved notes / reminders
- Highlight uncertain or low-confidence statements needing doctor verification

Safety mandate: Never independently diagnoses patients.
"""

import re
import uuid
from typing import Any, Dict, List

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session

from app.core.security import get_current_user, record_audit
from app.db.models import (
    ClinicalNote,
    Encounter,
    FollowUpReminder,
    Patient,
    Prescription,
    PrescriptionItem,
    Transcript,
    User,
)
from app.db.session import get_db

router = APIRouter(prefix="/encounters", tags=["AI Consultation Intelligence"])

NON_DIAGNOSTIC_DISCLAIMER = (
    "Decision-support summary only — does not independently diagnose patients. "
    "All AI-extracted statements and follow-up suggestions require licensed doctor verification."
)

SYMPTOM_PATTERNS: List[tuple] = [
    ("chest pain", True),
    ("shortness of breath", True),
    ("dyspnea", True),
    ("fainting", True),
    ("syncope", True),
    ("severe headache", True),
    ("fever", False),
    ("high fever", True),
    ("cough", False),
    ("dry cough", False),
    ("sore throat", False),
    ("headache", False),
    ("dizziness", False),
    ("fatigue", False),
    ("nausea", False),
    ("vomiting", False),
    ("diarrhea", False),
    ("abdominal pain", False),
    ("back pain", False),
    ("knee pain", False),
    ("rash", False),
    ("swelling", False),
    ("edema", False),
    ("palpitations", True),
    ("wheezing", False),
    ("chills", False),
]

NEGATION_REGEX = re.compile(r"\b(no|denies|denied|without|negative for|not having|absent)\b", re.IGNORECASE)
UNCERTAINTY_REGEX = re.compile(
    r"\b(i think|maybe|might|possibly|possible|probably|not sure|unsure|sounds like|suspect|appears to)\b",
    re.IGNORECASE,
)
ALLERGY_MENTION_REGEX = re.compile(r"\b(allerg(?:y|ic|ies)|hives|anaphylaxis|penicillin|sulfa|latex)\b", re.IGNORECASE)
MEDICATION_REGEX = re.compile(
    r"\b(amoxicillin|azithromycin|metformin|lisinopril|losartan|amlodipine|atorvastatin|paracetamol|acetaminophen|ibuprofen|naproxen|aspirin|warfarin|omeprazole|pantoprazole|insulin|furosemide|carvedilol|empagliflozin|ciprofloxacin|dextromethorphan)\b",
    re.IGNORECASE,
)
VITALS_LABS_REGEX = re.compile(
    r"\b(bp|blood pressure|heart rate|pulse|spo2|oxygen|temp(?:erature)?|hba1c|glucose|sugar|creatinine|egfr|wbc|rbc|hemoglobin|hb|platelets|cholesterol|potassium|troponin)\b",
    re.IGNORECASE,
)
TIMEFRAME_REGEX = re.compile(
    r"\b(\d+\s*(?:hours?|days?|weeks?|months?|years?)|yesterday|since last (?:week|month)|follow[- ]?up in \d+\s*(?:days?|weeks?|months?))\b",
    re.IGNORECASE,
)


def _is_negated(text: str, match_start: int) -> bool:
    window = text[max(0, match_start - 28):match_start]
    return bool(NEGATION_REGEX.search(window))


def _split_follow_up_lines(text: str) -> List[str]:
    if not text or not text.strip():
        return []
    parts = [p.strip(" •-\t") for p in re.split(r"[\n;]+|(?<=\.)\s+", text.strip())]
    return [p for p in parts if len(p) >= 4]


@router.get("/{encounter_id}/intelligence", response_model=Dict[str, Any])
def get_consultation_intelligence(
    encounter_id: uuid.UUID,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    encounter = db.query(Encounter).filter(Encounter.id == encounter_id).first()
    if not encounter:
        raise HTTPException(status_code=404, detail="Encounter not found.")
    if current_user.role == "doctor" and encounter.doctor_id != current_user.id:
        raise HTTPException(status_code=403, detail="Forbidden: Encounter not assigned to you.")
    if current_user.role == "admin" and not current_user.can_access_clinical_records:
        raise HTTPException(status_code=403, detail="Forbidden: Administrator lacks clinical_records.read permission.")

    patient = db.query(Patient).filter(Patient.id == encounter.patient_id).first()
    transcript = (
        db.query(Transcript)
        .filter(Transcript.encounter_id == encounter_id, Transcript.is_current == True)
        .first()
    )
    if not transcript:
        transcript = (
            db.query(Transcript)
            .filter(Transcript.encounter_id == encounter_id)
            .order_by(Transcript.version.desc())
            .first()
        )

    latest_note = (
        db.query(ClinicalNote)
        .filter(ClinicalNote.encounter_id == encounter_id)
        .order_by(ClinicalNote.version.desc())
        .first()
    )
    approved_note = (
        db.query(ClinicalNote)
        .filter(ClinicalNote.encounter_id == encounter_id, ClinicalNote.status == "approved")
        .order_by(ClinicalNote.version.desc())
        .first()
    )
    latest_rx = (
        db.query(Prescription)
        .filter(Prescription.encounter_id == encounter_id)
        .order_by(Prescription.version.desc())
        .first()
    )
    rx_items = (
        db.query(PrescriptionItem).filter(PrescriptionItem.prescription_id == latest_rx.id).all()
        if latest_rx
        else []
    )
    reminders = db.query(FollowUpReminder).filter(FollowUpReminder.encounter_id == encounter_id).all()

    # Build normalized list of utterances
    segments: List[Dict[str, Any]] = []
    if transcript:
        if isinstance(transcript.segments_json, list) and transcript.segments_json:
            segments = transcript.segments_json
        elif transcript.raw_text:
            segments = [{"id": "raw-1", "speaker": "unknown", "text": transcript.raw_text}]

    detected_symptoms: List[Dict[str, Any]] = []
    seen_symptoms = set()
    terms_symptoms = set()
    terms_meds = set()
    terms_vitals = set()
    terms_allergies = set()
    terms_timeframes = set()
    verification_flags: List[Dict[str, Any]] = []

    for seg in segments:
        seg_id = str(seg.get("id") or "seg")
        speaker = str(seg.get("speaker") or "unknown")
        text = str(seg.get("text") or "").strip()
        if not text:
            continue

        # Symptom detection with negation check
        for sym, is_red_flag in SYMPTOM_PATTERNS:
            m = re.search(rf"\b{re.escape(sym)}\b", text, re.IGNORECASE)
            if m:
                negated = _is_negated(text, m.start())
                key = (sym, negated)
                if key not in seen_symptoms:
                    seen_symptoms.add(key)
                    detected_symptoms.append({
                        "symptom": sym,
                        "negated": negated,
                        "is_red_flag": bool(is_red_flag and not negated),
                        "speaker": speaker,
                        "segment_id": seg_id,
                        "quote": text[:200],
                    })
                if not negated:
                    terms_symptoms.add(sym)

        # Medical term buckets
        for m in MEDICATION_REGEX.findall(text):
            terms_meds.add(m.lower())
        for m in VITALS_LABS_REGEX.findall(text):
            terms_vitals.add(m.lower())
        for m in ALLERGY_MENTION_REGEX.findall(text):
            terms_allergies.add(m.lower())
        for m in TIMEFRAME_REGEX.findall(text):
            terms_timeframes.add(m.lower())

        # Statements needing doctor verification
        if UNCERTAINTY_REGEX.search(text):
            verification_flags.append({
                "category": "uncertain_statement",
                "reason": "Contains hedging/uncertain phrasing; confirm clinically before locking record.",
                "segment_id": seg_id,
                "speaker": speaker,
                "statement": text[:220],
            })
        if ALLERGY_MENTION_REGEX.search(text) and ("think" in text.lower() or "maybe" in text.lower() or "child" in text.lower() or speaker.lower() == "patient"):
            verification_flags.append({
                "category": "reported_allergy",
                "reason": "Patient-reported allergy must be verified by doctor (never assumed confirmed).",
                "segment_id": seg_id,
                "speaker": speaker,
                "statement": text[:220],
            })
        conf = seg.get("confidence")
        if isinstance(conf, (int, float)) and conf < 0.75:
            verification_flags.append({
                "category": "low_transcript_confidence",
                "reason": f"Low speech-to-text confidence ({round(conf * 100, 1)}%); verify audio.",
                "segment_id": seg_id,
                "speaker": speaker,
                "statement": text[:220],
            })
        if seg.get("is_code_switched") or seg.get("language") == "hi-en":
            verification_flags.append({
                "category": "code_switched_speech",
                "reason": "Code-switched speech detected; verify medical term accuracy.",
                "segment_id": seg_id,
                "speaker": speaker,
                "statement": text[:220],
            })

    # Include known medications from prescriptions
    for it in rx_items:
        if it.medicine_name:
            terms_meds.add(it.medicine_name.lower())

    # Identify missing information in consultation notes & prescriptions
    missing_info: List[Dict[str, str]] = []
    if not latest_note:
        missing_info.append({
            "field": "clinical_note",
            "severity": "high",
            "reason": "No structured clinical note has been generated yet for this encounter.",
        })
    else:
        required_note_checks = [
            ("chief_complaint", "Chief complaint", "high", "Primary reason for visit is missing."),
            ("history_of_present_illness", "Symptoms (HPI)", "high", "Symptom narrative / onset details are missing."),
            ("medical_history", "Medical history", "medium", "Relevant past medical/surgical history is not documented."),
            ("examination_findings", "Examination", "high", "Physical exam or vitals findings are not recorded."),
            ("assessment", "Assessment", "high", "Clinician impression/assessment is pending."),
            ("treatment_plan", "Treatment plan", "high", "Care plan is not documented."),
            ("follow_up", "Follow-up", "medium", "Follow-up timeframe and return precautions are missing."),
        ]
        for attr, label, sev, reason in required_note_checks:
            val = getattr(latest_note, attr, None)
            if not val or not str(val).strip():
                missing_info.append({"field": label, "severity": sev, "reason": reason})

        if not latest_note.allergies and not (patient and patient.known_allergies):
            missing_info.append({
                "field": "Allergies",
                "severity": "medium",
                "reason": "Allergy status is not documented (verify NKDA or known allergies).",
            })
        if latest_note.status != "approved":
            verification_flags.append({
                "category": "unapproved_note_draft",
                "reason": f"Latest clinical note (v{latest_note.version}) is still a draft and requires doctor approval.",
                "segment_id": str(latest_note.id),
                "speaker": "system",
                "statement": latest_note.chief_complaint or "Draft clinical note awaiting physician review.",
            })

    for it in rx_items:
        gaps = []
        if not it.dose:
            gaps.append("dosage")
        if not it.frequency:
            gaps.append("frequency")
        if not it.duration:
            gaps.append("duration")
        if gaps:
            missing_info.append({
                "field": f"Prescription: {it.medicine_name}",
                "severity": "high",
                "reason": f"Missing {', '.join(gaps)} on draft medication order.",
            })

    # Extract follow-up instructions STRICTLY from doctor-approved notes or explicit FollowUpReminders
    doctor_approved_follow_ups: List[Dict[str, Any]] = []
    if approved_note and approved_note.follow_up:
        for line in _split_follow_up_lines(approved_note.follow_up):
            doctor_approved_follow_ups.append({
                "source": f"approved_note_v{approved_note.version}",
                "instruction": line,
                "approved_at": approved_note.approved_at.isoformat() if approved_note.approved_at else None,
            })
    for r in reminders:
        doctor_approved_follow_ups.append({
            "source": "follow_up_reminder",
            "instruction": r.instruction,
            "timeframe_text": r.timeframe_text,
            "is_completed": r.is_completed,
        })

    # Concise grounded non-diagnostic consultation summary
    pos_syms = [s["symptom"] for s in detected_symptoms if not s["negated"]]
    neg_syms = [s["symptom"] for s in detected_symptoms if s["negated"]]
    summary_parts: List[str] = []
    if latest_note and latest_note.chief_complaint:
        summary_parts.append(f"Presenting reason: {latest_note.chief_complaint}.")
    if pos_syms:
        summary_parts.append(f"Reported symptoms: {', '.join(pos_syms[:6])}.")
    if neg_syms:
        summary_parts.append(f"Explicitly denied: {', '.join(neg_syms[:5])}.")
    if terms_meds:
        summary_parts.append(f"Medications discussed/ordered: {', '.join(sorted(terms_meds)[:6])}.")
    if missing_info:
        summary_parts.append(f"{len(missing_info)} documentation gap(s) flagged for review.")
    if not summary_parts:
        summary_parts.append("No consultation transcript or clinical note content available yet for summarization.")

    record_audit(
        db=db,
        user=current_user,
        action="ANALYZE_CONSULTATION_INTELLIGENCE",
        resource_type="ENCOUNTER",
        resource_id=str(encounter_id),
        request=request,
        details={
            "symptoms_count": len(detected_symptoms),
            "missing_count": len(missing_info),
            "verification_flags_count": len(verification_flags),
            "approved_follow_ups_count": len(doctor_approved_follow_ups),
        },
    )

    return {
        "encounter_id": str(encounter_id),
        "disclaimer": NON_DIAGNOSTIC_DISCLAIMER,
        "source_metadata": {
            "has_transcript": transcript is not None,
            "segment_count": len(segments),
            "has_note": latest_note is not None,
            "note_status": latest_note.status if latest_note else None,
            "note_version": latest_note.version if latest_note else None,
            "approved_note_present": approved_note is not None,
        },
        "consultation_summary": " ".join(summary_parts),
        "detected_symptoms": detected_symptoms,
        "medical_terms_by_section": {
            "symptoms": sorted(terms_symptoms),
            "medications": sorted(terms_meds),
            "vitals_and_labs": sorted(terms_vitals),
            "allergies": sorted(terms_allergies),
            "timeframes": sorted(terms_timeframes),
        },
        "missing_information": missing_info,
        "doctor_approved_follow_ups": doctor_approved_follow_ups,
        "verification_flags": verification_flags,
    }
