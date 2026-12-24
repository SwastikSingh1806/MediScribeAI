import uuid
from datetime import datetime, timezone, timedelta
import pytest
from app.db.session import SessionLocal
from app.db.models import Patient, User, Encounter, ClinicalNote, Prescription, PrescriptionItem, Appointment


@pytest.fixture
def portal_test_context(client, doctor_token):
    headers = {"Authorization": f"Bearer {doctor_token}"}
    p_res = client.get("/api/v1/patients", headers=headers)
    assert p_res.status_code == 200
    patients = p_res.json()
    assert len(patients) > 0
    patient = patients[0]

    db = SessionLocal()
    doctor = db.query(User).filter(User.role == "doctor").first()
    assert doctor is not None

    # Create approved encounter and note for testing
    enc = Encounter(
        id=uuid.uuid4(),
        patient_id=uuid.UUID(patient["id"]),
        doctor_id=doctor.id,
        encounter_date=datetime.now(timezone.utc),
        consent_status="granted",
        status="completed"
    )
    db.add(enc)
    db.commit()

    # Approved note
    note = ClinicalNote(
        id=uuid.uuid4(),
        encounter_id=enc.id,
        version=1,
        status="approved",
        chief_complaint="Follow-up on hypertension and blood glucose.",
        history_of_present_illness="Patient reports feeling well on current antihypertensives.",
        examination_findings="BP 128/82, HR 72, heart sounds S1 S2 normal.",
        assessment="Essential hypertension, well-controlled.",
        treatment_plan="Continue Lisinopril 10mg daily. Repeat BP in 3 months.",
        follow_up="Review in clinic in 90 days or if headache develops.",
        summary_json={"conversation_summary": "Patient was reviewed for hypertension. BP is stable at 128/82 on Lisinopril."},
        is_mock=False,
        approved_by_id=doctor.id,
        approved_at=datetime.now(timezone.utc)
    )
    # Draft note (MUST NOT be shown to patient)
    draft_note = ClinicalNote(
        id=uuid.uuid4(),
        encounter_id=enc.id,
        version=2,
        status="draft",
        chief_complaint="Internal draft note that patient must not see",
        is_mock=False
    )
    db.add_all([note, draft_note])
    db.commit()

    doctor_id = str(doctor.id)
    db.close()
    return {"patient": patient, "doctor_id": doctor_id, "mrn": patient["mrn"]}


def _patient_login(client, patient):
    res = client.post(
        "/api/v1/patient-portal/auth/login-mrn",
        json={"mrn": patient["mrn"], "date_of_birth": patient["date_of_birth"]},
    )
    assert res.status_code == 200
    return res.json()


def test_patient_mrn_login_requires_valid_dob(client, portal_test_context):
    patient = portal_test_context["patient"]
    mrn = patient["mrn"]
    dob = patient["date_of_birth"]

    # Missing DOB rejected
    assert client.post("/api/v1/patient-portal/auth/login-mrn", json={"mrn": mrn}).status_code == 422

    # Malformed DOB rejected (no silent bypass)
    assert client.post(
        "/api/v1/patient-portal/auth/login-mrn",
        json={"mrn": mrn, "date_of_birth": "not-a-date"},
    ).status_code == 400

    # Wrong DOB rejected with generic 401
    assert client.post(
        "/api/v1/patient-portal/auth/login-mrn",
        json={"mrn": mrn, "date_of_birth": "1900-01-01"},
    ).status_code == 401

    # Valid MRN + DOB succeeds and returns scoped token
    res = client.post(
        "/api/v1/patient-portal/auth/login-mrn",
        json={"mrn": mrn, "date_of_birth": dob},
    )
    assert res.status_code == 200
    data = res.json()
    assert "access_token" in data
    assert data["patient"]["mrn"] == mrn
    assert "full_name" in data["patient"]

    # Scoped patient token MUST NOT work on staff endpoints
    staff_res = client.get(
        "/api/v1/patients",
        headers={"Authorization": f"Bearer {data['access_token']}"},
    )
    assert staff_res.status_code == 401


def test_patient_portal_rejects_unauthenticated_requests(client, portal_test_context):
    patient_id = portal_test_context["patient"]["id"]
    doctor_id = portal_test_context["doctor_id"]
    future_date = (datetime.now(timezone.utc) + timedelta(days=3)).isoformat()

    assert client.get(f"/api/v1/patient-portal/records?patient_id={patient_id}").status_code == 401
    assert client.get("/api/v1/patient-portal/records").status_code == 401
    assert client.get("/api/v1/patient-portal/patients-list").status_code == 401
    assert client.get("/api/v1/patient-portal/doctors").status_code == 401
    assert client.post(
        "/api/v1/patient-portal/appointments",
        json={
            "patient_id": patient_id,
            "doctor_id": doctor_id,
            "scheduled_for": future_date,
            "reason_for_visit": "Unauthorized attempt",
            "visit_type": "in_person",
        },
    ).status_code == 401
    assert client.patch(
        f"/api/v1/patient-portal/appointments/{uuid.uuid4()}/cancel"
    ).status_code == 401


