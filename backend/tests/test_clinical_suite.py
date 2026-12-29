import uuid
from datetime import date, datetime, timedelta, timezone

from app.db.models import ClinicalNote, Document, Encounter, FollowUpReminder, Patient, Prescription, PrescriptionItem, Transcript
from app.db.session import SessionLocal


def test_clinical_suite_comparison_translator_followup_errors_and_productivity(
    client, doctor_token, admin_token
):
    doc_headers = {"Authorization": f"Bearer {doctor_token}"}
    admin_headers = {"Authorization": f"Bearer {admin_token}"}
    doctor_id = uuid.UUID("a0000000-0000-0000-0000-000000000001")

    now = datetime.now(timezone.utc)
    db = SessionLocal()
    pat = Patient(
        id=uuid.uuid4(),
        assigned_doctor_id=doctor_id,
        mrn=f"MRN-CS-{uuid.uuid4().hex[:6]}",
        first_name="Arjun",
        last_name="Patel",
        date_of_birth=date(1979, 2, 18),
        gender="male",
        known_allergies="Penicillin",
    )
    enc = Encounter(
        id=uuid.uuid4(),
        patient_id=pat.id,
        doctor_id=doctor_id,
        encounter_date=now,
        consent_status="granted",
        consent_timestamp=now,
        status="in_progress",
    )
    tr = Transcript(
        id=uuid.uuid4(),
        encounter_id=enc.id,
        version=1,
        raw_text="Patient has fever for 3 days.",
        segments_json=[{"id": "seg-1", "speaker": "patient", "text": "Patient has fever for 3 days."}],
        is_current=True,
    )
    note = ClinicalNote(
        id=uuid.uuid4(),
        encounter_id=enc.id,
        version=1,
        status="draft",
        is_mock=False,
        chief_complaint="Evaluation",
        history_of_present_illness="Patient denies fever.",
        follow_up="Repeat HbA1c in 2 weeks.",
        summary_json={"chief_complaint": {"source_segment_id": "seg-1", "source_segment_ids": ["seg-1"]}},
    )
    rx = Prescription(id=uuid.uuid4(), encounter_id=enc.id, version=1, status="draft")
    rx_item = PrescriptionItem(
        id=uuid.uuid4(),
        prescription_id=rx.id,
        medicine_name="Warfarin",
        dose=None,
        frequency="once daily",
        duration="30 days",
    )
    rx_item2 = PrescriptionItem(
        id=uuid.uuid4(),
        prescription_id=rx.id,
        medicine_name="Ibuprofen",
        dose="400 mg",
        frequency="twice daily",
        duration="5 days",
    )
    d1 = Document(
        id=uuid.uuid4(),
        patient_id=pat.id,
        storage_key=f"cs_d1_{uuid.uuid4().hex[:6]}.pdf",
        original_filename="cbc_old.pdf",
        extracted_text="HEMOGLOBIN: 14.2 g/dL (Normal: 13.5 - 17.5)\nCREATININE: 1.0 mg/dL (Normal: 0.6 - 1.2)",
        status="verified",
        created_at=now - timedelta(days=20),
    )
    d2 = Document(
        id=uuid.uuid4(),
        patient_id=pat.id,
        storage_key=f"cs_d2_{uuid.uuid4().hex[:6]}.pdf",
        original_filename="cbc_new.pdf",
        extracted_text="HEMOGLOBIN: 11.9 g/dL (Normal: 13.5 - 17.5)\nCREATININE: 1.0 mg/dL (Normal: 0.6 - 1.2)",
        status="verified",
        created_at=now - timedelta(days=1),
    )
    missed_rem = FollowUpReminder(
        id=uuid.uuid4(),
        encounter_id=enc.id,
        patient_id=pat.id,
        instruction="Check overdue BP log",
        due_date=now - timedelta(days=2),
        status="scheduled",
        is_completed=False,
    )
    db.add_all([pat, enc, tr, note, rx, rx_item, rx_item2, d1, d2, missed_rem])
    db.commit()
    pat_id, enc_id, note_id, rem_id = pat.id, enc.id, note.id, missed_rem.id
    db.close()

    try:
        # RBAC: Admin blocked from doctor clinical suite endpoints
        assert client.get(f"/api/v1/clinical-suite/patients/{pat_id}/report-comparison", headers=admin_headers).status_code == 403
        assert client.get("/api/v1/clinical-suite/productivity-summary", headers=admin_headers).status_code == 403

        # 1. Report comparison trends + review audit
        cmp_res = client.get(f"/api/v1/clinical-suite/patients/{pat_id}/report-comparison", headers=doc_headers)
        assert cmp_res.status_code == 200
        trends = {t["test_name"]: t for t in cmp_res.json()["trends"]}
        assert trends["Hemoglobin (Hb)"]["delta"] == -2.3
        assert trends["Hemoglobin (Hb)"]["is_out_of_range"] is True
        assert len(trends["Hemoglobin (Hb)"]["points"]) == 2

        rev = client.post(
            f"/api/v1/clinical-suite/patients/{pat_id}/report-comparison/review",
            headers=doc_headers,
            json={"doctor_notes": "Reviewed anemia drop; ordering iron studies."},
        )
        assert rev.status_code == 200

        # 2. Patient-friendly translator (EN / HI / KN + mandatory warning)
        for lang in ("en", "hi", "kn"):
            tr_res = client.post(
                "/api/v1/clinical-suite/translate",
                headers=doc_headers,
                json={"text": "HbA1c and creatinine review for hypertension", "language": lang, "use_llm": False},
            )
            assert tr_res.status_code == 200
            assert "NOT a replacement" in tr_res.json()["warning"]
            assert len(tr_res.json()["matched_terms"]) >= 2

        # 3. Follow-up extraction blocked on draft (409), works after approval
        assert client.post(f"/api/v1/clinical-suite/encounters/{enc_id}/extract-follow-up", headers=doc_headers).status_code == 409
        assert client.post(f"/api/v1/clinical-notes/{note_id}/approve", headers=doc_headers).status_code == 200
        ext_fu = client.post(f"/api/v1/clinical-suite/encounters/{enc_id}/extract-follow-up", headers=doc_headers)
        assert ext_fu.status_code == 200
        assert ext_fu.json()["extracted"] is True
        assert ext_fu.json()["timeframe_text"] == "In 2 weeks"

        # 4. In-app patient notification for missed follow-up
        notif = client.post(
            f"/api/v1/clinical-suite/follow-up-reminders/{rem_id}/notify",
            headers=doc_headers,
            json={},
        )
        assert notif.status_code == 200
        assert notif.json()["channel"] == "in_app_portal"

        # 5. Smart clinical error detection suggestions (not confirmed errors)
        alerts_res = client.get(f"/api/v1/clinical-suite/encounters/{enc_id}/review-alerts", headers=doc_headers)
        assert alerts_res.status_code == 200
        ad = alerts_res.json()
        cats = {a["category"] for a in ad["alerts"]}
        assert "inconsistent_information" in cats
        assert "missing_prescription_field" in cats
        assert "drug_interaction" in cats
        assert "NOT confirmed medical errors" in ad["disclaimer"]

        # 6. Productivity summary shows missed follow-up
        prod = client.get("/api/v1/clinical-suite/productivity-summary", headers=doc_headers)
        assert prod.status_code == 200
        assert prod.json()["missed_follow_ups_count"] >= 1
    finally:
        db = SessionLocal()
        try:
            db.query(Patient).filter(Patient.id == pat_id).delete()
            db.commit()
        finally:
            db.close()
