import os
import joblib
from typing import List, Dict, Any
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from app.core.security import get_current_user

router = APIRouter(prefix="/ml", tags=["ML Classifier"])

MODEL_PATH = os.path.join(os.path.dirname(__file__), "../../../ml/model.joblib")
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
    confidence: float


@router.post("/classify-sentences", response_model=List[ClassifyResultItem])
def classify_sentences(
    data: ClassifyRequest,
    current_user = Depends(get_current_user)
):
    model = get_ml_model()
    if not model:
        raise HTTPException(status_code=500, detail="ML model not found. Please train model first.")

    predictions = model.predict(data.sentences)
    probs = model.predict_proba(data.sentences)

    results = []
    for s, pred, prob in zip(data.sentences, predictions, probs):
        conf = float(max(prob))
        results.append(ClassifyResultItem(
            sentence=s,
            predicted_category=pred,
            confidence=round(conf, 3)
        ))

    return results
