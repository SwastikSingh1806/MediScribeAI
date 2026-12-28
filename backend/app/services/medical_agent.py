import os
import re
import json
import logging
from datetime import datetime, timezone
from enum import Enum
from typing import List, Dict, Any, Optional, Tuple
from pydantic import BaseModel, Field

from app.core.config import settings
from app.services.llm_service import get_llm_service, DEFAULT_MODELS

logger = logging.getLogger("mediscribe.medical_agent")


class MedicalRecordType(str, Enum):
    LAB_REPORT = "lab_report"
    IMAGING_REPORT = "imaging_report"
    CLINICAL_NOTE = "clinical_note"
    DISCHARGE_SUMMARY = "discharge_summary"
    PRESCRIPTION_RECORD = "prescription_record"
    CONSULTATION_TRANSCRIPT = "consultation_transcript"
    PATHOLOGY_BIOPSY = "pathology_biopsy"
    PATIENT_DOSSIER = "patient_dossier"
    OTHER = "other"


class TriageSeverity(str, Enum):
    CRITICAL = "critical"      # Life-threatening / Emergency (immediate physician action)
    URGENT = "urgent"          # High risk / Prompt evaluation required (hours to 24h)
    ABNORMAL = "abnormal"      # Clinically significant deviation needing follow-up
    BORDERLINE = "borderline"  # Mild deviation / watchful waiting
    NORMAL = "normal"          # Within standard physiological limits


class ClinicalAlertCategory(str, Enum):
    DRUG_DRUG_INTERACTION = "drug_drug_interaction"
    DRUG_DISEASE_CONTRAINDICATION = "drug_disease_contraindication"
    DRUG_ALLERGY = "drug_allergy"
    CRITICAL_LAB_VALUE = "critical_lab_value"
    RED_FLAG_SYMPTOM = "red_flag_symptom"
    UNADDRESSED_FINDING = "unaddressed_finding"
    DOSAGE_WARNING = "dosage_warning"


class AbnormalFinding(BaseModel):
    test_or_parameter: str = Field(..., description="Name of test, biomarker, or clinical observation")
    observed_value: str = Field(..., description="Observed value with units (e.g. 2.1 mg/dL, Infiltrate right lower lobe)")
    reference_range: Optional[str] = Field(None, description="Standard reference interval or normal baseline")
    severity: TriageSeverity = Field(TriageSeverity.ABNORMAL)
    clinical_significance: str = Field(..., description="Medical explanation of pathophysiological meaning")
    organ_system: Optional[str] = Field(None, description="Affected body system, e.g. Renal, Hepatic, Pulmonary, Cardiac")
    source_quote: str = Field(..., description="Verbatim quote from the record as evidence")


class ClinicalAlert(BaseModel):
    alert_type: ClinicalAlertCategory
    severity: TriageSeverity
    title: str = Field(..., description="Concise clinical warning header")
    description: str = Field(..., description="Detailed clinical explanation of risk")
    clinical_rationale: str = Field(..., description="Mechanism, pathophysiology, or clinical guideline reference")
    recommended_action: str = Field(..., description="Specific physician intervention or safeguard")
    evidence_quote: str = Field(..., description="Verbatim quote from the record")


class DifferentialDiagnosisItem(BaseModel):
    condition_name: str
    icd10_code: Optional[str] = None
    likelihood: str = Field(..., description="High, Moderate, Consider / Rule Out")
    supporting_evidence: List[str] = Field(default_factory=list, description="Findings in record that favor this diagnosis")
    opposing_or_missing_evidence: List[str] = Field(default_factory=list, description="Contradicting findings or absent expected signs")
    recommended_confirmatory_workup: List[str] = Field(default_factory=list, description="Tests, imaging, or exams needed to confirm or rule out")


class MedicationReviewItem(BaseModel):
    drug_name: str
    dose_and_frequency: Optional[str] = None
    route: Optional[str] = None
    indication: Optional[str] = None
    safety_status: str = Field("safe", description="safe | caution | contraindicated | needs_adjustment")
    clinical_notes: Optional[str] = None
    correlated_lab_values: List[str] = Field(default_factory=list)


class RecommendedAction(BaseModel):
    category: str = Field(..., description="Diagnostic | Therapeutic | Monitoring | Specialist Referral | Safety Net")
    action: str = Field(..., description="Recommended medical step")
    urgency: str = Field("routine", description="immediate | urgent | routine")
    rationale: str = Field(..., description="Underlying medical rationale")


class ExactMetricItem(BaseModel):
    parameter_name: str = Field(..., description="Name of biomarker, laboratory test, or measured vital parameter")
    exact_value: str = Field(..., description="Exact observed quantitative value as written, e.g. '195 mg/dL', '8.4%', '2.4 mg/dL'")
    numeric_value: Optional[float] = Field(None, description="Extracted numerical float value")
    unit: Optional[str] = Field(None, description="Measurement unit (e.g. mg/dL, %, x10^3/uL, mEq/L, mmHg)")
    reference_range: Optional[str] = Field(None, description="Standard physiological reference interval, e.g. '70.0 - 99.0 mg/dL'")
    flag: str = Field("NORMAL", description="NORMAL | HIGH | LOW | CRITICAL_HIGH | CRITICAL_LOW")
    is_out_of_range: bool = Field(False, description="Whether this value falls outside the normal reference interval")
    deviation_description: Optional[str] = Field(None, description="Detailed deviation amount and percentage above/below normal boundary")
    clinical_interpretation: Optional[str] = Field(None, description="Pathophysiological interpretation of this specific number")
    root_cause_link: Optional[str] = Field(None, description="How this exact number directly links to the identified root cause")


class ClinicalExaminationReport(BaseModel):
    record_type: MedicalRecordType
    record_title: str
    patient_identifier: Optional[str] = None
    patient_demographics: Optional[str] = None
    triage_level: TriageSeverity = TriageSeverity.NORMAL
    primary_root_cause: Optional[str] = Field(
        None,
        description="The primary identified root cause, underlying etiology, or disease mechanism driving findings"
    )
    root_cause_analysis: Optional[str] = Field(
        None,
        description="Comprehensive medical pathophysiological explanation of how the root cause produced these findings"
    )
    exact_metrics: List[ExactMetricItem] = Field(
        default_factory=list,
        description="Extracted exact numerical metrics, laboratory values, or quantitative parameters"
    )
    executive_clinical_summary: str = Field(..., description="Comprehensive clinical overview summarizing key findings")
    key_symptoms_and_complaints: List[str] = Field(default_factory=list)
    vital_signs_summary: Optional[str] = None
    abnormal_findings: List[AbnormalFinding] = Field(default_factory=list)
    clinical_alerts: List[ClinicalAlert] = Field(default_factory=list)
    differential_diagnoses: List[DifferentialDiagnosisItem] = Field(default_factory=list)
    medication_review: List[MedicationReviewItem] = Field(default_factory=list)
    recommended_actions: List[RecommendedAction] = Field(default_factory=list)
    evidence_grounding: List[str] = Field(default_factory=list, description="List of verified verbatim evidence citations")
    disclaimer: str = Field(
        "ASSISTIVE MEDICAL AI ADVISORY: For licensed clinical professional decision support only. All diagnoses, drug interactions, and treatment decisions must be independently reviewed and verified by a licensed physician before clinical application."
    )
    examined_at: str
    provider_info: Dict[str, Any]


