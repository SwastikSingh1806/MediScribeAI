import uuid
from datetime import datetime, timedelta, timezone
from app.db.models import ClinicalNote, Encounter, FollowUpReminder, Appointment
from app.db.session import SessionLocal


def test_doctor_workspace_appointments_reminders_timeline_and_signature(
    client, doctor_token, doctor_b_token, admin_token
):
    doc_headers = {"Authorization": f"Bearer {doctor_token}"}
    doc_b_headers = {"Authorization": f"Bearer {doctor_b_token}"}
    admin_headers = {"Authorization": f"Bearer {admin_token}"}

    patients = client.get("/api/v1/patients", headers=doc_headers).json()
    assert len(patients) > 0
    patient_id = patients[0]["id"]

    # Create isolated test encounter + draft note for clean verification
    db = SessionLocal()
    doc_id = uuid.UUID(client.get("/api/v1/auth/me", headers=doc_headers).json()["id"])
    enc_id = uuid.uuid4()
    note_id = uuid.uuid4()
    appt_id = None
    rem_id = None

    try:
        enc = Encounter(
            id=enc_id,
            patient_id=uuid.UUID(patient_id),
            doctor_id=doc_id,
            encounter_date=datetime.now(timezone.utc),
            consent_status="granted",
            status="completed",
        )
        note = ClinicalNote(
            id=note_id,
            encounter_id=enc_id,
            version=1,
            status="draft",
            chief_complaint="Follow-up chest discomfort",
            assessment="Stable angina workup",
            treatment_plan="Continue aspirin and schedule stress test",
            is_mock=False,
        )
        db.add_all([enc, note])
        db.commit()
        db.close()

        # 1. Appointment scheduling (doctor-only, assigned-patient isolation)
        future_iso = (datetime.now(timezone.utc) + timedelta(days=2)).isoformat()
        appt_res = client.post(
            "/api/v1/doctor/appointments",
            headers=doc_headers,
            json={
                "patient_id": patient_id,
                "scheduled_for": future_iso,
                "reason_for_visit": "Cardiology follow-up",
                "visit_type": "telehealth",
            },
        )
        assert appt_res.status_code == 201
        appt_id = appt_res.json()["id"]
        assert client.get("/api/v1/doctor/appointments", headers=doc_headers).status_code == 200
        assert client.patch(
            f"/api/v1/doctor/appointments/{appt_id}/status",
            headers=doc_headers,
            json={"status": "completed"},
        ).status_code == 200
        # Cross-doctor & admin blocked
        assert client.patch(
            f"/api/v1/doctor/appointments/{appt_id}/status",
            headers=doc_b_headers,
            json={"status": "cancelled"},
        ).status_code == 403
        assert client.get("/api/v1/doctor/appointments", headers=admin_headers).status_code == 403

        # 2. Follow-up reminders
        rem_res = client.post(
            "/api/v1/doctor/follow-up-reminders",
            headers=doc_headers,
            json={
                "encounter_id": str(enc_id),
                "instruction": "Repeat ECG in 14 days",
                "timeframe_text": "In 2 weeks",
            },
        )
        assert rem_res.status_code == 201
        rem_id = rem_res.json()["id"]
        assert any(r["id"] == rem_id for r in client.get("/api/v1/doctor/follow-up-reminders", headers=doc_headers).json())
        assert client.patch(
            f"/api/v1/doctor/follow-up-reminders/{rem_id}",
            headers=doc_headers,
            json={"is_completed": True},
        ).json()["is_completed"] is True
        assert client.patch(
            f"/api/v1/doctor/follow-up-reminders/{rem_id}",
            headers=doc_b_headers,
            json={"is_completed": False},
        ).status_code == 403

        # 3. Digital signature attestation (requires attestation_confirmed + doctor exclusivity)
        assert client.post(
            f"/api/v1/doctor/clinical-notes/{note_id}/sign",
            headers=doc_headers,
            json={"typed_signature": "Dr. Sarah Chen, MD", "attestation_confirmed": False},
        ).status_code == 400
        assert client.post(
            f"/api/v1/doctor/clinical-notes/{note_id}/sign",
            headers=doc_b_headers,
            json={"typed_signature": "Dr. James Smith, MD", "attestation_confirmed": True},
        ).status_code == 403
        assert client.post(
            f"/api/v1/doctor/clinical-notes/{note_id}/sign",
            headers=admin_headers,
            json={"typed_signature": "Admin", "attestation_confirmed": True},
        ).status_code == 403

        sign_res = client.post(
            f"/api/v1/doctor/clinical-notes/{note_id}/sign",
            headers=doc_headers,
            json={"typed_signature": "Dr. Sarah Chen, MD", "attestation_confirmed": True},
        )
        assert sign_res.status_code == 200
        sig_data = sign_res.json()
        assert sig_data["status"] == "approved"
        assert len(sig_data["integrity_hash"]) == 64
        assert len(sig_data["digital_signature"]["signature_hmac"]) == 64

        # 4. Chronological patient medical history timeline
        tl_res = client.get(f"/api/v1/doctor/patients/{patient_id}/timeline", headers=doc_headers)
        assert tl_res.status_code == 200
        events = tl_res.json()["events"]
        event_types = {e["type"] for e in events}
        assert {"encounter", "clinical_note", "appointment", "reminder"}.issubset(event_types)
        assert any(e["type"] == "clinical_note" and e["id"] == str(note_id) and e.get("signed") is True for e in events)
        assert client.get(f"/api/v1/doctor/patients/{patient_id}/timeline", headers=doc_b_headers).status_code == 403
    finally:
        db = SessionLocal()
        if appt_id:
            db.query(Appointment).filter(Appointment.id == uuid.UUID(appt_id)).delete()
        if rem_id:
            db.query(FollowUpReminder).filter(FollowUpReminder.id == uuid.UUID(rem_id)).delete()
        db.query(ClinicalNote).filter(ClinicalNote.id == note_id).delete()
        db.query(Encounter).filter(Encounter.id == enc_id).delete()
        db.commit()
        db.close()
