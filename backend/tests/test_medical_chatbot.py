import uuid
from app.db.models import Patient
from app.db.session import SessionLocal


def test_medical_chatbot_multilingual_sources_and_rbac(client, doctor_token, admin_token):
    doc_headers = {"Authorization": f"Bearer {doctor_token}"}
    admin_headers = {"Authorization": f"Bearer {admin_token}"}

    # 1. Capabilities lists supported languages (English, Hindi, Kannada + more)
    caps = client.get("/api/v1/agent/capabilities")
    assert caps.status_code == 200
    lang_codes = {item["code"] for item in caps.json()["supported_languages"]}
    assert {"en", "hi", "kn", "ta", "te", "es", "fr"}.issubset(lang_codes)

    # 2. Pick assigned patient for primary doctor
    patients = client.get("/api/v1/patients", headers=doc_headers).json()
    assert len(patients) >= 1
    patient_id = patients[0]["id"]

    # 3. Admin without clinical_records.read is blocked (403)
    adm_blocked = client.post(
        "/api/v1/agent/query",
        headers=admin_headers,
        json={"question": "Summarize consultation history", "patient_id": patient_id, "provider": "mock"},
    )
    assert adm_blocked.status_code == 403

    # 4. Authorized doctor query retrieves structured sources from patient records
    hist = client.post(
        "/api/v1/agent/query",
        headers=doc_headers,
        json={
            "question": "Summarize this patient's consultation history and uploaded reports.",
            "patient_id": patient_id,
            "language": "en",
            "provider": "mock",
        },
    )
    assert hist.status_code == 200
    h_data = hist.json()
    assert h_data["language"] == "en"
    assert isinstance(h_data["sources"], list)
    assert len(h_data["sources"]) >= 1
    assert {"source_type", "id", "title", "excerpt"}.issubset(h_data["sources"][0].keys())

    # 5. Simple-language medical terminology explanation
    term = client.post(
        "/api/v1/agent/query",
        headers=doc_headers,
        json={
            "question": "Explain what HbA1c and leukocytosis mean in simple language.",
            "language": "en",
            "provider": "mock",
        },
    )
    assert term.status_code == 200
    ans_lower = term.json()["answer"].lower()
    assert "blood sugar" in ans_lower
    assert "white blood cell" in ans_lower

    # 6. Hindi and Kannada responses
    hi = client.post(
        "/api/v1/agent/query",
        headers=doc_headers,
        json={"question": "What is creatinine?", "language": "hi", "provider": "mock"},
    )
    assert hi.status_code == 200
    assert hi.json()["language"] == "hi"
    assert "हिन्दी" in hi.json()["answer"]

    kn = client.post(
        "/api/v1/agent/query",
        headers=doc_headers,
        json={"question": "What is creatinine?", "language": "kn", "provider": "mock"},
    )
    assert kn.status_code == 200
    assert kn.json()["language"] == "kn"
    assert "ಕನ್ನಡ" in kn.json()["answer"]

    # 7. Cross-doctor isolation check: unassigned patient returns 403
    db = SessionLocal()
    try:
        other_pat = db.query(Patient).filter(Patient.assigned_doctor_id != uuid.UUID("a0000000-0000-0000-0000-000000000001")).first()
        other_pat_id = str(other_pat.id) if other_pat else None
    finally:
        db.close()

    if other_pat_id:
        blocked = client.post(
            "/api/v1/agent/query",
            headers=doc_headers,
            json={"question": "Show labs", "patient_id": other_pat_id, "provider": "mock"},
        )
        assert blocked.status_code == 403
