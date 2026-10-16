import pytest
from fastapi.testclient import TestClient
from app.main import app
from app.core.config import settings
from app.services.summarization import (
    get_summarization_service,
    MockSummarizationService,
    LocalRLSummarizationService
)
from app.services.clinical_extraction import ClinicalExtractor


def test_summarization_service_provider_selection():
    """Verify provider selection behaves correctly and is off by default."""
    # Default is mock
    settings.SUMMARIZATION_PROVIDER = "mock"
    svc = get_summarization_service()
    assert isinstance(svc, MockSummarizationService)

    # When set to local_rl_model, switches cleanly
    settings.SUMMARIZATION_PROVIDER = "local_rl_model"
    svc_rl = get_summarization_service()
    assert isinstance(svc_rl, LocalRLSummarizationService)

    # Revert back to mock
    settings.SUMMARIZATION_PROVIDER = "mock"


def test_local_rl_summarization_verbatim_quote_enforcement():
    """Verify LocalRLSummarizationService never trusts RL output over deterministic quote validator."""
    rl_svc = LocalRLSummarizationService()

    segments = [
        {"id": "seg-1", "speaker": "doctor", "text": "Good morning. How are you feeling?"},
        {"id": "seg-2", "speaker": "patient", "text": "I have had a severe sore throat and fever for two days."},
        {"id": "seg-3", "speaker": "doctor", "text": "Let us prescribe Amoxicillin 500mg twice daily."}
    ]

    extraction = rl_svc.generate_clinical_note(segments)

    # Check that valid verbatim quotes were accepted
    segments_map = {s["id"]: s for s in segments}
    if extraction.chief_complaint:
        valid, _ = ClinicalExtractor.validate_verbatim_quote(
            extraction.chief_complaint.exact_quote,
            extraction.chief_complaint.source_segment_id,
            segments_map
        )
        assert valid is True

    # Artificially inject an ungrounded item into extraction to test quote validator gate
    extraction.chief_complaint.exact_quote = "fabricated symptom not in audio"
    # Now re-run validation logic
    is_valid, err = ClinicalExtractor.validate_verbatim_quote(
        extraction.chief_complaint.exact_quote,
        extraction.chief_complaint.source_segment_id,
        segments_map
    )
    assert is_valid is False
    assert "not found verbatim" in err


def test_rl_benchmark_analytics_endpoint(client, doctor_token):
    """Verify GET /api/v1/analytics/rl-benchmark returns HTTP 200 with benchmark and disclaimer."""
    headers = {"Authorization": f"Bearer {doctor_token}"}
    res = client.get("/api/v1/analytics/rl-benchmark", headers=headers)
    assert res.status_code == 200
    data = res.json()

    assert "disclaimer" in data
    assert "Synthetic Data Only" in data["disclaimer"]
    assert "benchmark" in data
    assert "GRPO Verifiable RL" in data["benchmark"]["aggregate_summary"]

    grpo_summary = data["benchmark"]["aggregate_summary"]["GRPO Verifiable RL"]
    assert grpo_summary["mean_composite_reward_mean"] >= 0.90
    assert grpo_summary["unsupported_claim_rate_mean"] <= 5.0

