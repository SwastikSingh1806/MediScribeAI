"""
Tests for:
1. Configurable Clinical ML Sentence Classifier (Dense Semantic Embeddings vs. Classical TF-IDF)
2. Configurable Human-in-the-Loop (HITL) Active Learning & DPO Dataset Logging Pipeline
"""

import pytest


def test_classifier_config_get_and_patch(client, doctor_token):
    headers = {"Authorization": f"Bearer {doctor_token}"}
    
    # 1. GET config
    res = client.get("/api/v1/ml/config", headers=headers)
    assert res.status_code == 200
    data = res.json()
    assert "default_engine" in data
    assert "semantic_embeddings" in data["available_engines"]
    assert "tfidf_classical" in data["available_engines"]
    assert "symptom" in data["supported_categories"]

    # 2. PATCH config to change default engine
    patch_res = client.patch(
        "/api/v1/ml/config",
        headers=headers,
        json={"default_engine": "tfidf_classical", "default_threshold": 0.55}
    )
    assert patch_res.status_code == 200
    patched_data = patch_res.json()
    assert patched_data["default_engine"] == "tfidf_classical"
    assert patched_data["default_threshold"] == 0.55

    # 3. Reset back to semantic_embeddings
    client.patch(
        "/api/v1/ml/config",
        headers=headers,
        json={"default_engine": "semantic_embeddings", "default_threshold": 0.40}
    )


def test_classify_sentences_with_semantic_embeddings(client, doctor_token):
    headers = {"Authorization": f"Bearer {doctor_token}"}
    payload = {
        "sentences": [
            "Prescribe Amoxicillin 500mg BID orally for 7 days",
            "Lungs clear to auscultation bilaterally without wheezes"
        ],
        "engine": "semantic_embeddings",
        "threshold": 0.35
    }
    res = client.post("/api/v1/ml/classify-sentences", headers=headers, json=payload)
    assert res.status_code == 200
    results = res.json()
    assert len(results) == 2

    # Item 1: Prescription -> treatment_plan
    item1 = results[0]
    assert item1["predicted_category"] == "treatment_plan"
    assert item1["engine_used"] == "semantic_embeddings"
    assert item1["confidence"] > 0.35
    assert len(item1["matched_anchors"]) > 0
    assert "treatment_plan" in item1["category_scores"]

    # Item 2: Physical exam -> examination
    item2 = results[1]
    assert item2["predicted_category"] == "examination"
    assert item2["engine_used"] == "semantic_embeddings"
    assert item2["confidence"] > 0.35


def test_classify_sentences_with_classical_tfidf(client, doctor_token):
    headers = {"Authorization": f"Bearer {doctor_token}"}
    payload = {
        "sentences": [
            "Patient has a chronic history of hypertension and asthma"
        ],
        "engine": "tfidf_classical",
        "threshold": 0.30
    }
    res = client.post("/api/v1/ml/classify-sentences", headers=headers, json=payload)
    assert res.status_code == 200
    results = res.json()
    assert len(results) == 1
    assert results[0]["predicted_category"] == "medical_history"
    assert results[0]["engine_used"] == "tfidf_classical"


def test_active_learning_stats_and_config(client, doctor_token):
    headers = {"Authorization": f"Bearer {doctor_token}"}

    # 1. GET stats
    res = client.get("/api/v1/analytics/active-learning/stats", headers=headers)
    assert res.status_code == 200
    data = res.json()
    assert "total_feedback_samples" in data
    assert "config" in data
    assert data["config"]["enabled"] is True

    # 2. PATCH config
    patch_res = client.patch(
        "/api/v1/analytics/active-learning/config",
        headers=headers,
        json={"enabled": True, "min_edit_ratio": 0.05}
    )
    assert patch_res.status_code == 200
    patched_data = patch_res.json()
    assert patched_data["config"]["min_edit_ratio"] == 0.05


def test_active_learning_simulate_diff(client, doctor_token):
    headers = {"Authorization": f"Bearer {doctor_token}"}
    payload = {
        "draft_text": "Prescribe Amoxicillin 250mg once daily for 5 days",
        "approved_text": "Prescribe Amoxicillin 500mg twice daily with meals for 7 days"
    }
    res = client.post("/api/v1/analytics/active-learning/simulate-diff", headers=headers, json=payload)
    assert res.status_code == 200
    data = res.json()
    assert "metrics" in data
    assert data["metrics"]["levenshtein_distance"] > 0
    assert data["metrics"]["edit_ratio"] > 0
    assert "500mg" in data["metrics"]["added_tokens"]
    assert "250mg" in data["metrics"]["removed_tokens"]
    assert data["simulated_dpo_sample"]["chosen"] == payload["approved_text"]
    assert data["simulated_dpo_sample"]["rejected"] == payload["draft_text"]


def test_active_learning_export_dpo(client, doctor_token):
    headers = {"Authorization": f"Bearer {doctor_token}"}
    res = client.get("/api/v1/analytics/active-learning/export", headers=headers)
    assert res.status_code == 200
    assert "Content-Disposition" in res.headers
    assert "mediscribe_dpo_dataset.jsonl" in res.headers["Content-Disposition"]
