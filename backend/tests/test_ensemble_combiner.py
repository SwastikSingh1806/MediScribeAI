import pytest
from app.ensemble.candidate import Candidate
from app.ensemble.calibrate import ConfidenceCalibrator, get_confidence_calibrator
from app.ensemble.combine import CandidateCombiner, CombinedCandidate, normalize_clinical_value


def test_confidence_calibrator_bounds_and_monotonicity():
    cal = ConfidenceCalibrator()

    # Raw confidence calibrated into proper bounded probability
    p1 = cal.calibrate("rules_extractor", 0.50)
    p2 = cal.calibrate("rules_extractor", 0.90)

    assert 0.0 <= p1 <= 1.0
    assert 0.0 <= p2 <= 1.0
    assert p2 > p1  # Monotonically increasing


def test_combiner_agreement_and_auto_accepted_draft():
    combiner = CandidateCombiner(
        auto_accept_threshold=0.60,
        min_agreeing_families=2,
        needs_review_threshold=0.40
    )

    # 3 extractors agree on the same symptom
    candidates = [
        Candidate(
            kind="symptom",
            value="Sore throat",
            segment_id="seg-2",
            exact_quote="sore throat",
            confidence=0.90,
            source="rules_extractor",
            speaker="patient",
            negated=False
        ),
        Candidate(
            kind="symptom",
            value="Sore Throat",
            segment_id="seg-2",
            exact_quote="sore throat",
            confidence=0.88,
            source="spacy_extractor",
            speaker="patient",
            negated=False
        ),
        Candidate(
            kind="symptom",
            value="Throat pain",
            segment_id="seg-2",
            exact_quote="sore throat",
            confidence=0.92,
            source="llm_extractor",
            speaker="patient",
            negated=False
        )
    ]

    weights = {"rules_extractor": 1.2, "spacy_extractor": 1.0, "llm_extractor": 1.4, "ml_extractor": 0.8}
    combined = combiner.combine(candidates, weights)

    assert len(combined) == 1
    item = combined[0]
    assert item.family_count == 3
    assert item.has_conflict is False
    assert item.decision == "auto_accepted_draft"  # Pre-ticked in review UI, not approved
    assert set(item.agreeing_sources) == {"rules_extractor", "spacy_extractor", "llm_extractor"}
    assert item.disagreeing_sources == ["ml_extractor"]


def test_combiner_single_source_needs_review():
    combiner = CandidateCombiner(
        auto_accept_threshold=0.60,
        min_agreeing_families=2,
        needs_review_threshold=0.40
    )

    # Only 1 extractor found this finding
    candidates = [
        Candidate(
            kind="finding",
            value="Erythema",
            segment_id="seg-4",
            exact_quote="erythema",
            confidence=0.75,
            source="spacy_extractor",
            speaker="doctor",
            negated=False
        )
    ]

    weights = {"rules_extractor": 1.2, "spacy_extractor": 1.0, "llm_extractor": 1.4, "ml_extractor": 0.8}
    combined = combiner.combine(candidates, weights)

    assert len(combined) == 1
    item = combined[0]
    assert item.family_count == 1
    assert item.decision == "needs_review"  # Single source always needs clinician review


def test_combiner_negation_conflict_demotion():
    combiner = CandidateCombiner(
        auto_accept_threshold=0.60,
        min_agreeing_families=2,
        needs_review_threshold=0.40
    )

    # Algorithm 1 says negated=True ("no fever"), Algorithm 2 says negated=False ("fever")
    candidates = [
        Candidate(
            kind="symptom",
            value="Fever",
            segment_id="seg-3",
            exact_quote="no fever",
            confidence=0.88,
            source="rules_extractor",
            speaker="patient",
            negated=True
        ),
        Candidate(
            kind="symptom",
            value="Fever",
            segment_id="seg-3",
            exact_quote="fever",
            confidence=0.85,
            source="llm_extractor",
            speaker="patient",
            negated=False
        )
    ]

    weights = {"rules_extractor": 1.2, "spacy_extractor": 1.0, "llm_extractor": 1.4, "ml_extractor": 0.8}
    combined = combiner.combine(candidates, weights)

    assert len(combined) == 1
    item = combined[0]
    assert item.has_conflict is True
    assert "Negation conflict" in (item.conflict_reason or "")
    assert item.status == "uncertain"
    assert item.decision == "needs_review"  # Conflicts must NEVER be auto-accepted
