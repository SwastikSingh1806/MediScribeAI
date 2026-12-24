import uuid
import pytest
from app.db.session import SessionLocal
from app.db.models import Encounter, Patient, User, ClinicalNote, Transcript


def test_approve_note_fails_without_transcript(client, doctor_token):
    """Part 3 Bug 1: A clinical note cannot be approved if encounter has no source transcript."""
    headers = {"Authorization": f"Bearer {doctor_token}"}
    p_res = client.get("/api/v1/patients", headers=headers)
    patient_id = p_res.json()[0]["id"]

    # Create encounter and grant consent
    enc_res = client.post("/api/v1/encounters", headers=headers, json={"patient_id": patient_id})
    assert enc_res.status_code == 201
    enc_id = enc_res.json()["id"]

    db = SessionLocal()
    note_id = None
    try:
        # Create a draft note directly with no transcript
        note = ClinicalNote(
            id=uuid.uuid4(),
            encounter_id=uuid.UUID(enc_id),
            version=1,
            status="draft",
            is_mock=False,
            chief_complaint="Chest tightness",
            summary_json={"chief_complaint": {"value": "Chest tightness", "source_segment_ids": ["seg-1"]}}
        )
        db.add(note)
        db.commit()
        note_id = str(note.id)

        # Try to approve -> 422 Unprocessable Entity
        appr_res = client.post(f"/api/v1/clinical-notes/{note_id}/approve", headers=headers)
        assert appr_res.status_code == 422
        assert "no source transcript record" in appr_res.json()["detail"].lower()
    finally:
        if note_id:
            db.query(ClinicalNote).filter(ClinicalNote.id == uuid.UUID(note_id)).delete()
            db.commit()
        db.query(Encounter).filter(Encounter.id == uuid.UUID(enc_id)).delete()
        db.commit()
        db.close()


def test_approve_note_fails_with_missing_citations(client, doctor_token):
    """Part 3 Bug 1: A note whose citations reference missing transcript segments is rejected with 422."""
    headers = {"Authorization": f"Bearer {doctor_token}"}
    p_res = client.get("/api/v1/patients", headers=headers)
    patient_id = p_res.json()[0]["id"]

    enc_res = client.post("/api/v1/encounters", headers=headers, json={"patient_id": patient_id})
    assert enc_res.status_code == 201
    enc_id = enc_res.json()["id"]

    db = SessionLocal()
    note_id = None
    tr_id = None
    try:
        # Create a transcript with segment 'seg-1' only
        transcript = Transcript(
            id=uuid.uuid4(),
            encounter_id=uuid.UUID(enc_id),
            version=1,
            raw_text="Patient reports chest tightness.",
            segments_json=[{"id": "seg-1", "speaker": "patient", "text": "Patient reports chest tightness."}],
            is_current=True
        )
        db.add(transcript)
        tr_id = transcript.id

        # Create note citing 'seg-99' which does NOT exist
        note = ClinicalNote(
            id=uuid.uuid4(),
            encounter_id=uuid.UUID(enc_id),
            version=1,
            status="draft",
            is_mock=False,
            chief_complaint="Chest tightness",
            summary_json={
                "chief_complaint": {"value": "Chest tightness", "source_segment_ids": ["seg-1"]},
                "history_of_present_illness": {"value": "Started yesterday", "source_segment_ids": ["seg-99"]}
            }
        )
        db.add(note)
        db.commit()
        note_id = str(note.id)

        # Attempt to approve -> 422
        appr_res = client.post(f"/api/v1/clinical-notes/{note_id}/approve", headers=headers)
        assert appr_res.status_code == 422
        assert "missing transcript segments" in appr_res.json()["detail"].lower()
        assert "seg-99" in appr_res.json()["detail"]
    finally:
        if note_id:
            db.query(ClinicalNote).filter(ClinicalNote.id == uuid.UUID(note_id)).delete()
            db.commit()
        if tr_id:
            db.query(Transcript).filter(Transcript.id == tr_id).delete()
            db.commit()
        db.query(Encounter).filter(Encounter.id == uuid.UUID(enc_id)).delete()
        db.commit()
        db.close()


