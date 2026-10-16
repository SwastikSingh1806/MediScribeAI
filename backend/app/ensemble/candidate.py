from dataclasses import dataclass
from typing import Optional, Literal

CandidateKind = Literal["symptom", "allergy", "medicine", "finding", "plan", "follow_up"]
SpeakerRole = Literal["doctor", "patient", "unknown"]


@dataclass(frozen=True)
class Candidate:
    """
    Immutable candidate extraction produced by an individual algorithm.
    Every candidate carries its source provenance, exact quote, and negation status.
    """
    kind: CandidateKind
    value: str
    segment_id: str
    exact_quote: str
    confidence: float  # Uncalibrated confidence in [0.0, 1.0]
    source: str        # Extractor name (e.g. 'rules_extractor', 'spacy_extractor')
    speaker: SpeakerRole = "unknown"
    negated: bool = False
    dose: Optional[str] = None
    frequency: Optional[str] = None
    route: Optional[str] = None

    def __post_init__(self):
        # Enforce confidence bound
        if not (0.0 <= self.confidence <= 1.0):
            raise ValueError(f"Confidence must be within [0.0, 1.0], got {self.confidence}")
        if not self.value or not self.value.strip():
            raise ValueError("Candidate value cannot be empty")
        if not self.segment_id:
            raise ValueError("Candidate must reference a valid source segment_id")
