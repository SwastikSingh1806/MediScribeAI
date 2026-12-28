import io
import uuid
from datetime import datetime, timedelta, timezone
from sqlalchemy import text
from app.db.models import Document, Encounter, FamilyMemberProfile, Patient, PortalMessage, Prescription, PrescriptionItem
from app.db.session import SessionLocal


def _login_patient(client, patient):
    res = client.post(
        "/api/v1/patient-portal/auth/login-mrn",
        json={"mrn": patient["mrn"], "date_of_birth": patient["date_of_birth"]},
    )
    assert res.status_code == 200
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def test_patient_assistant_full_flow(client, doctor_token, doctor_b_token):
    doc_headers = {"Authorization": f"Bearer {doctor_token}"}
    doc_b_headers = {"Authorization": f"Bearer {doctor_b_token}"}
    patients = client.get("/api/v1/patients", headers=doc_headers).json()
    assert len(patients) > 0
    patient = patients[0]
    patient_id = uuid.UUID(patient["id"])
    pat_headers = _login_patient(client, patient)

    doc_id = client.get("/api/v1/auth/me", headers=doc_headers).json()["id"]
    enc_id = uuid.uuid4()
    rx_id = uuid.uuid4()
    uploaded_doc_id = None
    msg_ids = []
    fam_id = None

    try:
        # Setup isolated encounter + approved prescription
        db = SessionLocal()
        enc = Encounter(
            id=enc_id,
            patient_id=patient_id,
            doctor_id=uuid.UUID(doc_id),
            encounter_date=datetime.now(timezone.utc),
            consent_status="granted",
            status="completed",
        )
        rx = Prescription(
            id=rx_id,
            encounter_id=enc_id,
            version=1,
            status="approved",
            approved_by_id=uuid.UUID(doc_id),
            approved_at=datetime.now(timezone.utc),
        )
        rx_item = PrescriptionItem(
            id=uuid.uuid4(),
            prescription_id=rx_id,
            medicine_name="Metformin",
            dose="500mg",
            frequency="twice daily",
        )
        db.add_all([enc, rx, rx_item])
        db.commit()
        db.close()

        # 1. Download approved prescription
        dl_rx = client.get(f"/api/v1/patient-portal/prescriptions/{rx_id}/download", headers=pat_headers)
        assert dl_rx.status_code == 200
        assert b"Metformin" in dl_rx.content

        # 2. Upload valid PDF medical report + download + AI explanation
        pdf_bytes = b"%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n%%EOF\n"
        up = client.post(
            "/api/v1/patient-portal/reports/upload",
            headers=pat_headers,
            files={"file": ("lab_summary.pdf", io.BytesIO(pdf_bytes), "application/pdf")},
        )
        assert up.status_code == 201
        uploaded_doc_id = up.json()["id"]

        dl_doc = client.get(f"/api/v1/patient-portal/reports/{uploaded_doc_id}/download", headers=pat_headers)
        assert dl_doc.status_code == 200
        assert dl_doc.content.startswith(b"%PDF-")

        exp = client.post(f"/api/v1/patient-portal/reports/{uploaded_doc_id}/explain", headers=pat_headers)
        assert exp.status_code == 200
        assert "not a medical diagnosis" in exp.json()["disclaimer"].lower()

        # 3. Combined medicine & appointment reminders
        rems = client.get("/api/v1/patient-portal/reminders", headers=pat_headers)
        assert rems.status_code == 200
        assert any(m["medicine_name"] == "Metformin" for m in rems.json()["medicine_reminders"])

        # 4. Secure doctor-patient messaging (isolated from unrelated Doctor B)
        m1 = client.post(
            "/api/v1/patient-portal/messages",
            headers=pat_headers,
            json={"doctor_id": doc_id, "body": "Should I take Metformin with breakfast?"},
        )
        assert m1.status_code == 201
        msg_ids.append(m1.json()["id"])

        assert len(client.get("/api/v1/patient-portal/messages", headers=doc_headers).json()) >= 1
        assert len(client.get(f"/api/v1/patient-portal/messages?patient_id={patient['id']}", headers=doc_b_headers).json()) == 0
        assert client.post(
            "/api/v1/patient-portal/messages",
            headers=doc_b_headers,
            json={"patient_id": patient["id"], "body": "Unauthorized reply"},
        ).status_code == 403

        m2 = client.post(
            "/api/v1/patient-portal/messages",
            headers=doc_headers,
            json={"patient_id": patient["id"], "body": "Yes, take it with meals."},
        )
        assert m2.status_code == 201
        msg_ids.append(m2.json()["id"])

        # 5. Family member profiles with explicit consent
        fam = client.post(
            "/api/v1/patient-portal/family-members",
            headers=pat_headers,
            json={
                "full_name": "Arjun Doe",
                "relationship_type": "Child",
                "date_of_birth": "2015-08-12",
                "consent_granted": False,
            },
        )
        assert fam.status_code == 201
        fam_id = fam.json()["id"]
        assert fam.json()["consent_status"] == "pending"

        granted = client.patch(
            f"/api/v1/patient-portal/family-members/{fam_id}/consent",
            headers=pat_headers,
            json={"consent_status": "granted"},
        )
        assert granted.status_code == 200
        assert granted.json()["consent_status"] == "granted"
        assert granted.json()["consent_timestamp"] is not None

        # 6. Verify RLS on ALL 17 mediscribe tables (including portal_messages & family_members)
        db = SessionLocal()
        rows = db.execute(
            text("SELECT tablename, rowsecurity FROM pg_tables WHERE schemaname='mediscribe'")
        ).fetchall()
        rls_map = {r[0]: bool(r[1]) for r in rows}
        db.close()
        assert rls_map.get("portal_messages") is True
        assert rls_map.get("family_members") is True
        assert all(v for k, v in rls_map.items() if k != "alembic_version")
    finally:
        db = SessionLocal()
        for mid in msg_ids:
            db.query(PortalMessage).filter(PortalMessage.id == uuid.UUID(mid)).delete()
        if fam_id:
            db.query(FamilyMemberProfile).filter(FamilyMemberProfile.id == uuid.UUID(fam_id)).delete()
        if uploaded_doc_id:
            db.query(Document).filter(Document.id == uuid.UUID(uploaded_doc_id)).delete()
        db.query(Prescription).filter(Prescription.id == rx_id).delete()
        db.query(Encounter).filter(Encounter.id == enc_id).delete()
        db.commit()
        db.close()
