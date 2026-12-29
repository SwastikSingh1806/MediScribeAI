"""
AI Medical Memory API for MediScribe AI.

Automatically organizes a patient's consultations, notes, reports, and prescriptions
into a unified longitudinal memory, detects important biomarker changes between
previous and latest reports, and supports natural-language retrieval strictly
scoped to authorized doctors.
"""

import re
import uuid
from typing import Any, Dict, List, Optional, Tuple

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.security import record_audit, require_role
from app.db.models import (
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
from app.services.lab_report_parser import LabReportParserService

router = APIRouter(prefix="/doctor/patients", tags=["AI Medical Memory"])


class MemorySearchRequest(BaseModel):
    query: str = Field(..., min_length=2, max_length=500)
    use_llm: bool = False


SYNONYM_GROUPS: List[Tuple[Tuple[str, ...], List[str]]] = [
    (("blood", "lab", "test", "cbc", "panel", "report", "compare", "result"), [
        "wbc", "rbc", "hemoglobin", "hb", "platelets", "glucose", "sugar",
        "hba1c", "creatinine", "potassium", "cholesterol", "triglycerides",
        "ldl", "hdl", "bun", "tsh", "troponin", "lab", "report", "blood",
    ]),
    (("sugar", "diabetes", "diabetic", "glucose", "hba1c"), [
        "glucose", "fasting", "sugar", "hba1c", "diabetes", "metformin", "insulin",
    ]),
    (("kidney", "renal", "creatinine", "egfr", "bun"), [
        "creatinine", "bun", "egfr", "renal", "kidney", "potassium",
    ]),
    (("heart", "cardiac", "chest", "bp", "pressure", "hypertension"), [
        "cardiac", "troponin", "chest", "blood pressure", "hypertension", "bp", "ecg",
    ]),
    (("medicine", "medication", "drug", "rx", "prescription", "tablet", "dose"), [
        "prescription", "prescribed", "medicine", "mg", "daily", "tablet", "oral", "dose",
    ]),
    (("allergy", "allergic", "reaction"), [
        "allergy", "allergic", "penicillin", "sulfa", "rash", "hives",
    ]),
    (("follow", "followup", "reminder", "next"), [
        "follow-up", "follow up", "return", "reminder", "repeat", "review",
    ]),
]

STOPWORDS = {
    "the", "and", "for", "with", "this", "that", "from", "have", "show", "give",
    "patient", "patients", "previous", "latest", "compare", "them", "what", "when",
    "were", "was", "are", "is", "in", "of", "to", "a", "an", "on", "me", "my",
    "about", "all", "results", "result", "report", "reports", "history", "between",
}


def _extract_patient_memory(db: Session, patient: Patient) -> Dict[str, Any]:
    encounters = (
        db.query(Encounter)
        .filter(Encounter.patient_id == patient.id)
        .order_by(Encounter.encounter_date.desc())
        .all()
    )
    enc_ids = [e.id for e in encounters]

    notes_by_enc: Dict[uuid.UUID, List[ClinicalNote]] = {}
    all_notes: List[ClinicalNote] = []
    rxs_by_enc: Dict[uuid.UUID, List[Prescription]] = {}
    all_rxs: List[Prescription] = []
    items_by_rx: Dict[uuid.UUID, List[PrescriptionItem]] = {}

    if enc_ids:
        all_notes = (
            db.query(ClinicalNote)
            .filter(ClinicalNote.encounter_id.in_(enc_ids))
            .order_by(ClinicalNote.created_at.desc())
            .all()
        )
        for n in all_notes:
            notes_by_enc.setdefault(n.encounter_id, []).append(n)

        all_rxs = (
            db.query(Prescription)
            .filter(Prescription.encounter_id.in_(enc_ids))
            .order_by(Prescription.created_at.desc())
            .all()
        )
        for rx in all_rxs:
            rxs_by_enc.setdefault(rx.encounter_id, []).append(rx)

        rx_ids = [rx.id for rx in all_rxs]
        if rx_ids:
            all_items = db.query(PrescriptionItem).filter(PrescriptionItem.prescription_id.in_(rx_ids)).all()
            for it in all_items:
                items_by_rx.setdefault(it.prescription_id, []).append(it)

    docs = (
        db.query(Document)
        .filter(Document.patient_id == patient.id)
        .order_by(Document.created_at.asc())
        .all()
    )
    reminders = (
        db.query(FollowUpReminder)
        .filter(FollowUpReminder.patient_id == patient.id)
        .order_by(FollowUpReminder.created_at.desc())
        .all()
    )

    # Parse structured lab trends from every document with extracted text
    lab_history: Dict[str, List[Dict[str, Any]]] = {}
    organized_reports: List[Dict[str, Any]] = []
    for d in docs:
        parsed = LabReportParserService.parse_report_text(d.extracted_text or "") if d.extracted_text else None
        doc_date = d.created_at.isoformat() if d.created_at else None
        if parsed and parsed.tests:
            for t in parsed.tests:
                lab_history.setdefault(t.test_name, []).append({
                    "document_id": str(d.id),
                    "filename": d.original_filename,
                    "date": doc_date,
                    "value": t.value,
                    "unit": t.unit,
                    "flag": t.flag,
                    "reference_range": t.reference_range,
                    "is_out_of_range": t.is_out_of_range,
                    "is_critical_panic": t.is_critical_panic,
                })
        summary_data = d.summary_json if isinstance(d.summary_json, dict) else {}
        organized_reports.append({
            "id": str(d.id),
            "filename": d.original_filename,
            "date": doc_date,
            "status": d.status,
            "confidence_score": float(d.confidence_score) if d.confidence_score is not None else None,
            "tests_count": parsed.total_tests if parsed else 0,
            "out_of_range_count": parsed.out_of_range_count if parsed else 0,
            "simple_summary": parsed.simple_summary if parsed else None,
            "primary_root_cause": summary_data.get("primary_root_cause"),
            "extracted_excerpt": (d.extracted_text or "")[:300],
            "tests": [t.model_dump() for t in parsed.tests] if parsed else [],
        })
    organized_reports.reverse()  # newest first for display

    # Compare previous vs latest values for every lab marker observed in >= 2 reports
    report_comparisons: List[Dict[str, Any]] = []
    for test_name, observations in sorted(lab_history.items()):
        if len(observations) < 2:
            continue
        prev = observations[-2]
        latest = observations[-1]
        delta = round(latest["value"] - prev["value"], 3)
        pct_change = round((delta / prev["value"]) * 100.0, 1) if prev["value"] != 0 else None

        if delta > 0:
            direction = "increased"
        elif delta < 0:
            direction = "decreased"
        else:
            direction = "unchanged"

        # Determine clinical change label strictly from reference-range flag transitions
        if not prev["is_out_of_range"] and latest["is_out_of_range"]:
            change_status = "newly_abnormal"
        elif prev["is_out_of_range"] and not latest["is_out_of_range"]:
            change_status = "improved"
        elif prev["is_critical_panic"] or latest["is_critical_panic"]:
            change_status = "critical"
        elif latest["is_out_of_range"] and prev["is_out_of_range"] and direction != "unchanged":
            # Moving further out vs closer isn't always monotonic without midpoint, flag as changed_abnormal
            change_status = "still_abnormal"
        else:
            change_status = "stable"

        report_comparisons.append({
            "test_name": test_name,
            "unit": latest["unit"] or prev["unit"],
            "reference_range": latest["reference_range"],
            "previous_value": prev["value"],
            "previous_flag": prev["flag"],
            "previous_report": prev["filename"],
            "previous_date": prev["date"],
            "latest_value": latest["value"],
            "latest_flag": latest["flag"],
            "latest_report": latest["filename"],
            "latest_date": latest["date"],
            "delta": delta,
            "pct_change": pct_change,
            "direction": direction,
            "change_status": change_status,
            "observations_count": len(observations),
            "is_important": change_status in ("newly_abnormal", "critical", "improved", "still_abnormal") or (pct_change is not None and abs(pct_change) >= 10.0),
        })

    # Prioritize important / abnormal changes first
    report_comparisons.sort(key=lambda c: (not c["is_important"], c["test_name"]))

    # Organize consultations chronologically (newest first)
    organized_consultations = []
    for e in encounters:
        enc_notes = notes_by_enc.get(e.id, [])
        latest_note = enc_notes[0] if enc_notes else None
        enc_rxs = rxs_by_enc.get(e.id, [])
        meds = [
            f"{it.medicine_name} {it.dose or ''}".strip()
            for rx in enc_rxs
            for it in items_by_rx.get(rx.id, [])
        ]
        organized_consultations.append({
            "encounter_id": str(e.id),
            "date": e.encounter_date.isoformat() if e.encounter_date else None,
            "status": e.status,
            "consent_status": e.consent_status,
            "chief_complaint": latest_note.chief_complaint if latest_note else None,
            "assessment": latest_note.assessment if latest_note else None,
            "treatment_plan": latest_note.treatment_plan if latest_note else None,
            "follow_up": latest_note.follow_up if latest_note else None,
            "note_status": latest_note.status if latest_note else None,
            "note_version": latest_note.version if latest_note else None,
            "medications": meds,
        })

    organized_notes = [
        {
            "id": str(n.id),
            "encounter_id": str(n.encounter_id),
            "version": n.version,
            "status": n.status,
            "date": (n.approved_at or n.created_at).isoformat() if (n.approved_at or n.created_at) else None,
            "chief_complaint": n.chief_complaint,
            "symptoms": n.history_of_present_illness,
            "medical_history": n.medical_history,
            "examination": n.examination_findings,
            "assessment": n.assessment,
            "treatment_plan": n.treatment_plan,
            "follow_up": n.follow_up,
        }
        for n in all_notes
    ]

    organized_prescriptions = [
        {
            "id": str(rx.id),
            "encounter_id": str(rx.encounter_id),
            "version": rx.version,
            "status": rx.status,
            "date": (rx.approved_at or rx.created_at).isoformat() if (rx.approved_at or rx.created_at) else None,
            "items": [
                {
                    "medicine_name": it.medicine_name,
                    "dose": it.dose,
                    "frequency": it.frequency,
                    "duration": it.duration,
                }
                for it in items_by_rx.get(rx.id, [])
            ],
        }
        for rx in all_rxs
    ]

    organized_reminders = [
        {
            "id": str(r.id),
            "instruction": r.instruction,
            "timeframe_text": r.timeframe_text,
            "is_completed": r.is_completed,
            "due_date": r.due_date.isoformat() if r.due_date else None,
        }
        for r in reminders
    ]

    return {
        "patient_id": str(patient.id),
        "patient_name": f"{patient.first_name} {patient.last_name}",
        "mrn": patient.mrn,
        "known_allergies": patient.known_allergies,
        "overview": {
            "total_consultations": len(organized_consultations),
            "total_notes": len(organized_notes),
            "approved_notes": sum(1 for n in organized_notes if n["status"] == "approved"),
            "total_reports": len(organized_reports),
            "parsed_lab_reports": sum(1 for r in organized_reports if r["tests_count"] > 0),
            "total_prescriptions": len(organized_prescriptions),
            "comparisons_count": len(report_comparisons),
            "important_changes_count": sum(1 for c in report_comparisons if c["is_important"]),
        },
        "report_comparisons": report_comparisons,
        "consultations": organized_consultations,
        "notes": organized_notes,
        "reports": organized_reports,
        "prescriptions": organized_prescriptions,
        "reminders": organized_reminders,
    }


def _expand_query_terms(query: str) -> Tuple[List[str], bool]:
    lower = query.lower()
    raw_tokens = [t for t in re.findall(r"[a-z0-9\-]+", lower) if len(t) >= 2 and t not in STOPWORDS]
    expanded = set(raw_tokens)
    wants_compare = any(w in lower for w in ("compare", "change", "changed", "difference", "previous", "latest", "trend", "improve", "worse"))
    for triggers, synonyms in SYNONYM_GROUPS:
        if any(tr in lower for tr in triggers):
            expanded.update(synonyms)
    return sorted(expanded), wants_compare


@router.get("/{patient_id}/memory", response_model=Dict[str, Any])
def get_patient_medical_memory(
    patient_id: uuid.UUID,
    request: Request,
    current_doctor: User = Depends(require_role(["doctor"])),
    db: Session = Depends(get_db),
):
    patient = db.query(Patient).filter(Patient.id == patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found.")
    if patient.assigned_doctor_id != current_doctor.id:
        raise HTTPException(status_code=403, detail="Forbidden: Patient is not assigned to you.")

    memory = _extract_patient_memory(db, patient)
    record_audit(
        db=db,
        user=current_doctor,
        action="VIEW_PATIENT_MEDICAL_MEMORY",
        resource_type="PATIENT",
        resource_id=str(patient.id),
        request=request,
        details={
            "reports": memory["overview"]["total_reports"],
            "comparisons": memory["overview"]["comparisons_count"],
        },
    )
    return memory


@router.post("/{patient_id}/memory/search", response_model=Dict[str, Any])
def search_patient_medical_memory(
    patient_id: uuid.UUID,
    payload: MemorySearchRequest,
    request: Request,
    current_doctor: User = Depends(require_role(["doctor"])),
    db: Session = Depends(get_db),
):
    patient = db.query(Patient).filter(Patient.id == patient_id).first()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found.")
    if patient.assigned_doctor_id != current_doctor.id:
        raise HTTPException(status_code=403, detail="Forbidden: Patient is not assigned to you.")

    memory = _extract_patient_memory(db, patient)
    terms, wants_compare = _expand_query_terms(payload.query)

    candidates: List[Dict[str, Any]] = []

    if patient.known_allergies:
        candidates.append({
            "source_type": "allergy_record",
            "id": f"allergy-{patient.id}",
            "title": "Documented Allergies",
            "date": None,
            "text": f"Allergies: {patient.known_allergies}",
        })

    for n in memory["notes"]:
        blob = " ".join(
            str(n.get(k) or "")
            for k in ("chief_complaint", "symptoms", "medical_history", "examination", "assessment", "treatment_plan", "follow_up")
        ).strip()
        if blob:
            candidates.append({
                "source_type": "clinical_note",
                "id": n["id"],
                "title": f"{'Doctor-Approved' if n['status'] == 'approved' else 'AI Draft'} Note v{n['version']}",
                "date": n["date"],
                "text": blob[:450],
            })

    for r in memory["reports"]:
        tests_str = "; ".join(f"{t['test_name']}: {t['value']} {t['unit']} ({t['flag']})" for t in r["tests"])
        blob = " | ".join(p for p in [r["filename"], tests_str, r.get("simple_summary"), r.get("primary_root_cause"), r.get("extracted_excerpt")] if p)
        candidates.append({
            "source_type": "medical_report",
            "id": r["id"],
            "title": f"Report: {r['filename']}",
            "date": r["date"],
            "text": blob[:500],
        })

    for rx in memory["prescriptions"]:
        meds_str = ", ".join(
            f"{it['medicine_name']} {it.get('dose') or ''} {it.get('frequency') or ''} {it.get('duration') or ''}".strip()
            for it in rx["items"]
        )
        candidates.append({
            "source_type": "prescription",
            "id": rx["id"],
            "title": f"Prescription v{rx['version']} ({rx['status']})",
            "date": rx["date"],
            "text": meds_str or "No line items",
        })

    for rem in memory["reminders"]:
        candidates.append({
            "source_type": "reminder",
            "id": rem["id"],
            "title": f"Follow-up Reminder ({'done' if rem['is_completed'] else 'open'})",
            "date": rem["due_date"],
            "text": rem["instruction"],
        })

    scored: List[Tuple[int, Dict[str, Any]]] = []
    for c in candidates:
        hay = f"{c['title']} {c['text']}".lower()
        score = sum(1 for t in terms if t in hay)
        if wants_compare and c["source_type"] == "medical_report":
            score += 2
        if score > 0:
            scored.append((score, c))

    scored.sort(key=lambda pair: (pair[0], pair[1].get("date") or ""), reverse=True)
    matches = [item for _, item in scored[:10]]
    comparisons = memory["report_comparisons"] if (wants_compare or any(m["source_type"] == "medical_report" for m in matches)) else []

    # Build grounded deterministic summary (never fabricate numbers!)
    summary_lines: List[str] = []
    if matches:
        summary_lines.append(f"Found {len(matches)} relevant record(s) for \"{payload.query}\" in {memory['patient_name']}'s medical memory.")
    else:
        summary_lines.append(f"No records matched \"{payload.query}\" directly for {memory['patient_name']}.")

    if comparisons:
        changed = [c for c in comparisons if c["is_important"]]
        if changed:
            bits = [
                f"{c['test_name']}: {c['previous_value']} -> {c['latest_value']} {c['unit']} ({c['change_status'].replace('_', ' ')})"
                for c in changed[:5]
            ]
            summary_lines.append("Key report changes (previous vs latest): " + "; ".join(bits) + ".")
        else:
            summary_lines.append(f"Compared {len(comparisons)} shared lab marker(s) between previous and latest reports — no major deviations flagged.")

    answer_text = " ".join(summary_lines)
    provider_used = "deterministic_memory_retriever"

    # Optional grounded LLM synthesis if explicitly requested and available
    if payload.use_llm and (matches or comparisons):
        try:
            from app.services.llm_service import get_llm_service
            llm = get_llm_service()
            prov, mod = llm._resolve_provider_and_model(None, None)
            if prov != "mock" and llm.is_provider_configured(prov):
                ctx_lines = [f"[{m['source_type']}] {m['title']} ({m['date'] or 'N/A'}): {m['text']}" for m in matches[:8]]
                if comparisons:
                    ctx_lines.append("LAB COMPARISONS: " + "; ".join(
                        f"{c['test_name']} prev={c['previous_value']} {c['unit']} ({c['previous_flag']}) -> latest={c['latest_value']} {c['unit']} ({c['latest_flag']}), delta={c['delta']}"
                        for c in comparisons[:10]
                    ))
                sys_prompt = (
                    "You are MediScribe AI Medical Memory assistant for licensed doctors. "
                    "Answer strictly from the patient records provided. Do not invent values or diagnoses."
                )
                llm_out, res_prov, _res_mod = llm.call_llm(
                    sys_prompt,
                    f"Doctor query: {payload.query}\n\nAuthorized records:\n" + "\n".join(ctx_lines),
                    provider=prov,
                    model=mod,
                    json_mode=False,
                )
                if llm_out:
                    answer_text = llm_out
                    provider_used = res_prov
        except Exception:
            pass

    record_audit(
        db=db,
        user=current_doctor,
        action="SEARCH_PATIENT_MEDICAL_MEMORY",
        resource_type="PATIENT",
        resource_id=str(patient.id),
        request=request,
        details={"query_preview": payload.query[:80], "matches": len(matches), "comparisons": len(comparisons)},
    )
    return {
        "patient_id": str(patient.id),
        "patient_name": memory["patient_name"],
        "query": payload.query,
        "answer": answer_text,
        "provider": provider_used,
        "matches": matches,
        "report_comparisons": comparisons,
    }
