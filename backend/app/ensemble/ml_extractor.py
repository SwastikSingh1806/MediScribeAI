import os
import re
import logging
from typing import List, Dict, Any, Optional, Tuple

from app.ensemble.candidate import Candidate
from app.ensemble.base import BaseExtractor
from app.api.ml_classifier import get_ml_model

logger = logging.getLogger("mediscribe.ensemble.ml")


class MLExtractor(BaseExtractor):
    """
    Classical Machine Learning Clinical Entity Tagger.
    Uses TF-IDF feature extraction with scikit-learn classification to classify
    segment clinical intents and extract candidate entities with posterior probability scores.
    """
    CATEGORY_KIND_MAP = {
        "symptom": "symptom",
        "chief_complaint": "symptom",
        "medical_history": "symptom",
        "history": "symptom",
        "allergy": "allergy",
        "medication": "medicine",
        "prescription": "medicine",
        "examination": "finding",
        "finding": "finding",
        "treatment_plan": "plan",
        "plan": "plan",
        "treatment": "plan",
        "follow_up": "follow_up"
    }

    def __init__(self, name: str = "ml_extractor", version: str = "1.0.0", weight: float = 0.8):
        super().__init__(name=name, version=version, weight=weight)
        self.model = get_ml_model()

    def _extract_entities_from_text(self, text: str, category: str) -> List[Tuple[str, str, Optional[str], str]]:
        """
        Extracts matched entity phrase, verbatim quote, optional dose, and specific kind for an ML segment.
        """
        results = []
        lower = text.lower()

        if category in ("symptom", "chief_complaint", "medical_history", "history"):
            symptom_patterns = [
                r"\b(sore throat|nasal congestion|chest pain|dry cough|cough|fever|headache|fatigue|knee pain|joint locking|stiffness|palpitations|rash|wheezing|ear pain|sinus pressure|epigastric burning|bloating|dyspnea|exertional dyspnea|orthopnea|resting tremor|tremor|pruritus|vertigo|photophobia|dysuria|hematuria|paresthesias|tinnitus|somnolence|myalgias)\b"
            ]
            for pat in symptom_patterns:
                for m in re.finditer(pat, lower):
                    results.append((m.group(1).title(), text[m.start():m.end()], None, "symptom"))

        elif category == "allergy":
            allergy_match = re.search(r"\b(?:allergic to|allergy to|hives from)\s+([a-zA-Z]+)\b", lower)
            if allergy_match:
                start = allergy_match.start(1)
                end = allergy_match.end(1)
                results.append((allergy_match.group(1).title(), text[start:end], None, "allergy"))

        elif category in ("medication", "prescription"):
            med_patterns = [
                r"\b(amoxicillin|augmentin|azithromycin|ciprofloxacin|dextromethorphan|ibuprofen|paracetamol|metformin|lisinopril|naproxen|cetirizine|prednisone|albuterol|pantoprazole|rosuvastatin|atorvastatin|levothyroxine|sertraline|escitalopram|telmisartan|empagliflozin|clindamycin|spironolactone|furosemide|diltiazem|glimepiride|allopurinol|ondansetron)\b"
            ]
            for pat in med_patterns:
                for m in re.finditer(pat, lower):
                    med_name = m.group(1).title()
                    quote = text[m.start():m.end()]
                    dose_m = re.search(rf"\b(\d+(?:\.\d+)?\s*(?:mg|ml|mcg|g))\b", text, re.IGNORECASE)
                    dose = dose_m.group(1) if dose_m else None
                    results.append((med_name, quote, dose, "medicine"))

        elif category in ("examination", "finding"):
            finding_patterns = [
                r"\b(lungs sound clear bilaterally|lungs sound clear|heart sounds normal s1 and s2|erythematous|no facial swelling|normoactive bowel sounds|vesicular breath sounds|crepitus)\b"
            ]
            for pat in finding_patterns:
                for m in re.finditer(pat, lower):
                    results.append((m.group(1).capitalize(), text[m.start():m.end()], None, "finding"))

        elif category in ("plan", "treatment", "treatment_plan", "follow_up"):
            plan_patterns = [
                r"\b(rest and hydration|drink warm liquids|supportive care|return if symptoms worsen|follow up in 2 weeks|dash diet|sodium restriction)\b"
            ]
            for pat in plan_patterns:
                for m in re.finditer(pat, lower):
                    results.append((m.group(1).capitalize(), text[m.start():m.end()], None, "plan"))

            # Also check if prescriptions are mentioned in treatment plan segments
            med_patterns = [
                r"\b(amoxicillin|augmentin|azithromycin|ciprofloxacin|dextromethorphan|ibuprofen|paracetamol|metformin|lisinopril|naproxen|cetirizine|prednisone|albuterol|pantoprazole|rosuvastatin|atorvastatin|levothyroxine|sertraline|escitalopram|telmisartan|empagliflozin|clindamycin|spironolactone|furosemide|diltiazem|glimepiride|allopurinol|ondansetron)\b"
            ]
            for pat in med_patterns:
                for m in re.finditer(pat, lower):
                    med_name = m.group(1).title()
                    quote = text[m.start():m.end()]
                    dose_m = re.search(rf"\b(\d+(?:\.\d+)?\s*(?:mg|ml|mcg|g))\b", text, re.IGNORECASE)
                    dose = dose_m.group(1) if dose_m else None
                    results.append((med_name, quote, dose, "medicine"))

        return results

    def _extract_internal(self, segments: List[Dict[str, Any]]) -> List[Candidate]:
        candidates: List[Candidate] = []
        valid_segs = [(s, s.get("text", "").strip()) for s in segments if s.get("text", "").strip()]
        if not valid_segs:
            return []

        texts = [item[1] for item in valid_segs]
        preds = self.model.predict(texts)
        probs = self.model.predict_proba(texts) if hasattr(self.model, "predict_proba") else None

        for idx, (seg, text) in enumerate(valid_segs):
            seg_id = str(seg.get("id", "seg-unknown"))
            speaker = seg.get("speaker", "unknown")

            pred_category = preds[idx].lower()
            confidence = float(max(probs[idx])) if (probs is not None and len(probs) > idx) else 0.85

            # Detect negation
            negated = False
            if re.search(r"\b(no|denies|denied|without|negative for)\b", text.lower()):
                negated = True

            extracted_items = self._extract_entities_from_text(text, pred_category)
            for val, quote, dose, kind in extracted_items:
                candidates.append(Candidate(
                    kind=kind,  # type: ignore
                    value=val,
                    segment_id=seg_id,
                    exact_quote=quote,
                    confidence=round(min(0.95, max(0.40, confidence)), 2),
                    source=self.name,
                    speaker=speaker,
                    negated=negated,
                    dose=dose,
                    route="Oral" if kind == "medicine" else None
                ))

        return candidates
