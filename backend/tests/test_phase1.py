import pytest


def test_health_check(client):
    res = client.get("/health")
    assert res.status_code == 200
    data = res.json()
    assert data["status"] == "healthy"
    assert data["database"] == "connected"


def test_login_success(client):
    res = client.post(
        "/api/v1/auth/login",
        json={"email": "doctor@mediscribe.local", "password": "Doctor123!"}
    )
    assert res.status_code == 200
    data = res.json()
    assert "access_token" in data
    assert data["token_type"] == "bearer"
    assert data["user"]["email"] == "doctor@mediscribe.local"
    assert data["user"]["role"] == "doctor"


def test_login_failure_wrong_password(client):
    res = client.post(
        "/api/v1/auth/login",
        json={"email": "doctor@mediscribe.local", "password": "WrongPassword!"}
    )
    assert res.status_code == 401
    assert "Incorrect email or password" in res.json()["detail"]


def test_login_failure_nonexistent_user(client):
    res = client.post(
        "/api/v1/auth/login",
        json={"email": "nonexistent@hospital.org", "password": "AnyPassword"}
    )
    assert res.status_code == 401


def test_protected_route_unauthorized_without_token(client):
    res = client.get("/api/v1/patients")
    assert res.status_code == 401


def test_protected_route_unauthorized_with_invalid_token(client):
    res = client.get(
        "/api/v1/patients",
        headers={"Authorization": "Bearer invalid.jwt.token"}
    )
    assert res.status_code == 401


def test_doctor_can_read_own_patient(client, doctor_token):
    # Patient 1 is assigned to Dr. Sarah Chen
    patient_1_id = "b0000000-0000-0000-0000-000000000001"
    res = client.get(
        f"/api/v1/patients/{patient_1_id}",
        headers={"Authorization": f"Bearer {doctor_token}"}
    )
    assert res.status_code == 200
    data = res.json()
    assert data["first_name"] == "Johnathan"
    assert data["mrn"] == "MRN-1001"


def test_doctor_cannot_read_another_doctors_patient(client, doctor_token):
    # NON-NEGOTIABLE RULE 7: Doctors can only see their own patients' records.
    # Patient 6 is assigned to Dr. James Smith, NOT Dr. Sarah Chen
    patient_6_id = "b0000000-0000-0000-0000-000000000006"
    res = client.get(
        f"/api/v1/patients/{patient_6_id}",
        headers={"Authorization": f"Bearer {doctor_token}"}
    )
    assert res.status_code == 403
    assert "Forbidden" in res.json()["detail"]


def test_doctor_patient_list_isolation(client, doctor_token):
    # Dr. Sarah Chen should only see her 5 assigned patients, not Dr. Smith's patient
    res = client.get(
        "/api/v1/patients",
        headers={"Authorization": f"Bearer {doctor_token}"}
    )
    assert res.status_code == 200
    patients = res.json()
    assert len(patients) == 5
    mrns = [p["mrn"] for p in patients]
    assert "MRN-2001" not in mrns


def test_admin_audit_logs_access(client, admin_token, doctor_token):
    # Admin can view audit logs
    admin_res = client.get(
        "/api/v1/audit-logs",
        headers={"Authorization": f"Bearer {admin_token}"}
    )
    assert admin_res.status_code == 200
    logs = admin_res.json()
    assert len(logs) > 0

    # Doctor is forbidden from admin audit log viewer
    doc_res = client.get(
        "/api/v1/audit-logs",
        headers={"Authorization": f"Bearer {doctor_token}"}
    )
    assert doc_res.status_code == 403
