import uuid
import json
import pytest
from datetime import datetime, timezone, date

from app.db.session import SessionLocal
from app.db.models import User, Patient, Encounter, ClinicalNote, Prescription, PrescriptionItem, Document
from app.services.billing_coder import BillingCoderService
from app.services.fhir_exporter import FHIRExporterService
from app.services.drug_safety import DrugSafetyService, get_drug_safety_service
from app.services.lab_report_parser import LabReportParserService
from app.services.doctor_macros import DoctorMacroService


@pytest.fixture
def test_encounter_context(client, doctor_token):
    headers = {"Authorization": f"Bearer {doctor_token}"}
    p_res = client.get("/api/v1/patients", headers=headers)
    assert p_res.status_code == 200
    patients = p_res.json()
    assert len(patients) > 0
    patient = patients[0]

    enc_res = client.post("/api/v1/encounters", headers=headers, json={"patient_id": patient["id"]})
    assert enc_res.status_code in (200, 201)
    enc = enc_res.json()
    enc_id = enc["id"]

    # Grant consent
    client.patch(f"/api/v1/encounters/{enc_id}/consent", headers=headers, json={"consent_status": "granted"})

    # Create note
    db = SessionLocal()
    note = db.query(ClinicalNote).filter(ClinicalNote.encounter_id == enc_id).first()
    if not note:
        note = ClinicalNote(
            id=uuid.uuid4(),
            encounter_id=enc_id,
            version=1,
            status="draft",
            chief_complaint="Chest pain and elevated blood sugar levels for two weeks.",
            history_of_present_illness="Patient reports intermittent substernal chest discomfort and polyuria.",
            examination_findings="BP 148/92, HR 78. Regular rate and rhythm, no murmurs. Lungs clear.",
            assessment="1. Essential primary hypertension, uncontrolled.\n2. Type 2 diabetes mellitus with hyperglycemia (HbA1c 8.6%).\n3. Atypical chest pain.",
            treatment_plan="1. Prescribe Lisinopril 10mg daily.\n2. Prescribe Metformin 500mg BID.\n3. Ordered resting 12-lead ECG and comprehensive metabolic panel.",
            summary_json={},
            is_mock=False
        )
        db.add(note)
        db.commit()

    # Create prescription
    rx = db.query(Prescription).filter(Prescription.encounter_id == enc_id).first()
    if not rx:
        rx = Prescription(
            id=uuid.uuid4(),
            encounter_id=enc_id,
            version=1,
            status="draft",
            is_mock=False
        )
        db.add(rx)
        db.commit()

        item1 = PrescriptionItem(
            id=uuid.uuid4(),
            prescription_id=rx.id,
            medicine_name="Lisinopril",
            dose="10mg",
            route="oral",
            frequency="daily",
            duration="30 days",
            status="stated_by_doctor",
            confidence="high"
        )
        item2 = PrescriptionItem(
            id=uuid.uuid4(),
            prescription_id=rx.id,
            medicine_name="Metformin",
            dose="500mg",
            route="oral",
            frequency="BID",
            duration="30 days",
            status="stated_by_doctor",
            confidence="high"
        )
        db.add_all([item1, item2])
        db.commit()

    db.close()
    return {"encounter_id": enc_id, "patient_id": patient["id"], "headers": headers}


def test_billing_coder_icd10_and_cpt_suggestion():
    note_dict = {
        "assessment": "Essential hypertension and Type 2 diabetes mellitus with hyperglycemia.",
        "chief_complaint": "Elevated blood pressure and chest pain",
        "treatment_plan": "Continue lisinopril 10mg daily and metformin 500mg BID. Review lab report."
    }

    result = BillingCoderService.analyze_encounter_billing(
        note_dict=note_dict,
        prescription_count=2,
        has_lab_or_imaging=True,
        is_new_patient=False
    )

    codes = [c.code for c in result.icd10_suggestions]
    assert "I10" in codes or "E11.9" in codes or "E11.65" in codes
    assert result.cpt_suggestion.cpt_code in ["99213", "99214"]
    assert result.cpt_suggestion.risk_score.level == "Moderate"  # Rx management is moderate risk