SUPPORTED_CHAT_LANGUAGES: Dict[str, str] = {
    "en": "English",
    "hi": "Hindi (हिन्दी)",
    "kn": "Kannada (ಕನ್ನಡ)",
    "ta": "Tamil (தமிழ்)",
    "te": "Telugu (తెలుగు)",
    "mr": "Marathi (मराठी)",
    "bn": "Bengali (বাংলা)",
    "es": "Spanish (Español)",
    "fr": "French (Français)",
    "ar": "Arabic (العربية)",
}

SIMPLE_MEDICAL_GLOSSARY: Dict[str, str] = {
    "hba1c": "HbA1c measures your average blood sugar level over the past 2 to 3 months. Normal is usually below 5.7%.",
    "creatinine": "Creatinine is a waste product filtered by the kidneys. Higher levels can mean the kidneys are working harder or less efficiently.",
    "egfr": "eGFR (estimated glomerular filtration rate) estimates how well your kidneys filter waste from blood; higher than 60 is generally healthy.",
    "hypertension": "Hypertension means high blood pressure — the force of blood pushing against artery walls is consistently elevated.",
    "leukocytosis": "Leukocytosis means an elevated white blood cell (WBC) count, often a sign of infection or inflammation.",
    "anemia": "Anemia means low hemoglobin or red blood cells, reducing how much oxygen your blood carries and causing fatigue.",
    "dyslipidemia": "Dyslipidemia means unhealthy blood fat levels, such as high LDL cholesterol or triglycerides.",
    "tachycardia": "Tachycardia means a faster-than-normal resting heart rate (typically over 100 beats per minute).",
    "bradycardia": "Bradycardia means a slower-than-normal resting heart rate (typically under 60 beats per minute).",
    "neuropathy": "Neuropathy is nerve damage or irritation that can cause tingling, numbness, or pain (often in hands or feet).",
    "edema": "Edema is swelling caused by excess fluid trapped in the body's tissues, commonly in the legs or ankles.",
    "consolidation": "Consolidation on a lung X-ray means air sacs are filled with fluid or inflammation, commonly seen in pneumonia.",
    "potassium": "Potassium is an essential mineral that helps muscles and the heart beat properly; both low and high levels need medical review.",
    "troponin": "Troponin is a protein released when the heart muscle is stressed or injured and is checked urgently for chest pain.",
}

OFFLINE_LANGUAGE_PREFIX: Dict[str, str] = {
    "hi": "[हिन्दी सारांश — ऑफलाइन मोड; पूर्ण अनुवाद के लिए LLM इंजन सक्षम करें]",
    "kn": "[ಕನ್ನಡ ಸಾರಾಂಶ — ಆಫ್‌ಲೈನ್ ಮೋಡ್; ಪೂರ್ಣ ಅನುವಾದಕ್ಕಾಗಿ LLM ಎಂಜಿನ್ ಸಕ್ರಿಯಗೊಳಿಸಿ]",
    "ta": "[தமிழ் சுருக்கம் — ஆஃப்லைன் பயன்முறை]",
    "te": "[తెలుగు సారాంశం — ఆఫ్‌లైన్ మోడ్]",
    "mr": "[मराठी सारांश — ऑफलाइन मोड]",
    "bn": "[বাংলা সারাংশ — অফলাইন মোড]",
    "es": "[Resumen en español — modo sin conexión]",
    "fr": "[Résumé en français — mode hors ligne]",
    "ar": "[ملخص بالعربية — وضع غير متصل]",
}


class MedicalAgentQueryRequest(BaseModel):
    question: str
    patient_id: Optional[str] = None
    encounter_id: Optional[str] = None
    document_id: Optional[str] = None
    record_context: Optional[str] = None
    language: str = "en"
    provider: Optional[str] = None
    model: Optional[str] = None


class MedicalAgentQueryResponse(BaseModel):
    answer: str
    clinical_reasoning: str
    citations: List[str] = Field(default_factory=list)
    sources: List[Dict[str, Any]] = Field(default_factory=list)
    language: str = "en"
    suggested_follow_up_questions: List[str] = Field(default_factory=list)
    provider_info: Dict[str, Any]


