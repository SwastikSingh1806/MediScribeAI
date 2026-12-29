import uuid
from datetime import date, datetime, timedelta, timezone

from app.db.models import ClinicalNote, Document, Encounter, Patient, Prescription, PrescriptionItem
from app.db.session import SessionLocal


def test_ai_medical_memory_organization_comparison_and_nl_search(client, doctor_token, admin_token):
    doc_headers = {"Authorization": f"Bearer {doctor_token}"}
    admin_headers = {"Authorization": f"Bearer {admin_token}"}
    doctor_id = uuid.UUID("a0000000-0000-0000-0000-000000000001")

    db = SessionLocal()
    pat = Patient(
        id=uuid.uuid4(),
        assigned_doctor_id=doctor_id,
        mrn=f"MRN-MEM-{uuid.uuid4().hex[:6]}",
        first_name="Kiran",
        last_name="Desai",
        date_of_birth=date(1980, 9, 22),
        gender="male",
        known_allergies="Penicillin",
    )
    now = datetime.now(timezone.utc)
    enc = Encounter(
        id=uuid.uuid4(),
        patient_id=pat.id,
        doctor_id=doctor_id,
        encounter_date=now - timedelta(days=10),
        consent_status="granted",
        consent_timestamp=now - timedelta(days=10),
        status="completed",
    )
    note = ClinicalNote(
        id=uuid.uuid4(),
        encounter_id=enc.id,
        version=1,
        status="approved",
        chief_complaint="Fatigue and elevated blood sugar",
        assessment="Type 2 diabetes with mild anemia",
        treatment_plan="Metformin 500 mg twice daily and repeat blood panel",
        follow_up="Repeat CBC and glucose in 2 weeks",
        summary_json={},
    )
    rx = Prescription(
        id=uuid.uuid4(),
        encounter_id=enc.id,
        version=1,
        status="approved",
    )
    rx_item = PrescriptionItem(
        id=uuid.uuid4(),
        prescription_id=rx.id,
        medicine_name="Metformin",
        dose="500 mg",
        frequency="twice daily",
        duration="30 days",
    )
    prev_doc = Document(
        id=uuid.uuid4(),
        patient_id=pat.id,
        storage_key=f"mem_prev_{uuid.uuid4().hex[:6]}.pdf",
        original_filename="blood_test_prev.pdf",
        extracted_text=(
            "PATIENT: KIRAN DESAI\n"
            "HEMOGLOBIN: 14.0 g/dL (Normal: 13.5 - 17.5)\n"
            "FASTING BLOOD SUGAR: 180 mg/dL (Normal: 70 - 99)\n"
            "CREATININE: 0.9 mg/dL (Normal: 0.6 - 1.2)"
        ),
        confidence_score=98.0,
        status="verified",
        created_at=now - timedelta(days=30),
    )
    latest_doc = Document(
        id=uuid.uuid4(),
        patient_id=pat.id,
        storage_key=f"mem_latest_{uuid.uuid4().hex[:6]}.pdf",
        original_filename="blood_test_latest.pdf",
        extracted_text=(
            "PATIENT: KIRAN DESAI\n"
            "HEMOGLOBIN: 11.8 g/dL (Normal: 13.5 - 17.5)\n"
            "FASTING BLOOD SUGAR: 95 mg/dL (Normal: 70 - 99)\n"
            "CREATININE: 0.9 mg/dL (Normal: 0.6 - 1.2)"
        ),
        confidence_score=98.0,
        status="verified",
        created_at=now - timedelta(days=1),
    )
    db.add_all([pat, enc, note, rx, rx_item, prev_doc, latest_doc])
    db.commit()
    pat_id = pat.id
    db.close()

    try:
        # 1. Admin blocked from doctor memory endpoints (403)
        assert client.get(f"/api/v1/doctor/patients/{pat_id}/memory", headers=admin_headers).status_code == 403

        # 2. Organized patient medical memory & automatic lab comparison
        mem_res = client.get(f"/api/v1/doctor/patients/{pat_id}/memory", headers=doc_headers)
        assert mem_res.status_code == 200
        mem = mem_res.json()
        ov = mem["overview"]
        assert ov["total_consultations"] == 1
        assert ov["approved_notes"] == 1
        assert ov["total_reports"] == 2
        assert ov["total_prescriptions"] == 1
        assert ov["comparisons_count"] == 3

        comps = {c["test_name"]: c for c in mem["report_comparisons"]}
        hb = comps["Hemoglobin (Hb)"]
        assert hb["previous_value"] == 14.0
        assert hb["latest_value"] == 11.8
        assert hb["delta"] == -2.2
        assert hb["direction"] == "decreased"
        assert hb["change_status"] == "newly_abnormal"
        assert hb["is_important"] is True

        glu = comps["Fasting Blood Glucose"]
        assert glu["previous_value"] == 180.0
        assert glu["latest_value"] == 95.0
        assert glu["change_status"] == "improved"

        cr = comps["Serum Creatinine"]
        assert cr["change_status"] == "stable"

        # 3. Natural-language search with blood test comparison example
        srch = client.post(
            f"/api/v1/doctor/patients/{pat_id}/memory/search",
            headers=doc_headers,
            json={
                "query": "Show the patient's previous blood test results and compare them with the latest report.",
                "use_llm": False,
            },
        )
        assert srch.status_code == 200
        sd = srch.json()
        assert sd["provider"] == "deterministic_memory_retriever"
        assert len(sd["matches"]) >= 2
        assert len(sd["report_comparisons"]) == 3
        assert "Hemoglobin" in sd["answer"]
        assert "newly abnormal" in sd["answer"]

        # 4. Medication search finds Metformin prescription
        med_srch = client.post(
            f"/api/v1/doctor/patients/{pat_id}/memory/search",
            headers=doc_headers,
            json={"query": "What medications were prescribed?", "use_llm": False},
        )
        assert med_srch.status_code == 200
        assert any("metformin" in m["text"].lower() for m in med_srch.json()["matches"])

        # 5. Unknown patient returns 404
        assert client.get(f"/api/v1/doctor/patients/{uuid.uuid4()}/memory", headers=doc_headers).status_code == 404
    finally:
        db = SessionLocal()
        try:
            db.query(Patient).filter(Patient.id == pat_id).delete()
            db.commit()
        finally:
            db.close()