def test_billing_codes_api_endpoints(client, test_encounter_context):
    ctx = test_encounter_context
    enc_id = ctx["encounter_id"]
    headers = ctx["headers"]

    # 1. GET suggested billing codes
    res = client.get(f"/api/v1/encounters/{enc_id}/billing-codes", headers=headers)
    assert res.status_code == 200
    data = res.json()
    assert data["encounter_id"] == enc_id
    assert "analysis" in data
    assert len(data["analysis"]["icd10_suggestions"]) > 0
    assert data["analysis"]["cpt_suggestion"]["cpt_code"].startswith("9921")

    # 2. POST confirm billing codes
    payload = {
        "selected_icd10": [
            {"code": "I10", "description": "Essential (primary) hypertension", "confidence": 0.95},
            {"code": "E11.65", "description": "Type 2 diabetes mellitus with hyperglycemia", "confidence": 0.90}
        ],
        "selected_cpt": {
            "cpt_code": "99214",
            "title": "Office Visit (Moderate MDM, 30-39 min)",
            "estimated_rvu": 3.25
        },
        "doctor_notes": "Prescription drug management and multi-system chronic illness complexity verified."
    }
    confirm_res = client.post(f"/api/v1/encounters/{enc_id}/billing-codes/confirm", json=payload, headers=headers)
    assert confirm_res.status_code == 200
    confirm_data = confirm_res.json()
    assert confirm_data["status"] == "success"
    assert confirm_data["confirmed_billing"]["selected_cpt"]["cpt_code"] == "99214"


def test_drug_drug_interaction_matrix():
    safety_svc = get_drug_safety_service()

    # Contraindicated pair: Warfarin + Aspirin
    interactions_1 = safety_svc.check_drug_drug_interactions(["Warfarin", "Aspirin"])
    assert len(interactions_1) >= 1
    assert any(i["severity"] == "CONTRAINDICATED" for i in interactions_1)
    assert any("Bleeding Risk" in i["title"] for i in interactions_1)

    # Major pair: Lisinopril + Spironolactone (Hyperkalemia)
    interactions_2 = safety_svc.check_drug_drug_interactions(["Lisinopril", "Spironolactone"])
    assert len(interactions_2) >= 1
    assert any(i["severity"] == "MAJOR" for i in interactions_2)
    assert any("Hyperkalemia" in i["title"] for i in interactions_2)

    # Safe pair: Metformin + Paracetamol
    interactions_3 = safety_svc.check_drug_drug_interactions(["Metformin", "Paracetamol"])
    assert len(interactions_3) == 0


def test_realtime_ddi_api_endpoint(client, test_encounter_context):
    ctx = test_encounter_context
    enc_id = ctx["encounter_id"]
    headers = ctx["headers"]

    # Test checking interacting drugs via API
    res = client.post(
        f"/api/v1/encounters/{enc_id}/check-ddi",
        json={"medicines": ["Warfarin 5mg", "Ibuprofen 400mg"]},
        headers=headers
    )
    assert res.status_code == 200
    data = res.json()
    assert data["has_contraindications"] is True
    assert data["interactions_count"] >= 1
    assert data["interactions"][0]["severity"] == "CONTRAINDICATED"


def test_hl7_fhir_r4_export(client, test_encounter_context):
    ctx = test_encounter_context
    enc_id = ctx["encounter_id"]
    headers = ctx["headers"]

    # GET FHIR R4 Bundle
    res = client.get(f"/api/v1/encounters/{enc_id}/export/fhir", headers=headers)
    assert res.status_code == 200
    assert "application/fhir+json" in res.headers.get("content-type", "")

    bundle = res.json()
    assert bundle["resourceType"] == "Bundle"
    assert bundle["type"] == "document"
    assert bundle["total"] >= 4

    resource_types = [entry["resource"]["resourceType"] for entry in bundle["entry"]]
    assert "Composition" in resource_types
    assert "Patient" in resource_types
    assert "Practitioner" in resource_types
    assert "Encounter" in resource_types


def test_critical_panic_lab_value_detection():
    # Test text containing critical potassium (6.5 mEq/L) and troponin (0.12 ng/mL)
    panic_report_text = """
    HOSPITAL CLINICAL LAB REPORT
    MRN: MRN-998811
    DATE: 2026-10-20
    Potassium: 6.5 mEq/L (Normal: 3.5 - 5.0)
    Troponin: 0.12 ng/mL (Normal: 0.0 - 0.04)
    Hemoglobin: 6.2 g/dL (Normal: 13.5 - 17.5)
    Serum Creatinine: 1.0 mg/dL (Normal: 0.6 - 1.2)
    """

    parsed = LabReportParserService.parse_report_text(panic_report_text)
    assert parsed.critical_panic_count >= 3
    panic_flags = [t.flag for t in parsed.tests if t.is_critical_panic]
    assert "PANIC_HIGH" in panic_flags
    assert "PANIC_LOW" in panic_flags

    # Normal lab should have 0 panic count
    normal_text = "Potassium: 4.2 mEq/L (Normal: 3.5 - 5.0)\nSerum Creatinine: 0.9 mg/dL (Normal: 0.6 - 1.2)"
    parsed_norm = LabReportParserService.parse_report_text(normal_text)
    assert parsed_norm.critical_panic_count == 0


