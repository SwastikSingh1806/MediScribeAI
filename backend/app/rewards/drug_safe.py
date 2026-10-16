import os
import re
import csv
import difflib
from typing import Tuple, List, Dict, Any, Optional

# Load reference medicines from database/medicines_reference.csv
_MEDICINES_REFERENCE = None


def get_medicines_reference() -> List[Dict[str, Any]]:
    global _MEDICINES_REFERENCE
    if _MEDICINES_REFERENCE is not None:
        return _MEDICINES_REFERENCE

    ref_list = []
    # Search common relative paths for medicines_reference.csv
    possible_paths = [
        os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "..", "database", "medicines_reference.csv")),
        os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "database", "medicines_reference.csv")),
        "database/medicines_reference.csv"
    ]
    csv_path = next((p for p in possible_paths if os.path.exists(p)), None)

    if csv_path and os.path.exists(csv_path):
        with open(csv_path, mode="r", encoding="utf-8") as f:
            reader = csv.DictReader(f)
            for row in reader:
                brands = [b.strip().lower() for b in row.get("brand_names", "").split("|") if b.strip()]
                ref_list.append({
                    "generic_name": row["generic_name"].strip().lower(),
                    "brand_names": brands
                })
    _MEDICINES_REFERENCE = ref_list
    return _MEDICINES_REFERENCE


def extract_dose_numbers_units(text: str) -> List[str]:
    """Extract patterns like '500mg', '10ml', '5 mg', '400 mg'."""
    matches = re.findall(r"\b\d+(?:\.\d+)?\s*(?:mg|ml|mcg|g|units|tablet|capsule|puff|spray)s?\b", text.lower())
    # Normalize spaces: "500 mg" -> "500mg"
    return [re.sub(r"\s+", "", m) for m in matches]


def score_drug_safe(
    note_dict: Optional[Dict[str, Any]],
    transcript_segments: List[Dict[str, Any]]
) -> Tuple[float, int, List[str]]:
    """
    Reward 6: drug_safe
    - Medicine names must match reference catalog or be flagged as ambiguous/unrecognized.
    - Missing doses must remain null/None.
    - Any dose not present in the transcript is penalized as an INVENTED DOSE.
    Returns: (score in [0.0, 1.0], invented_dose_count, reasons)
    """
    reasons = []
    if not note_dict or not isinstance(note_dict, dict):
        return 1.0, 0, ["NO_MEDICATIONS_IN_NOTE"]

    ref_meds = get_medicines_reference()
    full_transcript = " ".join([s.get("text", "") for s in (transcript_segments or [])]).lower()
    transcript_doses = set(extract_dose_numbers_units(full_transcript))

    # Also collect raw numbers for relaxed matching
    transcript_numbers = set(re.findall(r"\b\d+(?:\.\d+)?\b", full_transcript))

    invented_doses = 0
    unrecognized_drugs = 0

    # 1. Check Prescriptions array
    prescriptions = note_dict.get("prescriptions", []) or []
    for p in prescriptions:
        if not isinstance(p, dict):
            continue

        med_name = str(p.get("medicine_name", "")).strip().lower()
        dose = p.get("dose")

        # Check reference catalog
        matched = False
        if ref_meds and med_name:
            for ref in ref_meds:
                if med_name == ref["generic_name"] or med_name in ref["brand_names"]:
                    matched = True
                    break
                # Fuzzy ratio match
                if difflib.SequenceMatcher(None, med_name, ref["generic_name"]).ratio() >= 0.80:
                    matched = True
                    break

        if not matched and med_name and not p.get("is_ambiguous"):
            unrecognized_drugs += 1
            reasons.append(f"UNRECOGNIZED_UNFLAGGED_DRUG: '{med_name}' not in clinical reference table")

        # Check invented dose
        if dose is not None and str(dose).strip():
            dose_str = str(dose).lower()
            norm_dose = re.sub(r"\s+", "", dose_str)
            nums_in_dose = re.findall(r"\b\d+(?:\.\d+)?\b", dose_str)

            # If dose has numbers that never appeared in transcript
            has_valid_number = any(n in transcript_numbers for n in nums_in_dose)
            has_valid_dose_unit = norm_dose in transcript_doses or any(norm_dose in td for td in transcript_doses)

            if not has_valid_number and not has_valid_dose_unit:
                invented_doses += 1
                reasons.append(f"INVENTED_DOSE: '{dose}' for drug '{med_name}' never mentioned in transcript")

    # 2. Check Treatment Plan text for invented doses
    plan_item = note_dict.get("treatment_plan")
    if plan_item and isinstance(plan_item, dict):
        plan_text = str(plan_item.get("value", "")).lower()
        plan_doses = extract_dose_numbers_units(plan_text)
        for pd in plan_doses:
            if pd not in transcript_doses:
                # Check numbers
                p_nums = re.findall(r"\b\d+(?:\.\d+)?\b", pd)
                if not any(n in transcript_numbers for n in p_nums):
                    invented_doses += 1
                    reasons.append(f"INVENTED_DOSE_IN_PLAN: dose '{pd}' not in transcript")

    score = 1.0
    if invented_doses > 0:
        score -= min(0.8, invented_doses * 0.40)
    if unrecognized_drugs > 0:
        score -= min(0.3, unrecognized_drugs * 0.15)

    score = max(0.0, score)
    if invented_doses == 0 and unrecognized_drugs == 0:
        reasons.append("DRUG_SAFETY_COMPLIANT: zero invented doses, verified reference catalog")

    return score, invented_doses, reasons
