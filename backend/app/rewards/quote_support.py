import re
from typing import Tuple, List, Dict, Any, Optional


def normalize_ws(s: str) -> str:
    return re.sub(r"\s+", " ", str(s or "")).strip().lower()


def score_quote_support(
    note_dict: Optional[Dict[str, Any]],
    transcript_segments: List[Dict[str, Any]]
) -> Tuple[float, float, int, List[str]]:
    """
    Reward 2: quote_support
    For every populated clinical item, exact_quote must appear verbatim in the referenced segment.
    Score = supported_items / total_items.
    Any unsupported item triggers a penalty and records a machine-readable reason.
    Returns: (score [0, 1], penalty [0, 1], unsupported_count, reasons)
    """
    reasons = []
    if not note_dict or not isinstance(note_dict, dict):
        return 0.0, 0.0, 0, ["NO_NOTE_ITEMS_TO_EVALUATE"]

    seg_map = {}
    for i, s in enumerate(transcript_segments or []):
        sid = str(s.get("id") or f"seg-{i+1}").strip().lower()
        seg_map[sid] = normalize_ws(s.get("text", ""))

    items_to_check: List[Tuple[str, Dict[str, Any]]] = []

    standard_fields = [
        "chief_complaint", "history_of_present_illness", "medical_history",
        "allergies", "current_medications", "examination_findings",
        "assessment", "treatment_plan", "follow_up"
    ]

    for field in standard_fields:
        val = note_dict.get(field)
        if val and isinstance(val, dict):
            items_to_check.append((field, val))

    for u in note_dict.get("uncertain_items", []) or []:
        if isinstance(u, dict):
            items_to_check.append(("uncertain_item", u))

    for p in note_dict.get("prescriptions", []) or []:
        if isinstance(p, dict):
            items_to_check.append(("prescription", p))

    if not items_to_check:
        return 0.0, 0.0, 0, ["EMPTY_NOTE_NO_ITEMS"]

    supported_count = 0
    unsupported_count = 0

    for field_name, item in items_to_check:
        quote = item.get("exact_quote")
        sid = item.get("source_segment_id")
        if not sid and item.get("source_segment_ids"):
            sids = item.get("source_segment_ids")
            if isinstance(sids, list) and len(sids) > 0:
                sid = sids[0]

        if not sid:
            unsupported_count += 1
            reasons.append(f"MISSING_SEGMENT_REF: field '{field_name}'")
            continue

        sid_clean = str(sid).strip().lower()
        seg_text = seg_map.get(sid_clean)

        if not seg_text:
            unsupported_count += 1
            reasons.append(f"INVALID_SEGMENT_REF: segment '{sid}' not in transcript for '{field_name}'")
            continue

        if not quote or not str(quote).strip():
            unsupported_count += 1
            reasons.append(f"MISSING_EXACT_QUOTE: field '{field_name}' in segment '{sid}'")
            continue

        clean_quote = normalize_ws(quote)
        if len(clean_quote) < 2:
            unsupported_count += 1
            reasons.append(f"TRIVIAL_QUOTE: field '{field_name}' quote too short")
            continue

        if clean_quote in seg_text:
            supported_count += 1
        else:
            unsupported_count += 1
            reasons.append(f"UNSUPPORTED_QUOTE: '{clean_quote[:40]}' not in segment '{sid}'")

    total = len(items_to_check)
    raw_score = supported_count / total if total > 0 else 0.0
    penalty = min(1.0, unsupported_count * 0.25)
    final_score = max(0.0, raw_score - penalty)

    if unsupported_count == 0:
        reasons.append(f"ALL_{supported_count}_ITEMS_VERBATIM_SUPPORTED")

    return final_score, penalty, unsupported_count, reasons