def test_approve_note_succeeds_with_valid_transcript_and_citations(client, doctor_token):
    """Part 3 Bug 1: State machine approves note when transcript and valid citations match."""
    headers = {"Authorization": f"Bearer {doctor_token}"}
    p_res = client.get("/api/v1/patients", headers=headers)
    patient_id = p_res.json()[0]["id"]

    enc_res = client.post("/api/v1/encounters", headers=headers, json={"patient_id": patient_id})
    assert enc_res.status_code == 201
    enc_id = enc_res.json()["id"]

    db = SessionLocal()
    note_id = None
    tr_id = None
    try:
        # Create transcript with seg-1 and seg-2
        transcript = Transcript(
            id=uuid.uuid4(),
            encounter_id=uuid.UUID(enc_id),
            version=1,
            raw_text="Doctor: Hello. Patient: Chest pain for 2 days.",
            segments_json=[
                {"id": "seg-1", "speaker": "doctor", "text": "Hello."},
                {"id": "seg-2", "speaker": "patient", "text": "Chest pain for 2 days."}
            ],
            is_current=True
        )
        db.add(transcript)
        tr_id = transcript.id

        # Create note with matching citations
        note = ClinicalNote(
            id=uuid.uuid4(),
            encounter_id=uuid.UUID(enc_id),
            version=1,
            status="draft",
            is_mock=False,
            chief_complaint="Chest pain",
            summary_json={
                "chief_complaint": {"value": "Chest pain", "source_segment_ids": ["seg-2"]}
            }
        )
        db.add(note)
        db.commit()
        note_id = str(note.id)

        # Approve -> 200 OK
        appr_res = client.post(f"/api/v1/clinical-notes/{note_id}/approve", headers=headers)
        assert appr_res.status_code == 200
        data = appr_res.json()
        assert data["status"] == "approved"
        assert data["version"] == 1
        assert data["integrity_hash"] is not None

        # Verify PDF export now succeeds for approved note
        pdf_res = client.get(f"/api/v1/clinical-notes/{note_id}/pdf", headers=headers)
        assert pdf_res.status_code == 200
        assert pdf_res.headers["content-type"] == "application/pdf"
    finally:
        if note_id:
            db.query(ClinicalNote).filter(ClinicalNote.id == uuid.UUID(note_id)).delete()
            db.commit()
        if tr_id:
            db.query(Transcript).filter(Transcript.id == tr_id).delete()
            db.commit()
        db.query(Encounter).filter(Encounter.id == uuid.UUID(enc_id)).delete()
        db.commit()
        db.close()


def test_pdf_export_and_patient_summary_blocked_for_drafts_and_mock(client, doctor_token):
    """Part 3 Bug 2: PDF Export and Patient Summary return 4xx for drafts or mock records."""
    headers = {"Authorization": f"Bearer {doctor_token}"}
    p_res = client.get("/api/v1/patients", headers=headers)
    patient_id = p_res.json()[0]["id"]

    enc_res = client.post("/api/v1/encounters", headers=headers, json={"patient_id": patient_id})
    assert enc_res.status_code == 201
    enc_id = enc_res.json()["id"]

    db = SessionLocal()
    draft_note_id = None
    mock_note_id = None
    try:
        # 1. Draft note
        draft_note = ClinicalNote(
            id=uuid.uuid4(),
            encounter_id=uuid.UUID(enc_id),
            version=1,
            status="draft",
            is_mock=False,
            chief_complaint="Draft Complaint"
        )
        db.add(draft_note)
        db.commit()
        draft_note_id = str(draft_note.id)

        # Attempt PDF export on draft -> 400
        pdf_res = client.get(f"/api/v1/clinical-notes/{draft_note_id}/pdf", headers=headers)
        assert pdf_res.status_code == 400
        assert "unapproved clinical drafts" in pdf_res.json()["detail"].lower()

        # Attempt patient summary on encounter with draft only -> 400
        sum_res = client.post(f"/api/v1/encounters/{enc_id}/patient-summary", headers=headers)
        assert sum_res.status_code == 400
        assert "unapproved drafts" in sum_res.json()["detail"].lower()

        # 2. Mock note (even if status was mock)
        mock_note = ClinicalNote(
            id=uuid.uuid4(),
            encounter_id=uuid.UUID(enc_id),
            version=2,
            status="draft",
            is_mock=True,
            chief_complaint="Mock Complaint"
        )
        db.add(mock_note)
        db.commit()
        mock_note_id = str(mock_note.id)

        # Approval on mock must fail -> 400
        appr_mock = client.post(f"/api/v1/clinical-notes/{mock_note_id}/approve", headers=headers)
        assert appr_mock.status_code == 400
        assert "mock or sample clinical data cannot be approved" in appr_mock.json()["detail"].lower()
    finally:
        if draft_note_id:
            db.query(ClinicalNote).filter(ClinicalNote.id == uuid.UUID(draft_note_id)).delete()
            db.commit()
        if mock_note_id:
            db.query(ClinicalNote).filter(ClinicalNote.id == uuid.UUID(mock_note_id)).delete()
            db.commit()
        db.query(Encounter).filter(Encounter.id == uuid.UUID(enc_id)).delete()
        db.commit()
        db.close()


def test_transcription_blocked_without_consent_returns_409(client, doctor_token):
    """Part 3 & Non-Negotiable: Transcribe job blocked with 409 Conflict if consent not granted."""
    headers = {"Authorization": f"Bearer {doctor_token}"}
    p_res = client.get("/api/v1/patients", headers=headers)
    patient_id = p_res.json()[0]["id"]

    enc_res = client.post("/api/v1/encounters", headers=headers, json={"patient_id": patient_id})
    assert enc_res.status_code == 201
    enc_id = enc_res.json()["id"]

    try:
        # Consent is awaiting_consent -> 409 Conflict
        tx_res = client.post(f"/api/v1/encounters/{enc_id}/transcribe", headers=headers)
        assert tx_res.status_code == 409
        assert "consent must be 'granted'" in tx_res.json()["detail"].lower()
    finally:
        db = SessionLocal()
        db.query(Encounter).filter(Encounter.id == uuid.UUID(enc_id)).delete()
        db.commit()
        db.close()