def test_patient_lab_trends_endpoint(client, test_encounter_context):
    ctx = test_encounter_context
    patient_id = ctx["patient_id"]
    headers = ctx["headers"]

    res = client.get(f"/api/v1/documents/patients/{patient_id}/lab-trends", headers=headers)
    assert res.status_code == 200
    data = res.json()
    assert data["patient_id"] == patient_id
    assert "trends" in data
    assert len(data["trends"]) >= 2

    # Check HbA1c or Glucose trend presence
    trend_names = [t["test_name"] for t in data["trends"]]
    assert any("HbA1c" in name or "Glucose" in name for name in trend_names)
    assert all("datapoints" in t for t in data["trends"])
    assert all("delta" in t for t in data["trends"])


def test_doctor_macros_service_and_endpoints(client, doctor_token):
    headers = {"Authorization": f"Bearer {doctor_token}"}

    # 1. GET doctor macros
    res = client.get("/api/v1/doctor/macros", headers=headers)
    assert res.status_code == 200
    data = res.json()
    assert data["total_macros"] >= 4
    triggers = [m["trigger"] for m in data["macros"]]
    assert ".htn" in triggers
    assert ".normexam" in triggers

    # 2. POST expand text with macros
    expand_res = client.post(
        "/api/v1/doctor/macros/expand",
        json={"text": "Patient review today: .htn. Physical exam: .normexam"},
        headers=headers
    )
    assert expand_res.status_code == 200
    expand_data = expand_res.json()
    assert expand_data["has_expanded"] is True
    assert "DASH diet" in expand_data["expanded_text"]
    assert "Normocephalic" in expand_data["expanded_text"]


def test_phi_scrubber_deidentification_and_restoration():
    from app.services.phi_scrubber import PHIScrubber

    original_dialogue = (
        "Good morning Dr. Robert Patel. My name is Alice Johnson, born on 14/05/1982, MRN: MRN-998822. "
        "Contact me at alice.j@hospital.org or 555-432-8765. I live at 742 Evergreen Terrace."
    )

    scrubbed, token_map, counts = PHIScrubber.scrub_text(original_dialogue, known_names=["Alice Johnson"])
    
    # Assert raw sensitive information is NOT present in the scrubbed text
    assert "Robert Patel" not in scrubbed
    assert "Alice Johnson" not in scrubbed
    assert "14/05/1982" not in scrubbed
    assert "MRN-998822" not in scrubbed
    assert "alice.j@hospital.org" not in scrubbed
    assert "555-432-8765" not in scrubbed
    assert "742 Evergreen Terrace" not in scrubbed

    # Assert surrogate tokens exist
    assert "[DOCTOR_NAME_1]" in scrubbed
    assert "[PATIENT_NAME_1]" in scrubbed
    assert "[DOB_1]" in scrubbed
    assert "[MRN_1]" in scrubbed
    assert "[EMAIL_1]" in scrubbed
    assert "[PHONE_1]" in scrubbed
    assert "[ADDRESS_1]" in scrubbed

    # Assert token map holds the values
    assert token_map["[PATIENT_NAME_1]"] == "Alice Johnson"
    assert token_map["[DOCTOR_NAME_1]"] == "Robert Patel"

    # Assert deterministic restoration matches original
    restored = PHIScrubber.restore_text(scrubbed, token_map)
    assert restored == original_dialogue


def test_phi_scrubber_segments_and_structured_note():
    from app.services.phi_scrubber import PHIScrubber
    from app.services.clinical_extraction import StructuredClinicalNoteExtraction, ClinicalItem

    segments = [
        {"id": "seg-1", "speaker": "doctor", "text": "Good morning Mrs. Clara Henderson, how is your cough?"},
        {"id": "seg-2", "speaker": "patient", "text": "Call me at 9876543210 if tests arrive. Clara Henderson, MRN: UHID-1029."}
    ]

    scrubbed_segs, token_map, counts = PHIScrubber.scrub_segments(segments, known_names=["Clara Henderson"])
    assert len(scrubbed_segs) == 2
    assert "Clara Henderson" not in scrubbed_segs[0]["text"]
    assert "Clara Henderson" not in scrubbed_segs[1]["text"]
    assert "[PATIENT_NAME_1]" in scrubbed_segs[0]["text"]
    assert "[PATIENT_NAME_1]" in scrubbed_segs[1]["text"]  # Token consistency

    # Test restoration on a simulated extraction object
    extraction = StructuredClinicalNoteExtraction(
        conversation_summary="Consultation for [PATIENT_NAME_1] with persistent cough.",
        chief_complaint=ClinicalItem(
            value="Persistent dry cough for [PATIENT_NAME_1]",
            source_segment_id="seg-1",
            exact_quote="Good morning Mrs. [PATIENT_NAME_1], how is your cough?"
        )
    )

    restored_ext = PHIScrubber.restore_extraction(extraction, token_map)
    assert "Clara Henderson" in restored_ext.conversation_summary
    assert "Clara Henderson" in restored_ext.chief_complaint.value
    assert "Mrs. Clara Henderson" in restored_ext.chief_complaint.exact_quote

