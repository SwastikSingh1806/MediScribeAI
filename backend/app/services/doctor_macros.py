"""
Doctor Clinical Macro & Dot-Phrase Expansion Engine.
Allows physicians to define and expand standard clinical shortcuts
(e.g., '.htn', '.dm2', '.normexam', '.ros_negative', '.wellness_plan')
to accelerate SOAP note documentation and personalize their scribe workflow.
"""

from typing import Dict, Any, List, Optional
from pydantic import BaseModel


class ClinicalMacro(BaseModel):
    id: str
    trigger: str  # e.g., ".htn"
    title: str
    target_section: str  # "assessment", "plan", "examination_findings", "history_of_present_illness", "all"
    content: str
    specialty: str = "General Internal Medicine"
    is_system_default: bool = True


# Standard Evidence-Based Clinical Macros
DEFAULT_MACROS: List[Dict[str, Any]] = [
    {
        "id": "macro-htn",
        "trigger": ".htn",
        "title": "Hypertension Management Plan",
        "target_section": "treatment_plan",
        "specialty": "Cardiology / Internal Med",
        "content": (
            "1. Continue ACE-Inhibitor / ARB as directed. Avoid concurrent NSAID use to preserve renal hemodynamics.\n"
            "2. Dietary Sodium restriction: DASH diet (< 2,000 mg/day).\n"
            "3. Home Blood Pressure monitoring: Log morning and evening resting seated BP in duplicate.\n"
            "4. Order Basic Metabolic Panel (BUN/Creatinine/K+) in 4-6 weeks to evaluate renal stability.\n"
            "5. Return to clinic in 3 months or sooner if systolic BP exceeds 160 mmHg."
        )
    },
    {
        "id": "macro-dm2",
        "trigger": ".dm2",
        "title": "Type 2 Diabetes Glycemic Protocol",
        "target_section": "treatment_plan",
        "specialty": "Endocrinology / Internal Med",
        "content": (
            "1. Glycemic Target: Individualized HbA1c < 7.0% without significant hypoglycemia.\n"
            "2. Continue Metformin 500mg BID with meals. Withhold temporarily prior to iodinated radiocontrast procedures.\n"
            "3. Lifestyle counseling: Certified Diabetes Care and Education Specialist (CDCES) referral.\n"
            "4. Preventative Health: Annual dilated eye exam, comprehensive monofilament foot exam, and spot urine albumin-to-creatinine ratio.\n"
            "5. Repeat HbA1c in 90 days."
        )
    },
    {
        "id": "macro-normexam",
        "trigger": ".normexam",
        "title": "Comprehensive Normal Physical Exam",
        "target_section": "examination_findings",
        "specialty": "General Medicine",
        "content": (
            "Constitutional: Well-developed, well-nourished, alert and oriented x3, in no acute distress.\n"
            "HEENT: Normocephalic, atraumatic. Pupils equal, round, and reactive to light. Oropharynx clear, moist mucous membranes.\n"
            "Cardiovascular: Regular rate and rhythm, normal S1 and S2. No murmurs, gallops, or friction rubs. Peripheral pulses intact bilaterally.\n"
            "Pulmonary: Clear to auscultation bilaterally. No wheezes, rales, or rhonchi. Respiration unlabored.\n"
            "Abdomen: Soft, non-tender, non-distended. Active bowel sounds throughout all four quadrants. No hepatosplenomegaly or peritoneal signs.\n"
            "Neurological: Grossly intact cranial nerves II-XII. Motor strength 5/5 in bilateral upper and lower extremities. Normal gait and stance."
        )
    },
    {
        "id": "macro-uri",
        "trigger": ".uri",
        "title": "Viral URI Symptomatic Care & Return Precautions",
        "target_section": "treatment_plan",
        "specialty": "Infectious / Urgent Care",
        "content": (
            "1. Diagnosis: Viral Upper Respiratory Tract Infection (URI). Antibiotics are not clinically indicated at this time.\n"
            "2. Supportive Care: Vigorous oral hydration, warm saline gargles, honey/throat lozenges as needed.\n"
            "3. Analgesia / Antipyretic: Acetaminophen 500mg PO every 6 hours PRN fever or sore throat (maximum 3,000 mg/24h).\n"
            "4. Nasal Decongestion: Saline nasal spray 2 sprays each nostril TID.\n"
            "5. Strict 'red flag' precautions reviewed: Seek emergency evaluation for shortness of breath, high persistent fever >102°F beyond 4 days, chest pain, or hemoptysis."
        )
    },
    {
        "id": "macro-chestpain",
        "trigger": ".chestpain",
        "title": "Atypical Chest Pain Low Risk Protocol",
        "target_section": "assessment",
        "specialty": "Cardiology",
        "content": (
            "Atypical chest discomfort, non-pleuritic, non-exertional. Low clinical pre-test probability for Acute Coronary Syndrome (HEART score <= 3). "
            "Resting 12-lead ECG reviewed showing normal sinus rhythm without acute ST-segment deviations or ischemic T-wave inversions. "
            "Differential includes musculoskeletal chest wall strain versus gastroesophageal reflux."
        )
    },
    {
        "id": "macro-lipid",
        "trigger": ".lipid",
        "title": "Hyperlipidemia Statin Counseling",
        "target_section": "treatment_plan",
        "specialty": "Cardiology / Preventative",
        "content": (
            "1. Initiate Atorvastatin 20mg PO daily at bedtime for ASCVD primary risk reduction.\n"
            "2. Discussed potential adverse effects including muscle soreness or cramps; instructed patient to report unexplained myalgias.\n"
            "3. Emphasized Mediterranean dietary pattern and minimum 150 minutes/week moderate aerobic physical activity.\n"
            "4. Follow-up fasting lipid panel and baseline LFTs in 8-12 weeks."
        )
    }
]


class DoctorMacroService:
    """
    Manages and expands clinical macros for attending physicians.
    """

    @classmethod
    def get_macros_for_doctor(cls, doctor_id: Optional[str] = None) -> List[Dict[str, Any]]:
        # In future, custom doctor macros can be loaded from user settings/db
        return DEFAULT_MACROS

    @classmethod
    def expand_text_macros(cls, text: str) -> str:
        """
        Scans input string for triggers like .htn, .dm2, .normexam and replaces them.
        """
        if not text:
            return text

        result = text
        for macro in DEFAULT_MACROS:
            trigger = macro["trigger"]
            if trigger in result:
                result = result.replace(trigger, macro["content"])

        return result
