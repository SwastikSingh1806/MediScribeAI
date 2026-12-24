import csv
import os
import re
import difflib
from typing import List, Dict, Any, Optional


# Known high-risk clinical Drug-Drug Interaction (DDI) rules matrix
DRUG_INTERACTION_RULES = [
    {
        "drugs": ({"warfarin", "coumadin"}, {"ibuprofen", "naproxen", "aspirin", "diclofenac", "ketorolac", "meloxicam", "celecoxib", "nsaid"}),
        "severity": "CONTRAINDICATED",
        "title": "Anticoagulant + NSAID Bleeding Risk",
        "mechanism": "Additive antiplatelet action and gastric mucosal irritation impairs hemostasis.",
        "clinical_risk": "Severe life-threatening gastrointestinal hemorrhage and bleeding.",
        "actionable_guidance": "Avoid combination. Substitute with Acetaminophen (Paracetamol) for analgesia with INR monitoring."
    },
    {
        "drugs": ({"sildenafil", "tadalafil", "vardenafil"}, {"nitroglycerin", "isosorbide", "nitrostat", "nitrate"}),
        "severity": "CONTRAINDICATED",
        "title": "PDE5 Inhibitor + Nitrate Severe Hypotension",
        "mechanism": "Profound synergistic cGMP elevation causes widespread vasodilation.",
        "clinical_risk": "Fatal refractory hypotension, syncope, and myocardial infarction.",
        "actionable_guidance": "Strictly contraindicated within 24 hours (48h for Tadalafil). Use non-nitrate anti-anginal agents."
    },
    {
        "drugs": ({"warfarin", "coumadin"}, {"ciprofloxacin", "metronidazole", "fluconazole", "clarithromycin", "bactrim", "sulfamethoxazole"}),
        "severity": "MAJOR",
        "title": "Warfarin + CYP Inhibitor Potentiation",
        "mechanism": "Inhibition of CYP2C9 and CYP3A4 impairs S-warfarin clearance.",
        "clinical_risk": "Drastic spike in INR, hematuria, internal bleeding.",
        "actionable_guidance": "Empirically reduce Warfarin dose by 30-50% and check INR in 48-72 hours."
    },
    {
        "drugs": ({"lisinopril", "enalapril", "ramipril", "losartan", "valsartan"}, {"spironolactone", "eplerenone", "potassium", "klor-con"}),
        "severity": "MAJOR",
        "title": "RAAS Inhibitor + Potassium Sparing Hyperkalemia",
        "mechanism": "Decreased aldosterone excretion causes severe potassium retention.",
        "clinical_risk": "Life-threatening hyperkalemia, cardiac conduction blocks, asystole.",
        "actionable_guidance": "Monitor baseline serum potassium and creatinine within 7 days. Avoid potassium supplements."
    },
    {
        "drugs": ({"lisinopril", "enalapril", "ramipril", "losartan", "valsartan"}, {"ibuprofen", "naproxen", "diclofenac", "meloxicam", "nsaid"}),
        "severity": "MODERATE",
        "title": "ACEi/ARB + NSAID Renal Hemodynamic Impairment",
        "mechanism": "NSAID afferent arteriolar constriction combined with ACEi efferent vasodilation drops GFR.",
        "clinical_risk": "Acute kidney injury (triple whammy if diuretic added) and attenuated antihypertensive effect.",
        "actionable_guidance": "Limit NSAID duration to <5 days or use topical analgesics. Monitor BUN/Cr."
    },
    {
        "drugs": ({"metformin", "glucophage"}, {"iodinated", "contrast", "iohexol"}),
        "severity": "MAJOR",
        "title": "Metformin + Contrast Nephrotoxicity",
        "mechanism": "Contrast-induced nephropathy leads to toxic systemic metformin accumulation.",
        "clinical_risk": "Severe lactic acidosis with high mortality.",
        "actionable_guidance": "Withhold Metformin at time of or prior to iodinated radiocontrast procedure; resume after 48h if eGFR stable."
    },
    {
        "drugs": ({"sertraline", "fluoxetine", "escitalopram", "paroxetine", "citalopram", "ssri", "snri"}, {"tramadol", "linezolid", "triptan", "sumatriptan", "dextromethorphan"}),
        "severity": "MAJOR",
        "title": "Serotonergic Agent Toxicity (Serotonin Syndrome)",
        "mechanism": "Excessive central and peripheral 5-HT receptor stimulation.",
        "clinical_risk": "Serotonin syndrome: hyperthermia, clonus, autonomic instability, delirium.",
        "actionable_guidance": "Avoid combination or monitor closely for tremors, diaphoresis, and hyperreflexia."
    },
    {
        "drugs": ({"simvastatin", "atorvastatin", "lovastatin"}, {"clarithromycin", "erythromycin", "itraconazole", "ketoconazole", "diltiazem"}),
        "severity": "MAJOR",
        "title": "Statin + CYP3A4 Inhibitor Rhabdomyolysis",
        "mechanism": "Potent CYP3A4 blockade increases statin AUC up to 10-fold.",
        "clinical_risk": "Severe myopathy, rhabdomyolysis, dark urine, acute tubular necrosis.",
        "actionable_guidance": "Temporarily suspend Statin during antibiotic course or switch to Pravastatin/Rosuvastatin."
    },
    {
        "drugs": ({"ciprofloxacin", "levofloxacin", "moxifloxacin"}, {"ondansetron", "amiodarone", "azithromycin", "haloperidol"}),
        "severity": "MAJOR",
        "title": "Additive QTc Prolongation Arrhythmia",
        "mechanism": "Blockade of hERG potassium channels delays cardiac repolarization.",
        "clinical_risk": "Torsades de Pointes, polymorphic ventricular tachycardia, sudden cardiac death.",
        "actionable_guidance": "Obtain baseline 12-lead ECG. Avoid concurrent administration in patients with baseline QTc > 450ms."
    },
    {
        "drugs": ({"clopidogrel", "plavix"}, {"omeprazole", "esomeprazole"}),
        "severity": "MODERATE",
        "title": "Clopidogrel Activation Blockade by PPI",
        "mechanism": "Omeprazole inhibits CYP2C19, the enzyme responsible for converting clopidogrel into active metabolite.",
        "clinical_risk": "Diminished antiplatelet response; increased recurrent myocardial infarction / stent thrombosis.",
        "actionable_guidance": "Substitute Omeprazole with Pantoprazole or an H2-blocker like Famotidine."
    },
    {
        "drugs": ({"metoprolol", "atenolol", "propranolol", "carvedilol"}, {"verapamil", "diltiazem"}),
        "severity": "MAJOR",
        "title": "Beta-Blocker + Non-Dihydropyridine CCB Cardiodepression",
        "mechanism": "Combined negative chronotropic and inotropic effects on SA and AV nodes.",
        "clinical_risk": "Severe bradycardia, high-grade AV nodal conduction block, cardiogenic shock.",
        "actionable_guidance": "Avoid concurrent use. Use Dihydropyridine CCB (e.g. Amlodipine) if dual therapy is indicated."
    },
    {
        "drugs": ({"digoxin", "lanoxin"}, {"amiodarone", "verapamil", "clarithromycin"}),
        "severity": "MAJOR",
        "title": "Digoxin Toxicity via P-gp / Renal Clearance Impairment",
        "mechanism": "P-glycoprotein efflux inhibition and renal clearance reduction increases digoxin levels.",
        "clinical_risk": "Digoxin toxicity: visual xanthopsia, nausea, ventricular bigeminy, fatal heart block.",
        "actionable_guidance": "Reduce Digoxin dose by 50% when initiating Amiodarone. Check serum digoxin levels in 5-7 days."
    },
    {
        "drugs": ({"methotrexate"}, {"ibuprofen", "naproxen", "aspirin", "amoxicillin", "penicillin", "bactrim", "trimethoprim"}),
        "severity": "CONTRAINDICATED",
        "title": "Methotrexate + Antifolate / NSAID Hematologic Toxicity",
        "mechanism": "Competition for renal tubular transport and additive folate inhibition produces severe methotrexate accumulation.",
        "clinical_risk": "Severe fatal bone marrow suppression, aplastic anemia, pancytopenia, and mucositis.",
        "actionable_guidance": "Avoid co-administration. Substitute non-NSAID analgesics and non-sulfa antimicrobials."
    },
    {
        "drugs": ({"lithium"}, {"lisinopril", "enalapril", "ramipril", "losartan", "valsartan", "ibuprofen", "naproxen", "hydrochlorothiazide", "furosemide"}),
        "severity": "MAJOR",
        "title": "Lithium Toxicity via Renal Clearance Impairment",
        "mechanism": "NSAIDs and RAAS/diuretic agents decrease GFR and stimulate proximal tubular lithium reabsorption.",
        "clinical_risk": "Severe neurotoxicity, coarse tremors, ataxia, confusion, cardiac arrhythmias, seizures.",
        "actionable_guidance": "Monitor serum lithium concentration within 48-72 hours. Consider empirical 25-50% lithium reduction."
    },
    {
        "drugs": ({"apixaban", "rivaroxaban", "dabigatran"}, {"ibuprofen", "naproxen", "aspirin", "clopidogrel", "ketorolac", "diclofenac"}),
        "severity": "MAJOR",
        "title": "DOAC + Antiplatelet / NSAID Synergistic Hemorrhage",
        "mechanism": "Simultaneous direct factor Xa/IIa inhibition and platelet COX-1 inhibition.",
        "clinical_risk": "Significant major gastrointestinal and intracranial bleeding risk.",
        "actionable_guidance": "Avoid routine combination unless indicated for recent ACS/PCI with gastroprotection (PPI) and minimum duration."
    },
    {
        "drugs": ({"fluconazole"}, {"warfarin", "glimepiride", "gliclazide", "atorvastatin", "simvastatin"}),
        "severity": "MAJOR",
        "title": "Fluconazole CYP2C9 / CYP3A4 Potentiation",
        "mechanism": "Potent inhibition of CYP2C9 and CYP3A4 elevates plasma concentrations of co-administered substrates.",
        "clinical_risk": "Acute INR elevation with hemorrhage; profound refractory hypoglycemia; increased statin myopathy.",
        "actionable_guidance": "Empirically decrease Warfarin / Sulfonylurea dose by 30-50% during fluconazole therapy and monitor glucose/INR."
    },
    {
        "drugs": ({"empagliflozin", "dapagliflozin"}, {"furosemide", "torsemide", "hydrochlorothiazide"}),
        "severity": "MODERATE",
        "title": "SGLT2 Inhibitor + Diuretic Volume Depletion",
        "mechanism": "Additive osmotic and loop diuresis accelerates intravascular volume contraction.",
        "clinical_risk": "Symptomatic orthostatic hypotension, syncope, and pre-renal azotemia.",
        "actionable_guidance": "Assess volume status prior to initiation. Advise adequate hydration and monitor standing blood pressure."
    }
]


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
        patient_allergies: Optional[str] = None,
        current_active_medications: Optional[List[str]] = None
    ) -> Dict[str, Any]:
        """
        Runs comprehensive clinical safety checks:
        1. Missing essential fields (strength, dose, route, frequency, duration)
        2. Look-alike / sound-alike drug name ambiguity
        3. Exceeded maximum adult dose range
        4. Duplicate active medications (within prescription and across past active encounters)
        5. Allergy conflict checking with cross-reactivity
        6. Patient-suggested drug ratification check
        7. Multi-encounter Drug-Drug Interaction (DDI) checking
        """
        blocking_warnings: List[str] = []
        non_blocking_warnings: List[str] = []
        ambiguous_drugs: List[Dict[str, Any]] = []
        prescribed_generics: List[str] = []

        patient_allergies_clean = (patient_allergies or "").lower()
        active_meds = [str(m).strip() for m in (current_active_medications or []) if str(m).strip()]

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

            # Check 4: Duplicate Drugs (Within order and across active medications)
            gen_key = matched_generic.lower()
            if gen_key in prescribed_generics:
                blocking_warnings.append(
                    f"DUPLICATE THERAPY DETECTED: Multiple prescription items resolve to the same active medication '{matched_generic}'."
                )
            else:
                prescribed_generics.append(gen_key)

            for prior_act in active_meds:
                prior_match = self.fuzzy_match_medicine(prior_act)
                prior_gen = (prior_match.get("matched_generic") or prior_act).lower()
                if prior_gen == gen_key:
                    non_blocking_warnings.append(
                        f"CONCURRENT ACTIVE THERAPY WARNING: Patient is already actively taking '{prior_act}' ({matched_generic}) from prior clinical record."
                    )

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

        # Check 7: Real-time Multi-Encounter Drug-Drug Interactions (DDI)
        med_names = [it.get("medicine_name", "") for it in items if it.get("medicine_name")]
        all_eval_names = list(set(med_names + active_meds))
        ddi_interactions = self.check_drug_drug_interactions(all_eval_names)
        for inter in ddi_interactions:
            sev = inter.get("severity")
            if sev == "CONTRAINDICATED":
                blocking_warnings.append(
                    f"CONTRAINDICATED DRUG INTERACTION: {inter['title']} between '{inter['drug_a']}' and '{inter['drug_b']}'. {inter['clinical_risk']} Guidance: {inter['actionable_guidance']}"
                )
            elif sev == "MAJOR":
                blocking_warnings.append(
                    f"MAJOR DRUG INTERACTION: {inter['title']} between '{inter['drug_a']}' and '{inter['drug_b']}'. {inter['clinical_risk']} Guidance: {inter['actionable_guidance']}"
                )
            elif sev == "MODERATE":
                non_blocking_warnings.append(
                    f"MODERATE DRUG INTERACTION: {inter['title']} between '{inter['drug_a']}' and '{inter['drug_b']}'. Guidance: {inter['actionable_guidance']}"
                )

        return {
            "blocking_warnings": blocking_warnings,
            "non_blocking_warnings": non_blocking_warnings,
            "ambiguous_drugs": ambiguous_drugs,
            "interactions": ddi_interactions,
            "can_approve": len(blocking_warnings) == 0
        }

    def check_drug_drug_interactions(self, medicine_names: List[str]) -> List[Dict[str, Any]]:
        """
        Evaluates pairs of medications against the clinical DDI rules matrix.
        Returns detailed list of identified Drug-Drug Interactions.
        """
        if not medicine_names or len(medicine_names) < 2:
            return []

        resolved = []
        for name in medicine_names:
            if not name:
                continue
            clean_name = str(name).strip()
            match = self.fuzzy_match_medicine(clean_name)
            gen = match.get("matched_generic") or clean_name
            resolved.append({"original": clean_name, "generic": gen.lower()})

        interactions: List[Dict[str, Any]] = []
        seen_pairs = set()

        for i in range(len(resolved)):
            for j in range(i + 1, len(resolved)):
                d1 = resolved[i]
                d2 = resolved[j]

                # Don't compare identical drugs (that's handled by duplicate therapy check)
                if d1["generic"] == d2["generic"]:
                    continue

                pair_key = tuple(sorted([d1["generic"], d2["generic"]]))
                if pair_key in seen_pairs:
                    continue

                for rule in DRUG_INTERACTION_RULES:
                    set_a, set_b = rule["drugs"]
                    match_ab = (any(term in d1["generic"] or d1["generic"] in term for term in set_a) and
                                any(term in d2["generic"] or d2["generic"] in term for term in set_b))
                    match_ba = (any(term in d2["generic"] or d2["generic"] in term for term in set_a) and
                                any(term in d1["generic"] or d1["generic"] in term for term in set_b))

                    if match_ab or match_ba:
                        seen_pairs.add(pair_key)
                        interactions.append({
                            "drug_a": d1["original"],
                            "drug_b": d2["original"],
                            "generic_a": d1["generic"],
                            "generic_b": d2["generic"],
                            "severity": rule["severity"],
                            "title": rule["title"],
                            "mechanism": rule["mechanism"],
                            "clinical_risk": rule["clinical_risk"],
                            "actionable_guidance": rule["actionable_guidance"],
                            "requires_override": rule["severity"] in ["CONTRAINDICATED", "MAJOR"]
                        })
                        break

        severity_order = {"CONTRAINDICATED": 0, "MAJOR": 1, "MODERATE": 2, "MINOR": 3}
        interactions.sort(key=lambda x: severity_order.get(x["severity"], 99))
        return interactions


# Global singleton instance
_drug_safety_instance: Optional[DrugSafetyService] = None

def get_drug_safety_service() -> DrugSafetyService:
    global _drug_safety_instance
    if _drug_safety_instance is None:
        _drug_safety_instance = DrugSafetyService()
    return _drug_safety_instance
