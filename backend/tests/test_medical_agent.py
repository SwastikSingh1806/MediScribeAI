import pytest
import uuid
from app.services.medical_agent import (
    get_medical_agent,
    MedicalRecordType,
    TriageSeverity,
    ClinicalAlertCategory,
    MedicalAgentQueryRequest
)


def test_classify_record_type():
    agent = get_medical_agent()

    # Lab report
    lab_text = "Complete Blood Count: WBC 14.2 x10^3/uL, Hemoglobin 11.5 g/dL, Platelets 220 x10^3/uL. Reference Range provided."
    assert agent.classify_record_type(lab_text) == MedicalRecordType.LAB_REPORT

    # Imaging report
    img_text = "CHEST X-RAY PA AND LATERAL. Impression: Right lower lobe consolidation with air bronchograms. No pneumothorax."
    assert agent.classify_record_type(img_text) == MedicalRecordType.IMAGING_REPORT

    # Discharge summary
    dc_text = "HOSPITAL DISCHARGE SUMMARY. Admission Date: 2026-10-12. Hospital Course: Patient treated for acute heart failure exacerbation."
    assert agent.classify_record_type(dc_text) == MedicalRecordType.DISCHARGE_SUMMARY

    # Consultation transcript
    dialogue_text = "Doctor: Good morning, how is your breathing? Patient: It has been much worse when walking up stairs."
    assert agent.classify_record_type(dialogue_text) == MedicalRecordType.CONSULTATION_TRANSCRIPT


def test_examine_lab_report_abnormalities_and_alerts():
    agent = get_medical_agent()
    lab_text = """
    COMPREHENSIVE METABOLIC PANEL & HEMATOLOGY
    Serum Creatinine: 2.4 mg/dL
    Potassium: 5.8 mEq/L
    Fasting Blood Glucose: 195 mg/dL
    HbA1c: 8.4 %
    Current Medications: Metformin 1000mg BID, Lisinopril 20mg daily.
    """
    report = agent.examine_record(
        text=lab_text,
        title="Comprehensive Metabolic Panel",
        provider="mock"
    )

    assert report.record_type == MedicalRecordType.LAB_REPORT
    assert report.triage_level in [TriageSeverity.CRITICAL, TriageSeverity.URGENT]
    assert len(report.abnormal_findings) >= 3

    # Check that abnormal parameters are captured
    params = [a.test_or_parameter for a in report.abnormal_findings]
    assert any("Creatinine" in p for p in params)
    assert any("Potassium" in p for p in params)
    assert any("Glucose" in p or "HbA1c" in p for p in params)

    # Check that quotes are grounded
    for finding in report.abnormal_findings:
        assert finding.source_quote != ""
        assert finding.reference_range is not None

    # Check drug-disease & drug-lab contraindication alerts
    assert len(report.clinical_alerts) >= 1
    alert_titles = " ".join([al.title for al in report.clinical_alerts])
    # Either Metformin or Lisinopril/RAAS alert should be generated
    assert "Metformin" in alert_titles or "Hyperkalemia" in alert_titles or "RAAS" in alert_titles

    # Check differential diagnoses
    diff_conditions = [d.condition_name for d in report.differential_diagnoses]
    assert any("Kidney" in c or "Diabetes" in c for c in diff_conditions)
    assert len(report.recommended_actions) >= 1


def test_examine_imaging_report_pulmonary():
    agent = get_medical_agent()
    cxr_text = """
    CHEST RADIOGRAPHY 2 VIEWS
    Clinical Indication: 48-year-old male with productive cough, fever 102F, and pleuritic chest pain.
    Findings: Heart size is normal. Patchy airspace consolidation in the right lower lobe with prominent pulmonary infiltrates.
    Impression: Right lower lobe pneumonia.
    """
    report = agent.examine_record(
        text=cxr_text,
        title="Chest Radiograph",
        record_type=MedicalRecordType.IMAGING_REPORT,
        provider="mock"
    )

    assert report.record_type == MedicalRecordType.IMAGING_REPORT
    assert report.triage_level == TriageSeverity.URGENT
    assert any("Consolidation" in a.test_or_parameter or "Infiltrate" in a.test_or_parameter for a in report.abnormal_findings)
    assert any("Pneumonia" in d.condition_name for d in report.differential_diagnoses)
    assert len(report.evidence_grounding) >= 1


def test_examine_allergy_contraindication():
    agent = get_medical_agent()
    text = "Patient diagnosed with streptococcal pharyngitis. Doctor ordered Amoxicillin 500mg TDS for 7 days."
    report = agent.examine_record(
        text=text,
        patient_allergies="Amoxicillin, Penicillin",
        provider="mock"
    )

    allergy_alerts = [a for a in report.clinical_alerts if a.alert_type == ClinicalAlertCategory.DRUG_ALLERGY]
    assert len(allergy_alerts) >= 1
    assert "Amoxicillin" in allergy_alerts[0].title or "Amoxicillin" in allergy_alerts[0].description