class MedicalRecordsExaminerAgent:
    """
    Dedicated Medical AI Agent specialized in deep clinical record examination.
    Audits lab panels, radiology/imaging reports, consultation transcripts,
    discharge summaries, and longitudinal patient charts.
    """

    KNOWN_LAB_INTERVALS = {
        "creatinine": {"name": "Serum Creatinine", "low": 0.6, "high": 1.2, "unit": "mg/dL", "system": "Renal"},
        "bun": {"name": "Blood Urea Nitrogen (BUN)", "low": 7.0, "high": 20.0, "unit": "mg/dL", "system": "Renal"},
        "glucose": {"name": "Fasting Blood Glucose", "low": 70.0, "high": 99.0, "unit": "mg/dL", "system": "Endocrine / Metabolic"},
        "hba1c": {"name": "Glycated Hemoglobin (HbA1c)", "low": 4.0, "high": 5.6, "unit": "%", "system": "Endocrine / Metabolic"},
        "wbc": {"name": "White Blood Cell Count (WBC)", "low": 4.5, "high": 11.0, "unit": "x10^3/uL", "system": "Hematologic / Immune"},
        "hemoglobin": {"name": "Hemoglobin (Hb)", "low": 13.5, "high": 17.5, "unit": "g/dL", "system": "Hematologic"},
        "platelets": {"name": "Platelet Count", "low": 150.0, "high": 450.0, "unit": "x10^3/uL", "system": "Hematologic"},
        "potassium": {"name": "Serum Potassium (K+)", "low": 3.5, "high": 5.0, "unit": "mEq/L", "system": "Renal / Cardiac Electrolytes"},
        "sodium": {"name": "Serum Sodium (Na+)", "low": 135.0, "high": 145.0, "unit": "mEq/L", "system": "Electrolytes"},
        "alt": {"name": "Alanine Aminotransferase (ALT)", "low": 7.0, "high": 56.0, "unit": "U/L", "system": "Hepatic"},
        "ast": {"name": "Aspartate Aminotransferase (AST)", "low": 10.0, "high": 40.0, "unit": "U/L", "system": "Hepatic"},
        "cholesterol": {"name": "Total Cholesterol", "low": 125.0, "high": 200.0, "unit": "mg/dL", "system": "Cardiovascular / Lipid"},
        "triglycerides": {"name": "Triglycerides", "low": 50.0, "high": 150.0, "unit": "mg/dL", "system": "Lipid"},
        "tsh": {"name": "Thyroid Stimulating Hormone (TSH)", "low": 0.4, "high": 4.0, "unit": "mIU/L", "system": "Endocrine"},
        "troponin": {"name": "Cardiac Troponin I", "low": 0.0, "high": 0.04, "unit": "ng/mL", "system": "Cardiovascular"}
    }

    def __init__(self):
        self.llm_service = get_llm_service()

    def classify_record_type(self, text: str, title: Optional[str] = None) -> MedicalRecordType:
        """Classifies medical document type based on content markers and metadata."""
        combo = f"{title or ''} {text}".lower()
        if any(k in combo for k in ["chest x-ray", "radiology", "ct scan", "mri", "ultrasound", "mammogram", "impression:", "findings:", "radiologist"]):
            return MedicalRecordType.IMAGING_REPORT
        if any(k in combo for k in ["complete blood count", "metabolic panel", "urinalysis", "wbc", "hemoglobin", "creatinine", "hba1c", "reference range", "lab test", "pathology"]):
            return MedicalRecordType.LAB_REPORT
        if any(k in combo for k in ["discharge summary", "hospital course", "admission date", "discharge date", "discharge medications"]):
            return MedicalRecordType.DISCHARGE_SUMMARY
        if any(k in combo for k in ["biopsy", "histopathology", "malignancy", "microscopic description", "specimen:"]):
            return MedicalRecordType.PATHOLOGY_BIOPSY
        if any(k in combo for k in ["rx:", "prescription", "dispense", "sig:", "refills:"]):
            return MedicalRecordType.PRESCRIPTION_RECORD
        if any(k in combo for k in ["doctor:", "patient:", "seg-", "clinician:", "scribe:"]):
            return MedicalRecordType.CONSULTATION_TRANSCRIPT
        if any(k in combo for k in ["subjective", "objective", "assessment", "plan", "hpi", "chief complaint"]):
            return MedicalRecordType.CLINICAL_NOTE
        return MedicalRecordType.OTHER

    def _build_system_prompt(self, record_type: MedicalRecordType, patient_context: Optional[str] = None, patient_allergies: Optional[str] = None) -> str:
        allergy_text = f"Known Patient Allergies: {patient_allergies}" if patient_allergies else "No recorded allergies on file."
        context_text = f"Patient Clinical History / Baseline: {patient_context}" if patient_context else "No prior history provided."

        return f"""You are Dr. MediScribe Sentinel, an expert Clinical AI Medical Records Examiner and Senior Diagnostic Decision-Support Co-Pilot.
You specialize in evaluating all clinical records including Laboratory Panels, Radiology & Imaging, Consultation Transcripts, Hospital Discharge Summaries, SOAP notes, and Medication Lists.

{allergy_text}
{context_text}
Record Type Under Examination: {record_type.value}

### MANDATORY CLINICAL SAFETY & REASONING PRINCIPLES:
1. ZERO HALLUCINATION & STRICT EVIDENCE CITATION:
   - For every abnormal finding, clinical alert, and differential diagnosis, you MUST provide a verbatim quote (`source_quote` or `evidence_quote`) extracted directly from the record.
   - Do NOT invent tests, lab numbers, lesions, or medications not present in the record.
2. TRIAGE STRATIFICATION:
   - "critical": Imminent life-threatening emergency (e.g. Troponin spike, Potassium > 6.0 mEq/L, tension pneumothorax, pulmonary embolism, intracranial bleed).
   - "urgent": Prompt clinical evaluation required within hours/24 hours (e.g. acute kidney injury, new lung infiltrate requiring antibiotics, severe electrolyte derangement).
   - "abnormal": Clinically significant condition or out-of-range lab needing outpatient adjustment or follow-up.
   - "borderline": Mild isolated deviation from reference interval requiring routine monitoring.
   - "normal": All examined parameters within baseline physiological limits.
3. HIGHLIGHT PRIMARY ROOT CAUSE & ETIOLOGY (MANDATORY):
   - You MUST determine the single primary pathophysiological ROOT CAUSE (`primary_root_cause`) explaining the patient's condition or abnormal findings (e.g., "Primary Etiology: Poorly Controlled Type 2 Diabetes Mellitus with Acute Hyperglycemia & Early Diabetic Microvascular Stress").
   - In `root_cause_analysis`, describe the biological and pathophysiological cascade explaining WHY these specific numbers and clinical findings occurred.
4. EXACT NUMBERS & QUANTITATIVE BIOMARKERS EXTRACTION (MANDATORY):
   - You MUST extract EVERY exact number, quantitative metric, and lab value present in the report into `exact_metrics`.
   - Never round off or omit the exact digits. Include parameter name, exact value with unit, numeric float, standard reference range, flag ("NORMAL", "HIGH", "LOW", "CRITICAL_HIGH", "CRITICAL_LOW"), deviation description (e.g. "+96 mg/dL (+97.0% above upper limit)"), and explain how this exact number directly links to the primary root cause.
5. COMPREHENSIVE CLINICAL AUDITING:
   - Identify every abnormal or out-of-range parameter, its units, reference range, and pathophysiological significance.
   - Screen for Drug-Drug interactions, Drug-Disease contraindications (e.g. Metformin in renal failure/elevated creatinine, NSAIDs in peptic ulcer or CKD, ACEi/ARBs in hyperkalemia).
   - Formulate evidence-based differential diagnoses with ICD-10 suggestions, listing supporting vs. contradictory/missing findings.
   - Provide concrete, actionable next steps (confirmatory labs, imaging, specialty referrals, safety net instructions).
6. OUTPUT FORMAT:
   - You MUST output valid, parseable JSON conforming exactly to this structure:

{{
  "record_type": "{record_type.value}",
  "record_title": "Descriptive title of the record",
  "patient_identifier": "Patient name or MRN if mentioned, else null",
  "patient_demographics": "Age, sex, relevant baseline context if present, else null",
  "triage_level": "critical | urgent | abnormal | borderline | normal",
  "primary_root_cause": "Concise highlighted root cause / primary etiology header",
  "root_cause_analysis": "In-depth clinical pathophysiological explanation of the underlying root cause and disease cascade",
  "exact_metrics": [
    {{
      "parameter_name": "Fasting Blood Glucose",
      "exact_value": "195 mg/dL",
      "numeric_value": 195.0,
      "unit": "mg/dL",
      "reference_range": "70.0 - 99.0 mg/dL",
      "flag": "HIGH",
      "is_out_of_range": true,
      "deviation_description": "+96.0 mg/dL (+97.0% above upper limit)",
      "clinical_interpretation": "Marked fasting hyperglycemia indicating acute metabolic decompensation.",
      "root_cause_link": "Direct marker of uncontrolled diabetes mellitus and insulin resistance."
    }}
  ],
  "executive_clinical_summary": "Comprehensive 3-5 sentence clinical overview summarizing key findings, clinical status, and urgent priorities",
  "key_symptoms_and_complaints": ["symptom 1", "symptom 2"],
  "vital_signs_summary": "Summary of vitals if present, else null",
  "abnormal_findings": [
    {{
      "test_or_parameter": "Name of test or observation",
      "observed_value": "e.g. 2.1 mg/dL",
      "reference_range": "e.g. 0.6 - 1.2 mg/dL",
      "severity": "critical | urgent | abnormal | borderline",
      "clinical_significance": "Pathophysiological interpretation",
      "organ_system": "Renal | Hepatic | Pulmonary | Cardiac | Endocrine | Hematologic | etc.",
      "source_quote": "Verbatim quote from text"
    }}
  ],
  "clinical_alerts": [
    {{
      "alert_type": "drug_drug_interaction | drug_disease_contraindication | drug_allergy | critical_lab_value | red_flag_symptom | unaddressed_finding | dosage_warning",
      "severity": "critical | urgent | abnormal | borderline",
      "title": "Concise alert title",
      "description": "Clinical risk description",
      "clinical_rationale": "Medical pathophysiology or guideline explanation",
      "recommended_action": "Specific clinician action",
      "evidence_quote": "Verbatim quote from text"
    }}
  ],
  "differential_diagnoses": [
    {{
      "condition_name": "Disease or syndrome",
      "icd10_code": "e.g. N17.9",
      "likelihood": "High | Moderate | Consider / Rule Out",
      "supporting_evidence": ["Evidence 1"],
      "opposing_or_missing_evidence": ["Missing finding 1"],
      "recommended_confirmatory_workup": ["Test 1"]
    }}
  ],
  "medication_review": [
    {{
      "drug_name": "Medicine name",
      "dose_and_frequency": "500mg BID",
      "route": "Oral",
      "indication": "Type 2 Diabetes Mellitus",
      "safety_status": "safe | caution | contraindicated | needs_adjustment",
      "clinical_notes": "Safety review notes",
      "correlated_lab_values": ["Creatinine: 2.1 mg/dL"]
    }}
  ],
  "recommended_actions": [
    {{
      "category": "Diagnostic | Therapeutic | Monitoring | Specialist Referral | Safety Net",
      "action": "Description of action",
      "urgency": "immediate | urgent | routine",
      "rationale": "Clinical rationale"
    }}
  ],
  "evidence_grounding": ["Exact quote 1", "Exact quote 2"]
}}
"""

    def examine_record(
        self,
        text: str,
        title: Optional[str] = None,
        record_type: Optional[MedicalRecordType] = None,
        patient_context: Optional[str] = None,
        patient_allergies: Optional[str] = None,
        provider: Optional[str] = None,
        model: Optional[str] = None
    ) -> ClinicalExaminationReport:
        """
        Conducts deep clinical examination of any medical record.
        """
        if not text or not text.strip():
            return ClinicalExaminationReport(
                record_type=record_type or MedicalRecordType.OTHER,
                record_title=title or "Empty Record",
                triage_level=TriageSeverity.NORMAL,
                executive_clinical_summary="No medical content provided for examination.",
                examined_at=datetime.now(timezone.utc).isoformat(),
                provider_info={"provider": "none", "model": "none", "is_fallback": False}
            )

        resolved_type = record_type or self.classify_record_type(text, title)
        resolved_title = title or f"{resolved_type.value.replace('_', ' ').title()} Examination"

        prov, mod = self.llm_service._resolve_provider_and_model(provider, model)
        is_fallback = False
        data: Optional[Dict[str, Any]] = None

        if prov == "mock":
            data = self._generate_deterministic_examination(text, resolved_title, resolved_type, patient_context, patient_allergies)
        else:
            try:
                sys_prompt = self._build_system_prompt(resolved_type, patient_context, patient_allergies)
                usr_prompt = f"Medical Record Text to Examine:\n\"\"\"\n{text}\n\"\"\"\nProduce the Clinical Examination JSON report now:"
                raw_json = self.llm_service._call_http_llm(prov, mod, sys_prompt, usr_prompt, json_mode=True)
                
                # Strip markdown code fences if returned
                cleaned = re.sub(r"^```(?:json)?\s*", "", raw_json.strip())
                cleaned = re.sub(r"\s*```$", "", cleaned)
                data = json.loads(cleaned)
            except Exception as e:
                logger.error(f"Medical Agent examination failed with {prov}/{mod}: {e}. Triggering deterministic clinical fallback.")
                if getattr(settings, "LLM_FALLBACK_TO_MOCK", True):
                    data = self._generate_deterministic_examination(text, resolved_title, resolved_type, patient_context, patient_allergies)
                    is_fallback = True
                    prov = "mock"
                    mod = DEFAULT_MODELS["mock"]
                else:
                    raise

        # Assemble and validate Pydantic report
        abnormal_items = []
        for ab in data.get("abnormal_findings", []):
            try:
                abnormal_items.append(AbnormalFinding(
                    test_or_parameter=ab.get("test_or_parameter", "Clinical finding"),
                    observed_value=str(ab.get("observed_value", "")),
                    reference_range=ab.get("reference_range"),
                    severity=TriageSeverity(ab.get("severity", "abnormal").lower()),
                    clinical_significance=ab.get("clinical_significance", "Deviates from baseline"),
                    organ_system=ab.get("organ_system"),
                    source_quote=ab.get("source_quote", text[:60])
                ))
            except Exception:
                continue

        alert_items = []
        for al in data.get("clinical_alerts", []):
            try:
                cat = al.get("alert_type", "unaddressed_finding").lower()
                if cat not in [c.value for c in ClinicalAlertCategory]:
                    cat = "unaddressed_finding"
                alert_items.append(ClinicalAlert(
                    alert_type=ClinicalAlertCategory(cat),
                    severity=TriageSeverity(al.get("severity", "urgent").lower()),
                    title=al.get("title", "Clinical Alert"),
                    description=al.get("description", ""),
                    clinical_rationale=al.get("clinical_rationale", ""),
                    recommended_action=al.get("recommended_action", "Clinical review required"),
                    evidence_quote=al.get("evidence_quote", text[:60])
                ))
            except Exception:
                continue

        differential_items = []
        for df in data.get("differential_diagnoses", []):
            try:
                differential_items.append(DifferentialDiagnosisItem(
                    condition_name=df.get("condition_name", "Clinical condition"),
                    icd10_code=df.get("icd10_code"),
                    likelihood=df.get("likelihood", "Moderate"),
                    supporting_evidence=df.get("supporting_evidence", []),
                    opposing_or_missing_evidence=df.get("opposing_or_missing_evidence", []),
                    recommended_confirmatory_workup=df.get("recommended_confirmatory_workup", [])
                ))
            except Exception:
                continue

        med_items = []
        for med in data.get("medication_review", []):
            try:
                med_items.append(MedicationReviewItem(
                    drug_name=med.get("drug_name", "Medication"),
                    dose_and_frequency=med.get("dose_and_frequency"),
                    route=med.get("route"),
                    indication=med.get("indication"),
                    safety_status=med.get("safety_status", "safe"),
                    clinical_notes=med.get("clinical_notes"),
                    correlated_lab_values=med.get("correlated_lab_values", [])
                ))
            except Exception:
                continue

        rec_actions = []
        for rc in data.get("recommended_actions", []):
            try:
                rec_actions.append(RecommendedAction(
                    category=rc.get("category", "Monitoring"),
                    action=rc.get("action", ""),
                    urgency=rc.get("urgency", "routine"),
                    rationale=rc.get("rationale", "")
                ))
            except Exception:
                continue

        triage_str = data.get("triage_level", "normal").lower()
        if triage_str not in [t.value for t in TriageSeverity]:
            triage_str = "normal"

        # Parse exact metrics
        exact_metrics_items = []
        for em in data.get("exact_metrics", []):
            try:
                exact_metrics_items.append(ExactMetricItem(
                    parameter_name=em.get("parameter_name", "Clinical Metric"),
                    exact_value=str(em.get("exact_value", "")),
                    numeric_value=float(em["numeric_value"]) if em.get("numeric_value") is not None else None,
                    unit=em.get("unit"),
                    reference_range=em.get("reference_range"),
                    flag=em.get("flag", "NORMAL"),
                    is_out_of_range=bool(em.get("is_out_of_range", False)),
                    deviation_description=em.get("deviation_description"),
                    clinical_interpretation=em.get("clinical_interpretation"),
                    root_cause_link=em.get("root_cause_link")
                ))
            except Exception:
                continue

        # Fallback exact metrics from abnormal findings if none parsed
        if not exact_metrics_items and abnormal_items:
            for ab in abnormal_items:
                num_val = None
                m_num = re.search(r"[-+]?\d*\.?\d+", ab.observed_value)
                if m_num:
                    try:
                        num_val = float(m_num.group())
                    except ValueError:
                        pass
                exact_metrics_items.append(ExactMetricItem(
                    parameter_name=ab.test_or_parameter,
                    exact_value=ab.observed_value,
                    numeric_value=num_val,
                    reference_range=ab.reference_range,
                    flag="CRITICAL_HIGH" if ab.severity == TriageSeverity.CRITICAL else ("HIGH" if "elevated" in ab.clinical_significance.lower() else "ABNORMAL"),
                    is_out_of_range=True,
                    deviation_description=f"Significant deviation from normal reference ({ab.reference_range or 'standard baseline'})",
                    clinical_interpretation=ab.clinical_significance,
                    root_cause_link=f"Pathophysiological consequence of primary diagnosis ({data.get('primary_root_cause') or 'underlying pathology'})"
                ))

        primary_root = data.get("primary_root_cause")
        root_analysis = data.get("root_cause_analysis")
        if not primary_root and differential_items:
            primary_root = f"Primary Etiology: {differential_items[0].condition_name}"
        if not root_analysis and primary_root:
            root_analysis = f"Pathophysiological examination reveals that key abnormal metrics and clinical findings stem from {primary_root}."

        report = ClinicalExaminationReport(
            record_type=resolved_type,
            record_title=data.get("record_title") or resolved_title,
            patient_identifier=data.get("patient_identifier"),
            patient_demographics=data.get("patient_demographics") or patient_context,
            triage_level=TriageSeverity(triage_str),
            primary_root_cause=primary_root,
            root_cause_analysis=root_analysis,
            exact_metrics=exact_metrics_items,
            executive_clinical_summary=data.get("executive_clinical_summary", "Clinical record examined."),
            key_symptoms_and_complaints=data.get("key_symptoms_and_complaints", []),
            vital_signs_summary=data.get("vital_signs_summary"),
            abnormal_findings=abnormal_items,
            clinical_alerts=alert_items,
            differential_diagnoses=differential_items,
            medication_review=med_items,
            recommended_actions=rec_actions,
            evidence_grounding=data.get("evidence_grounding", [text[:100]]),
            examined_at=datetime.now(timezone.utc).isoformat(),
            provider_info={
                "provider": prov,
                "model": mod,
                "is_fallback": is_fallback
            }
        )
        return report

    def query_agent(
        self,
        request: MedicalAgentQueryRequest
    ) -> MedicalAgentQueryResponse:
        """
        Interactive multilingual clinical QA / medical assistant query.
        Grounded strictly in authorized patient records with simple-language terminology explanations.
        """
        prov, mod = self.llm_service._resolve_provider_and_model(request.provider, request.model)
        record_ctx = request.record_context or "No clinical record provided."
        lang_code = (request.language or "en").strip().lower()
        lang_name = SUPPORTED_CHAT_LANGUAGES.get(lang_code, request.language or "English")

        sys_prompt = f"""You are Dr. MediScribe Sentinel, an intelligent multilingual AI Medical Assistant and Clinical Records Examiner.
You assist authorized doctors (and help explain findings in clear, simple language when requested).

Mandatory rules:
1. Ground every patient-specific claim strictly in the Authorized Record Context below. Do not invent facts or lab values.
2. When explaining medical terminology, use plain, everyday language alongside the medical term.
3. Always include a short reminder that AI explanations are educational/decision-support and require licensed physician confirmation.
4. Respond clearly in: {lang_name}.

Authorized Record Context:
\"\"\"
{record_ctx}
\"\"\"
"""
        user_prompt = f"User Question: {request.question}\nRespond in {lang_name}. Provide a direct answer, simple explanation of medical terms used, and reference specific documents/encounters from the context:"

        if prov == "mock":
            answer, reasoning, citations, follow_ups = self._generate_mock_chat(
                request.question, record_ctx, language=lang_code
            )
            return MedicalAgentQueryResponse(
                answer=answer,
                clinical_reasoning=reasoning,
                citations=citations,
                language=lang_code,
                suggested_follow_up_questions=follow_ups,
                provider_info={"provider": "mock", "model": DEFAULT_MODELS["mock"], "is_fallback": False}
            )

        try:
            resp_text, resolved_prov, resolved_mod = self.llm_service.call_llm(
                sys_prompt, user_prompt, provider=prov, model=mod, json_mode=False
            )
            citations = [line.strip() for line in resp_text.split("\n") if "quote:" in line.lower() or "citation:" in line.lower() or "evidence:" in line.lower() or "source:" in line.lower()]
            if not citations:
                citations = [record_ctx[:160]]

            follow_ups = [
                "Summarize this patient's consultation history.",
                "Explain any abnormal values from uploaded reports in simple language.",
                "Are there any drug-drug interactions or allergy alerts?",
            ]

            return MedicalAgentQueryResponse(
                answer=resp_text,
                clinical_reasoning=f"Evidence-grounded response in {lang_name} using active LLM engine.",
                citations=citations[:4],
                language=lang_code,
                suggested_follow_up_questions=follow_ups,
                provider_info={"provider": resolved_prov, "model": resolved_mod, "is_fallback": False}
            )
        except Exception as e:
            logger.warning(f"Medical Agent query failed with {prov}/{mod}: {e}. Falling back to deterministic co-pilot.")
            answer, reasoning, citations, follow_ups = self._generate_mock_chat(
                request.question, record_ctx, language=lang_code
            )
            return MedicalAgentQueryResponse(
                answer=f"{answer} (Offline AI Assistant note: {e})",
                clinical_reasoning=reasoning,
                citations=citations,
                language=lang_code,
                suggested_follow_up_questions=follow_ups,
                provider_info={"provider": "mock", "model": DEFAULT_MODELS["mock"], "is_fallback": True}
            )

    def _generate_deterministic_examination(
        self,
        text: str,
        title: str,
        record_type: MedicalRecordType,
        patient_context: Optional[str] = None,
        patient_allergies: Optional[str] = None
    ) -> Dict[str, Any]:
        """
        High-grade deterministic rule-based medical examiner for offline use and zero-cloud tests.
        """
        lower = text.lower()
        abnormal_findings = []
        clinical_alerts = []
        differentials = []
        med_reviews = []
        recommended_actions = []
        symptoms = []
        evidence_quotes = []
        exact_metrics = []
        overall_severity = TriageSeverity.NORMAL

        # 1. Parse symptoms
        symptom_lexicon = [
            ("chest pain", "Chest Pain", "Cardiovascular"),
            ("shortness of breath", "Dyspnea / Shortness of Breath", "Pulmonary"),
            ("dyspnea", "Dyspnea", "Pulmonary"),
            ("cough", "Cough", "Pulmonary"),
            ("fever", "Fever / Pyrexia", "Infectious / Constitutional"),
            ("wheezing", "Wheezing", "Pulmonary"),
            ("headache", "Headache", "Neurological"),
            ("fatigue", "Fatigue / Lethargy", "Constitutional"),
            ("abdominal pain", "Abdominal Pain", "Gastrointestinal"),
            ("polyuria", "Polyuria", "Endocrine"),
            ("polydipsia", "Polydipsia", "Endocrine")
        ]
        for term, label, _sys in symptom_lexicon:
            m = re.search(r"([^.\n]*?" + re.escape(term) + r"[^.\n]*)", text, re.IGNORECASE)
            if m:
                symptoms.append(label)
                evidence_quotes.append(m.group(1).strip())

        # 2. Parse Known Lab Tests & Exact Numbers
        for key, info in self.KNOWN_LAB_INTERVALS.items():
            pattern = rf"(?:{key}|{re.escape(info['name'].lower())})\s*[:=-]?\s*([0-9]+(?:\.[0-9]+)?)"
            match = re.search(pattern, lower)
            if match:
                try:
                    val = float(match.group(1))
                    is_high = val > info["high"]
                    is_low = val < info["low"]

                    line_match = re.search(rf"([^.\n]*?{key}[^.\n]*)", text, re.IGNORECASE)
                    quote = line_match.group(1).strip() if line_match else f"{key}: {val}"
                    evidence_quotes.append(quote)

                    flag = "NORMAL"
                    dev_desc = "Within normal reference range."
                    if is_high:
                        delta = round(val - info["high"], 2)
                        pct = round((delta / info["high"]) * 100, 1)
                        dev_desc = f"+{delta} {info['unit']} (+{pct}% above upper limit {info['high']} {info['unit']})"
                        flag = "HIGH"
                    elif is_low:
                        delta = round(info["low"] - val, 2)
                        pct = round((delta / info["low"]) * 100, 1)
                        dev_desc = f"-{delta} {info['unit']} (-{pct}% below lower limit {info['low']} {info['unit']})"
                        flag = "LOW"

                    if is_high or is_low:
                        sev = TriageSeverity.ABNORMAL
                        # Critical thresholds
                        if key == "potassium" and (val >= 6.0 or val <= 2.8):
                            sev = TriageSeverity.CRITICAL
                            overall_severity = TriageSeverity.CRITICAL
                            flag = "CRITICAL_HIGH" if val >= 6.0 else "CRITICAL_LOW"
                        elif key == "troponin" and val > 0.04:
                            sev = TriageSeverity.CRITICAL
                            overall_severity = TriageSeverity.CRITICAL
                            flag = "CRITICAL_HIGH"
                        elif key == "creatinine" and val >= 3.0:
                            sev = TriageSeverity.URGENT
                            if overall_severity != TriageSeverity.CRITICAL:
                                overall_severity = TriageSeverity.URGENT
                            flag = "CRITICAL_HIGH"
                        elif key == "glucose" and val >= 250:
                            sev = TriageSeverity.URGENT
                            if overall_severity != TriageSeverity.CRITICAL:
                                overall_severity = TriageSeverity.URGENT
                            flag = "CRITICAL_HIGH"
                        elif overall_severity == TriageSeverity.NORMAL:
                            overall_severity = TriageSeverity.ABNORMAL

                        direction = "Elevated" if is_high else "Decreased"
                        sig = f"{direction} {info['name']} ({val} {info['unit']}). Reference range: {info['low']} - {info['high']} {info['unit']}."
                        abnormal_findings.append({
                            "test_or_parameter": info["name"],
                            "observed_value": f"{val} {info['unit']}",
                            "reference_range": f"{info['low']} - {info['high']} {info['unit']}",
                            "severity": sev.value,
                            "clinical_significance": sig,
                            "organ_system": info["system"],
                            "source_quote": quote
                        })

                    # Always add to exact_metrics
                    exact_metrics.append({
                        "parameter_name": info["name"],
                        "exact_value": f"{val} {info['unit']}",
                        "numeric_value": val,
                        "unit": info["unit"],
                        "reference_range": f"{info['low']} - {info['high']} {info['unit']}",
                        "flag": flag,
                        "is_out_of_range": is_high or is_low,
                        "deviation_description": dev_desc,
                        "clinical_interpretation": f"{'Elevated' if is_high else ('Decreased' if is_low else 'Normal')} {info['name']} reflecting {info['system']} physiological status.",
                        "root_cause_link": f"Pathophysiological marker correlated with {info['system']} function."
                    })
                except Exception:
                    pass

        # Parse additional regex lab lines (e.g. Test: 12.4 unit (Normal: 4.5 - 11.0))
        # Exclude multi-line text and short non-test acronyms
        regex_extra = r"([A-Za-z][A-Za-z\s]{2,30})[:\-]\s*([0-9]+\.?[0-9]*)\s*([A-Za-z0-9\/\^\s%]*?)(?:\s*\((?:Normal|Ref)?[:\s]*([0-9]+\.?[0-9]*)\s*-\s*([0-9]+\.?[0-9]*)\))"
        existing_names = {em["parameter_name"].lower() for em in exact_metrics}
        existing_keys = set(self.KNOWN_LAB_INTERVALS.keys())
        for m in re.finditer(regex_extra, text, re.IGNORECASE):
            raw_param = m.group(1).strip()
            param_lower = raw_param.lower()
            if any(k in param_lower for k in ["mrn", "date", "patient", "doctor", "page", "test", "panel"]):
                continue
            if any(k in param_lower for k in existing_keys) or any(param_lower in ex for ex in existing_names):
                continue
            try:
                n_val = float(m.group(2))
                u_str = m.group(3).strip()
                r_low = float(m.group(4)) if m.group(4) else None
                r_high = float(m.group(5)) if m.group(5) else None
                is_out = False
                f_flag = "NORMAL"
                dev = "Within documented reference range."
                if r_high is not None and n_val > r_high:
                    is_out = True
                    f_flag = "HIGH"
                    dev = f"+{round(n_val - r_high, 2)} {u_str} (above upper limit {r_high})"
                elif r_low is not None and n_val < r_low:
                    is_out = True
                    f_flag = "LOW"
                    dev = f"-{round(r_low - n_val, 2)} {u_str} (below lower limit {r_low})"

                exact_metrics.append({
                    "parameter_name": raw_param.title(),
                    "exact_value": f"{n_val} {u_str}".strip(),
                    "numeric_value": n_val,
                    "unit": u_str,
                    "reference_range": f"{r_low} - {r_high} {u_str}".strip() if r_low and r_high else "Standard range",
                    "flag": f_flag,
                    "is_out_of_range": is_out,
                    "deviation_description": dev,
                    "clinical_interpretation": f"Quantitative clinical metric ({n_val} {u_str}) extracted from document.",
                    "root_cause_link": "Biomarker contribution to active clinical presentation."
                })
                existing_names.add(param_lower)
            except Exception:
                pass

        # 3. Parse Imaging Findings
        imaging_terms = [
            ("infiltrate", "Pulmonary Infiltrate", "Infection / Pneumonia", TriageSeverity.URGENT),
            ("consolidation", "Lobar Consolidation", "Bacterial Pneumonia", TriageSeverity.URGENT),
            ("opacity", "Pulmonary Opacity", "Parenchymal disease / Infiltrate", TriageSeverity.ABNORMAL),
            ("cardiomegaly", "Cardiomegaly", "Cardiac enlargement / Heart Failure risk", TriageSeverity.ABNORMAL),
            ("pleural effusion", "Pleural Effusion", "Fluid in pleural space", TriageSeverity.URGENT),
            ("nodule", "Pulmonary Nodule", "Need longitudinal oncologic follow-up", TriageSeverity.ABNORMAL),
            ("fracture", "Bony Fracture", "Cortical disruption", TriageSeverity.URGENT)
        ]
        for term, title_str, interp, sev in imaging_terms:
            m = re.search(r"([^.\n]*?" + re.escape(term) + r"[^.\n]*)", text, re.IGNORECASE)
            if m:
                quote = m.group(1).strip()
                evidence_quotes.append(quote)
                abnormal_findings.append({
                    "test_or_parameter": title_str,
                    "observed_value": "Visualized on imaging",
                    "reference_range": "Negative / Clear",
                    "severity": sev.value,
                    "clinical_significance": interp,
                    "organ_system": "Pulmonary / Thoracic",
                    "source_quote": quote
                })
                if sev == TriageSeverity.URGENT and overall_severity != TriageSeverity.CRITICAL:
                    overall_severity = TriageSeverity.URGENT

        # 4. Drug-Disease & Drug-Drug Interactions
        # Metformin in Renal Impairment
        has_metformin = "metformin" in lower
        has_high_cr = any(a["test_or_parameter"] == "Serum Creatinine" for a in abnormal_findings)
        if has_metformin and has_high_cr:
            clinical_alerts.append({
                "alert_type": "drug_disease_contraindication",
                "severity": "urgent",
                "title": "Metformin & Renal Impairment Contraindication",
                "description": "Patient prescribed Metformin in setting of elevated serum creatinine / impaired renal clearance.",
                "clinical_rationale": "Accumulation of metformin in renal impairment significantly increases the risk of fatal lactic acidosis.",
                "recommended_action": "Hold metformin immediately, calculate eGFR, and consider alternative glycemic agents (e.g. Linagliptin or Insulin).",
                "evidence_quote": next((a["source_quote"] for a in abnormal_findings if a["test_or_parameter"] == "Serum Creatinine"), "Metformin in patient record")
            })
            if overall_severity != TriageSeverity.CRITICAL:
                overall_severity = TriageSeverity.URGENT

        # ACEi / ARB in Hyperkalemia
        has_acei = any(d in lower for d in ["lisinopril", "enalapril", "ramipril", "losartan", "valsartan"])
        has_high_k = any(a["test_or_parameter"] == "Serum Potassium (K+)" and "elevated" in a["clinical_significance"].lower() for a in abnormal_findings)
        if has_acei and has_high_k:
            clinical_alerts.append({
                "alert_type": "critical_lab_value",
                "severity": "critical",
                "title": "ACE Inhibitor / ARB Hyperkalemia Risk",
                "description": "Patient is on renin-angiotensin-aldosterone system (RAAS) blockade with hyperkalemia.",
                "clinical_rationale": "RAAS inhibitors suppress aldosterone secretion, impairing potassium excretion and exacerbating hyperkalemia, predisposing to fatal ventricular arrhythmias.",
                "recommended_action": "Hold ACE inhibitor / ARB, obtain emergency 12-lead ECG, and institute potassium-lowering therapy.",
                "evidence_quote": next((a["source_quote"] for a in abnormal_findings if "potassium" in a["test_or_parameter"].lower()), "Potassium lab value")
            })
            overall_severity = TriageSeverity.CRITICAL

        # Allergy Warning
        if patient_allergies:
            for al in patient_allergies.split(","):
                al_clean = al.strip().lower()
                if al_clean and al_clean in lower:
                    clinical_alerts.append({
                        "alert_type": "drug_allergy",
                        "severity": "urgent",
                        "title": f"Known Patient Allergy Alert: {al.strip().title()}",
                        "description": f"Patient has documented allergy to '{al.strip()}' which appears in the clinical record.",
                        "clinical_rationale": "Risk of severe hypersensitivity or anaphylaxis.",
                        "recommended_action": f"Verify immediately and cancel any order for {al.strip()}.",
                        "evidence_quote": f"Patient allergy on file: {al.strip()}"
                    })

        # 5. Differential Diagnoses
        if any(a["organ_system"] == "Pulmonary / Thoracic" for a in abnormal_findings) or "cough" in symptoms or "fever" in symptoms:
            differentials.append({
                "condition_name": "Community-Acquired Pneumonia",
                "icd10_code": "J18.9",
                "likelihood": "High",
                "supporting_evidence": [a["source_quote"] for a in abnormal_findings if a["organ_system"] == "Pulmonary / Thoracic"] or ["Reported respiratory symptoms"],
                "opposing_or_missing_evidence": ["Sputum microbiology pending"],
                "recommended_confirmatory_workup": ["Repeat PA/Lateral Chest X-ray", "Sputum Gram stain and culture", "CBC with differential"]
            })
        if has_high_cr:
            differentials.append({
                "condition_name": "Acute Kidney Injury vs Chronic Kidney Disease",
                "icd10_code": "N17.9",
                "likelihood": "High",
                "supporting_evidence": ["Elevated serum creatinine documented on lab report"],
                "opposing_or_missing_evidence": ["Prior baseline creatinine needed to distinguish acute vs chronic"],
                "recommended_confirmatory_workup": ["Urinalysis with microscopy", "Renal ultrasound", "Fractional excretion of sodium (FENa)"]
            })
        if any("glucose" in a["test_or_parameter"].lower() or "hba1c" in a["test_or_parameter"].lower() for a in abnormal_findings):
            differentials.append({
                "condition_name": "Type 2 Diabetes Mellitus",
                "icd10_code": "E11.9",
                "likelihood": "High",
                "supporting_evidence": ["Elevated blood glucose or HbA1c on record"],
                "opposing_or_missing_evidence": ["Fasting confirmation required if isolated random glucose"],
                "recommended_confirmatory_workup": ["Confirmatory fasting plasma glucose", "HbA1c", "Urine microalbumin/creatinine ratio"]
            })

        # Fallback differential if none triggered
        if not differentials:
            differentials.append({
                "condition_name": "General Clinical Observation / Baseline Review",
                "icd10_code": "Z00.00",
                "likelihood": "Moderate",
                "supporting_evidence": ["Routine clinical consultation parameters documented"],
                "opposing_or_missing_evidence": ["No acute focal deficits noted"],
                "recommended_confirmatory_workup": ["Routine annual wellness labs"]
            })

        # 6. Recommended Actions
        if overall_severity in [TriageSeverity.CRITICAL, TriageSeverity.URGENT]:
            recommended_actions.append({
                "category": "Therapeutic",
                "action": "Immediate physician clinical review and medication adjustment.",
                "urgency": "immediate",
                "rationale": "High-priority clinical alerts or abnormal laboratory parameters identified."
            })
        recommended_actions.append({
            "category": "Diagnostic",
            "action": "Order targeted confirmatory testing as outlined in differential diagnosis matrix.",
            "urgency": "urgent" if overall_severity != TriageSeverity.NORMAL else "routine",
            "rationale": "Establish definitive diagnostic confirmation."
        })
        recommended_actions.append({
            "category": "Safety Net",
            "action": "Instruct patient on emergency return precautions (chest pain, worsening dyspnea, altered mental status).",
            "urgency": "routine",
            "rationale": "Standard patient safety-net protocol."
        })

        # 7. Synthesize Root Cause & Pathophysiological Mechanism
        primary_root = "Multi-System Biomarker Variation Requiring Targeted Evaluation"
        root_analysis = "Observed clinical parameters demonstrate discrete variations from baseline physiological intervals requiring structured diagnostic correlation."

        if any(a["test_or_parameter"] == "Cardiac Troponin I" and a["severity"] == "critical" for a in abnormal_findings):
            primary_root = "Primary Etiology: Myocardial Ischemia / Acute Coronary Syndrome"
            root_analysis = "Coronary arterial hypoperfusion or acute atherothrombosis has produced ischemic myocardial injury, releasing cardiac troponins into peripheral circulation."
        elif has_high_k and has_acei:
            primary_root = "Primary Etiology: Drug-Induced Hyperkalemia & Secondary Impaired Renal Potassium Excretion (RAAS Blockade)"
            root_analysis = "Pharmacological suppression of angiotensin-converting enzyme blocks downstream aldosterone secretion, severely curtailing distal convoluted tubule potassium excretion in the presence of compromised glomerular reserve."
        elif any("glucose" in a["test_or_parameter"].lower() or "hba1c" in a["test_or_parameter"].lower() for a in abnormal_findings):
            primary_root = "Primary Etiology: Poorly Controlled Type 2 Diabetes Mellitus with Acute Hyperglycemia"
            root_analysis = "Severe peripheral insulin resistance combined with progressive pancreatic beta-cell dysfunction impairs cellular glucose disposal, resulting in acute intravascular hyperglycemia and early diabetic microvascular stress."
        elif has_high_cr:
            primary_root = "Primary Etiology: Impaired Renal Glomerular Filtration (Acute Kidney Injury vs Chronic Renal Insufficiency)"
            root_analysis = "Direct nephrotoxic, hemodynamic, or structural insult to glomerular capillaries reduces effective filtration surface area, causing systemic retention of creatinine and urea."
        elif any(a["organ_system"] == "Pulmonary / Thoracic" for a in abnormal_findings):
            primary_root = "Primary Etiology: Acute Bacterial Lobar Pneumonia / Lower Respiratory Tract Infection"
            root_analysis = "Microbial proliferation in distal pulmonary alveoli incites an acute exudative inflammatory cascade, leading to fibrinous airspace consolidation and ventilation-perfusion mismatch."
        elif any("wbc" in a["test_or_parameter"].lower() or "white blood cell" in a["test_or_parameter"].lower() for a in abnormal_findings):
            primary_root = "Primary Etiology: Active Systemic Inflammatory or Bacterial Infectious Response"
            root_analysis = "Bone marrow granulocytic stimulation triggered by inflammatory cytokine release causing leukocytosis and peripheral immune mobilization."
        elif differentials:
            primary_root = f"Primary Etiology: {differentials[0]['condition_name']}"
            root_analysis = f"Pathophysiological evaluation suggests clinical presentation is driven primarily by {differentials[0]['condition_name']}."

        # 8. Executive Summary
        exec_summary = (
            f"Dr. MediScribe Sentinel completed a comprehensive examination of the {record_type.value.replace('_', ' ')}. "
            f"Triage status is {overall_severity.value.upper()}. "
            f"{primary_root}. "
            f"Detected {len(abnormal_findings)} abnormal parameters, {len(exact_metrics)} quantitative biomarkers, and {len(clinical_alerts)} clinical alerts requiring physician attention. "
            f"Primary clinical considerations include {', '.join([d['condition_name'] for d in differentials[:2]])}."
        )

        return {
            "record_type": record_type.value,
            "record_title": title,
            "patient_identifier": None,
            "patient_demographics": patient_context,
            "triage_level": overall_severity.value,
            "primary_root_cause": primary_root,
            "root_cause_analysis": root_analysis,
            "exact_metrics": exact_metrics,
            "executive_clinical_summary": exec_summary,
            "key_symptoms_and_complaints": symptoms,
            "vital_signs_summary": None,
            "abnormal_findings": abnormal_findings,
            "clinical_alerts": clinical_alerts,
            "differential_diagnoses": differentials,
            "medication_review": med_reviews,
            "recommended_actions": recommended_actions,
            "evidence_grounding": list(dict.fromkeys(evidence_quotes))[:5] or [text[:80]]
        }

    def _generate_mock_chat(
        self, question: str, context: str, language: str = "en"
    ) -> Tuple[str, str, List[str], List[str]]:
        """Generates grounded clinical response for chat in offline/mock mode."""
        q_lower = question.lower()
        lang_code = (language or "en").strip().lower()
        matched_terms = [
            f"• {term.upper()}: {desc}"
            for term, desc in SIMPLE_MEDICAL_GLOSSARY.items()
            if term in q_lower
        ]

        if matched_terms and any(w in q_lower for w in ("mean", "explain", "simple", "what is", "define", "term")):
            answer = "Simple-language explanation:\n" + "\n".join(matched_terms)
            reasoning = "Matched medical terms against the built-in plain-language clinical glossary."
            citations = [context[:140]] if context else []
        elif any(w in q_lower for w in ("history", "consult", "summary", "summarize", "visits", "previous")):
            snippet = context[:700].strip() if context else "No consultation history available in context."
            answer = f"Consultation & Record Summary (based on authorized records):\n{snippet}"
            reasoning = "Aggregated authorized patient documents, clinical notes, and prescriptions."
            citations = [line.strip() for line in context.splitlines() if line.strip().startswith(("DOCUMENT", "ENCOUNTER", "PATIENT:"))][:4] or [context[:140]]
        elif "creatinine" in q_lower or "kidney" in q_lower or "renal" in q_lower:
            answer = "The clinical record indicates renal function evaluation. Elevated serum creatinine (> 1.2 mg/dL) or reduced eGFR reflects impaired glomerular filtration, warranting medication dosage adjustments and renal ultrasound."
            reasoning = "Renal parameters examined against baseline reference ranges."
            citations = [context[:140]]
        elif "metformin" in q_lower or "diabetes" in q_lower or "glucose" in q_lower or "hba1c" in q_lower:
            answer = "Metformin is a first-line medicine for type 2 diabetes. In patients with reduced kidney function (eGFR < 30 mL/min or high creatinine), it requires careful review due to lactic acidosis risk. HbA1c reflects 2–3 month average blood sugar."
            reasoning = "Pharmacological & glycemic check based on renal clearance guidelines."
            citations = [context[:140]]
        elif "chest" in q_lower or "x-ray" in q_lower or "lung" in q_lower or "pneumonia" in q_lower:
            answer = "Pulmonary findings in the record should be correlated with clinical symptoms (fever, cough, sputum production). Findings such as consolidation (fluid-filled air sacs) favor bacterial pneumonia or inflammatory pneumonitis."
            reasoning = "Imaging-clinical correlation reasoning."
            citations = [context[:140]]
        elif matched_terms:
            answer = "Relevant medical terms in simple language:\n" + "\n".join(matched_terms)
            reasoning = "Glossary lookup combined with authorized patient record context."
            citations = [context[:140]]
        else:
            answer = f"Based on Dr. MediScribe Sentinel's review of authorized records for '{question}': correlate the documented findings with vitals, active medications, and confirmatory lab work. Note: educational decision support only — confirm with your attending physician."
            reasoning = "Comprehensive clinical co-pilot assessment."
            citations = [context[:140]]

        if lang_code != "en":
            prefix = OFFLINE_LANGUAGE_PREFIX.get(
                lang_code,
                f"[Requested language: {SUPPORTED_CHAT_LANGUAGES.get(lang_code, lang_code)} — offline fallback]",
            )
            answer = f"{prefix}\n{answer}"

        follow_ups = [
            "Summarize this patient's consultation history.",
            "Explain abnormal lab values from uploaded reports in simple language.",
            "Are there any drug-drug or drug-disease contraindications?",
        ]
        return answer, reasoning, citations, follow_ups


_agent_instance: Optional[MedicalRecordsExaminerAgent] = None


def get_medical_agent() -> MedicalRecordsExaminerAgent:
    global _agent_instance
    if _agent_instance is None:
        _agent_instance = MedicalRecordsExaminerAgent()
    return _agent_instance
