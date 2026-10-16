import pytest
from unittest.mock import patch
from app.core.config import settings
from app.services.summarization import get_summarization_service, EnsembleSummarizationService, MockSummarizationService
from app.api.analytics import get_ensemble_benchmark_results
from app.db.models import User


def test_ensemble_summarization_service_integration():
    """Verify that EnsembleSummarizationService extracts and gates note with ensemble metadata."""
    settings.SUMMARIZATION_PROVIDER = "ensemble"
    service = get_summarization_service()
    assert isinstance(service, EnsembleSummarizationService)

    sample_segments = [
        {"id": "seg-1", "speaker": "doctor", "text": "What brings you in today?"},
        {"id": "seg-2", "speaker": "patient", "text": "I have had a severe dry cough and fever for 3 days."},
        {"id": "seg-3", "speaker": "doctor", "text": "Your lungs sound clear bilaterally. Take Cetirizine orally. Return if symptoms worsen."}
    ]

    note = service.generate_clinical_note(sample_segments)
    assert note.ensemble_enabled is True
    assert note.ensemble_version == "1.0.0"
    assert len(note.active_algorithms) > 0

    # Check chief complaint / symptoms
    assert note.chief_complaint is not None
    assert "cough" in note.chief_complaint.value.lower() or "fever" in note.chief_complaint.value.lower()
    assert len(note.chief_complaint.agreeing_sources) >= 1
    assert note.chief_complaint.confidence in ["high", "medium", "low"]


def test_ensemble_fallback_on_unhandled_failure():
    """Verify that if ensemble fails completely, it falls back to MockSummarizationService gracefully."""
    service = EnsembleSummarizationService()

    with patch.object(service.runner, "run", side_effect=RuntimeError("Simulated pipeline crash")):
        sample_segments = [
            {"id": "seg-1", "speaker": "doctor", "text": "Hello."},
            {"id": "seg-2", "speaker": "patient", "text": "I have chest pain."}
        ]
        fallback_note = service.generate_clinical_note(sample_segments)
        assert fallback_note is not None
        assert fallback_note.ensemble_enabled is False
        assert "ensemble_pipeline_fallback" in fallback_note.algorithm_errors


def test_analytics_ensemble_benchmark_endpoint():
    """Verify analytics ensemble-benchmark returns benchmark data with synthetic disclaimer."""
    mock_doctor = User(id="00000000-0000-0000-0000-000000000001", role="doctor", email="doctor@test.com")
    res = get_ensemble_benchmark_results(current_user=mock_doctor)

    assert "disclaimer" in res
    assert "SYNTHETIC DATA ONLY" in res["disclaimer"]
    assert "benchmark" in res
    assert "summary_table" in res["benchmark"]
    summary = res["benchmark"]["summary_table"]
    assert "RulesExtractor Alone" in summary
    assert "Weighted Ensemble (Full 4)" in summary
    assert "Ablation: -LLMExtractor" in summary
