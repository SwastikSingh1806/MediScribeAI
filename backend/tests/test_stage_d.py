import os
import sys
import json
import pytest

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
if REPO_ROOT not in sys.path:
    sys.path.insert(0, REPO_ROOT)

from fastapi.testclient import TestClient
from app.main import app
from scripts.evaluate import run_evaluation

client = TestClient(app)


def test_stage_d_evaluation_dataset_structure():
    """Verify evaluation dataset contains >= 30 synthetic consultations with required structure."""
    dataset_path = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "evaluation", "synthetic_consultations.json"))
    assert os.path.exists(dataset_path), "synthetic_consultations.json must exist"

    with open(dataset_path, "r", encoding="utf-8") as f:
        data = json.load(f)

    assert "dataset_metadata" in data
    assert "cases" in data
    cases = data["cases"]
    assert len(cases) >= 30, f"Expected at least 30 synthetic consultations, got {len(cases)}"

    for c in cases:
        assert "id" in c
        assert "patient_name" in c
        assert "dialogue" in c and len(c["dialogue"]) > 0
        assert "reference_transcript" in c
        assert "reference_note" in c
        assert "reference_prescriptions" in c


def test_stage_d_evaluation_pipeline_metrics():
    """Run formal evaluation pipeline and verify real metrics."""
    metrics = run_evaluation()
    assert metrics["total_cases_evaluated"] >= 30
    assert metrics["word_error_rate_wer_pct"] >= 0.0
    assert metrics["fact_coverage_pct"] >= 70.0
    assert metrics["unsupported_claim_rate_pct"] == 0.0, "Zero hallucinations rule: unsupported claims must be 0%"
    assert metrics["ambiguous_item_flag_rate_pct"] == 100.0, "All ambiguous cases must be safely flagged"
    assert "environment" in metrics
    assert "python_version" in metrics["environment"]
    assert "jiwer_version" in metrics["environment"]

    # Verify documentation files were generated
    docs_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "docs"))
    assert os.path.exists(os.path.join(docs_dir, "evaluation.md"))
    assert os.path.exists(os.path.join(docs_dir, "evaluation_summary.json"))


def test_stage_d_analytics_endpoint_authorized(client, doctor_token):
    """Verify authorized GET /api/v1/analytics/evaluation returns real metrics."""
    res = client.get("/api/v1/analytics/evaluation", headers={"Authorization": f"Bearer {doctor_token}"})
    assert res.status_code == 200
    data = res.json()
    assert "total_cases_evaluated" in data
    assert "word_error_rate_wer_pct" in data
    assert "fact_coverage_pct" in data
    assert "unsupported_claim_rate_pct" in data
    assert "ambiguous_item_flag_rate_pct" in data
    assert "environment" in data


def test_stage_d_analytics_endpoint_unauthorized():
    """Verify unauthenticated request to /api/v1/analytics/evaluation is rejected with 401."""
    res = client.get("/api/v1/analytics/evaluation")
    assert res.status_code == 401
