import uuid
from datetime import date

from app.db.models import Encounter, Patient
from app.db.session import SessionLocal


def test_note_generation_requires_patient_consent(client, doctor_token):
    doc_headers = {"Authorization": f"Bearer {doctor_token}"}
    doctor_id = uuid.UUID("a0000000-0000-0000-0000-000000000001")

    db = SessionLocal()
    pat = Patient(
        id=uuid.uuid4(),
        assigned_doctor_id=doctor_id,
        mrn=f"MRN-CNS-{uuid.uuid4().hex[:6]}",
        first_name="Meera",
        last_name="Nair",
        date_of_birth=date(1990, 5, 12),
        gender="female",
    )
    enc = Encounter(
        id=uuid.uuid4(),
        patient_id=pat.id,
        doctor_id=doctor_id,
        consent_status="pending",
        status="awaiting_consent",
    )
    db.add_all([pat, enc])
    db.commit()
    pat_id, enc_id = pat.id, enc.id
    db.close()

    try:
        assert client.post(f"/api/v1/encounters/{enc_id}/notes/generate", headers=doc_headers).status_code == 409
        assert client.post(f"/api/v1/encounters/{enc_id}/summarize", headers=doc_headers).status_code == 409
        assert client.post(f"/api/v1/encounters/{enc_id}/transcribe", headers=doc_headers).status_code == 409
    finally:
        db = SessionLocal()
        try:
            db.query(Patient).filter(Patient.id == pat_id).delete()
            db.commit()
        finally:
            db.close()
