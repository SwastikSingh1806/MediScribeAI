import uuid
from datetime import date, datetime, timezone

from app.db.models import ClinicalNote, Encounter, Patient, Prescription, Transcript
from app.db.session import SessionLocal


def test_prescription_draft_from_approved_note_safety_and_edit(client, doctor_token):
    doc_headers = {"Authorization": f"Bearer {doctor_token}"}
    doctor_id = uuid.UUID("a0000000-0000-0000-0000-000000000001")

    db = SessionLocal()
    pat = Patient(
        id=uuid.uuid4(),
        assigned_doctor_id=doctor_id,
        mrn=f"MRN-RX-{uuid.uuid4().hex[:6]}",
        first_name="Vikram",
        last_name="Rao",
        date_of_birth=date(1972, 4, 10),
        gender="male",
        known_allergies="Penicillin",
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
        raw_text="Continue Warfarin 5 mg daily. Discussed Ibuprofen for knee pain.",
        segments_json=[{"id": "seg-1", "speaker": "doctor", "text": "Continue Warfarin 5 mg daily."}],
        is_current=True,
    )
    note = ClinicalNote(
        id=uuid.uuid4(),
        encounter_id=enc.id,
        version=1,
        status="draft",
        is_mock=False,
        chief_complaint="Knee pain",
        treatment_plan="Continue Warfarin 5 mg once daily for 30 days. Ibuprofen considered for pain.",
        summary_json={},
    )
    db.add_all([pat, enc, transcript, note])
    db.commit()
    pat_id, enc_id, note_id = pat.id, enc.id, note.id
    db.close()

    try:
        # 1. Blocked while note is still draft (409)
        blocked = client.post(
            f"/api/v1/encounters/{enc_id}/prescriptions/draft-from-note",
            headers=doc_headers,
        )
        assert blocked.status_code == 409

        # 2. Doctor approves note -> draft-from-note now works and NEVER auto-issues
        ap_note = client.post(f"/api/v1/clinical-notes/{note_id}/approve", headers=doc_headers)
        assert ap_note.status_code == 200

        draft_res = client.post(
            f"/api/v1/encounters/{enc_id}/prescriptions/draft-from-note",
            headers=doc_headers,
        )
        assert draft_res.status_code == 201
        rx = draft_res.json()
        assert rx["status"] == "draft"
        assert rx["approved_at"] is None
        rx_id = rx["id"]

        items_by_name = {it["medicine_name"].lower(): it for it in rx["items"]}
        assert "warfarin" in items_by_name
        assert "ibuprofen" in items_by_name

        # Missing fields flagged on Ibuprofen
        ibu = items_by_name["ibuprofen"]
        assert ibu["has_missing_fields"] is True

        # Contraindicated Warfarin + Ibuprofen DDI flagged
        assert rx["has_blocking_warnings"] is True
        assert any(i["severity"] == "CONTRAINDICATED" for i in rx["interactions"])

        # 3. Doctor edits draft item -> missing flag cleared
        upd = client.put(
            f"/api/v1/prescription-items/{ibu['id']}",
            headers=doc_headers,
            json={"dose": "400 mg", "frequency": "twice daily", "duration": "5 days"},
        )
        assert upd.status_code == 200
        assert upd.json()["has_missing_fields"] is False

        # 4. Approving without acknowledging blocking warnings is rejected (400)
        assert client.post(
            f"/api/v1/prescriptions/{rx_id}/approve",
            headers=doc_headers,
            json={"acknowledge_warnings": False},
        ).status_code == 400

        # Short override reason (<10 chars) rejected (400)
        assert client.post(
            f"/api/v1/prescriptions/{rx_id}/approve",
            headers=doc_headers,
            json={"acknowledge_warnings": True, "acknowledgment_reason": "ok"},
        ).status_code == 400

        # Explicit doctor acknowledgment succeeds
        ok_ap = client.post(
            f"/api/v1/prescriptions/{rx_id}/approve",
            headers=doc_headers,
            json={
                "acknowledge_warnings": True,
                "acknowledgment_reason": "Doctor will replace NSAID with acetaminophen at pharmacy follow-up.",
            },
        )
        assert ok_ap.status_code == 200
        assert ok_ap.json()["status"] == "approved"

        # 5. Editing an approved prescription item is forbidden (400 immutability)
        assert client.put(
            f"/api/v1/prescription-items/{ibu['id']}",
            headers=doc_headers,
            json={"dose": "200 mg"},
        ).status_code == 400
    finally:
        db = SessionLocal()
        try:
            db.query(Patient).filter(Patient.id == pat_id).delete()
            db.commit()
        finally:
            db.close()
