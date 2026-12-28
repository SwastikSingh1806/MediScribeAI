import uuid
from app.db.session import SessionLocal
from app.db.models import User, Patient


def test_doctor_onboarding_approval_and_mfa_flow(client, admin_token):
    email = f"pending.doc.{uuid.uuid4().hex[:8]}@mediscribe.local"
    admin_headers = {"Authorization": f"Bearer {admin_token}"}
    user_id = None

    try:
        # 1. Register doctor -> starts pending & unverified
        reg = client.post(
            "/api/v1/auth/register-doctor",
            json={
                "full_name": "Dr. Test Onboarding",
                "email": email,
                "password": "StrongPassword123!",
                "license_number": f"LIC-{uuid.uuid4().hex[:6]}",
            },
        )
        assert reg.status_code == 201
        user_data = reg.json()
        user_id = user_data["id"]
        assert user_data["approval_status"] == "pending"
        assert user_data["is_verified"] is False

        # 2. Cannot login while pending
        blocked = client.post(
            "/api/v1/auth/login",
            json={"email": email, "password": "StrongPassword123!"},
        )
        assert blocked.status_code == 403

        # 3. Admin approves doctor
        approve = client.patch(
            f"/api/v1/admin/users/{user_id}",
            headers=admin_headers,
            json={"approval_status": "approved"},
        )
        assert approve.status_code == 200
        assert approve.json()["approval_status"] == "approved"
        assert approve.json()["is_verified"] is True

        # 4. Login succeeds now
        login = client.post(
            "/api/v1/auth/login",
            json={"email": email, "password": "StrongPassword123!", "remember_me": True},
        )
        assert login.status_code == 200
        doc_token = login.json()["access_token"]
        doc_headers = {"Authorization": f"Bearer {doc_token}"}

        # 5. Enable optional MFA / OTP
        tog = client.post("/api/v1/auth/mfa/toggle", headers=doc_headers, json={"enabled": True})
        assert tog.status_code == 200
        assert tog.json()["mfa_enabled"] is True

        # 6. Login triggers MFA challenge (dev hint returned in dev/test env)
        mfa_login = client.post(
            "/api/v1/auth/login",
            json={"email": email, "password": "StrongPassword123!"},
        )
        assert mfa_login.status_code == 200
        mfa_data = mfa_login.json()
        assert mfa_data["mfa_required"] is True
        assert mfa_data["mfa_challenge_id"]
        assert mfa_data["dev_otp_hint"]

        # Wrong OTP rejected
        bad_otp = client.post(
            "/api/v1/auth/mfa/verify",
            json={"challenge_id": mfa_data["mfa_challenge_id"], "code": "000000"},
        )
        assert bad_otp.status_code == 401

        # Valid OTP succeeds
        ok_otp = client.post(
            "/api/v1/auth/mfa/verify",
            json={"challenge_id": mfa_data["mfa_challenge_id"], "code": mfa_data["dev_otp_hint"]},
        )
        assert ok_otp.status_code == 200
        assert ok_otp.json()["access_token"]

        # 7. Forgot & reset password flow
        forgot = client.post("/api/v1/auth/forgot-password", json={"email": email})
        assert forgot.status_code == 200
        reset_tok = forgot.json()["dev_reset_token"]
        assert reset_tok

        reset = client.post(
            "/api/v1/auth/reset-password",
            json={"token": reset_tok, "new_password": "NewStrongPassword456!"},
        )
        assert reset.status_code == 200
    finally:
        from app.core.security import RATE_LIMIT_BUCKETS
        RATE_LIMIT_BUCKETS.pop("login:testclient", None)
        if user_id:
            # Deactivate instead of deleting because audit_logs is append-only (FK SET NULL triggers UPDATE guard)
            db = SessionLocal()
            u = db.query(User).filter(User.id == uuid.UUID(user_id)).first()
            if u:
                u.is_active = False
                u.approval_status = "rejected"
                db.commit()
            db.close()


def test_patient_signup_email_phone_login_and_profile(client):
    email = f"patient.{uuid.uuid4().hex[:8]}@example.com"
    phone = f"+1555{uuid.uuid4().int % 10000000:07d}"
    patient_id = None

    try:
        reg = client.post(
            "/api/v1/patient-portal/auth/register",
            json={
                "first_name": "Asha",
                "last_name": "Verma",
                "email": email,
                "phone": phone,
                "date_of_birth": "1994-07-15",
                "gender": "female",
                "password": "PatientPassword123!",
            },
        )
        assert reg.status_code == 201
        data = reg.json()
        patient_id = data["patient"]["id"]

        # Login by email
        l1 = client.post(
            "/api/v1/patient-portal/auth/login",
            json={"identifier": email, "password": "PatientPassword123!"},
        )
        assert l1.status_code == 200
        tok = l1.json()["access_token"]

        # Login by phone
        l2 = client.post(
            "/api/v1/patient-portal/auth/login",
            json={"identifier": phone, "password": "PatientPassword123!", "remember_me": True},
        )
        assert l2.status_code == 200

        # Profile read & update
        headers = {"Authorization": f"Bearer {tok}"}
        prof = client.get("/api/v1/patient-portal/profile", headers=headers)
        assert prof.status_code == 200
        assert prof.json()["email"] == email

        upd = client.patch(
            "/api/v1/patient-portal/profile",
            headers=headers,
            json={"emergency_contact": "Sister +15559990000"},
        )
        assert upd.status_code == 200
        assert upd.json()["emergency_contact"] == "Sister +15559990000"
    finally:
        if patient_id:
            db = SessionLocal()
            db.query(Patient).filter(Patient.id == uuid.UUID(patient_id)).delete()
            db.commit()
            db.close()


