import uuid
from datetime import date, datetime, timezone

from app.db.models import ClinicalNote, Encounter, Patient, Prescription, PrescriptionItem, Transcript
from app.db.session import SessionLocal


def test_consultation_intelligence_negation_gaps_verification_and_approved_follow_ups(
    client, doctor_token, admin_token
):
    doc_headers = {"Authorization": f"Bearer {doctor_token}"}
    admin_headers = {"Authorization": f"Bearer {admin_token}"}
    doctor_id = uuid.UUID("a0000000-0000-0000-0000-000000000001")

    db = SessionLocal()
    pat = Patient(
        id=uuid.uuid4(),
        assigned_doctor_id=doctor_id,
        mrn=f"MRN-CI-{uuid.uuid4().hex[:6]}",
        first_name="Priya",
        last_name="Menon",
        date_of_birth=date(1992, 11, 5),
        gender="female",
    )
    enc = Encounter(
        id=uuid.uuid4(),
        patient_id=pat.id,
        doctor_id=doctor_id,
        consent_status="granted",
        consent_timestamp=datetime.now(timezone.utc),
        status="in_progress",
    )
    transcript = Transcript(
        id=uuid.uuid4(),
        encounter_id=enc.id,
        version=1,
        raw_text="Consultation transcript",
        segments_json=[
            {"id": "seg-1", "speaker": "patient", "text": "I have high fever and dry cough for 3 days. No chest pain.", "confidence": 0.94},
            {"id": "seg-2", "speaker": "patient", "text": "I think I am allergic to penicillin maybe.", "confidence": 0.62},
            {"id": "seg-3", "speaker": "doctor", "text": "We checked blood pressure and will review paracetamol.", "confidence": 0.96},
        ],
        is_current=True,
    )
    note = ClinicalNote(
        id=uuid.uuid4(),
        encounter_id=enc.id,
        version=1,
        status="draft",
        is_mock=False,
        chief_complaint="High fever and dry cough",
        history_of_present_illness="3 days of fever and dry cough.",
        follow_up="Return in 5 days if fever persists.",
        summary_json={"chief_complaint": {"source_segment_id": "seg-1", "source_segment_ids": ["seg-1"]}},
    )
    rx = Prescription(id=uuid.uuid4(), encounter_id=enc.id, version=1, status="draft")
    rx_item = PrescriptionItem(
        id=uuid.uuid4(),
        prescription_id=rx.id,
        medicine_name="Paracetamol",
        dose=None,
        frequency=None,
        duration="3 days",
    )
    db.add_all([pat, enc, transcript, note, rx, rx_item])
    db.commit()
    pat_id, enc_id, note_id = pat.id, enc.id, note.id
    db.close()

    try:
        # 1. Admin without clinical access blocked (403)
        assert client.get(f"/api/v1/encounters/{enc_id}/intelligence", headers=admin_headers).status_code == 403

        # 2. Draft state analysis
        res = client.get(f"/api/v1/encounters/{enc_id}/intelligence", headers=doc_headers)
        assert res.status_code == 200
        data = res.json()
        assert "does not independently diagnose" in data["disclaimer"].lower()

        # Negation awareness
        sym_map = {s["symptom"]: s for s in data["detected_symptoms"]}
        assert sym_map["high fever"]["negated"] is False
        assert sym_map["high fever"]["is_red_flag"] is True
        assert sym_map["chest pain"]["negated"] is True
        assert sym_map["chest pain"]["is_red_flag"] is False

        # Medical terms organized
        assert "paracetamol" in data["medical_terms_by_section"]["medications"]
        assert "blood pressure" in data["medical_terms_by_section"]["vitals_and_labs"]
        assert "penicillin" in data["medical_terms_by_section"]["allergies"]

        # Missing info flagged (medical history, examination, assessment, treatment plan, Rx dosage/frequency)
        missing_fields = {m["field"] for m in data["missing_information"]}
        assert "Examination" in missing_fields
        assert "Assessment" in missing_fields
        assert any("Paracetamol" in f for f in missing_fields)

        # Statements needing doctor verification
        flag_cats = {f["category"] for f in data["verification_flags"]}
        assert "uncertain_statement" in flag_cats
        assert "reported_allergy" in flag_cats
        assert "low_transcript_confidence" in flag_cats
        assert "unapproved_note_draft" in flag_cats

        # STRICT RULE: Draft follow-ups must NOT be reported as doctor-approved!
        assert data["source_metadata"]["approved_note_present"] is False
        assert data["doctor_approved_follow_ups"] == []

        # 3. Once doctor approves the note, follow-up instructions appear!
        ap = client.post(f"/api/v1/clinical-notes/{note_id}/approve", headers=doc_headers)
        assert ap.status_code == 200

        res2 = client.get(f"/api/v1/encounters/{enc_id}/intelligence", headers=doc_headers)
        assert res2.status_code == 200
        d2 = res2.json()
        assert d2["source_metadata"]["approved_note_present"] is True
        assert len(d2["doctor_approved_follow_ups"]) == 1
        assert "Return in 5 days" in d2["doctor_approved_follow_ups"][0]["instruction"]
    finally:
        db = SessionLocal()
        try:
            db.query(Patient).filter(Patient.id == pat_id).delete()
            db.commit()
        finally:
            db.close()
