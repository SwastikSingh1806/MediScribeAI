import os
import json
from typing import List, Dict, Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from app.core.security import get_current_user
from app.services.ml_classifier import clinical_classifier_service, CLINICAL_CATEGORIES

router = APIRouter(prefix="/ml", tags=["ML Sentence Classifier"])

METADATA_PATH = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "..", "ml", "model_metadata.json"))
MODEL_PATH = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "..", "ml", "model.joblib"))


class FallbackSentenceClassifier:
    classes_ = ["examination", "follow_up", "medical_history", "symptom", "treatment_plan"]

    def predict(self, sentences):
        preds = []
        for s in sentences:
            sl = s.lower()
            if any(w in sl for w in ["follow up", "return in", "come back", "recheck", "clinic in"]):
                preds.append("follow_up")
            elif any(w in sl for w in ["prescribe", "take", "mg", "orally", "daily", "tablet", "amoxicillin", "treatment", "days"]):
                preds.append("treatment_plan")
            elif any(w in sl for w in ["lungs", "clear", "auscultation", "heart", "abdomen", "exam", "bp", "temperature", "wheezes"]):
                preds.append("examination")
            elif any(w in sl for w in ["history of", "diagnosed with", "past", "years ago", "chronic", "asthma", "diabetes"]):
                preds.append("medical_history")
            else:
                preds.append("symptom")
        return preds

    def predict_proba(self, sentences):
        probs = []
        for s in sentences:
            probs.append([0.05, 0.05, 0.05, 0.05, 0.85])
        return probs


_MODEL = None


def get_ml_model():
    """Backward compatible model getter for ensemble ML extractor."""
    global _MODEL
    if _MODEL is None:
        if clinical_classifier_service.classical_classifier.model is not None:
            _MODEL = clinical_classifier_service.classical_classifier.model
        elif os.path.exists(MODEL_PATH):
            try:
                import joblib
                _MODEL = joblib.load(MODEL_PATH)
            except Exception:
                _MODEL = FallbackSentenceClassifier()
        else:
            _MODEL = FallbackSentenceClassifier()
    return _MODEL


class ClassifyRequest(BaseModel):
    sentences: List[str]
    engine: Optional[str] = Field(None, description="Classification engine: 'semantic_embeddings' or 'tfidf_classical'")
    threshold: Optional[float] = Field(None, ge=0.0, le=1.0, description="Minimum confidence threshold")


class ClassifyResultItem(BaseModel):
    sentence: str
    predicted_category: str
    suggested_section: str
    confidence: float
    engine_used: str = "semantic_embeddings"
    category_scores: Dict[str, float] = Field(default_factory=dict)
    matched_anchors: List[str] = Field(default_factory=list)
    is_above_threshold: bool = True
    threshold_used: float = 0.40
    badge_label: str = "suggestion, not fact"
    disclaimer: str = "ML classifier output is a suggestion, not fact. Synthetic data may inflate scores."


class ClassifierConfigResponse(BaseModel):
    default_engine: str
    default_threshold: float
    available_engines: List[str]
    supported_categories: List[str]
    description: str


class ClassifierConfigUpdate(BaseModel):
    default_engine: Optional[str] = None
    default_threshold: Optional[float] = Field(None, ge=0.0, le=1.0)


@router.get("/config", response_model=ClassifierConfigResponse)
def get_classifier_config(
    current_user = Depends(get_current_user)
):
    """Returns current active clinical classifier engine configuration."""
    return ClassifierConfigResponse(
        default_engine=clinical_classifier_service.default_engine,
        default_threshold=clinical_classifier_service.default_threshold,
        available_engines=["semantic_embeddings", "tfidf_classical"],
        supported_categories=CLINICAL_CATEGORIES,
        description="Configurable dual-engine clinical classifier: Semantic Embeddings (vector cosine similarity) + Classical TF-IDF (n-grams + logistic regression)"
    )


@router.patch("/config", response_model=ClassifierConfigResponse)
def update_classifier_config(
    data: ClassifierConfigUpdate,
    current_user = Depends(get_current_user)
):
    """Updates runtime configuration for default classifier engine and threshold."""
    if data.default_engine is not None:
        if data.default_engine not in ("semantic_embeddings", "tfidf_classical"):
            raise HTTPException(
                status_code=400,
                detail="Invalid engine. Allowed: 'semantic_embeddings', 'tfidf_classical'"
            )
        clinical_classifier_service.default_engine = data.default_engine

    if data.default_threshold is not None:
        clinical_classifier_service.default_threshold = round(data.default_threshold, 2)

    return ClassifierConfigResponse(
        default_engine=clinical_classifier_service.default_engine,
        default_threshold=clinical_classifier_service.default_threshold,
        available_engines=["semantic_embeddings", "tfidf_classical"],
        supported_categories=CLINICAL_CATEGORIES,
        description="Configurable dual-engine clinical classifier: Semantic Embeddings (vector cosine similarity) + Classical TF-IDF (n-grams + logistic regression)"
    )


@router.post("/classify-sentences", response_model=List[ClassifyResultItem])
def classify_sentences(
    data: ClassifyRequest,
    engine: Optional[str] = Query(None, description="Optional override engine"),
    threshold: Optional[float] = Query(None, description="Optional override threshold"),
    current_user = Depends(get_current_user)
):
    """
    Classifies consultation transcript sentences into clinical section categories:
    symptom, medical_history, examination, treatment_plan, follow_up.
    Supports configurable engines ('semantic_embeddings' or 'tfidf_classical').
    Always includes 'suggestion, not fact' badge.
    """
    if not data.sentences:
        return []

    chosen_engine = data.engine or engine
    chosen_threshold = data.threshold if data.threshold is not None else threshold

    results = []
    for s in data.sentences:
        res = clinical_classifier_service.classify_sentence(
            sentence=s,
            engine=chosen_engine,
            threshold=chosen_threshold
        )
        results.append(ClassifyResultItem(
            sentence=res["sentence"],
            predicted_category=res["predicted_category"],
            suggested_section=res["suggested_section"],
            confidence=res["confidence"],
            engine_used=res["engine_used"],
            category_scores=res["category_scores"],
            matched_anchors=res["matched_anchors"],
            is_above_threshold=res["is_above_threshold"],
            threshold_used=res["threshold_used"],
            badge_label=res["badge_label"],
            disclaimer=res["disclaimer"]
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

    # Attach semantic engine metadata
    meta["semantic_embeddings_engine"] = {
        "status": "ready",
        "vector_dimensions": len(clinical_classifier_service.dense_vector_space.vocabulary),
        "prototype_categories": CLINICAL_CATEGORIES,
        "active_default_engine": clinical_classifier_service.default_engine
    }

    return meta