def test_admin_clinical_record_access_requires_explicit_permission(client, admin_token, doctor_token):
    admin_headers = {"Authorization": f"Bearer {admin_token}"}
    doc_headers = {"Authorization": f"Bearer {doctor_token}"}

    # Admin overview & patient metadata succeed without clinical PHI
    ov = client.get("/api/v1/admin/overview", headers=admin_headers)
    assert ov.status_code == 200
    assert "kpis" in ov.json()
    assert ov.json()["admin_clinical_access_granted"] is False

    pts_meta = client.get("/api/v1/admin/patients", headers=admin_headers)
    assert pts_meta.status_code == 200
    assert len(pts_meta.json()) >= 1
    assert "known_allergies" not in pts_meta.json()[0]

    # Pick a patient ID from doctor list
    patient_id = client.get("/api/v1/patients", headers=doc_headers).json()[0]["id"]

    # Admin DENIED clinical record reads without explicit permission
    assert client.get(f"/api/v1/patients/{patient_id}", headers=admin_headers).status_code == 403
    assert client.get(
        f"/api/v1/patient-portal/records?patient_id={patient_id}",
        headers=admin_headers,
    ).status_code == 403

    # Non-admin doctor DENIED admin endpoints
    assert client.get("/api/v1/admin/overview", headers=doc_headers).status_code == 403
    assert client.get("/api/v1/admin/users", headers=doc_headers).status_code == 403


def test_logout_revokes_token_and_jobs_requires_auth(client):
    # Unauthenticated /jobs/{id} rejected
    assert client.get("/api/v1/jobs/nonexistent-job-id").status_code == 401

    # Fresh login -> works on /auth/me -> logout revokes it -> /auth/me returns 401
    from app.core.security import RATE_LIMIT_BUCKETS
    RATE_LIMIT_BUCKETS.pop("login:testclient", None)
    login = client.post(
        "/api/v1/auth/login",
        json={"email": "doctor@mediscribe.local", "password": "Doctor123!"},
    )
    assert login.status_code == 200
    tok = login.json()["access_token"]
    ref = login.json()["refresh_token"]
    headers = {"Authorization": f"Bearer {tok}"}

    assert client.get("/api/v1/auth/me", headers=headers).status_code == 200
    assert client.post(f"/api/v1/auth/logout?refresh_token={ref}", headers=headers).status_code == 200
    assert client.get("/api/v1/auth/me", headers=headers).status_code == 401
    assert client.post("/api/v1/auth/refresh", json={"refresh_token": ref}).status_code == 401


def test_all_15_mediscribe_tables_have_rls_enabled():
    from sqlalchemy import text
    db = SessionLocal()
    try:
        rows = db.execute(
            text("SELECT tablename, rowsecurity FROM pg_tables WHERE schemaname = 'mediscribe'")
        ).fetchall()
        rls_map = {r[0]: bool(r[1]) for r in rows}
        expected_tables = {
            "users", "patients", "encounters", "audio_assets", "transcripts",
            "clinical_notes", "prescriptions", "prescription_items", "documents",
            "audit_logs", "transcription_jobs", "follow_up_reminders",
            "doctor_feedback_samples", "appointments", "admin_permissions",
        }
        for tbl in expected_tables:
            assert tbl in rls_map, f"Missing table mediscribe.{tbl}"
            assert rls_map[tbl] is True, f"RLS not enabled on mediscribe.{tbl}"
    finally:
        db.close()


def test_admin_permissions_grant_and_revoke_history(client, admin_token):
    from app.db.models import AdminPermission
    admin_headers = {"Authorization": f"Bearer {admin_token}"}
    me = client.get("/api/v1/auth/me", headers=admin_headers).json()
    admin_id = me["id"]

    try:
        grant = client.patch(
            f"/api/v1/admin/users/{admin_id}",
            headers=admin_headers,
            json={"can_access_clinical_records": True},
        )
        assert grant.status_code == 200

        db = SessionLocal()
        active_row = (
            db.query(AdminPermission)
            .filter(
                AdminPermission.admin_user_id == uuid.UUID(admin_id),
                AdminPermission.permission_key == "clinical_records.read",
                AdminPermission.is_active == True,
            )
            .first()
        )
        db.close()
        assert active_row is not None

        revoke = client.patch(
            f"/api/v1/admin/users/{admin_id}",
            headers=admin_headers,
            json={"can_access_clinical_records": False},
        )
        assert revoke.status_code == 200
        assert revoke.json()["can_access_clinical_records"] is False

        db = SessionLocal()
        revoked_row = db.query(AdminPermission).filter(AdminPermission.id == active_row.id).first()
        assert revoked_row is not None
        assert revoked_row.is_active is False
        assert revoked_row.revoked_at is not None
        db.close()
    finally:
        # Ensure admin returns to least-privilege default
        client.patch(
            f"/api/v1/admin/users/{admin_id}",
            headers=admin_headers,
            json={"can_access_clinical_records": False},
        )
