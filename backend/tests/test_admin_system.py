import hashlib
import json
import uuid

from app.core.security import RATE_LIMIT_BUCKETS
from app.db.models import AdminPermission, User
from app.db.session import SessionLocal


def test_admin_system_controls_end_to_end(client, admin_token, doctor_token):
    admin_headers = {"Authorization": f"Bearer {admin_token}"}
    doc_headers = {"Authorization": f"Bearer {doctor_token}"}
    me = client.get("/api/v1/auth/me", headers=admin_headers).json()
    admin_id = me["id"]

    granted_ids = []
    temp_doc_id = None

    try:
        # 1. Doctors are forbidden from all new admin system endpoints
        for method, path in [
            ("GET", "/api/v1/admin/analytics"),
            ("GET", "/api/v1/admin/permissions"),
            ("GET", "/api/v1/admin/ai-performance"),
            ("GET", "/api/v1/admin/database-health"),
            ("POST", "/api/v1/admin/backups/export"),
        ]:
            resp = client.request(method, path, headers=doc_headers)
            assert resp.status_code == 403, f"Doctor should get 403 on {method} {path}, got {resp.status_code}"

        # 2. Platform analytics returns zero-PHI aggregates
        an = client.get("/api/v1/admin/analytics", headers=admin_headers)
        assert an.status_code == 200
        an_data = an.json()
        assert "accounts" in an_data
        assert "clinical_activity" in an_data
        assert len(an_data["daily_encounters_14d"]) == 14
        assert "runtime_security" in an_data

        # 3. Search filters on /admin/users and /admin/patients
        u_filtered = client.get("/api/v1/admin/users?role=doctor&search=doctor", headers=admin_headers)
        assert u_filtered.status_code == 200
        assert all(u["role"] == "doctor" for u in u_filtered.json())

        p_filtered = client.get("/api/v1/admin/patients?search=MRN", headers=admin_headers)
        assert p_filtered.status_code == 200

        # 4. Self-lockout protection (cannot suspend or demote own admin account)
        assert client.patch(
            f"/api/v1/admin/users/{admin_id}",
            headers=admin_headers,
            json={"is_active": False},
        ).status_code == 400
        assert client.patch(
            f"/api/v1/admin/users/{admin_id}",
            headers=admin_headers,
            json={"role": "doctor"},
        ).status_code == 400

        # 5. Doctor verification & suspension lifecycle
        email = f"verify.doc.{uuid.uuid4().hex[:8]}@mediscribe.local"
        reg = client.post(
            "/api/v1/auth/register-doctor",
            json={
                "full_name": "Dr. Admin Verify Test",
                "email": email,
                "password": "StrongPassword123!",
                "license_number": f"MD-{uuid.uuid4().hex[:6]}",
            },
        )
        assert reg.status_code == 201
        temp_doc_id = reg.json()["id"]

        # Approve & verify
        ap = client.patch(
            f"/api/v1/admin/users/{temp_doc_id}",
            headers=admin_headers,
            json={"approval_status": "approved", "is_verified": True},
        )
        assert ap.status_code == 200
        assert ap.json()["is_verified"] is True

        # Suspend account -> login blocked
        susp = client.patch(
            f"/api/v1/admin/users/{temp_doc_id}",
            headers=admin_headers,
            json={"is_active": False},
        )
        assert susp.status_code == 200
        assert susp.json()["is_active"] is False

        RATE_LIMIT_BUCKETS.pop("login:testclient", None)
        blocked_login = client.post(
            "/api/v1/auth/login",
            json={"email": email, "password": "StrongPassword123!"},
        )
        assert blocked_login.status_code in (400, 401, 403)

        # 6. Granular permission grant -> duplicate conflict -> revoke
        perm_list = client.get("/api/v1/admin/permissions", headers=admin_headers)
        assert perm_list.status_code == 200
        assert "audit_logs.read" in perm_list.json()["valid_keys"]

        grant = client.post(
            "/api/v1/admin/permissions",
            headers=admin_headers,
            json={
                "admin_user_id": admin_id,
                "permission_key": "audit_logs.read",
                "reason": "Quarterly security audit verification",
                "expires_in_hours": 24,
            },
        )
        assert grant.status_code == 201
        gid = grant.json()["id"]
        granted_ids.append(gid)

        dup = client.post(
            "/api/v1/admin/permissions",
            headers=admin_headers,
            json={
                "admin_user_id": admin_id,
                "permission_key": "audit_logs.read",
                "reason": "Duplicate grant test",
            },
        )
        assert dup.status_code == 409

        rev = client.post(f"/api/v1/admin/permissions/{gid}/revoke", headers=admin_headers)
        assert rev.status_code == 200
        assert rev.json()["is_active"] is False
        assert rev.json()["revoked_at"] is not None

        # 7. AI model performance (benchmarks + live telemetry)
        ai = client.get("/api/v1/admin/ai-performance", headers=admin_headers)
        assert ai.status_code == 200
        ai_data = ai.json()
        assert ai_data["offline_benchmarks"]["source"] == "offline_benchmark"
        assert ai_data["live_telemetry"]["source"] == "live_database"
        assert "transcription_jobs_by_status" in ai_data["live_telemetry"]

        # 8. Database health & RLS monitoring across all 17 mediscribe tables
        dbh = client.get("/api/v1/admin/database-health", headers=admin_headers)
        assert dbh.status_code == 200
        dbh_data = dbh.json()
        assert dbh_data["status"] == "connected"
        assert dbh_data["table_count"] >= 17
        assert dbh_data["rls_all_enabled"] is True
        assert dbh_data["alembic_revision"] == "f6a7b8c9d0e1"

        # 9. Non-PHI backup/governance snapshot export + SHA-256 verification
        exp = client.post("/api/v1/admin/backups/export", headers=admin_headers)
        assert exp.status_code == 200
        assert exp.headers.get("content-type", "").startswith("application/json")
        sha_hdr = exp.headers.get("x-snapshot-sha256")
        assert sha_hdr == hashlib.sha256(exp.content).hexdigest()
        snap = json.loads(exp.content.decode("utf-8"))
        assert snap["contains_phi"] is False
        assert "aggregate_counts" in snap

        # 10. Audit log filtering captures admin backup snapshot event
        aud = client.get(
            "/api/v1/audit-logs?action=ADMIN_BACKUP_SNAPSHOT_CREATED&resource_type=DATABASE_SNAPSHOT",
            headers=admin_headers,
        )
        assert aud.status_code == 200
        assert len(aud.json()) >= 1
    finally:
        RATE_LIMIT_BUCKETS.pop("login:testclient", None)
        db = SessionLocal()
        try:
            for gid in granted_ids:
                row = db.query(AdminPermission).filter(AdminPermission.id == uuid.UUID(gid)).first()
                if row:
                    db.delete(row)
            if temp_doc_id:
                u = db.query(User).filter(User.id == uuid.UUID(temp_doc_id)).first()
                if u:
                    u.is_active = False
                    u.approval_status = "rejected"
            db.commit()
        finally:
            db.close()
