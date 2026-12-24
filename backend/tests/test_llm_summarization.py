import pytest
import uuid
from datetime import datetime, timezone
from unittest.mock import patch, MagicMock

from app.db.models import Encounter, Transcript, Patient, User
from app.services.llm_service import LLMService, get_llm_service
from app.services.summarization import LLMSummarizationService, get_summarization_service
from app.core.config import settings


@pytest.fixture
def sample_segments():
    return [
        {
            "id": "seg-1",
            "start": 0.0,
            "end": 3.0,
            "speaker": "doctor",
            "text": "Good morning. What brings you to the clinic today?"
        },
        {
            "id": "seg-2",
            "start": 3.2,
            "end": 8.0,
            "speaker": "patient",
            "text": "Doctor, I have had a severe dry cough and chest tightness for the past three days. No fever, though."
        },
        {
            "id": "seg-3",
            "start": 8.2,
            "end": 12.0,
            "speaker": "patient",
            "text": "I had a rash from penicillin when I was ten years old."
        },
        {
            "id": "seg-4",
            "start": 12.2,
            "end": 16.5,
            "speaker": "doctor",
            "text": "Lungs sound clear bilaterally with mild scattered expiratory wheezing. This looks like acute bronchitis."
        },
        {
            "id": "seg-5",
            "start": 16.8,
            "end": 22.0,
            "speaker": "doctor",
            "text": "I will prescribe Azithromycin 500mg once daily for 3 days. Take with water after food."
        },
        {
            "id": "seg-6",
            "start": 22.2,
            "end": 26.0,
            "speaker": "doctor",
            "text": "Rest well, drink plenty of warm fluids, and return if you develop fever or shortness of breath."
        }
    ]


def test_llm_service_supported_providers():
    providers = LLMService.get_supported_providers()
    provider_ids = [p["id"] for p in providers]
    assert "gemini" in provider_ids
    assert "groq" in provider_ids
    assert "openai" in provider_ids
    assert "ollama" in provider_ids
    assert "mock" in provider_ids

    # Active provider check
    active = [p for p in providers if p["is_active"]]
    assert len(active) == 1


def test_llm_summarize_transcript_mock_generation(sample_segments):
    service = LLMService()
    extraction = service.summarize_transcript(
        segments=sample_segments,
        patient_allergies="Penicillin",
        provider="mock"
    )

    # Narrative conversation summary check
    assert extraction.conversation_summary is not None
    assert len(extraction.conversation_summary) > 20
    assert "patient" in extraction.conversation_summary.lower()

    # SOAP entities check
    assert extraction.chief_complaint is not None
    assert extraction.chief_complaint.source_segment_id.startswith("seg-")
    assert len(extraction.chief_complaint.exact_quote) > 0

    # Provider metadata check
    assert extraction.provider_info is not None
    assert extraction.provider_info["provider"] == "mock"
    assert extraction.provider_info["is_fallback"] is False


def test_llm_summarize_verbatim_quote_grounding(sample_segments):
    service = LLMService()
    # Fake LLM output with one valid item and one hallucinated item
    mock_data = {
        "conversation_summary": "Patient presented with dry cough.",
        "chief_complaint": {
            "value": "Severe dry cough",
            "segment_id": "seg-2",
            "exact_quote": "severe dry cough and chest tightness"
        },
        "examination_findings": {
            "value": "Severe heart murmur with tachycardia",
            "segment_id": "seg-4",
            "exact_quote": "hallucinated sentence not spoken anywhere"
        },
        "prescriptions": [
            {
                "medicine_name": "Azithromycin",
                "strength": "500mg",
                "dose": "500mg",
                "route": "Oral",
                "frequency": "once daily",
                "duration": "3 days",
                "instructions": "Take with water",
                "segment_id": "seg-5",
                "exact_quote": "prescribe Azithromycin 500mg once daily for 3 days"
            }
        ]
    }

    segments_map = {str(s["id"]): s for s in sample_segments}
    extraction = service._build_extraction_from_dict(mock_data, segments_map)

    # Valid grounded chief complaint should be accepted
    assert extraction.chief_complaint is not None
    assert extraction.chief_complaint.value == "Severe dry cough"

    # Hallucinated exam finding must be rejected and routed to uncertain_items
    assert extraction.examination_findings is None
    assert len(extraction.uncertain_items) >= 1
    assert any("hallucinated" in u.exact_quote for u in extraction.uncertain_items)


def test_llm_summarization_service_provider_selection():
    with patch.object(settings, "SUMMARIZATION_PROVIDER", "llm"):
        service = get_summarization_service()
        assert isinstance(service, LLMSummarizationService)

    with patch.object(settings, "SUMMARIZATION_PROVIDER", "gemini"):
        service = get_summarization_service()
        assert isinstance(service, LLMSummarizationService)
        assert service.provider == "gemini"


