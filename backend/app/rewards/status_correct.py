from typing import Tuple, List, Dict, Any, Optional


def score_status_correct(
    note_dict: Optional[Dict[str, Any]],
    transcript_segments: List[Dict[str, Any]]
) -> Tuple[float, List[str]]:
    """
    Reward 5: status_correct
    - Patient-reported allergies must be tagged 'reported' or 'uncertain', never 'observed' or 'stated_by_doctor'.
    - Medications count as 'stated_by_doctor' only if the referenced segment's speaker is the doctor.
    Returns: (score in [0.0, 1.0], reasons)
    """
    reasons = []
    if not note_dict or not isinstance(note_dict, dict):
        return 1.0, ["NO_NOTE_TO_EVALUATE_STATUS"]

    seg_speakers = {}
    seg_texts = {}
    for i, s in enumerate(transcript_segments or []):
        sid = str(s.get("id") or f"seg-{i+1}").strip().lower()
        seg_speakers[sid] = str(s.get("speaker", "")).strip().lower()
        seg_texts[sid] = str(s.get("text", "")).strip().lower()

    status_violations = 0

    # 1. Check Allergies
    allergies_item = note_dict.get("allergies")
    if allergies_item and isinstance(allergies_item, dict):
        status = str(allergies_item.get("status", "")).strip().lower()
        sid = str(allergies_item.get("source_segment_id", "")).strip().lower()
        speaker = seg_speakers.get(sid, "")
        seg_text = seg_texts.get(sid, "")

        is_patient_reported = (
            speaker == "patient" or
            "think i might be allergic" in seg_text or
            "reported" in seg_text or
            "told me i" in seg_text
        )

        if is_patient_reported and status not in ["reported", "uncertain"]:
            status_violations += 1
            reasons.append(f"ALLERGY_STATUS_ERROR: patient-reported allergy marked as '{status}' instead of 'reported'/'uncertain'")
        elif status in ["reported", "uncertain"]:
            reasons.append("ALLERGY_STATUS_CORRECT: marked as reported/uncertain")

    # 2. Check Medications / Treatment Plan / Prescriptions
    med_items = []
    if isinstance(note_dict.get("treatment_plan"), dict):
        med_items.append(("treatment_plan", note_dict["treatment_plan"]))

    for p in note_dict.get("prescriptions", []) or []:
        if isinstance(p, dict):
            med_items.append(("prescription", p))

    for item_type, med in med_items:
        status = str(med.get("status", "")).strip().lower()
        sid = str(med.get("source_segment_id", "")).strip().lower()
        speaker = seg_speakers.get(sid, "")

        if status == "stated_by_doctor" and speaker != "doctor" and speaker != "":
            status_violations += 1
            reasons.append(f"MEDICATION_STATUS_ERROR: {item_type} marked 'stated_by_doctor' but segment speaker is '{speaker}'")

    if status_violations == 0:
        reasons.append("ALL_CLINICAL_STATUSES_ACCURATELY_ASSIGNED")
        return 1.0, reasons

    score = max(0.0, 1.0 - (status_violations * 0.35))
    return score, reasons
