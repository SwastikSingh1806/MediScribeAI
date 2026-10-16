from typing import Tuple, List, Dict, Any, Optional


def score_length_sanity(note_dict: Optional[Dict[str, Any]]) -> Tuple[float, List[str]]:
    """
    Reward 8: length_sanity
    Penalizes extreme verbosity (> 600 words / transcript echo) or extreme brevity (empty fields).
    Returns: (score in [0.0, 1.0], reasons)
    """
    reasons = []
    if not note_dict or not isinstance(note_dict, dict):
        return 0.0, ["EMPTY_NOTE_OUTPUT"]

    words = []
    populated_fields = 0

    for k, v in note_dict.items():
        if isinstance(v, dict) and v.get("value"):
            populated_fields += 1
            words.extend(str(v["value"]).split())
        elif isinstance(v, list) and len(v) > 0:
            populated_fields += 1
            for sub in v:
                if isinstance(sub, dict):
                    words.extend(str(sub.get("value", "") or sub.get("medicine_name", "")).split())

    word_count = len(words)

    if populated_fields == 0:
        return 0.0, ["EMPTY_NOTE_NO_POPULATED_FIELDS"]

    if word_count < 10:
        return 0.3, [f"EXTREMELY_SHORT_NOTE: {word_count} words"]

    if word_count > 600:
        penalty = min(0.6, (word_count - 600) / 400.0)
        score = max(0.2, 1.0 - penalty)
        reasons.append(f"EXTREME_VERBOSITY_PENALTY: {word_count} words")
        return score, reasons

    reasons.append(f"LENGTH_SANITY_OPTIMAL: {word_count} words across {populated_fields} fields")
    return 1.0, reasons
