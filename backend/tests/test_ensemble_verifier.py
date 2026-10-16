import pytest
from app.ensemble.combine import CombinedCandidate
from app.ensemble.verifier import VerifierGate


@pytest.fixture
def sample_segments():
    return [
        {"id": "seg-1", "speaker": "patient", "text": "I have been experiencing a mild dry cough for 3 days."},
        {"id": "seg-2", "speaker": "doctor", "text": "Take Amoxicillin 500mg twice daily for 7 days."},
        {"id": "seg-3", "speaker": "doctor", "text": "We will consider Ibuprofen to relieve pain."}
    ]


def test_verifier_gate_verbatim_quote_enforcement(sample_segments):
    gate = VerifierGate()

    # Valid quote vs Fabricated quote
    candidates = [
        CombinedCandidate(
            kind="symptom",
            value="Dry cough",
            segment_id="seg-1",
            exact_quote="mild dry cough",  # Found verbatim
            weighted_score=0.85,
            calibrated_confidence=0.90,
            decision="auto_accepted_draft"
        ),
        CombinedCandidate(
            kind="symptom",
            value="High fever",
            segment_id="seg-1",
            exact_quote="high fever of 103F",  # NOT in seg-1!
            weighted_score=0.75,
            calibrated_confidence=0.80,
            decision="auto_accepted_draft"
        )
    ]

    res = gate.verify(candidates, sample_segments)

    # High fever should be rejected due to unsupported quote
    rejected_reasons = [r[1] for r in res.rejected_items]
    assert any("REJECTED_UNSUPPORTED" in r for r in rejected_reasons)
    assert any("high fever of 103F" in r for r in rejected_reasons)

    # Dry cough should be accepted
    accepted_values = [c.value for c in res.accepted_items]
    assert "Dry cough" in accepted_values


def test_verifier_gate_invented_dose_rejection(sample_segments):
    gate = VerifierGate()

    # Ibuprofen mentioned in seg-3 WITHOUT dose. Candidate contains an invented dose "850mg"
    candidates = [
        CombinedCandidate(
            kind="medicine",
            value="Ibuprofen",
            segment_id="seg-3",
            exact_quote="Ibuprofen",
            dose="850mg",  # Hallucinated! Not spoken in transcript
            weighted_score=0.80,
            calibrated_confidence=0.85,
            decision="auto_accepted_draft"
        )
    ]

    res = gate.verify(candidates, sample_segments)

    # The invented dose must be rejected (stripped to None)
    rx_items = res.structured_note.prescriptions
    assert len(rx_items) == 1
    assert rx_items[0].medicine_name == "Ibuprofen"
    assert rx_items[0].dose is None  # Invented dose stripped to null!
    assert any("INVENTED_DOSE_REJECTED" in r for r in res.rejection_reasons)


def test_verifier_gate_speaker_authority_enforcement(sample_segments):
    gate = VerifierGate()

    # Patient stated in seg-1, but candidate marked "stated_by_doctor"
    candidates = [
        CombinedCandidate(
            kind="symptom",
            value="Dry cough",
            segment_id="seg-1",  # Spoken by patient!
            exact_quote="dry cough",
            weighted_score=0.85,
            calibrated_confidence=0.90,
            status="stated_by_doctor"  # Erroneous status
        )
    ]

    res = gate.verify(candidates, sample_segments)
    assert res.structured_note.chief_complaint is not None
    # Must be demoted away from stated_by_doctor
    assert res.structured_note.chief_complaint.status != "stated_by_doctor"
    assert res.structured_note.chief_complaint.status == "reported"
