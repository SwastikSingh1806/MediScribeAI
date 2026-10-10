import os
import json
import joblib
from typing import List, Dict, Any, Optional
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from app.core.security import get_current_user

router = APIRouter(prefix="/ml", tags=["ML Sentence Classifier"])

MODEL_PATH = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "..", "ml", "model.joblib"))
METADATA_PATH = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "..", "ml", "model_metadata.json"))
_MODEL = None


def get_ml_model():
    global _MODEL
    if _MODEL is None:
        if os.path.exists(MODEL_PATH):
            _MODEL = joblib.load(MODEL_PATH)
    return _MODEL


class ClassifyRequest(BaseModel):
    sentences: List[str]


class ClassifyResultItem(BaseModel):
    sentence: str
    predicted_category: str
    suggested_section: str
    confidence: float
    badge_label: str = "suggestion, not fact"
    disclaimer: str = "ML classifier output is a suggestion, not fact. Synthetic data may inflate scores."


@router.post("/classify-sentences", response_model=List[ClassifyResultItem])
def classify_sentences(
    data: ClassifyRequest,
    current_user = Depends(get_current_user)
):
    """
    Classifies consultation transcript sentences into clinical section categories:
    symptom, medical_history, examination, treatment_plan, follow_up.
    Always includes 'suggestion, not fact' badge.
    """
    if not data.sentences:
        return []

    model = get_ml_model()
    if not model:
        raise HTTPException(
            status_code=503,
            detail="ML classifier model not found. Run scripts/train_classifier.ps1 first."
        )

    predictions = model.predict(data.sentences)
    probs = model.predict_proba(data.sentences)

    results = []
    for s, pred, prob in zip(data.sentences, predictions, probs):
        conf = float(max(prob))
        results.append(ClassifyResultItem(
            sentence=s,
            predicted_category=pred,
            suggested_section=pred.replace("_", " ").title(),
            confidence=round(conf, 3),
            badge_label="suggestion, not fact",
            disclaimer="ML classifier output is a suggestion, not fact. Synthetic data may inflate scores."
        ))

    return results


@router.get("/model-info")
def get_model_info(
    current_user = Depends(get_current_user)
):
    """Returns training metadata, hyperparameters, and accuracy metrics for the active ML model."""
    if not os.path.exists(METADATA_PATH):
        raise HTTPException(status_code=404, detail="Model metadata not found. Train model first.")

    with open(METADATA_PATH, "r", encoding="utf-8") as f:
        meta = json.load(f)

    return meta
