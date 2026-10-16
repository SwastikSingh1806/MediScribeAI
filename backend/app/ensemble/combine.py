import re
from dataclasses import dataclass, field
from typing import List, Dict, Any, Optional, Set, Tuple, Literal

from app.ensemble.candidate import Candidate, CandidateKind, SpeakerRole
from app.ensemble.calibrate import get_confidence_calibrator

DecisionType = Literal["auto_accepted_draft", "needs_review", "rejected"]


@dataclass
class CombinedCandidate:
    """
    Consolidated clinical item produced by merging candidate extractions from multiple algorithms.
    Carries full agreement provenance, calibrated confidence, conflict diagnostics, and review decision.
    """
    kind: CandidateKind
    value: str
    segment_id: str
    exact_quote: str
    weighted_score: float
    calibrated_confidence: float
    agreeing_sources: List[str] = field(default_factory=list)
    disagreeing_sources: List[str] = field(default_factory=list)
    family_count: int = 0
    decision: DecisionType = "needs_review"
    has_conflict: bool = False
    conflict_reason: Optional[str] = None
    speaker: SpeakerRole = "unknown"
    negated: bool = False
    status: str = "observed"
    dose: Optional[str] = None
    frequency: Optional[str] = None
    route: Optional[str] = None
    provenance: Dict[str, Any] = field(default_factory=dict)


def normalize_clinical_value(val: str) -> str:
    """Normalizes string value for grouping across diverse algorithmic outputs."""
    v = val.lower().strip()
    v = re.sub(r"[^\w\s]", "", v)
    v = re.sub(r"\s+", " ", v)
    # Common clinical term normalizations
    synonyms = {
        "coughing": "cough",
        "dry hacking cough": "dry cough",
        "throat pain": "sore throat",
        "head pain": "headache",
        "lungs clear": "lungs sound clear",
        "lungs clear bilaterally": "lungs sound clear bilaterally"
    }
    return synonyms.get(v, v)


