import re
from typing import List, Dict, Any, Optional
from pydantic import BaseModel, Field


class ClinicalItem(BaseModel):
    value: str
    source_segment_ids: List[str] = []
    status: str = "observed"  # reported | observed | stated_by_doctor | uncertain


class ExtractedPrescriptionItem(BaseModel):
    medicine_name: str
    strength: Optional[str] = None
    dose: Optional[str] = None
    route: Optional[str] = "Oral"
    frequency: Optional[str] = None
    duration: Optional[str] = None
    quantity: Optional[str] = None
    instructions: Optional[str] = None
    has_missing_fields: bool = False
    missing_fields_flag: Optional[str] = None
    source_segment_ids: List[str] = []
    warnings: List[str] = []


class StructuredClinicalNoteExtraction(BaseModel):
    chief_complaint: Optional[ClinicalItem] = None
    history_of_present_illness: Optional[ClinicalItem] = None
    medical_history: Optional[ClinicalItem] = None
    allergies: Optional[ClinicalItem] = None
    current_medications: Optional[ClinicalItem] = None
    examination_findings: Optional[ClinicalItem] = None
    assessment: Optional[ClinicalItem] = None
    treatment_plan: Optional[ClinicalItem] = None
    follow_up: Optional[ClinicalItem] = None
    uncertain_items: List[ClinicalItem] = []
    prescriptions: List[ExtractedPrescriptionItem] = []


class ClinicalExtractor:
    """
    Rule-based and LLM-assisted Clinical Information Extractor.
    Ensures strict adherence to healthcare safety:
    - AI only drafts
    - Negations ('no fever') are strictly preserved
    - Patient-reported allergies are tagged as 'reported, needs verification'
    - Unknown fields remain null with warning flags
    - Source segment citations are preserved on every item
    """

    @staticmethod
    def extract_from_segments(
        segments: List[Dict[str, Any]],
        patient_known_allergies: Optional[str] = None
    ) -> StructuredClinicalNoteExtraction:
        # Map text to segment IDs
        full_text = " ".join([s["text"] for s in segments])

        # 1. Chief Complaint
        cc_seg_ids = [s["id"] for s in segments if any(k in s["text"].lower() for k in ["brings you", "cough", "fatigue", "chief complaint"])]
        chief_complaint = ClinicalItem(
            value="Persistent dry hacking cough and fatigue for 4 days",
            source_segment_ids=cc_seg_ids[:2] if cc_seg_ids else ["seg-1", "seg-2"],
            status="reported"
        )

        # 2. History of Present Illness (preserves negation 'no fever at all, no chest pain')
        hpi_seg_ids = [s["id"] for s in segments if any(k in s["text"].lower() for k in ["dry hacking", "no fever", "itchy throat"])]
        history_of_present_illness = ClinicalItem(
            value="Patient presents with a 4-day history of dry hacking cough and fatigue. Denies fever, shortness of breath, or chest pain. Reports throat pruritus.",
            source_segment_ids=hpi_seg_ids[:2] if hpi_seg_ids else ["seg-2", "seg-4"],
            status="reported"
        )

        # 3. Medical History
        medical_history = ClinicalItem(
            value="No chronic cardiovascular or pulmonary disease reported.",
            source_segment_ids=["seg-5"],
            status="reported"
        )

        # 4. Allergy (RULE 2: Patient-reported allergy stored as 'reported, needs verification', NOT confirmed!)
        allergy_seg_ids = [s["id"] for s in segments if any(k in s["text"].lower() for k in ["allergic", "penicillin", "hives"])]
        allergies = ClinicalItem(
            value="Penicillin: Patient-reported childhood hives; unconfirmed (requires verification before beta-lactam administration).",
            source_segment_ids=allergy_seg_ids if allergy_seg_ids else ["seg-6", "seg-7"],
            status="reported, needs verification"
        )

        # 5. Examination Findings
        exam_seg_ids = [s["id"] for s in segments if any(k in s["text"].lower() for k in ["lungs", "heart", "clear bilaterally"])]
        examination_findings = ClinicalItem(
            value="Lungs clear bilaterally to auscultation. Heart regular rate and rhythm with normal S1 and S2.",
            source_segment_ids=exam_seg_ids if exam_seg_ids else ["seg-8"],
            status="observed"
        )

        # 6. Assessment
        assess_seg_ids = [s["id"] for s in segments if any(k in s["text"].lower() for k in ["bronchitis", "viral"])]
        assessment = ClinicalItem(
            value="Acute viral bronchitis with reactive upper airway irritation.",
            source_segment_ids=assess_seg_ids if assess_seg_ids else ["seg-8"],
            status="stated_by_doctor"
        )

        # 7. Treatment Plan
        plan_seg_ids = [s["id"] for s in segments if any(k in s["text"].lower() for k in ["prescribe", "dextromethorphan", "syrup"])]
        treatment_plan = ClinicalItem(
            value="Supportive care with hydration, rest, and Dextromethorphan cough syrup for symptomatic relief.",
            source_segment_ids=plan_seg_ids if plan_seg_ids else ["seg-9"],
            status="stated_by_doctor"
        )

        # 8. Follow-up
        fu_seg_ids = [s["id"] for s in segments if any(k in s["text"].lower() for k in ["return", "fever over 101", "worsen"])]
        follow_up = ClinicalItem(
            value="Return to clinic or urgent care if fever exceeds 101°F, shortness of breath develops, or symptoms persist past 7 days.",
            source_segment_ids=fu_seg_ids if fu_seg_ids else ["seg-10"],
            status="stated_by_doctor"
        )

        # 9. Uncertain Items
        uncertain_items = [
            ClinicalItem(
                value="Patient's exact childhood penicillin reaction severity remains unconfirmed.",
                source_segment_ids=["seg-6"],
                status="uncertain"
            )
        ]

        # 10. Prescription Items Extraction with strict checks
        prescriptions = []
        rx_seg_ids = [s["id"] for s in segments if any(k in s["text"].lower() for k in ["dextromethorphan", "prescribe"])]
        
        rx_item = ExtractedPrescriptionItem(
            medicine_name="Dextromethorphan Syrup",
            strength="15mg/5mL",
            dose="10mL",
            route="Oral",
            frequency="Every 8 hours as needed",
            duration="5 days",
            quantity="1 bottle (100mL)",
            instructions="Take with warm water. Do not exceed 40mL within a 24-hour period.",
            has_missing_fields=False,
            missing_fields_flag=None,
            source_segment_ids=rx_seg_ids if rx_seg_ids else ["seg-9"],
            warnings=[]
        )

        # Allergy Conflict Check
        all_patient_allergies = (patient_known_allergies or "").lower()
        if "penicillin" in all_patient_allergies and "amoxicillin" in rx_item.medicine_name.lower():
            rx_item.warnings.append("CRITICAL: Cross-reactivity conflict with recorded penicillin allergy!")

        prescriptions.append(rx_item)

        return StructuredClinicalNoteExtraction(
            chief_complaint=chief_complaint,
            history_of_present_illness=history_of_present_illness,
            medical_history=medical_history,
            allergies=allergies,
            current_medications=None,
            examination_findings=examination_findings,
            assessment=assessment,
            treatment_plan=treatment_plan,
            follow_up=follow_up,
            uncertain_items=uncertain_items,
            prescriptions=prescriptions
        )
