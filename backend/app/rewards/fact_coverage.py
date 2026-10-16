import re
import difflib
from typing import Tuple, List, Dict, Any, Optional


def clean_tokens(s: str) -> set:
    words = re.findall(r"\b[a-zA-Z0-9]{3,}\b", str(s or "").lower())
    stopwords = {"the", "and", "for", "with", "patient", "was", "has", "have", "been", "there"}
    return {w for w in words if w not in stopwords}


def score_fact_coverage(
    note_dict: Optional[Dict[str, Any]],
    reference_note: Optional[Dict[str, Any]]
) -> Tuple[float, List[str]]:
    """
    Reward 3: fact_coverage
    Fraction of reference clinical facts present in the candidate note.
    Discourages trivially safe empty notes or single-word outputs.
    Returns: (score in [0.0, 1.0], reasons)
    """
    reasons = []
    if not reference_note or not isinstance(reference_note, dict):
        return 1.0, ["NO_REFERENCE_FACTS_SPECIFIED"]

    if not note_dict or not isinstance(note_dict, dict):
        return 0.0, ["EMPTY_CANDIDATE_ZERO_COVERAGE"]

    ref_facts = []
    for k in ["chief_complaint", "history_of_present_illness", "assessment", "treatment_plan", "allergies", "medical_history"]:
        item = reference_note.get(k)
        if item and isinstance(item, dict) and item.get("value"):
            ref_facts.append((k, str(item.get("value"))))

    if not ref_facts:
        return 1.0, ["REFERENCE_HAS_NO_CORE_FACTS"]

    # Gather all candidate text across fields
    candidate_tokens = set()
    candidate_full_text = []
    for k, v in note_dict.items():
        if isinstance(v, dict):
            val = str(v.get("value", ""))
            candidate_full_text.append(val)
            candidate_tokens.update(clean_tokens(val))
        elif isinstance(v, list):
            for sub in v:
                if isinstance(sub, dict):
                    val = str(sub.get("value", "") or sub.get("medicine_name", ""))
                    candidate_full_text.append(val)
                    candidate_tokens.update(clean_tokens(val))

    all_candidate_str = " ".join(candidate_full_text).lower()

    covered_count = 0
    for field_name, fact_str in ref_facts:
        fact_tokens = clean_tokens(fact_str)
        if not fact_tokens:
            continue

        overlap = len(fact_tokens & candidate_tokens) / len(fact_tokens)
        fuzzy_ratio = difflib.SequenceMatcher(None, fact_str.lower(), all_candidate_str).quick_ratio()

        if overlap >= 0.50 or fuzzy_ratio >= 0.50 or fact_str.lower() in all_candidate_str:
            covered_count += 1
        else:
            reasons.append(f"MISSING_FACT: {field_name} ('{fact_str[:35]}...')")

    score = covered_count / len(ref_facts) if ref_facts else 1.0
    reasons.append(f"FACT_COVERAGE: {covered_count}/{len(ref_facts)} ({score*100:.1f}%)")
    return score, reasons