def test_agent_interactive_query_mock():
    agent = get_medical_agent()
    req = MedicalAgentQueryRequest(
        question="Can I safely continue Metformin given the patient's elevated creatinine?",
        record_context="Patient CMP shows Creatinine 2.5 mg/dL. Current medication: Metformin 1000mg BID.",
        provider="mock"
    )
    resp = agent.query_agent(req)

    assert "contraindicated" in resp.answer.lower() or "lactic acidosis" in resp.answer.lower() or "renal" in resp.answer.lower()
    assert len(resp.citations) >= 1
    assert len(resp.suggested_follow_up_questions) >= 1


def test_agent_api_capabilities_endpoint(client, doctor_token):
    headers = {"Authorization": f"Bearer {doctor_token}"}
    resp = client.get("/api/v1/agent/capabilities", headers=headers)
    assert resp.status_code == 200
    data = resp.json()
    assert data["agent_name"] == "Dr. MediScribe Sentinel"
    assert "supported_record_types" in data
    assert "lab_report" in data["supported_record_types"]
    assert "specialties" in data


def test_agent_api_examine_raw_record_endpoint(client, doctor_token):
    headers = {"Authorization": f"Bearer {doctor_token}"}
    payload = {
        "text": "Fasting blood glucose 185 mg/dL, HbA1c 7.9 %. Patient complains of polyuria and fatigue.",
        "title": "Diabetes Follow-up Labs",
        "provider": "mock"
    }
    resp = client.post("/api/v1/agent/examine-record", json=payload, headers=headers)
    assert resp.status_code == 200
    data = resp.json()
    assert data["record_title"] == "Diabetes Follow-up Labs"
    assert len(data["abnormal_findings"]) >= 1
    assert len(data["differential_diagnoses"]) >= 1
    assert data["provider_info"]["provider"] == "mock"


def test_consultation_history_endpoint(client, doctor_token):
    headers = {"Authorization": f"Bearer {doctor_token}"}
    resp = client.get("/api/v1/encounters/history", headers=headers)
    assert resp.status_code == 200
    data = resp.json()
    assert isinstance(data, list)
    if len(data) > 0:
        item = data[0]
        assert "encounter_id" in item
        assert "has_audio" in item
        assert "has_transcript" in item
        assert "has_note" in item


def test_examine_record_root_cause_and_exact_numbers():
    agent = get_medical_agent()
    lab_text = """
    METROPOLITAN CLINICAL LABORATORY REPORT
    Patient: Johnathan Doe (MRN-1001)
    Date: 2026-10-25
    Fasting Blood Glucose: 215 mg/dL (Normal: 70 - 99)
    HbA1c: 9.2 % (Normal: 4.0 - 5.6)
    Serum Creatinine: 2.1 mg/dL (Normal: 0.6 - 1.2)
    BUN: 28 mg/dL (Normal: 7 - 20)
    Potassium: 5.4 mEq/L (Normal: 3.5 - 5.0)
    Current Medications: Metformin 1000mg BID
    """
    report = agent.examine_record(
        text=lab_text,
        title="Comprehensive Metabolic Panel",
        provider="mock"
    )

    # 1. Verify root cause highlighting
    assert report.primary_root_cause is not None
    assert len(report.primary_root_cause) > 5
    assert "Diabetes" in report.primary_root_cause or "Etiology" in report.primary_root_cause
    assert report.root_cause_analysis is not None
    assert len(report.root_cause_analysis) > 20

    # 2. Verify exact numbers extraction
    assert len(report.exact_metrics) >= 4
    metric_names = [m.parameter_name for m in report.exact_metrics]
    assert any("Glucose" in name for name in metric_names)
    assert any("Creatinine" in name for name in metric_names)

    # Verify metric details
    glucose_metric = next(m for m in report.exact_metrics if "Glucose" in m.parameter_name)
    assert glucose_metric.numeric_value == 215.0
    assert "215" in glucose_metric.exact_value
    assert glucose_metric.unit == "mg/dL"
    assert glucose_metric.is_out_of_range is True
    assert glucose_metric.flag in ["HIGH", "CRITICAL_HIGH"]
    assert glucose_metric.deviation_description is not None
    assert glucose_metric.root_cause_link is not None


def test_documents_list_and_summarize_api(client, doctor_token):
    headers = {"Authorization": f"Bearer {doctor_token}"}
    # List documents endpoint
    resp = client.get("/api/v1/documents", headers=headers)
    assert resp.status_code == 200
    docs = resp.json()
    assert isinstance(docs, list)
    if len(docs) > 0:
        doc_id = docs[0]["id"]
        detail_resp = client.get(f"/api/v1/documents/{doc_id}", headers=headers)
        assert detail_resp.status_code == 200
        detail = detail_resp.json()
        assert "filename" in detail
        assert "status" in detail
        assert "summary_json" in detail
