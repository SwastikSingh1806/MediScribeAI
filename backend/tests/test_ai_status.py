def test_ai_status_reports_honest_provider_readiness_without_secrets(client, doctor_token):
    # Unauthenticated blocked
    assert client.get("/api/v1/ai/status").status_code == 401

    resp = client.get(
        "/api/v1/ai/status",
        headers={"Authorization": f"Bearer {doctor_token}"},
    )
    assert resp.status_code == 200
    data = resp.json()

    # All three AI pillars present
    assert set(data.keys()) == {"transcription", "llm", "ocr"}
    assert data["transcription"]["status"] in ("ready", "fallback_only", "unconfigured")
    assert data["llm"]["status"] in ("ready", "fallback_only", "unconfigured")
    assert data["ocr"]["status"] in ("ready", "partial", "fallback_only")

    # Never leak API keys or secret strings in status payload
    serialized = str(data).lower()
    for secret_term in ("api_key", "gemini_api_key", "openai_api_key", "groq_api_key", "service_role", "aiza", "sk-"):
        assert secret_term not in serialized or "requires_api_key" in serialized
        assert "aiza" not in serialized
        assert "sk-" not in serialized

    # Verify OCR honestly reports live_tesseract vs sample_fallback
    if data["ocr"]["tesseract_available"]:
        assert data["ocr"]["image_ocr_mode"] == "live_tesseract"
    else:
        assert data["ocr"]["image_ocr_mode"] == "sample_fallback"
