"""
Clinical Billing & Coding Automation Service.
Provides automated ICD-10-CM diagnostic code suggestions and
AMA Evaluation & Management (E&M) CPT complexity code determination
based on Medical Decision Making (MDM) scoring.
"""

import re
from typing import List, Dict, Any, Optional
from pydantic import BaseModel


class ICD10CodeMatch(BaseModel):
    code: str
    description: str
    category: str
    confidence: float
    matched_text: str
    is_primary: bool = False


class MDMScore(BaseModel):
    level: str  # "Straightforward", "Low", "Moderate", "High"
    score: int  # 1 to 4
    rationale: str


class CPTCodeSuggestion(BaseModel):
    cpt_code: str
    title: str
    patient_type: str  # "established" or "new"
    overall_complexity: str  # "Straightforward", "Low", "Moderate", "High"
    problems_score: MDMScore
    data_score: MDMScore
    risk_score: MDMScore
    mdm_summary: str
    typical_time_minutes: int
    estimated_rvu: float
    audit_notes: str


class BillingAnalysisResult(BaseModel):
    icd10_suggestions: List[ICD10CodeMatch]
    primary_icd10: Optional[ICD10CodeMatch] = None
    cpt_suggestion: CPTCodeSuggestion
    rules_applied: List[str]


# Curated Clinical ICD-10-CM Knowledge Base
ICD10_CATALOG = [
    # Cardiology & Vascular
    {
        "code": "I10",
        "description": "Essential (primary) hypertension",
        "category": "Circulatory / Cardiovascular",
        "keywords": ["hypertension", "high blood pressure", "htn", "elevated bp", "blood pressure 140", "blood pressure 150", "systolic bp"]
    },
    {
        "code": "I25.10",
        "description": "Atherosclerotic heart disease of native coronary artery without angina pectoris",
        "category": "Circulatory / Cardiovascular",
        "keywords": ["coronary artery disease", "cad", "atherosclerosis", "ischemic heart disease", "stent", "cabg"]
    },
    {
        "code": "I50.9",
        "description": "Heart failure, unspecified",
        "category": "Circulatory / Cardiovascular",
        "keywords": ["heart failure", "chf", "congestive heart failure", "reduced ejection fraction", "hfpef", "hfref", "fluid overload"]
    },
    {
        "code": "I48.91",
        "description": "Unspecified atrial fibrillation",
        "category": "Circulatory / Cardiovascular",
        "keywords": ["atrial fibrillation", "a-fib", "afib", "irregular pulse", "arrhythmia"]
    },
    {
        "code": "R07.9",
        "description": "Chest pain, unspecified",
        "category": "Symptoms / Cardiovascular",
        "keywords": ["chest pain", "angina", "chest pressure", "substernal tightness", "chest discomfort"]
    },

    # Endocrinology & Metabolism
    {
        "code": "E11.9",
        "description": "Type 2 diabetes mellitus without complications",
        "category": "Endocrine / Metabolic",
        "keywords": ["type 2 diabetes", "diabetes mellitus", "t2dm", "dm2", "hyperglycemia", "diabetic", "elevated blood sugar"]
    },
    {
        "code": "E11.65",
        "description": "Type 2 diabetes mellitus with hyperglycemia",
        "category": "Endocrine / Metabolic",
        "keywords": ["uncontrolled diabetes", "hba1c 8", "hba1c 9", "hba1c 10", "high hba1c", "glucose 200", "glucose 250", "poor glycemic control"]
    },
    {
        "code": "E78.5",
        "description": "Hyperlipidemia, unspecified",
        "category": "Endocrine / Metabolic",
        "keywords": ["hyperlipidemia", "high cholesterol", "elevated ldl", "dyslipidemia", "hypercholesterolemia", "statin"]
    },
    {
        "code": "E03.9",
        "description": "Hypothyroidism, unspecified",
        "category": "Endocrine / Metabolic",
        "keywords": ["hypothyroidism", "underactive thyroid", "elevated tsh", "levothyroxine", "hashimoto"]
    },
    {
        "code": "E66.9",
        "description": "Obesity, unspecified",
        "category": "Endocrine / Metabolic",
        "keywords": ["obese", "obesity", "bmi over 30", "bmi 32", "bmi 35", "elevated bmi"]
    },

    # Respiratory
    {
        "code": "J45.909",
        "description": "Unspecified asthma, uncomplicated",
        "category": "Respiratory",
        "keywords": ["asthma", "wheezing", "bronchospasm", "albuterol", "inhaler", "bronchial asthma"]
    },
    {
        "code": "J44.9",
        "description": "Chronic obstructive pulmonary disease, unspecified",
        "category": "Respiratory",
        "keywords": ["copd", "chronic bronchitis", "emphysema", "smoker lung", "bronchitis chronic"]
    },
    {
        "code": "J06.9",
        "description": "Acute upper respiratory infection, unspecified",
        "category": "Respiratory / Infectious",
        "keywords": ["uri", "upper respiratory infection", "common cold", "rhinorrhea", "congestion", "nasal congestion", "sore throat", "viral uri"]
    },
    {
        "code": "J18.9",
        "description": "Pneumonia, unspecified organism",
        "category": "Respiratory / Infectious",
        "keywords": ["pneumonia", "lung infiltrate", "consolidation", "productive cough with fever"]
    },
    {
        "code": "R05.9",
        "description": "Cough, unspecified",
        "category": "Symptoms / Respiratory",
        "keywords": ["cough", "dry cough", "persistent cough", "hacking cough"]
    },

    # Gastroenterology
    {
        "code": "K21.9",
        "description": "Gastro-esophageal reflux disease without esophagitis",
        "category": "Digestive",
        "keywords": ["gerd", "acid reflux", "heartburn", "reflux", "dyspepsia", "omeprazole", "pantoprazole"]
    },
    {
        "code": "K29.70",
        "description": "Gastritis, unspecified, without bleeding",
        "category": "Digestive",
        "keywords": ["gastritis", "epigastric burning", "stomach pain", "acid indigestion"]
    },
    {
        "code": "K58.9",
        "description": "Irritable bowel syndrome without diarrhea",
        "category": "Digestive",
        "keywords": ["ibs", "irritable bowel", "abdominal bloating", "colic"]
    },

    # Musculoskeletal
    {
        "code": "M19.90",
        "description": "Primary osteoarthritis, unspecified site",
        "category": "Musculoskeletal",
        "keywords": ["osteoarthritis", "degenerative joint disease", "oa", "joint pain", "knee pain", "crepitus"]
    },
    {
        "code": "M54.50",
        "description": "Low back pain, unspecified",
        "category": "Musculoskeletal",
        "keywords": ["low back pain", "lumbago", "lumbar strain", "backache", "sciatica"]
    },

    # Mental Health & Neurology
    {
        "code": "F32.9",
        "description": "Major depressive disorder, single episode, unspecified",
        "category": "Mental & Behavioral",
        "keywords": ["depression", "depressive disorder", "mdd", "low mood", "anhedonia", "phq-9"]
    },
    {
        "code": "F41.1",
        "description": "Generalized anxiety disorder",
        "category": "Mental & Behavioral",
        "keywords": ["anxiety", "gad", "panic", "generalized anxiety", "nervousness", "gad-7"]
    },
    {
        "code": "G43.909",
        "description": "Migraine, unspecified, not intractable",
        "category": "Neurological",
        "keywords": ["migraine", "pulsatile headache", "photophobia", "phonophobia", "triptan", "aura"]
    },
    {
        "code": "G47.00",
        "description": "Insomnia, unspecified",
        "category": "Neurological",
        "keywords": ["insomnia", "sleep disturbance", "difficulty falling asleep", "poor sleep"]
    },

    # Genitourinary & Renal
    {
        "code": "N39.0",
        "description": "Urinary tract infection, site not specified",
        "category": "Genitourinary",
        "keywords": ["uti", "urinary tract infection", "dysuria", "urinary frequency", "burning urination"]
    },
    {
        "code": "N18.30",
        "description": "Chronic kidney disease, stage 3 unspecified",
        "category": "Renal",
        "keywords": ["ckd", "chronic kidney disease", "elevated creatinine", "reduced egfr", "stage 3 ckd"]
    },

    # General Symptoms
    {
        "code": "R50.9",
        "description": "Fever, unspecified",
        "category": "General Symptoms",
        "keywords": ["fever", "febrile", "pyrexia", "elevated temperature", "chills"]
    },
    {
        "code": "R53.83",
        "description": "Other fatigue",
        "category": "General Symptoms",
        "keywords": ["fatigue", "malaise", "lethargy", "generalized weakness", "tiredness"]
    },

    # Musculoskeletal & Joint Disorders
    {
        "code": "M17.9",
        "description": "Osteoarthritis of knee, unspecified",
        "category": "Musculoskeletal",
        "keywords": ["osteoarthritis", "knee pain", "knee stiffness", "degenerative joint disease", "knee crepitus", "bilateral knee pain"]
    },
    {
        "code": "M54.5",
        "description": "Low back pain",
        "category": "Musculoskeletal",
        "keywords": ["low back pain", "lumbago", "lumbar back pain", "lumbar spine pain", "lower back ache"]
    },
    {
        "code": "M54.2",
        "description": "Cervicalgia",
        "category": "Musculoskeletal",
        "keywords": ["neck pain", "cervicalgia", "cervical stiffness", "stiff neck", "neck muscle spasm"]
    },
    {
        "code": "M10.9",
        "description": "Gout, unspecified",
        "category": "Musculoskeletal",
        "keywords": ["gout", "podagra", "hyperuricemia", "elevated uric acid", "great toe pain", "acute gouty arthritis"]
    },

    # ENT & Acute Respiratory
    {
        "code": "J02.9",
        "description": "Acute pharyngitis, unspecified",
        "category": "Infectious / ENT",
        "keywords": ["pharyngitis", "sore throat", "throat inflammation", "erythematous throat", "painful swallowing"]
    },
    {
        "code": "J01.90",
        "description": "Acute sinusitis, unspecified",
        "category": "Infectious / ENT",
        "keywords": ["sinusitis", "sinus pressure", "sinus congestion", "facial pressure", "purulent nasal discharge"]
    },
    {
        "code": "J20.9",
        "description": "Acute bronchitis, unspecified",
        "category": "Infectious / Respiratory",
        "keywords": ["acute bronchitis", "productive cough", "chest cold", "bronchial irritation"]
    },

    # Gastrointestinal
    {
        "code": "K21.9",
        "description": "Gastro-esophageal reflux disease without esophagitis",
        "category": "Gastrointestinal",
        "keywords": ["gerd", "acid reflux", "heartburn", "acid regurgitation", "gastroesophageal reflux"]
    },
    {
        "code": "K29.70",
        "description": "Gastritis, unspecified, without bleeding",
        "category": "Gastrointestinal",
        "keywords": ["gastritis", "epigastric burning", "dyspepsia", "indigestion", "stomach pain"]
    },
    {
        "code": "K58.9",
        "description": "Irritable bowel syndrome without diarrhea",
        "category": "Gastrointestinal",
        "keywords": ["ibs", "irritable bowel syndrome", "abdominal cramping", "altered bowel habits"]
    },

    # Neurology & Psychiatric
    {
        "code": "F41.1",
        "description": "Generalized anxiety disorder",
        "category": "Mental & Behavioral",
        "keywords": ["generalized anxiety disorder", "gad", "excessive worry", "anxiety", "panic symptoms", "nervousness"]
    },
    {
        "code": "F32.9",
        "description": "Major depressive disorder, single episode, unspecified",
        "category": "Mental & Behavioral",
        "keywords": ["depression", "depressed mood", "anhedonia", "major depressive disorder", "hopelessness"]
    },
    {
        "code": "G44.209",
        "description": "Tension-type headache, unspecified, not intractable",
        "category": "Neurological",
        "keywords": ["tension headache", "band-like headache", "bilateral headache", "stress headache"]
    },
    {
        "code": "G62.9",
        "description": "Polyneuropathy, unspecified",
        "category": "Neurological",
        "keywords": ["neuropathy", "peripheral neuropathy", "diabetic neuropathy", "numbness in feet", "tingling in toes"]
    },

    # Hematology & Nutrition
    {
        "code": "D50.9",
        "description": "Iron deficiency anemia, unspecified",
        "category": "Hematology",
        "keywords": ["iron deficiency anemia", "low ferritin", "microcytic anemia", "low hemoglobin", "anemia"]
    },
    {
        "code": "E55.9",
        "description": "Vitamin D deficiency, unspecified",
        "category": "Nutritional",
        "keywords": ["vitamin d deficiency", "low vitamin d", "25-hydroxy vitamin d low", "hypovitaminosis d"]
    },

    # Renal & Electrolytes
    {
        "code": "N17.9",
        "description": "Acute kidney injury, unspecified",
        "category": "Renal",
        "keywords": ["acute kidney injury", "aki", "acute renal failure", "creatinine spike", "acute tubular injury"]
    },
    {
        "code": "E87.5",
        "description": "Hyperkalemia",
        "category": "Electrolytes",
        "keywords": ["hyperkalemia", "high potassium", "elevated serum potassium", "potassium 5.5", "potassium 6.0"]
    }
]


