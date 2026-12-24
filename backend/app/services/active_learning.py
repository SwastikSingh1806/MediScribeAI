"""
MediScribe AI - Human-in-the-Loop (HITL) Active Learning & DPO Dataset Capture Engine

Captures clinician modifications on AI-generated drafts. Computes edit distance,
section diffs, and formats Direct Preference Optimization (DPO) training tuples:
  (prompt: consultation transcript, chosen: doctor-approved note, rejected: AI draft)
Fully configurable at runtime.
"""

import uuid
import json
import logging
from datetime import datetime, timezone
from typing import Dict, Any, List, Optional, Tuple
from sqlalchemy.orm import Session
from sqlalchemy import func

from app.db.models import ClinicalNote, Transcript, DoctorFeedbackSample

logger = logging.getLogger("mediscribe.active_learning")

# Runtime Configuration State
_ACTIVE_LEARNING_CONFIG = {
    "enabled": True,
    "min_edit_ratio": 0.02,
    "auto_log_on_approval": True,
    "max_export_limit": 1000
}


def get_active_learning_config() -> Dict[str, Any]:
    return dict(_ACTIVE_LEARNING_CONFIG)


def update_active_learning_config(
    enabled: Optional[bool] = None,
    min_edit_ratio: Optional[float] = None,
    auto_log_on_approval: Optional[bool] = None
) -> Dict[str, Any]:
    if enabled is not None:
        _ACTIVE_LEARNING_CONFIG["enabled"] = bool(enabled)
    if min_edit_ratio is not None:
        _ACTIVE_LEARNING_CONFIG["min_edit_ratio"] = max(0.0, min(1.0, float(min_edit_ratio)))
    if auto_log_on_approval is not None:
        _ACTIVE_LEARNING_CONFIG["auto_log_on_approval"] = bool(auto_log_on_approval)
    return dict(_ACTIVE_LEARNING_CONFIG)


def levenshtein_distance(s1: str, s2: str) -> int:
    """Computes standard Wagner-Fischer Levenshtein edit distance."""
    if len(s1) < len(s2):
        return levenshtein_distance(s2, s1)
    if len(s2) == 0:
        return len(s1)

    previous_row = range(len(s2) + 1)
    for i, c1 in enumerate(s1):
        current_row = [i + 1]
        for j, c2 in enumerate(s2):
            insertions = previous_row[j + 1] + 1
            deletions = current_row[j] + 1
            substitutions = previous_row[j] + (c1 != c2)
            current_row.append(min(insertions, deletions, substitutions))
        previous_row = current_row

    return previous_row[-1]


def compute_token_diff(text_a: str, text_b: str) -> Dict[str, Any]:
    """Token-level set difference and Levenshtein metrics."""
    words_a = text_a.split()
    words_b = text_b.split()
    set_a = set(words_a)
    set_b = set(words_b)

    added = sorted(list(set_b - set_a))
    removed = sorted(list(set_a - set_b))

    char_distance = levenshtein_distance(text_a, text_b)
    max_len = max(len(text_a), len(text_b), 1)
    edit_ratio = round(char_distance / max_len, 4)

    return {
        "levenshtein_distance": char_distance,
        "edit_ratio": edit_ratio,
        "added_tokens": added[:15],
        "removed_tokens": removed[:15],
        "token_count_before": len(words_a),
        "token_count_after": len(words_b)
    }


def format_note_to_soap_text(note: ClinicalNote) -> str:
    """Formats ClinicalNote fields into standard readable SOAP clinical note prose."""
    lines = []
    if note.chief_complaint:
        lines.append(f"CHIEF COMPLAINT:\n{note.chief_complaint.strip()}")
    if note.history_of_present_illness:
        lines.append(f"HISTORY OF PRESENT ILLNESS:\n{note.history_of_present_illness.strip()}")
    if note.medical_history:
        lines.append(f"PAST MEDICAL HISTORY:\n{note.medical_history.strip()}")
    if note.allergies:
        lines.append(f"ALLERGIES:\n{note.allergies.strip()}")
    if note.current_medications:
        lines.append(f"CURRENT MEDICATIONS:\n{note.current_medications.strip()}")
    if note.examination_findings:
        lines.append(f"PHYSICAL EXAMINATION:\n{note.examination_findings.strip()}")
    if note.assessment:
        lines.append(f"ASSESSMENT & CLINICAL IMPRESSION:\n{note.assessment.strip()}")
    if note.treatment_plan:
        lines.append(f"TREATMENT PLAN:\n{note.treatment_plan.strip()}")
    if note.follow_up:
        lines.append(f"FOLLOW-UP & PRECAUTIONS:\n{note.follow_up.strip()}")
    return "\n\n".join(lines)


