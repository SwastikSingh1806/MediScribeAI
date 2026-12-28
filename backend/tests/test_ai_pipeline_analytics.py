from app.db.models import ClinicalNote, Encounter
from app.db.session import SessionLocal


def test_ai_pipeline_telemetry_matches_real_db_and_role_scope(client, doctor_token, admin_token):
    # Unauthenticated blocked
    assert client.get("/api/v1/analytics/ai-pipeline-telemetry").status_code == 401

    doc_res = client.get(
        "/api/v1/analytics/ai-pipeline-telemetry",
        headers={"Authorization": f"Bearer {doctor_token}"},
    )
    assert doc_res.status_code == 200
    doc_data = doc_res.json()
    assert doc_data["source"] == "live_database"
    assert doc_data["scope"] == "doctor_assigned_only"

    adm_res = client.get(
        "/api/v1/analytics/ai-pipeline-telemetry",
        headers={"Authorization": f"Bearer {admin_token}"},
    )
    assert adm_res.status_code == 200
    adm_data = adm_res.json()
    assert adm_data["scope"] == "platform_aggregate"

    # Cross-check exact DB totals against admin platform aggregate
    db = SessionLocal()
    try:
        actual_enc_total = db.query(Encounter).count()
        actual_notes_total = db.query(ClinicalNote).count()
    finally:
        db.close()

    assert adm_data["consultations"]["total"] == actual_enc_total
    assert adm_data["clinical_notes"]["total"] == actual_notes_total
    assert adm_data["consultations"]["total"] >= doc_data["consultations"]["total"]

    # Structural completeness & honest source labeling
    for key in ("consultations", "transcriptions", "ocr", "clinical_notes", "failures", "benchmarks"):
        assert key in adm_data
    assert adm_data["benchmarks"]["source"] == "evaluation_files"
    assert isinstance(adm_data["failures"]["failed_transcription_jobs"], list)

    # Transcription success rate is either None (no finished jobs) or real 0..100 float
    sr = adm_data["transcriptions"]["success_rate_pct"]
    if adm_data["transcriptions"]["completed"] + adm_data["transcriptions"]["failed"] == 0:
        assert sr is None
    else:
        assert 0.0 <= sr <= 100.0