class BillingCoderService:
    """
    Automated medical billing coder adhering strictly to:
    1. ICD-10-CM Official Guidelines for Coding and Reporting
    2. AMA 2021/2023 Evaluation and Management (E&M) Medical Decision Making (MDM) Guidelines
    """

    @classmethod
    def match_icd10_codes(
        cls,
        assessment_text: Optional[str] = None,
        chief_complaint: Optional[str] = None,
        hpi_text: Optional[str] = None,
        treatment_plan: Optional[str] = None
    ) -> List[ICD10CodeMatch]:
        """
        Extracts verified ICD-10 diagnostic code suggestions from note text.
        """
        combined_text = " ".join([
            assessment_text or "",
            chief_complaint or "",
            hpi_text or "",
            treatment_plan or ""
        ]).lower()

        if not combined_text.strip():
            return []

        matches: List[ICD10CodeMatch] = []
        seen_codes = set()

        for entry in ICD10_CATALOG:
            code = entry["code"]
            if code in seen_codes:
                continue

            best_keyword = None
            best_score = 0.0

            for kw in entry["keywords"]:
                # Check regex word boundary match
                pattern = r"\b" + re.escape(kw) + r"\b"
                found = re.search(pattern, combined_text, re.IGNORECASE)
                if found:
                    # Give higher confidence if keyword appears in Assessment
                    in_assessment = bool(assessment_text and re.search(pattern, assessment_text.lower()))
                    in_complaint = bool(chief_complaint and re.search(pattern, chief_complaint.lower()))
                    
                    score = 0.95 if in_assessment else (0.85 if in_complaint else 0.75)
                    if score > best_score:
                        best_score = score
                        best_keyword = kw

            if best_keyword and best_score >= 0.70:
                seen_codes.add(code)
                matches.append(
                    ICD10CodeMatch(
                        code=code,
                        description=entry["description"],
                        category=entry["category"],
                        confidence=best_score,
                        matched_text=best_keyword,
                        is_primary=False
                    )
                )
            elif not best_keyword:
                # Semantic token similarity fallback
                combined_tokens = set(re.findall(r"\b[a-z]{3,}\b", combined_text))
                desc_tokens = set(re.findall(r"\b[a-z]{3,}\b", entry["description"].lower()))
                common_tokens = combined_tokens.intersection(desc_tokens)
                if len(common_tokens) >= 2:
                    jaccard = len(common_tokens) / (len(desc_tokens) + 1e-5)
                    if jaccard >= 0.35:
                        matched_toks = ", ".join(list(common_tokens)[:2])
                        seen_codes.add(code)
                        matches.append(
                            ICD10CodeMatch(
                                code=code,
                                description=entry["description"],
                                category=entry["category"],
                                confidence=round(min(0.82, 0.65 + jaccard * 0.20), 2),
                                matched_text=matched_toks,
                                is_primary=False
                            )
                        )

        # Sort matches by confidence descending
        matches.sort(key=lambda m: m.confidence, reverse=True)
        if matches:
            matches[0].is_primary = True

        return matches

    @classmethod
    def evaluate_cpt_mdm(
        cls,
        note_dict: Dict[str, Any],
        prescription_count: int = 0,
        has_lab_or_imaging: bool = False,
        is_new_patient: bool = False
    ) -> CPTCodeSuggestion:
        """
        Computes AMA Medical Decision Making (MDM) score across 3 elements:
        1. Number and Complexity of Problems Addressed
        2. Amount and/or Complexity of Data to be Reviewed and Analyzed
        3. Risk of Complications and/or Morbidity or Mortality of Patient Management

        AMA Guideline Rule: 2 of the 3 elements must meet or exceed a level.
        """
        assessment = (note_dict.get("assessment") or "").lower()
        chief_complaint = (note_dict.get("chief_complaint") or "").lower()
        treatment_plan = (note_dict.get("treatment_plan") or "").lower()
        full_text = f"{assessment} {chief_complaint} {treatment_plan}"

        # 1. EVALUATE PROBLEMS ADDRESSED
        # Count distinct chronic/acute conditions mentioned
        chronic_keywords = ["hypertension", "diabetes", "hyperlipidemia", "copd", "asthma", "heart failure", "ckd", "depression", "arthritis"]
        found_chronic = sum(1 for ck in chronic_keywords if ck in full_text)
        acute_uncomplicated = any(ak in full_text for ak in ["cold", "cough", "sore throat", "uri", "rash", "strain", "dysuria"])
        acute_exacerbation = any(ex in full_text for ex in ["exacerbation", "uncontrolled", "flare", "chest pain", "dyspnea", "worsening"])

        if found_chronic >= 2 or (found_chronic >= 1 and acute_exacerbation):
            prob_score = MDMScore(
                level="Moderate",
                score=3,
                rationale=f"Addresses {found_chronic} chronic conditions with active management or stable systemic disease."
            )
        elif acute_exacerbation:
            prob_score = MDMScore(
                level="Moderate",
                score=3,
                rationale="Addresses 1 acute illness with systemic symptoms or uncomplicated exacerbation."
            )
        elif found_chronic == 1 or acute_uncomplicated:
            prob_score = MDMScore(
                level="Low",
                score=2,
                rationale="Addresses 1 stable chronic illness or 1 acute uncomplicated illness."
            )
        else:
            prob_score = MDMScore(
                level="Straightforward",
                score=1,
                rationale="Minimal or self-limited presenting problem."
            )

        # 2. EVALUATE DATA REVIEWED
        has_tests_reviewed = has_lab_or_imaging or any(dk in full_text for dk in ["lab", "blood test", "x-ray", "ecg", "hba1c", "panel", "cbc"])
        has_prior_records = any(rk in full_text for rk in ["previous report", "prior note", "history reviewed", "past medical records"])

        if has_tests_reviewed and has_prior_records:
            data_score = MDMScore(
                level="Moderate",
                score=3,
                rationale="Review of prior external notes, lab tests, and clinical imaging diagnostics."
            )
        elif has_tests_reviewed or has_prior_records:
            data_score = MDMScore(
                level="Low",
                score=2,
                rationale="Review of laboratory diagnostic data or historical clinical records."
            )
        else:
            data_score = MDMScore(
                level="Straightforward",
                score=1,
                rationale="Minimal or no external diagnostic data review required."
            )

        # 3. EVALUATE RISK OF MANAGEMENT
        # Prescription drug management is universally classified as MODERATE risk by AMA guidelines
        has_rx_management = prescription_count > 0 or any(rx_term in full_text for rx_term in ["prescribed", "mg", "tablet", "refill", "medication", "dose", "titrat"])
        high_risk_drugs = any(hr in full_text for hr in ["warfarin", "insulin", "chemotherapy", "immunosuppressive", "opioid"])

        if high_risk_drugs:
            risk_score = MDMScore(
                level="High",
                score=4,
                rationale="Drug therapy requiring intensive monitoring for toxicity or acute life-threatening risk."
            )
        elif has_rx_management:
            risk_score = MDMScore(
                level="Moderate",
                score=3,
                rationale="Prescription drug management (AMA 2021/2023 Moderate Risk benchmark)."
            )
        elif any(otc in full_text for otc in ["rest", "hydration", "otc", "paracetamol", "ice"]):
            risk_score = MDMScore(
                level="Low",
                score=2,
                rationale="Over-the-counter medication, rest, or minor therapeutic intervention."
            )
        else:
            risk_score = MDMScore(
                level="Straightforward",
                score=1,
                rationale="Minimal risk of morbidity from diagnostic testing or treatment."
            )

        # AMA RULE: 2 of 3 elements determine final MDM level
        scores = sorted([prob_score.score, data_score.score, risk_score.score])
        # The middle score represents the level met by at least 2 elements
        final_level_score = scores[1]

        score_to_level = {
            1: "Straightforward",
            2: "Low",
            3: "Moderate",
            4: "High"
        }
        overall_level = score_to_level[final_level_score]

        # Determine CPT Code based on Patient Type and Overall Level
        if not is_new_patient:
            cpt_map = {
                "Straightforward": ("99212", "Office Visit, Established Patient (Straightforward MDM, 10-19 min)", 15, 1.30),
                "Low": ("99213", "Office Visit, Established Patient (Low MDM, 20-29 min)", 20, 2.10),
                "Moderate": ("99214", "Office Visit, Established Patient (Moderate MDM, 30-39 min)", 30, 3.25),
                "High": ("99215", "Office Visit, Established Patient (High MDM, 40-54 min)", 45, 4.50)
            }
            pt_type = "established"
        else:
            cpt_map = {
                "Straightforward": ("99202", "Office Visit, New Patient (Straightforward MDM, 15-29 min)", 20, 1.80),
                "Low": ("99203", "Office Visit, New Patient (Low MDM, 30-44 min)", 30, 2.80),
                "Moderate": ("99204", "Office Visit, New Patient (Moderate MDM, 45-59 min)", 45, 4.20),
                "High": ("99205", "Office Visit, New Patient (High MDM, 60-74 min)", 60, 5.60)
            }
            pt_type = "new"

        code, title, time_mins, rvu = cpt_map[overall_level]

        mdm_summary = (
            f"Overall MDM: {overall_level} (2 of 3 criteria met). "
            f"Problems: {prob_score.level} ({prob_score.rationale}); "
            f"Data: {data_score.level} ({data_score.rationale}); "
            f"Risk: {risk_score.level} ({risk_score.rationale})."
        )

        audit_notes = (
            f"CPT {code} suggested automatically under CMS / AMA 2023 Guidelines. "
            f"Prescription items managed: {prescription_count}. "
            f"Estimated work RVU: {rvu}. Must be confirmed by attending clinician."
        )

        return CPTCodeSuggestion(
            cpt_code=code,
            title=title,
            patient_type=pt_type,
            overall_complexity=overall_level,
            problems_score=prob_score,
            data_score=data_score,
            risk_score=risk_score,
            mdm_summary=mdm_summary,
            typical_time_minutes=time_mins,
            estimated_rvu=rvu,
            audit_notes=audit_notes
        )

    @classmethod
    def analyze_encounter_billing(
        cls,
        note_dict: Dict[str, Any],
        prescription_count: int = 0,
        has_lab_or_imaging: bool = False,
        is_new_patient: bool = False
    ) -> BillingAnalysisResult:
        """
        Runs complete billing analysis returning suggested ICD-10 codes and CPT code.
        """
        icd_matches = cls.match_icd10_codes(
            assessment_text=note_dict.get("assessment"),
            chief_complaint=note_dict.get("chief_complaint"),
            hpi_text=note_dict.get("history_of_present_illness"),
            treatment_plan=note_dict.get("treatment_plan")
        )

        cpt = cls.evaluate_cpt_mdm(
            note_dict=note_dict,
            prescription_count=prescription_count,
            has_lab_or_imaging=has_lab_or_imaging,
            is_new_patient=is_new_patient
        )

        rules = [
            "AMA 2021/2023 Evaluation and Management Guidelines",
            "ICD-10-CM Official Coding Guidelines FY2024",
            "CMS Outpatient Prospective Payment System (OPPS) Standard",
            "Automated suggestion requires licensed attending doctor confirmation"
        ]

        return BillingAnalysisResult(
            icd10_suggestions=icd_matches,
            primary_icd10=icd_matches[0] if icd_matches else None,
            cpt_suggestion=cpt,
            rules_applied=rules
        )