class CandidateCombiner:
    """
    Combines diverse algorithmic extractions:
    1. Groups candidate items by (kind, normalized_value, segment_id).
    2. Calibrates raw confidences using validation-fitted Platt scaling.
    3. Computes weighted agreement scores across active algorithms.
    4. Detects negation and speaker role conflicts, demoting to 'uncertain'.
    5. Applies configurable decision rules ('auto_accepted_draft' vs 'needs_review').
    """
    def __init__(
        self,
        auto_accept_threshold: float = 0.65,
        min_agreeing_families: int = 2,
        needs_review_threshold: float = 0.40
    ):
        self.auto_accept_threshold = auto_accept_threshold
        self.min_agreeing_families = min_agreeing_families
        self.needs_review_threshold = needs_review_threshold
        self.calibrator = get_confidence_calibrator()

    def combine(
        self,
        candidates: List[Candidate],
        active_extractors_weights: Optional[Dict[str, float]] = None,
        weights: Optional[Dict[str, float]] = None
    ) -> List[CombinedCandidate]:
        if not candidates:
            return []

        active_weights = active_extractors_weights or weights or {"rules_extractor": 1.2, "spacy_extractor": 1.0, "llm_extractor": 1.4, "ml_extractor": 0.8}
        all_active_sources = set(active_weights.keys())
        total_possible_weight = sum(active_weights.values()) or 1.0

        # Group candidates by key: (kind, normalized_value, segment_id)
        groups: Dict[Tuple[str, str, str], List[Candidate]] = {}
        for c in candidates:
            norm_val = normalize_clinical_value(c.value)
            key = (c.kind, norm_val, c.segment_id)
            if key not in groups:
                groups[key] = []
            groups[key].append(c)

        combined_results: List[CombinedCandidate] = []

        for (kind, norm_val, seg_id), group_items in groups.items():
            agreeing_sources = list({item.source for item in group_items})
            disagreeing_sources = list(all_active_sources - set(agreeing_sources))
            family_count = len(agreeing_sources)

            # Compute calibrated weighted score
            weighted_calibrated_sum = 0.0
            raw_conf_sum = 0.0
            for item in group_items:
                w = active_weights.get(item.source, 1.0)
                cal_conf = self.calibrator.calibrate(item.source, item.confidence)
                weighted_calibrated_sum += w * cal_conf
                raw_conf_sum += item.confidence

            weighted_score = round(weighted_calibrated_sum / total_possible_weight, 4)
            avg_calibrated_conf = round(weighted_calibrated_sum / sum(active_weights.get(s, 1.0) for s in agreeing_sources), 4)

            # Conflict Detection 1: Negation Disagreement
            negated_votes = [item.negated for item in group_items]
            has_negation_conflict = (True in negated_votes) and (False in negated_votes)

            # Conflict Detection 2: Speaker Disagreement
            speaker_votes = [item.speaker for item in group_items if item.speaker != "unknown"]
            has_speaker_conflict = len(set(speaker_votes)) > 1

            has_conflict = has_negation_conflict or has_speaker_conflict
            conflict_reason = None
            if has_negation_conflict:
                conflict_reason = "Negation conflict: algorithms disagree on whether finding is affirmed or negated"
            elif has_speaker_conflict:
                conflict_reason = f"Speaker attribution conflict: algorithms disagree on speaker ({set(speaker_votes)})"

            # Resolve canonical representation
            # Pick longest exact quote
            canonical_quote = max(group_items, key=lambda x: len(x.exact_quote)).exact_quote
            canonical_value = max(group_items, key=lambda x: len(x.value)).value

            # If conflict, default status to 'uncertain' and negate flag conservatively
            is_negated = any(item.negated for item in group_items)
            speaker: SpeakerRole = group_items[0].speaker
            if speaker_votes:
                # Doctor priority if stated
                speaker = "doctor" if "doctor" in speaker_votes else speaker_votes[0]

            # Determine clinical status
            if has_conflict:
                status = "uncertain"
            elif kind == "allergy":
                status = "reported"  # Patient-reported allergies are never auto-confirmed
            elif speaker == "doctor":
                status = "stated_by_doctor"
            elif speaker == "patient":
                status = "reported"
            else:
                status = "observed"

            # Parse dosage attributes if medicine
            dose = next((item.dose for item in group_items if item.dose), None)
            freq = next((item.frequency for item in group_items if item.frequency), None)
            route = next((item.route for item in group_items if item.route), None)

            # Decision Logic:
            # auto_accepted_draft: score >= threshold AND >= 2 distinct algorithm families agree AND no conflict
            # needs_review: single source, low score, or conflict present
            if (
                not has_conflict
                and weighted_score >= self.auto_accept_threshold
                and family_count >= self.min_agreeing_families
            ):
                decision = "auto_accepted_draft"
            else:
                decision = "needs_review"

            provenance = {
                "agreeing_sources": agreeing_sources,
                "disagreeing_sources": disagreeing_sources,
                "weights_used": {s: active_weights.get(s, 1.0) for s in agreeing_sources},
                "raw_confidences": {item.source: item.confidence for item in group_items},
                "family_count": family_count,
                "weighted_score": weighted_score,
                "has_conflict": has_conflict,
                "conflict_reason": conflict_reason
            }

            combined_results.append(CombinedCandidate(
                kind=kind,  # type: ignore
                value=canonical_value,
                segment_id=seg_id,
                exact_quote=canonical_quote,
                weighted_score=weighted_score,
                calibrated_confidence=avg_calibrated_conf,
                agreeing_sources=agreeing_sources,
                disagreeing_sources=disagreeing_sources,
                family_count=family_count,
                decision=decision,
                has_conflict=has_conflict,
                conflict_reason=conflict_reason,
                speaker=speaker,
                negated=is_negated,
                status=status,
                dose=dose,
                frequency=freq,
                route=route,
                provenance=provenance
            ))

        return combined_results
