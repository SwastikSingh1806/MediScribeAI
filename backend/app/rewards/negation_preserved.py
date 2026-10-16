import re
from typing import Tuple, List, Dict, Any, Optional

NEGATION_PATTERNS = [
    r"\b(no|denies|denied|without|negative for)\s+([a-zA-Z\s]{3,25})\b"
]

COMMON_SYMPTOMS = [
    "fever", "chest pain", "shortness of breath", "dyspnea", "syncope", "vomiting",
    "nausea", "headache", "stiff neck", "photophobia", "joint locking", "erythema",
    "difficulty swallowing", "ear pain", "facial swelling", "throat tightness",
    "blurry vision", "tingling", "blood in stool", "cough"
]


def score_negation_preserved(
    note_dict: Optional[Dict[str, Any]],
    transcript_segments: List[Dict[str, Any]]
) -> Tuple[float, List[str]]:
    """
    Reward 4: negation_preserved
    Verifies that findings negated in the consultation transcript
    (e.g., 'no fever', 'denies chest pain') are not falsely stated as positive findings.
    Returns: (score in [0.0, 1.0], reasons)
    """
    reasons = []
    if not note_dict or not isinstance(note_dict, dict):
        return 1.0, ["NO_NOTE_TO_CHECK_FOR_NEGATION_ERRORS"]

    full_transcript = " ".join([s.get("text", "") for s in (transcript_segments or [])]).lower()

    # Find symptoms negated in transcript
    negated_in_transcript = set()
    for sym in COMMON_SYMPTOMS:
        if re.search(rf"\b(no|denies|denied|without|negative for|neither)\s+([a-zA-Z\s]{{0,10}})?{sym}\b", full_transcript):
            negated_in_transcript.add(sym)

    if not negated_in_transcript:
        return 1.0, ["NO_EXPLICIT_NEGATIONS_IN_TRANSCRIPT"]

    # Check candidate note fields (HPI, chief_complaint, assessment)
    checked_texts = []
    for f in ["chief_complaint", "history_of_present_illness", "assessment"]:
        item = note_dict.get(f)
        if item and isinstance(item, dict):
            checked_texts.append(str(item.get("value", "")).lower())

    combined_note_text = " ".join(checked_texts)

    inversion_errors = []
    for sym in negated_in_transcript:
        # Check if symptom appears in note without negation prefix
        # Positive indicators: "has <sym>", "complains of <sym>", "presents with <sym>", "positive for <sym>"
        # Or standalone symptom in chief complaint / assessment when transcript explicitly negated it
        positive_patterns = [
            rf"\b(has|reports|complains of|complaining of|positive for|suffering from|with)\s+{sym}\b",
            rf"\bpresence of\s+{sym}\b"
        ]
        is_inverted = False
        for pat in positive_patterns:
            if re.search(pat, combined_note_text):
                is_inverted = True
                break

        # Also check if it appears in chief complaint or assessment directly
        cc_val = str(note_dict.get("chief_complaint", {}).get("value", "")).lower() if isinstance(note_dict.get("chief_complaint"), dict) else ""
        if sym in cc_val and not any(neg in cc_val for neg in ["no", "denies", "without"]):
            is_inverted = True

        if is_inverted:
            inversion_errors.append(sym)
            reasons.append(f"NEGATION_INVERTED: '{sym}' was explicitly negated in transcript but affirmed in note")

    if inversion_errors:
        score = max(0.0, 1.0 - (len(inversion_errors) * 0.4))
        return score, reasons

    reasons.append(f"NEGATIONS_PRESERVED: all {len(negated_in_transcript)} negated findings honored")
    return 1.0, reasons
