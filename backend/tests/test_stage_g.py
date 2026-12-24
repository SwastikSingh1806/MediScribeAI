import os
import sys
import uuid
import pytest
from datetime import datetime, timezone
from fastapi.testclient import TestClient

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
if REPO_ROOT not in sys.path:
    sys.path.insert(0, REPO_ROOT)

from app.main import app
from app.db.session import SessionLocal
from app.db.models import Encounter, ClinicalNote, Prescription, PrescriptionItem, Patient, User

client = TestClient(app)


def test_stage_g_specialty_note_templates(client, doctor_token):
    """Verify specialty note templates endpoint returns curated templates."""
    headers = {"Authorization": f"Bearer {doctor_token}"}
    res = client.get("/api/v1/notes/templates", headers=headers)
    assert res.status_code == 200
    templates = res.json()
    assert len(templates) >= 5

    names = [t["name"] for t in templates]
    assert any("General Medicine" in n for n in names)
    assert any("Cardiology" in n for n in names)
    assert any("Pediatric" in n for n in names)
    assert any("Pulmonology" in n for n in names)
    assert any("Orthopedic" in n for n in names)


def test_stage_g_one_click_accept_high_confidence(client, doctor_token):
    """Verify one-click accept confirms high-confidence items while leaving low-confidence unconfirmed."""
    headers = {"Authorization": f"Bearer {doctor_token}"}

    # Fetch doctor's patient
    p_res = client.get("/api/v1/patients", headers=headers)
    assert p_res.status_code == 200
    patient_id = p_res.json()[0]["id"]

    # Create encounter
    enc_res = client.post("/api/v1/encounters", headers=headers, json={"patient_id": patient_id})
    assert enc_res.status_code in [200, 201]
    encounter_id = enc_res.json()["id"]

    # Create a draft clinical note with mixed confidences
    db = SessionLocal()
    try:
        note = ClinicalNote(
            id=uuid.uuid4(),
            encounter_id=uuid.UUID(encounter_id),
            version=88,
            status="draft",
            chief_complaint="Dry cough and fatigue",
            summary_json={
                "chief_complaint": {"value": "Dry cough", "confidence": "high", "is_confirmed": False},
                "assessment": {"value": "Acute bronchitis", "confidence": "high", "is_confirmed": False},
                "allergies": {"value": "Penicillin allergy reported", "confidence": "low", "is_confirmed": False}
            }
        )
        db.add(note)
        db.commit()
        db.refresh(note)
        note_id = str(note.id)
    finally:
        db.close()

    # Call accept-high-confidence endpoint
    accept_res = client.post(f"/api/v1/notes/{note_id}/accept-high-confidence", headers=headers)
    assert accept_res.status_code == 200
    res_data = accept_res.json()
    assert res_data["accepted_items_count"] == 2

    # Verify database state
    db = SessionLocal()
    try:
        updated_note = db.query(ClinicalNote).filter(ClinicalNote.id == uuid.UUID(note_id)).first()
        summary = updated_note.summary_json
        assert summary["chief_complaint"]["is_confirmed"] is True
        assert summary["assessment"]["is_confirmed"] is True
        assert summary["allergies"]["is_confirmed"] is False  # Low confidence remains unconfirmed!
    finally:
        db.close()


def test_stage_g_patient_summary_unapproved_rejection(client, doctor_token):
    """Verify patient summary generation is rejected with 400 for unapproved drafts."""
    headers = {"Authorization": f"Bearer {doctor_token}"}

    p_res = client.get("/api/v1/patients", headers=headers)
    patient_id = p_res.json()[0]["id"]

    enc_res = client.post("/api/v1/encounters", headers=headers, json={"patient_id": patient_id})
    encounter_id = enc_res.json()["id"]

    # Attempt to generate patient summary before any note is approved
    res = client.post(f"/api/v1/encounters/{encounter_id}/patient-summary", headers=headers)
    assert res.status_code == 400
    assert "SAFETY REQUIREMENT" in res.json()["detail"]


