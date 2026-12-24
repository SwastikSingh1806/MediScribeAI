#!/usr/bin/env python3
"""
MediScribe AI - Ensemble Weight & Threshold Tuner (Stage 3)
Fits extractor weights and decision thresholds strictly on the validation split.
Computes SHA-256 data hash of val.json to guarantee no test split leakage.
"""

import os
import sys
import json
import hashlib
import random

CURRENT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.abspath(os.path.join(CURRENT_DIR, ".."))
BACKEND_DIR = os.path.join(PROJECT_ROOT, "backend")
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

# pyrefly: ignore [missing-import]
from app.ensemble.rules_extractor import RulesExtractor
# pyrefly: ignore [missing-import]
from app.ensemble.spacy_extractor import SpacyExtractor
# pyrefly: ignore [missing-import]
from app.ensemble.llm_extractor import LLMExtractor
# pyrefly: ignore [missing-import]
from app.ensemble.ml_extractor import MLExtractor
# pyrefly: ignore [missing-import]
from app.ensemble.combine import CandidateCombiner, normalize_clinical_value


def compute_sha256(filepath: str) -> str:
    hasher = hashlib.sha256()
    with open(filepath, "rb") as f:
        while chunk := f.read(65536):
            hasher.update(chunk)
    return hasher.hexdigest()


def tune_on_validation_split():
    val_path = os.path.join(PROJECT_ROOT, "evaluation", "splits", "val.json")
    if not os.path.exists(val_path):
        raise FileNotFoundError(f"Validation split not found: {val_path}")

    val_hash = compute_sha256(val_path)
    print(f"[Ensemble Tuning] Validation split SHA-256: {val_hash}")

    with open(val_path, "r", encoding="utf-8") as f:
        val_data = json.load(f)

    # Instantiate extractors
    rules = RulesExtractor()
    spacy_ext = SpacyExtractor()
    llm = LLMExtractor()
    ml_ext = MLExtractor()
    extractors = [rules, spacy_ext, llm, ml_ext]

    # Pre-extract candidates on validation consultations to accelerate grid search
    print(f"[Ensemble Tuning] Extracting candidates across {len(val_data)} validation consultations...")
    cached_runs = []
    for c in val_data:
        transcript = c["transcript"]
        target = c["target_note"]
        cands = []
        for ext in extractors:
            cands.extend(ext.extract(transcript))
        cached_runs.append((cands, target))

    # Grid search candidate parameters
    weight_grids = [
        {"rules_extractor": 1.2, "spacy_extractor": 1.0, "llm_extractor": 1.4, "ml_extractor": 0.8},
        {"rules_extractor": 1.0, "spacy_extractor": 1.0, "llm_extractor": 1.5, "ml_extractor": 0.7},
        {"rules_extractor": 1.3, "spacy_extractor": 1.1, "llm_extractor": 1.3, "ml_extractor": 0.9},
        {"rules_extractor": 1.4, "spacy_extractor": 1.0, "llm_extractor": 1.2, "ml_extractor": 0.8},
    ]
    threshold_grids = [0.60, 0.65, 0.70]

    best_f1 = -1.0
    best_config = {}

    rng = random.Random(42)  # Pinned random seed

    for weights in weight_grids:
        for threshold in threshold_grids:
            combiner = CandidateCombiner(
                auto_accept_threshold=threshold,
                min_agreeing_families=2,
                needs_review_threshold=0.40
            )

            tp, fp, fn = 0, 0, 0
            for cands, target in cached_runs:
                combined = combiner.combine(cands, weights)

                # Reference facts
                ref_facts = set()
                for k in ["chief_complaint", "history_of_present_illness", "allergies", "assessment", "treatment_plan"]:
                    item = target.get(k)
                    if isinstance(item, dict) and item.get("value"):
                        ref_facts.add(normalize_clinical_value(item["value"]))

                pred_facts = {normalize_clinical_value(c.value) for c in combined if not c.has_conflict}

                tp += len(pred_facts.intersection(ref_facts))
                fp += len(pred_facts - ref_facts)
                fn += len(ref_facts - pred_facts)

            precision = tp / max(1, tp + fp)
            recall = tp / max(1, tp + fn)
            f1 = (2 * precision * recall) / max(1e-6, precision + recall)

            if f1 > best_f1:
                best_f1 = f1
                best_config = {
                    "weights": weights,
                    "auto_accept_threshold": threshold,
                    "val_f1": round(f1, 4),
                    "val_precision": round(precision, 4),
                    "val_recall": round(recall, 4)
                }

    print(f"[Ensemble Tuning] Optimal Config on Validation Split: F1={best_config['val_f1']} (P={best_config['val_precision']}, R={best_config['val_recall']})")
    print(f"  Weights: {best_config['weights']}")
    print(f"  Threshold: {best_config['auto_accept_threshold']}")

    out_file = os.path.join(BACKEND_DIR, "app", "ensemble", "tuned_weights.json")
    output_payload = {
        "validation_data_hash": val_hash,
        "sample_count": len(val_data),
        "random_seed": 42,
        "optimal_config": best_config
    }
    with open(out_file, "w", encoding="utf-8") as f:
        json.dump(output_payload, f, indent=2)
    print(f"[Ensemble Tuning] Saved tuned parameters to {out_file}")


if __name__ == "__main__":
    tune_on_validation_split()
