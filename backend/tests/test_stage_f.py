import os
import sys
import csv
import json
import hashlib
import pytest
from fastapi.testclient import TestClient

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
if REPO_ROOT not in sys.path:
    sys.path.insert(0, REPO_ROOT)

from app.main import app

client = TestClient(app)


def test_stage_f_dataset_size_and_splits():
    """Verify dataset contains >= 300 sentences, fixed train/val/test splits, and labelling guide."""
    data_dir = os.path.join(REPO_ROOT, "ml", "data")
    full_csv = os.path.join(data_dir, "clinical_sentences.csv")
    train_csv = os.path.join(data_dir, "train.csv")
    val_csv = os.path.join(data_dir, "val.csv")
    test_csv = os.path.join(data_dir, "test.csv")
    guide_md = os.path.join(data_dir, "labelling_guide.md")

    assert os.path.exists(full_csv), "clinical_sentences.csv must exist"
    assert os.path.exists(train_csv), "train.csv must exist"
    assert os.path.exists(val_csv), "val.csv must exist"
    assert os.path.exists(test_csv), "test.csv must exist"
    assert os.path.exists(guide_md), "labelling_guide.md must exist"

    def read_rows(path):
        with open(path, "r", encoding="utf-8") as f:
            return list(csv.DictReader(f))

    full_rows = read_rows(full_csv)
    train_rows = read_rows(train_csv)
    val_rows = read_rows(val_csv)
    test_rows = read_rows(test_csv)

    assert len(full_rows) >= 300, f"Expected >= 300 samples, got {len(full_rows)}"
    assert len(train_rows) + len(val_rows) + len(test_rows) == len(full_rows)

    # Verify classes
    classes = set(r["label"] for r in full_rows)
    expected_classes = {"symptom", "medical_history", "examination", "treatment_plan", "follow_up"}
    assert classes == expected_classes


def test_stage_f_model_metadata_sha256():
    """Verify saved model metadata contains exact training data SHA-256 and hyperparameters."""
    ml_dir = os.path.join(REPO_ROOT, "ml")
    model_path = os.path.join(ml_dir, "model.joblib")
    meta_path = os.path.join(ml_dir, "model_metadata.json")

    assert os.path.exists(model_path), "model.joblib must exist"
    assert os.path.exists(meta_path), "model_metadata.json must exist"

    with open(meta_path, "r", encoding="utf-8") as f:
        meta = json.load(f)

    # Check SHA-256 matches train.csv
    train_csv = os.path.join(ml_dir, "data", "train.csv")
    with open(train_csv, "rb") as f:
        actual_sha = hashlib.sha256(f.read()).hexdigest()

    assert meta["training_data_sha256"] == actual_sha
    assert meta["random_seed"] == 42
    assert "test_accuracy_pct" in meta
    assert "test_macro_f1_pct" in meta
    assert "cv_5fold_macro_f1_mean_pct" in meta
    assert meta["cv_5fold_macro_f1_mean_pct"] > 80.0
    assert "disclaimer" in meta


def test_stage_f_classifier_report_documentation():
    """Verify docs/classifier_report.md exists with required tables, metrics, and misclassified analysis."""
    docs_dir = os.path.join(REPO_ROOT, "docs")
    report_path = os.path.join(docs_dir, "classifier_report.md")
    metrics_path = os.path.join(docs_dir, "classifier_metrics.json")

    assert os.path.exists(report_path), "classifier_report.md must exist"
    assert os.path.exists(metrics_path), "classifier_metrics.json must exist"

    with open(report_path, "r", encoding="utf-8") as f:
        report_text = f.read()

    assert "Confusion Matrix" in report_text
    assert "5-Fold Cross-Validation Analysis" in report_text
    assert "Neural Network (TF-IDF + MLPClassifier)" in report_text
    assert "Borderline / Misclassified Sentence Analysis" in report_text
    assert "suggestion, not fact" in report_text


def test_stage_f_classification_endpoint_with_badge(client, doctor_token):
    """Verify API endpoint classifies sentences and attaches 'suggestion, not fact' badge."""
    headers = {"Authorization": f"Bearer {doctor_token}"}
    payload = {
        "sentences": [
            "Patient complains of sharp chest tightness on exertion.",
            "Lungs are clear to auscultation bilaterally with no wheezes.",
            "Prescribe Amoxicillin 500mg orally three times daily for seven days.",
            "Follow up in clinic in two weeks for blood pressure recheck."
        ]
    }
    res = client.post("/api/v1/ml/classify-sentences", headers=headers, json=payload)
    assert res.status_code == 200
    results = res.json()
    assert len(results) == 4

    for item in results:
        assert "sentence" in item
        assert "predicted_category" in item
        assert "confidence" in item
        assert item["badge_label"] == "suggestion, not fact"
        assert "suggestion, not fact" in item["disclaimer"].lower()

    # Check categories
    cats = [item["predicted_category"] for item in results]
    assert "symptom" in cats
    assert "examination" in cats
    assert "treatment_plan" in cats
    assert "follow_up" in cats


def test_stage_f_model_info_endpoint(client, doctor_token):
    """Verify GET /api/v1/ml/model-info returns training metadata."""
    headers = {"Authorization": f"Bearer {doctor_token}"}
    res = client.get("/api/v1/ml/model-info", headers=headers)
    assert res.status_code == 200
    data = res.json()
    assert "model_architecture" in data
    assert "training_data_sha256" in data
    assert "classes" in data
    assert "test_accuracy_pct" in data
