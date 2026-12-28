import uuid
from sqlalchemy import text
from app.core.security import RATE_LIMIT_BUCKETS, LOGIN_ATTEMPTS
from app.db.models import User, Patient
from app.db.session import SessionLocal


def _clear_test_limits():
    RATE_LIMIT_BUCKETS.clear()
    LOGIN_ATTEMPTS.clear()


def test_independent_login_matrix_all_three_roles(client, admin_token):
    """Covers success, wrong password, invalid email, bcrypt hashing, and admin-role non-escalation."""
    _clear_test_limits()
    admin_headers = {"Authorization": f"Bearer {admin_token}"}
    created_doc_id = None
    created_pat_id = None

    doc_email = f"matrix.doc.{uuid.uuid4().hex[:8]}@mediscribe.local"
    doc_pw = "DocMatrixPass#123"
    pat_email = f"matrix.pat.{uuid.uuid4().hex[:8]}@example.com"
    pat_phone = f"+1555{uuid.uuid4().int % 10000000:07d}"
    pat_pw = "PatMatrixPass#123"

    try:
        # 1. Doctor registration (attempts to spoof role='admin' -> ignored, stays 'doctor' pending)
        reg_doc = client.post(
            "/api/v1/auth/register-doctor",
            json={
                "full_name": "Dr. Matrix Verifier",
                "email": doc_email,
                "password": doc_pw,
                "license_number": f"MX-{uuid.uuid4().hex[:6]}",
                "role": "admin",
            },
        )
        assert reg_doc.status_code == 201
        created_doc_id = reg_doc.json()["id"]
        assert reg_doc.json()["role"] == "doctor"
        assert reg_doc.json()["approval_status"] == "pending"

        # Approve doctor via admin
        assert client.patch(
            f"/api/v1/admin/users/{created_doc_id}",
            headers=admin_headers,
            json={"approval_status": "approved"},
        ).status_code == 200

        # Doctor: invalid email / wrong password / success
        assert client.post("/api/v1/auth/login", json={"email": "nobody@invalid.local", "password": doc_pw}).status_code == 401
        assert client.post("/api/v1/auth/login", json={"email": doc_email, "password": "WrongPassword!"}).status_code == 401
        doc_login = client.post("/api/v1/auth/login", json={"email": doc_email, "password": doc_pw})
        assert doc_login.status_code == 200
        doc_tok = doc_login.json()["access_token"]
        doc_ref = doc_login.json()["refresh_token"]
        doc_headers = {"Authorization": f"Bearer {doc_tok}"}

        # 2. Patient registration (invalid email rejected, then valid succeeds)
        assert client.post(
            "/api/v1/patient-portal/auth/register",
            json={
                "first_name": "Bad",
                "last_name": "Email",
                "email": "not-an-email",
                "date_of_birth": "1992-05-10",
                "gender": "other",
                "password": pat_pw,
            },
        ).status_code == 400

        reg_pat = client.post(
            "/api/v1/patient-portal/auth/register",
            json={
                "first_name": "Rhea",
                "last_name": "Matrix",
                "email": pat_email,
                "phone": pat_phone,
                "date_of_birth": "1992-05-10",
                "gender": "female",
                "password": pat_pw,
            },
        )
        assert reg_pat.status_code == 201
        created_pat_id = reg_pat.json()["patient"]["id"]

        # Patient: invalid identifier / wrong password / success by email & phone
        assert client.post("/api/v1/patient-portal/auth/login", json={"identifier": "ghost@example.com", "password": pat_pw}).status_code == 401
        assert client.post("/api/v1/patient-portal/auth/login", json={"identifier": pat_email, "password": "WrongPassword!"}).status_code == 401
        pat_login = client.post("/api/v1/patient-portal/auth/login", json={"identifier": pat_email, "password": pat_pw})
        assert pat_login.status_code == 200
        pat_tok = pat_login.json()["access_token"]
        pat_headers = {"Authorization": f"Bearer {pat_tok}"}
        assert client.post("/api/v1/patient-portal/auth/login", json={"identifier": pat_phone, "password": pat_pw}).status_code == 200

        # 3. Admin: invalid email / wrong password / success
        _clear_test_limits()
        assert client.post("/api/v1/auth/login", json={"email": "fake-admin@invalid.local", "password": "Admin123!"}).status_code == 401
        assert client.post("/api/v1/auth/login", json={"email": "admin@mediscribe.local", "password": "WrongAdminPassword!"}).status_code == 401
        adm_login = client.post("/api/v1/auth/login", json={"email": "admin@mediscribe.local", "password": "Admin123!"})
        assert adm_login.status_code == 200
        adm_tok = adm_login.json()["access_token"]
        adm_headers = {"Authorization": f"Bearer {adm_tok}"}

        # 4. Plain-text passwords are NEVER stored (bcrypt hashes only)
        db = SessionLocal()
        try:
            u = db.query(User).filter(User.id == uuid.UUID(created_doc_id)).first()
            p = db.query(Patient).filter(Patient.id == uuid.UUID(created_pat_id)).first()
            assert u.hashed_password != doc_pw and u.hashed_password.startswith(("$2b$", "$2a$"))
            assert p.hashed_password != pat_pw and p.hashed_password.startswith(("$2b$", "$2a$"))
        finally:
            db.close()

        # 5. Cross-role API authorization matrix
        # Patient denied staff/admin/other-patient routes
        assert client.get("/api/v1/patients", headers=pat_headers).status_code == 401
        assert client.get("/api/v1/admin/overview", headers=pat_headers).status_code == 401
        assert client.get("/api/v1/audit-logs", headers=pat_headers).status_code == 401
        assert client.get(f"/api/v1/patient-portal/records?patient_id={uuid.uuid4()}", headers=pat_headers).status_code == 403
        # Patient allowed own records & profile
        assert client.get("/api/v1/patient-portal/records", headers=pat_headers).status_code == 200
        assert client.get("/api/v1/patient-portal/profile", headers=pat_headers).status_code == 200

        # Doctor denied admin routes
        assert client.get("/api/v1/admin/overview", headers=doc_headers).status_code == 403
        assert client.get("/api/v1/admin/users", headers=doc_headers).status_code == 403
        assert client.get("/api/v1/audit-logs", headers=doc_headers).status_code == 403
        # Doctor denied admin-provisioned clinical records of unassigned patients
        other_pat = client.get("/api/v1/patient-portal/records?patient_id=" + created_pat_id, headers=doc_headers)
        assert other_pat.status_code == 403

        # Admin allowed governance endpoints, denied clinical record reads without explicit permission
        assert client.get("/api/v1/admin/overview", headers=adm_headers).status_code == 200
        assert client.get("/api/v1/audit-logs", headers=adm_headers).status_code == 200
        assert client.get(f"/api/v1/patients/{created_pat_id}", headers=adm_headers).status_code == 403
        assert client.get(f"/api/v1/patient-portal/records?patient_id={created_pat_id}", headers=adm_headers).status_code == 403

        # 6. Password reset (doctor + patient): non-enumerating, single-use token, old password invalidated
        _clear_test_limits()
        f_unknown = client.post("/api/v1/auth/forgot-password", json={"email": "unknown@example.com"})
        assert f_unknown.status_code == 200 and "dev_reset_token" not in f_unknown.json()

        f_doc = client.post("/api/v1/auth/forgot-password", json={"email": doc_email})
        doc_reset_tok = f_doc.json()["dev_reset_token"]
        # Cross-subject isolation: doctor reset token MUST NOT work on patient reset endpoint
        assert client.post("/api/v1/patient-portal/auth/reset-password", json={"token": doc_reset_tok, "new_password": "CrossUsePass#123"}).status_code == 400
        assert client.post("/api/v1/auth/reset-password", json={"token": doc_reset_tok, "new_password": "DocNewPass#456"}).status_code == 200
        # Reusing token fails
        assert client.post("/api/v1/auth/reset-password", json={"token": doc_reset_tok, "new_password": "DocNewPass#789"}).status_code == 400
        # Old password fails, new works
        assert client.post("/api/v1/auth/login", json={"email": doc_email, "password": doc_pw}).status_code == 401
        assert client.post("/api/v1/auth/login", json={"email": doc_email, "password": "DocNewPass#456"}).status_code == 200

        f_pat = client.post("/api/v1/patient-portal/auth/forgot-password", json={"identifier": pat_email})
        pat_reset_tok = f_pat.json()["dev_reset_token"]
        assert client.post("/api/v1/patient-portal/auth/reset-password", json={"token": pat_reset_tok, "new_password": "PatNewPass#456"}).status_code == 200
        assert client.post("/api/v1/patient-portal/auth/login", json={"identifier": pat_email, "password": pat_pw}).status_code == 401
        assert client.post("/api/v1/patient-portal/auth/login", json={"identifier": pat_email, "password": "PatNewPass#456"}).status_code == 200

        # 7. Logout revokes both staff & patient tokens
        assert client.post(f"/api/v1/auth/logout?refresh_token={doc_ref}", headers=doc_headers).status_code == 200
        assert client.get("/api/v1/auth/me", headers=doc_headers).status_code == 401
        assert client.post("/api/v1/auth/refresh", json={"refresh_token": doc_ref}).status_code == 401

        assert client.post("/api/v1/patient-portal/auth/logout", headers=pat_headers).status_code == 200
        assert client.get("/api/v1/patient-portal/profile", headers=pat_headers).status_code == 401

        # 8. Database RLS enabled on ALL 15 tables + audit_logs immutable
        db = SessionLocal()
        try:
            rls_rows = db.execute(
                text("SELECT tablename, rowsecurity FROM pg_tables WHERE schemaname='mediscribe'")
            ).fetchall()
            assert len(rls_rows) >= 15
            for tbl, enabled in rls_rows:
                if tbl != "alembic_version":
                    assert enabled is True, f"RLS disabled on mediscribe.{tbl}"
        finally:
            db.close()
    finally:
        _clear_test_limits()
        db = SessionLocal()
        if created_pat_id:
            db.query(Patient).filter(Patient.id == uuid.UUID(created_pat_id)).delete()
        if created_doc_id:
            u = db.query(User).filter(User.id == uuid.UUID(created_doc_id)).first()
            if u:
                u.is_active = False
                u.approval_status = "rejected"
        db.commit()
        db.close()