def test_patient_portal_records_approved_only(client, portal_test_context, doctor_token, doctor_b_token):
    patient = portal_test_context["patient"]
    patient_id = patient["id"]

    login_data = _patient_login(client, patient)
    patient_headers = {"Authorization": f"Bearer {login_data['access_token']}"}

    # Patient can read their own approved records
    res = client.get(f"/api/v1/patient-portal/records?patient_id={patient_id}", headers=patient_headers)
    assert res.status_code == 200
    data = res.json()

    assert data["patient"]["id"] == patient_id
    assert "approved_consultations" in data
    assert len(data["approved_consultations"]) >= 1

    # Verify that unapproved draft notes are strictly excluded
    for c in data["approved_consultations"]:
        assert "Internal draft note" not in (c.get("chief_complaint") or "")
        assert c.get("approved_at") is not None

    # Patient cannot read another patient's ID
    other_id = str(uuid.uuid4())
    assert client.get(
        f"/api/v1/patient-portal/records?patient_id={other_id}",
        headers=patient_headers,
    ).status_code == 403

    # Doctor A can read their assigned patient's records, must pass patient_id
    doc_a_headers = {"Authorization": f"Bearer {doctor_token}"}
    assert client.get("/api/v1/patient-portal/records", headers=doc_a_headers).status_code == 400
    assert client.get(
        f"/api/v1/patient-portal/records?patient_id={patient_id}",
        headers=doc_a_headers,
    ).status_code == 200

    # Doctor B cannot read Doctor A's assigned patient
    doc_b_headers = {"Authorization": f"Bearer {doctor_b_token}"}
    assert client.get(
        f"/api/v1/patient-portal/records?patient_id={patient_id}",
        headers=doc_b_headers,
    ).status_code == 403


def test_patient_appointment_booking_and_cancellation(client, portal_test_context, doctor_b_token):
    patient = portal_test_context["patient"]
    patient_id = patient["id"]
    doctor_id = portal_test_context["doctor_id"]

    login_data = _patient_login(client, patient)
    patient_headers = {"Authorization": f"Bearer {login_data['access_token']}"}
    doc_b_headers = {"Authorization": f"Bearer {doctor_b_token}"}

    # Schedule 3 days in the future
    future_date = (datetime.now(timezone.utc) + timedelta(days=3)).isoformat()

    # Patient cannot book for a different patient_id
    assert client.post(
        "/api/v1/patient-portal/appointments",
        headers=patient_headers,
        json={
            "patient_id": str(uuid.uuid4()),
            "doctor_id": doctor_id,
            "scheduled_for": future_date,
            "reason_for_visit": "Cross-patient booking attempt",
            "visit_type": "in_person",
        },
    ).status_code == 403

    booking_payload = {
        "patient_id": patient_id,
        "doctor_id": doctor_id,
        "scheduled_for": future_date,
        "reason_for_visit": "Quarterly blood pressure check and prescription refill",
        "visit_type": "in_person",
        "notes": "Prefers morning appointment"
    }

    res = client.post("/api/v1/patient-portal/appointments", json=booking_payload, headers=patient_headers)
    assert res.status_code == 200
    appt = res.json()
    assert appt["patient_id"] == patient_id
    assert appt["doctor_id"] == doctor_id
    assert appt["status"] == "scheduled"
    appt_id = appt["id"]

    # Unrelated doctor cannot cancel this appointment
    assert client.patch(
        f"/api/v1/patient-portal/appointments/{appt_id}/cancel",
        headers=doc_b_headers,
    ).status_code == 403

    # Patient cancels their own appointment
    cancel_res = client.patch(
        f"/api/v1/patient-portal/appointments/{appt_id}/cancel",
        headers=patient_headers,
    )
    assert cancel_res.status_code == 200
    cancelled_appt = cancel_res.json()
    assert cancelled_appt["status"] == "cancelled"


def test_get_available_doctors_and_directory_isolation(client, portal_test_context, doctor_token):
    patient = portal_test_context["patient"]
    patient_headers = {"Authorization": f"Bearer {_patient_login(client, patient)['access_token']}"}
    doc_headers = {"Authorization": f"Bearer {doctor_token}"}

    # Authenticated patient and doctor can list available doctors
    res = client.get("/api/v1/patient-portal/doctors", headers=patient_headers)
    assert res.status_code == 200
    doctors = res.json()
    assert len(doctors) >= 1
    assert all("id" in d and "full_name" in d for d in doctors)

    # Patient token is rejected from staff-only patient directory
    assert client.get("/api/v1/patient-portal/patients-list", headers=patient_headers).status_code == 401

    # Doctors can list their own assigned patients
    dir_res = client.get("/api/v1/patient-portal/patients-list", headers=doc_headers)
    assert dir_res.status_code == 200
    assert any(p["id"] == patient["id"] for p in dir_res.json())