def extract_section_diffs(draft_note: ClinicalNote, approved_note: ClinicalNote) -> Dict[str, Any]:
    """Detailed section-by-section diff between AI draft and approved doctor version."""
    sections = [
        ("chief_complaint", "Chief Complaint"),
        ("history_of_present_illness", "History of Present Illness"),
        ("medical_history", "Past Medical History"),
        ("examination_findings", "Physical Examination"),
        ("assessment", "Assessment"),
        ("treatment_plan", "Treatment Plan"),
        ("follow_up", "Follow-up")
    ]

    section_diffs = {}
    for attr, label in sections:
        draft_val = getattr(draft_note, attr, "") or ""
        appr_val = getattr(approved_note, attr, "") or ""
        if draft_val.strip() != appr_val.strip():
            diff_info = compute_token_diff(draft_val, appr_val)
            section_diffs[attr] = {
                "section_label": label,
                "changed": True,
                "draft_snippet": draft_val[:120],
                "approved_snippet": appr_val[:120],
                "edit_ratio": diff_info["edit_ratio"],
                "added_tokens": diff_info["added_tokens"][:5],
                "removed_tokens": diff_info["removed_tokens"][:5]
            }

    return section_diffs


def capture_doctor_feedback_if_enabled(
    db: Session,
    note: ClinicalNote,
    doctor_id: uuid.UUID
) -> Optional[DoctorFeedbackSample]:
    """
    Called upon clinical note approval. If active learning is enabled, captures
    the tuple (transcript, AI draft, doctor approved) as a DPO preference pair.
    """
    config = get_active_learning_config()
    if not config["enabled"] or not config["auto_log_on_approval"]:
        return None

    try:
        # Retrieve original draft (version 1 or earliest draft of this encounter)
        draft_note = db.query(ClinicalNote).filter(
            ClinicalNote.encounter_id == note.encounter_id,
            ClinicalNote.version == 1
        ).first()

        # If note is already version 1, compare against initial state in summary_json if present
        if not draft_note or draft_note.id == note.id:
            draft_note = note

        # Fetch consultation transcript
        transcript = db.query(Transcript).filter(
            Transcript.encounter_id == note.encounter_id,
            Transcript.is_current == True
        ).first()
        if not transcript:
            transcript = db.query(Transcript).filter(
                Transcript.encounter_id == note.encounter_id
            ).first()

        prompt_text = transcript.raw_text if transcript and transcript.raw_text else "Consultation Transcript Not Available"

        ai_draft_text = format_note_to_soap_text(draft_note)
        doctor_approved_text = format_note_to_soap_text(note)

        # Compute full diff
        diff_info = compute_token_diff(ai_draft_text, doctor_approved_text)
        section_diffs = extract_section_diffs(draft_note, note)
        is_significant = diff_info["edit_ratio"] >= config["min_edit_ratio"]

        # Build DPO pair structure
        dpo_pair = {
            "prompt": prompt_text,
            "chosen": doctor_approved_text,
            "rejected": ai_draft_text,
            "metadata": {
                "encounter_id": str(note.encounter_id),
                "doctor_id": str(doctor_id),
                "note_id": str(note.id),
                "note_version": note.version,
                "levenshtein_distance": diff_info["levenshtein_distance"],
                "edit_ratio": diff_info["edit_ratio"],
                "is_significant_edit": is_significant,
                "modified_sections_count": len(section_diffs),
                "modified_sections": list(section_diffs.keys()),
                "captured_at": datetime.now(timezone.utc).isoformat()
            }
        }

        # Check if already logged for this note version to prevent duplicates
        existing = db.query(DoctorFeedbackSample).filter(
            DoctorFeedbackSample.encounter_id == note.encounter_id,
            DoctorFeedbackSample.note_id == note.id
        ).first()

        if existing:
            existing.doctor_approved_content = doctor_approved_text
            existing.section_diffs = section_diffs
            existing.levenshtein_distance = diff_info["levenshtein_distance"]
            existing.edit_ratio = diff_info["edit_ratio"]
            existing.is_significant_edit = is_significant
            existing.dpo_pair_json = dpo_pair
            sample = existing
        else:
            sample = DoctorFeedbackSample(
                id=uuid.uuid4(),
                encounter_id=note.encounter_id,
                doctor_id=doctor_id,
                note_id=note.id,
                prompt_transcript=prompt_text,
                ai_draft_content=ai_draft_text,
                doctor_approved_content=doctor_approved_text,
                section_diffs=section_diffs,
                levenshtein_distance=diff_info["levenshtein_distance"],
                edit_ratio=diff_info["edit_ratio"],
                is_significant_edit=is_significant,
                dpo_pair_json=dpo_pair,
                created_at=datetime.now(timezone.utc)
            )
            db.add(sample)

        db.commit()
        db.refresh(sample)
        logger.info(f"Captured doctor feedback sample {sample.id} (edit_ratio={diff_info['edit_ratio']:.3f}, significant={is_significant})")
        return sample

    except Exception as e:
        logger.error(f"Failed to capture doctor feedback sample: {e}", exc_info=True)
        return None


