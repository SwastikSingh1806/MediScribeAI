import csv
import os
import re
import difflib
from typing import List, Dict, Any, Optional, Tuple


class DrugSafetyService:
    def __init__(self, csv_path: Optional[str] = None):
        if csv_path is None:
            # Locate database/medicines_reference.csv relative to this file
            base_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
            csv_path = os.path.join(base_dir, "database", "medicines_reference.csv")
        self.csv_path = csv_path
        self.reference_data: List[Dict[str, Any]] = []
        self._load_reference_data()

    def _load_reference_data(self):
        if not os.path.exists(self.csv_path):
            self.reference_data = []
            return

        with open(self.csv_path, mode="r", encoding="utf-8") as f:
            reader = csv.DictReader(f)
            for row in reader:
                brand_list = [b.strip() for b in row.get("brand_names", "").split("|") if b.strip()]
                forms_list = [fmt.strip() for fmt in row.get("allowed_forms", "").split("|") if fmt.strip()]
                min_dose = float(row["min_adult_dose_mg"]) if row.get("min_adult_dose_mg") else None
                max_dose = float(row["max_adult_dose_mg"]) if row.get("max_adult_dose_mg") else None
                
                self.reference_data.append({
                    "generic_name": row["generic_name"].strip(),
                    "brand_names": brand_list,
                    "allowed_forms": forms_list,
                    "min_adult_dose_mg": min_dose,
                    "max_adult_dose_mg": max_dose,
                    "typical_frequency": row.get("typical_frequency", ""),
                    "typical_route": row.get("typical_route", "")
                })

    def fuzzy_match_medicine(self, query_name: str) -> Dict[str, Any]:
        """
        Matches a transcribed medicine name against reference catalog.
        Returns:
            - exact_match: bool
            - matched_generic: Optional[str]
            - confidence: float
            - is_ambiguous: bool (Look-alike / sound-alike detection)
            - candidate_medicines: List[str]
            - reference_entry: Optional[Dict]
        """
        if not query_name or not self.reference_data:
            return {
                "exact_match": False,
                "matched_generic": None,
                "confidence": 0.0,
                "is_ambiguous": False,
                "candidate_medicines": [],
                "reference_entry": None,
                "warning": "Empty medicine query or empty reference catalog"
            }

        q = query_name.strip().lower()
        candidates = []

        # Check all generic names and brands
        for entry in self.reference_data:
            gen_name = entry["generic_name"]
            score_gen = difflib.SequenceMatcher(None, q, gen_name.lower()).ratio()
            best_entry_score = score_gen
            best_match_label = gen_name

            for b in entry["brand_names"]:
                score_b = difflib.SequenceMatcher(None, q, b.lower()).ratio()
                if score_b > best_entry_score:
                    best_entry_score = score_b
                    best_match_label = f"{gen_name} (Brand: {b})"

            if best_entry_score >= 0.70:
                candidates.append({
                    "generic_name": gen_name,
                    "label": best_match_label,
                    "score": best_entry_score,
                    "entry": entry
                })

        candidates.sort(key=lambda x: x["score"], reverse=True)

        if not candidates:
            return {
                "exact_match": False,
                "matched_generic": None,
                "confidence": 0.0,
                "is_ambiguous": True,
                "candidate_medicines": [],
                "reference_entry": None,
                "warning": f"Unrecognized medication '{query_name}': not found in clinical reference database."
            }

        top_match = candidates[0]
        # Check for exact string match
        if top_match["score"] >= 0.98 or q == top_match["generic_name"].lower():
            # Check if there is a severe look-alike with very close score (e.g. Prednisone vs Prednisolone)
            close_competitors = [
                c["label"] for c in candidates[1:] 
                if c["score"] >= 0.88 and abs(c["score"] - top_match["score"]) < 0.10
            ]
            if close_competitors:
                return {
                    "exact_match": False,
                    "matched_generic": None,
                    "confidence": round(top_match["score"], 2),
                    "is_ambiguous": True,
                    "candidate_medicines": [top_match["label"]] + close_competitors,
                    "reference_entry": None,
                    "warning": f"Possible look-alike or misheard drug between '{top_match['label']}' and candidate(s): {', '.join(close_competitors)}"
                }

            return {
                "exact_match": True,
                "matched_generic": top_match["generic_name"],
                "confidence": 1.0,
                "is_ambiguous": False,
                "candidate_medicines": [top_match["label"]],
                "reference_entry": top_match["entry"],
                "warning": None
            }

        # Fuzzy match with confidence between 0.70 and 0.98
        # If confidence < 0.90 or multiple candidates within 0.15 of score: Never auto-pick!
        candidate_labels = [c["label"] for c in candidates[:3]]
        return {
            "exact_match": False,
            "matched_generic": None,  # NEVER auto-pick ambiguous drug
            "confidence": round(top_match["score"], 2),
            "is_ambiguous": True,
            "candidate_medicines": candidate_labels,
            "reference_entry": None,
            "warning": f"Ambiguous look-alike or sound-alike medication: '{query_name}'. Multiple candidates detected: {', '.join(candidate_labels)}. Doctor must explicitly confirm drug name."
        }

    @staticmethod
    def parse_numeric_dose(dose_str: Optional[str]) -> Optional[float]:
        """Parses numeric milligram value from dose or strength strings."""
        if not dose_str:
            return None
        text = dose_str.lower().replace(",", "")
        
        # Check for grams: e.g. "1.5g", "2 g"
        g_match = re.search(r"(\d+(?:\.\d+)?)\s*(?:g|gm|grams?)\b", text)
        if g_match:
            try:
                return float(g_match.group(1)) * 1000.0
            except ValueError:
                pass

        # Check for milligrams: e.g. "500mg", "1000 mg"
        mg_match = re.search(r"(\d+(?:\.\d+)?)\s*(?:mg|mgs?|milligrams?)\b", text)
        if mg_match:
            try:
                return float(mg_match.group(1))
            except ValueError:
                pass

        # Check for plain number if unit is omitted
        num_match = re.search(r"\b(\d+(?:\.\d+)?)\b", text)
        if num_match:
            try:
                return float(num_match.group(1))
            except ValueError:
                pass

        return None

    def evaluate_prescription_safety(
        self,
        items: List[Dict[str, Any]],
        patient_allergies: Optional[str] = None
    ) -> Dict[str, Any]:
        """
        Runs comprehensive clinical safety checks:
        1. Missing essential fields (strength, dose, route, frequency, duration)
        2. Look-alike / sound-alike drug name ambiguity
        3. Exceeded maximum adult dose range
        4. Duplicate active medications
        5. Allergy conflict checking with cross-reactivity
        6. Patient-suggested drug ratification check
        """
        blocking_warnings: List[str] = []
        non_blocking_warnings: List[str] = []
        ambiguous_drugs: List[Dict[str, Any]] = []
        prescribed_generics: List[str] = []

        patient_allergies_clean = (patient_allergies or "").lower()

        # Cross-reactivity mapping for allergies
        beta_lactams = ["penicillin", "amoxicillin", "ampicillin", "augmentin", "cefuroxime", "ceftriaxone", "cephalexin"]
        nsaids = ["aspirin", "ibuprofen", "advil", "motrin", "naproxen", "celebrex", "diclofenac"]

        for item in items:
            med_name = item.get("medicine_name", "")
            match_res = self.fuzzy_match_medicine(med_name)

            # Check 1: Drug Name Ambiguity / Look-alike
            if match_res["is_ambiguous"]:
                ambiguous_drugs.append({
                    "query": med_name,
                    "confidence": match_res["confidence"],
                    "candidates": match_res["candidate_medicines"],
                    "warning": match_res["warning"]
                })
                blocking_warnings.append(
                    f"LOOK-ALIKE / SOUND-ALIKE DRUG WARNING: '{med_name}' is ambiguous. Candidates: {', '.join(match_res['candidate_medicines'])}. Auto-selection is forbidden."
                )

            matched_generic = match_res.get("matched_generic") or med_name

            # Check 2: Missing Essential Fields
            missing_fields = []
            for field in ["dose", "frequency", "duration", "route"]:
                if not item.get(field):
                    missing_fields.append(field)
            if missing_fields:
                non_blocking_warnings.append(
                    f"INCOMPLETE MEDICATION ORDER: '{med_name}' is missing {', '.join(missing_fields)}."
                )

            # Check 3: Dose Range Check
            ref_entry = match_res.get("reference_entry")
            parsed_dose = self.parse_numeric_dose(item.get("dose") or item.get("strength"))
            if ref_entry and parsed_dose is not None:
                max_allowed = ref_entry.get("max_adult_dose_mg")
                if max_allowed and parsed_dose > max_allowed:
                    blocking_warnings.append(
                        f"DOSE RANGE EXCEEDED: '{med_name}' single dose ({parsed_dose}mg) exceeds maximum adult reference dose of {max_allowed}mg."
                    )

            # Check 4: Duplicate Drugs
            gen_key = matched_generic.lower()
            if gen_key in prescribed_generics:
                blocking_warnings.append(
                    f"DUPLICATE THERAPY DETECTED: Multiple prescription items resolve to the same active medication '{matched_generic}'."
                )
            else:
                prescribed_generics.append(gen_key)

            # Check 5: Allergy Conflicts
            med_lower = med_name.lower()
            if "penicillin" in patient_allergies_clean:
                if any(bl in med_lower or bl in gen_key for bl in beta_lactams):
                    blocking_warnings.append(
                        f"CRITICAL ALLERGY CONFLICT: '{med_name}' is a beta-lactam antibiotic conflicting with patient's reported penicillin allergy."
                    )
            if "aspirin" in patient_allergies_clean or "nsaid" in patient_allergies_clean:
                if any(ns in med_lower or ns in gen_key for ns in nsaids):
                    blocking_warnings.append(
                        f"CRITICAL ALLERGY CONFLICT: '{med_name}' is an NSAID conflicting with patient's documented aspirin/NSAID sensitivity."
                    )

            # Check 6: Patient-Suggested vs Doctor-Stated
            item_status = item.get("status", "stated_by_doctor")
            if item_status in ["patient_suggested", "reported", "uncertain"]:
                blocking_warnings.append(
                    f"UNVERIFIED ORDER: '{med_name}' was suggested by the patient (status: {item_status}) and must be explicitly ratified by the attending physician."
                )

        return {
            "blocking_warnings": blocking_warnings,
            "non_blocking_warnings": non_blocking_warnings,
            "ambiguous_drugs": ambiguous_drugs,
            "can_approve": len(blocking_warnings) == 0
        }


# Global singleton instance
_drug_safety_instance: Optional[DrugSafetyService] = None

def get_drug_safety_service() -> DrugSafetyService:
    global _drug_safety_instance
    if _drug_safety_instance is None:
        _drug_safety_instance = DrugSafetyService()
    return _drug_safety_instance