def test_ai_providers_endpoint(client, doctor_token):
    resp = client.get(
        "/api/v1/ai/providers",
        headers={"Authorization": f"Bearer {doctor_token}"}
    )
    assert resp.status_code == 200
    data = resp.json()
    assert "active_provider" in data
    assert "providers" in data
    assert len(data["providers"]) >= 4


def test_summarize_encounter_endpoint_flow(client, doctor_token, sample_segments):
    headers = {"Authorization": f"Bearer {doctor_token}"}
    p_res = client.get("/api/v1/patients", headers=headers)
    assert p_res.status_code == 200
    patient_id = p_res.json()[0]["id"]

    # Create new isolated encounter
    enc_res = client.post("/api/v1/encounters", headers=headers, json={"patient_id": patient_id})
    assert enc_res.status_code in [200, 201]
    enc_id = enc_res.json()["id"]

    from app.db.session import SessionLocal
    from app.db.models import Encounter
    db = SessionLocal()
    try:
        # Grant consent on this new encounter
        enc = db.query(Encounter).filter(Encounter.id == uuid.UUID(enc_id)).first()
        enc.consent_status = "granted"
        enc.consent_timestamp = datetime.now(timezone.utc)
        db.commit()

        # Set up transcript on encounter
        patch_res = client.patch(
            f"/api/v1/encounters/{enc_id}/transcript",
            headers=headers,
            json={
                "raw_text": " ".join(s["text"] for s in sample_segments),
                "segments": sample_segments
            }
        )
        assert patch_res.status_code == 200

        # Call summarize endpoint
        resp = client.post(
            f"/api/v1/encounters/{enc_id}/summarize",
            headers=headers,
            json={"provider": "mock", "model": "mediscribe-mock-v1"}
        )

        assert resp.status_code == 200
        res_data = resp.json()

        assert "note" in res_data
        assert "conversation_summary" in res_data
        assert len(res_data["conversation_summary"]) > 0
        assert res_data["note"]["status"] == "draft"
        assert res_data["provider_info"]["provider"] == "mock"
    finally:
        db.query(Encounter).filter(Encounter.id == uuid.UUID(enc_id)).delete()
        db.commit()
        db.close()


def test_resolve_provider_and_model_uses_target_default_on_failover():
    from app.services.llm_service import DEFAULT_MODELS

    service = LLMService()
    open_breaker = MagicMock()
    open_breaker.can_attempt.return_value = False
    healthy_breaker = MagicMock()
    healthy_breaker.can_attempt.return_value = True

    with patch.object(settings, "LLM_PROVIDER", "openai"), \
         patch.object(settings, "LLM_MODEL", "gpt-4o-mini"):
        # Unconfigured primary auto-selects configured failover with failover's default model
        with patch.object(LLMService, "is_provider_configured", side_effect=lambda p: p == "groq"), \
             patch("app.services.circuit_breaker.get_circuit_breaker", return_value=healthy_breaker):
            prov, mod = service._resolve_provider_and_model(provider="openai", model="gpt-4o")
            assert prov == "groq"
            assert mod == DEFAULT_MODELS["groq"]

        # Open circuit breaker fails over to healthy provider's default model
        with patch.object(LLMService, "is_provider_configured", side_effect=lambda p: p in ("openai", "gemini")), \
             patch("app.services.circuit_breaker.get_circuit_breaker", side_effect=lambda p: open_breaker if p == "openai" else healthy_breaker):
            prov, mod = service._resolve_provider_and_model(provider="openai", model="gpt-4o")
            assert prov == "gemini"
            assert mod == DEFAULT_MODELS["gemini"]

        # Explicit non-default provider without model uses its own default, not settings.LLM_MODEL
        with patch.object(LLMService, "is_provider_configured", side_effect=lambda p: p == "groq"), \
             patch("app.services.circuit_breaker.get_circuit_breaker", return_value=healthy_breaker):
            prov, mod = service._resolve_provider_and_model(provider="groq")
            assert prov == "groq"
            assert mod == DEFAULT_MODELS["groq"]

        # Default provider without explicit model still respects settings.LLM_MODEL
        with patch.object(LLMService, "is_provider_configured", side_effect=lambda p: p == "openai"), \
             patch("app.services.circuit_breaker.get_circuit_breaker", return_value=healthy_breaker):
            prov, mod = service._resolve_provider_and_model(provider="openai")
            assert prov == "openai"
            assert mod == "gpt-4o-mini"

        # No configured cloud provider falls back to mock with mock model
        with patch.object(LLMService, "is_provider_configured", side_effect=lambda p: p == "mock"):
            prov, mod = service._resolve_provider_and_model(provider="openai", model="gpt-4o")
            assert prov == "mock"
            assert mod == DEFAULT_MODELS["mock"]