def export_dpo_dataset_jsonl(db: Session, min_edit_ratio: Optional[float] = None) -> str:
    """Exports all captured doctor feedback samples as a JSONL string formatted for DPO training."""
    query = db.query(DoctorFeedbackSample).order_by(DoctorFeedbackSample.created_at.desc())
    if min_edit_ratio is not None:
        query = query.filter(DoctorFeedbackSample.edit_ratio >= min_edit_ratio)

    samples = query.limit(_ACTIVE_LEARNING_CONFIG["max_export_limit"]).all()
    lines = []
    for s in samples:
        record = s.dpo_pair_json or {
            "prompt": s.prompt_transcript,
            "chosen": s.doctor_approved_content,
            "rejected": s.ai_draft_content,
            "metadata": {
                "encounter_id": str(s.encounter_id),
                "edit_ratio": float(s.edit_ratio),
                "is_significant_edit": s.is_significant_edit
            }
        }
        lines.append(json.dumps(record, ensure_ascii=False))

    return "\n".join(lines)


def get_active_learning_analytics(db: Session) -> Dict[str, Any]:
    """Computes summary KPI metrics for active learning and clinician modifications."""
    config = get_active_learning_config()
    total_samples = db.query(DoctorFeedbackSample).count()

    if total_samples == 0:
        return {
            "config": config,
            "total_feedback_samples": 0,
            "significant_edits_count": 0,
            "significant_edit_rate_pct": 0.0,
            "average_edit_ratio_pct": 0.0,
            "average_levenshtein_distance": 0,
            "top_modified_sections": [],
            "recent_samples": []
        }

    significant_count = db.query(DoctorFeedbackSample).filter(
        DoctorFeedbackSample.is_significant_edit == True
    ).count()

    avg_edit_ratio = db.query(func.avg(DoctorFeedbackSample.edit_ratio)).scalar() or 0.0
    avg_distance = db.query(func.avg(DoctorFeedbackSample.levenshtein_distance)).scalar() or 0.0

    recent = db.query(DoctorFeedbackSample).order_by(
        DoctorFeedbackSample.created_at.desc()
    ).limit(5).all()

    recent_summary = []
    section_counter: Dict[str, int] = {}

    for r in recent:
        if r.section_diffs and isinstance(r.section_diffs, dict):
            for sec_key in r.section_diffs.keys():
                section_counter[sec_key] = section_counter.get(sec_key, 0) + 1

        recent_summary.append({
            "id": str(r.id),
            "encounter_id": str(r.encounter_id),
            "edit_ratio": float(r.edit_ratio),
            "is_significant": r.is_significant_edit,
            "levenshtein_distance": r.levenshtein_distance,
            "modified_sections": list(r.section_diffs.keys()) if r.section_diffs else [],
            "created_at": r.created_at.isoformat() if r.created_at else None
        })

    top_sections = sorted(
        [{"section": k.replace("_", " ").title(), "count": v} for k, v in section_counter.items()],
        key=lambda x: x["count"],
        reverse=True
    )

    return {
        "config": config,
        "total_feedback_samples": total_samples,
        "significant_edits_count": significant_count,
        "significant_edit_rate_pct": round((significant_count / total_samples) * 100, 1) if total_samples > 0 else 0.0,
        "average_edit_ratio_pct": round(float(avg_edit_ratio) * 100, 2),
        "average_levenshtein_distance": round(float(avg_distance), 1),
        "top_modified_sections": top_sections,
        "recent_samples": recent_summary
    }