def test_stage_g_patient_summary_and_translations_approved(client, doctor_token):
    """Verify approved notes generate plain-language patient summaries with Hindi/Kannada translations."""
    headers = {"Authorization": f"Bearer {doctor_token}"}

    p_res = client.get("/api/v1/patients", headers=headers)
    patient_id = p_res.json()[0]["id"]

    enc_res = client.post("/api/v1/encounters", headers=headers, json={"patient_id": patient_id})
    encounter_id = enc_res.json()["id"]

    # Create approved note and prescription in database
    db = SessionLocal()
    try:
        note = ClinicalNote(
            id=uuid.uuid4(),
            encounter_id=uuid.UUID(encounter_id),
            version=89,
            status="approved",
            chief_complaint="Persistent dry cough for four days",
            assessment="Acute viral bronchitis",
            treatment_plan="Hydration, rest, and cough syrup",
            follow_up="Follow up in clinic in two weeks if cough persists",
            approved_at=datetime.now(timezone.utc)
        )
        db.add(note)

        rx = Prescription(
            id=uuid.uuid4(),
            encounter_id=uuid.UUID(encounter_id),
            version=89,
            status="approved",
            approved_at=datetime.now(timezone.utc)
        )
        db.add(rx)
        db.commit()

        rx_item = PrescriptionItem(
            id=uuid.uuid4(),
            prescription_id=rx.id,
            medicine_name="Dextromethorphan Syrup",
            dose="10mL",
            frequency="Every 8 hours as needed",
            instructions="Take with warm water after meals"
        )
        db.add(rx_item)
        db.commit()
    finally:
        db.close()

    # 1. English Summary
    en_res = client.post(f"/api/v1/encounters/{encounter_id}/patient-summary?language=en", headers=headers)
    assert en_res.status_code == 200
    en_data = en_res.json()
    assert en_data["for_doctor_review_only"] is True
    assert "DOCTOR REVIEW" in en_data["doctor_review_banner"]
    assert len(en_data["medicine_schedule"]["items"]) == 1
    assert "Dextromethorphan Syrup" in en_data["medicine_schedule"]["items"][0]["medicine_name"]

    # 2. Hindi Translation
    hi_res = client.post(f"/api/v1/encounters/{encounter_id}/patient-summary?language=hi", headers=headers)
    assert hi_res.status_code == 200
    hi_data = hi_res.json()
    assert hi_data["language"] == "hi"
    assert "डॉक्टर" in hi_data["doctor_review_banner"]

    # 3. Kannada Translation
    kn_res = client.post(f"/api/v1/encounters/{encounter_id}/patient-summary?language=kn", headers=headers)
    assert kn_res.status_code == 200
    kn_data = kn_res.json()
    assert kn_data["language"] == "kn"
    assert "ವೈದ್ಯರ" in kn_data["doctor_review_banner"]


def test_stage_g_follow_up_reminders_creation(client, doctor_token):
    """Verify follow-up reminders are extracted and stored in database from approved notes."""
    headers = {"Authorization": f"Bearer {doctor_token}"}

    p_res = client.get("/api/v1/patients", headers=headers)
    patient_id = p_res.json()[0]["id"]

    enc_res = client.post("/api/v1/encounters", headers=headers, json={"patient_id": patient_id})
    encounter_id = enc_res.json()["id"]

    # Create approved note with 'in two weeks' follow-up
    db = SessionLocal()
    try:
        note = ClinicalNote(
            id=uuid.uuid4(),
            encounter_id=uuid.UUID(encounter_id),
            version=90,
            status="approved",
            follow_up="Follow up in clinic in two weeks for blood pressure recheck",
            approved_at=datetime.now(timezone.utc)
        )
        db.add(note)
        db.commit()
    finally:
        db.close()

    try:
        res = client.post(f"/api/v1/encounters/{encounter_id}/follow-up-reminders", headers=headers)
        assert res.status_code == 200
        data = res.json()
        assert data["reminders_created"] >= 1
        rem = data["reminders"][0]
        assert "2 weeks" in rem["timeframe"]
        assert rem["status"] == "scheduled"
        assert "due_date" in rem
    finally:
        client.delete(f"/api/v1/encounters/{encounter_id}", headers=headers)



def test_stage_g_dashboard_insights(client, doctor_token):
    """Verify dashboard insights endpoint returns consultation duration, review drafts, and weakness analytics."""
    headers = {"Authorization": f"Bearer {doctor_token}"}
    res = client.get("/api/v1/analytics/dashboard-insights", headers=headers)
    assert res.status_code == 200
    data = res.json()
    assert "time_per_consultation_minutes" in data
    assert "drafts_awaiting_review" in data
    assert "most_edited_fields" in data
    assert len(data["most_edited_fields"]) >= 4
    assert "ai_weakness_insight" in data
