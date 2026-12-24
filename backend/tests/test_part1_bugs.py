import uuid
import pytest
from app.db.session import SessionLocal
from app.db.models import Encounter, Patient, User


def test_idempotent_encounter_creation(client, doctor_token):
    """Part 1 Bug 1: Verify sending identical idempotency_key twice yields exactly one encounter."""
    headers = {"Authorization": f"Bearer {doctor_token}"}

    # 1. Get a patient
    p_res = client.get("/api/v1/patients", headers=headers)
    assert p_res.status_code == 200
    patient_id = p_res.json()[0]["id"]

    idempotency_key = f"test-idem-{uuid.uuid4()}"

    # 2. First creation request
    res1 = client.post("/api/v1/encounters", headers=headers, json={
        "patient_id": patient_id,
        "idempotency_key": idempotency_key
    })
    assert res1.status_code == 201
    enc1 = res1.json()
    assert enc1["idempotency_key"] == idempotency_key
    assert enc1["status"] == "awaiting_consent"

    # 3. Second identical creation request (retry / double-click)
    res2 = client.post("/api/v1/encounters", headers=headers, json={
        "patient_id": patient_id,
        "idempotency_key": idempotency_key
    })
    assert res2.status_code in [200, 201]
    enc2 = res2.json()

    # Must return identical encounter
    assert enc1["id"] == enc2["id"]

    # Verify database has exactly 1 row with this key
    db = SessionLocal()
    try:
        matching_rows = db.query(Encounter).filter(Encounter.idempotency_key == idempotency_key).all()
        assert len(matching_rows) == 1
    finally:
        db.close()


def test_consent_gated_status_transition_and_409(client, doctor_token):
    """Part 1 Bug 2: Encounters cannot enter in_progress or recording without granted consent."""
    headers = {"Authorization": f"Bearer {doctor_token}"}

    p_res = client.get("/api/v1/patients", headers=headers)
    patient_id = p_res.json()[0]["id"]

    # Create encounter with pending consent
    create_res = client.post("/api/v1/encounters", headers=headers, json={"patient_id": patient_id})
    assert create_res.status_code == 201
    encounter_id = create_res.json()["id"]
    assert create_res.json()["status"] == "awaiting_consent"

    # Forbidden: Try to advance to in_progress while consent is pending -> 409 Conflict
    prog_res = client.patch(f"/api/v1/encounters/{encounter_id}/status", headers=headers, json={
        "status": "in_progress"
    })
    assert prog_res.status_code == 409
    assert "informed patient consent is not granted" in prog_res.json()["detail"]

    # Forbidden: Try to advance to recording while consent is pending -> 409 Conflict
    rec_res = client.patch(f"/api/v1/encounters/{encounter_id}/status", headers=headers, json={
        "status": "recording"
    })
    assert rec_res.status_code == 409

    # Grant consent
    consent_res = client.post(f"/api/v1/encounters/{encounter_id}/consent", headers=headers, json={
        "consent_status": "granted"
    })
    assert consent_res.status_code == 200
    assert consent_res.json()["status"] == "ready_to_record"

    # Allowed: Now advance to in_progress
    allowed_prog = client.patch(f"/api/v1/encounters/{encounter_id}/status", headers=headers, json={
        "status": "in_progress"
    })
    assert allowed_prog.status_code == 200
    assert allowed_prog.json()["status"] == "in_progress"
    assert allowed_prog.json()["started_at"] is not None

    # Revoke consent -> auto-reverts to awaiting_consent
    rev_res = client.post(f"/api/v1/encounters/{encounter_id}/consent", headers=headers, json={
        "consent_status": "revoked"
    })
    assert rev_res.status_code == 200
    assert rev_res.json()["status"] == "awaiting_consent"


def test_dashboard_summary_computed_values_and_not_enough_data(client, doctor_token):
    """Part 1 Bug 3: Verify GET /dashboard/summary returns real computed values or 'Not enough data yet'."""
    headers = {"Authorization": f"Bearer {doctor_token}"}

    summary_res = client.get("/api/v1/encounters/dashboard/summary", headers=headers)
    assert summary_res.status_code == 200
    summary = summary_res.json()

    assert "total_patients_count" in summary
    assert "active_encounters_count" in summary
    assert "draft_notes_count" in summary
    assert "recent_encounters" in summary

    # Verify no hardcoded 14.5 if not enough data
    if not summary["has_enough_data"]:
        assert summary["avg_consultation_time_minutes"] is None
        assert summary["message"] == "Not enough data yet"
    else:
        assert isinstance(summary["avg_consultation_time_minutes"], float)
