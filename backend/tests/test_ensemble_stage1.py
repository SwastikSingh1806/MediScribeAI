import time
import pytest
from app.ensemble.candidate import Candidate
from app.ensemble.base import BaseExtractor, Extractor
from app.ensemble.registry import ExtractorRegistry
from app.ensemble.runner import EnsembleRunner


class DummySuccessExtractor(BaseExtractor):
    def __init__(self, name="dummy_success", weight=1.0):
        super().__init__(name=name, weight=weight)

    def _extract_internal(self, segments):
        return [
            Candidate(
                kind="symptom",
                value="Cough",
                segment_id="seg-1",
                exact_quote="coughing a lot",
                confidence=0.90,
                source=self.name,
                speaker="patient",
                negated=False
            )
        ]


class DummyFailingExtractor(BaseExtractor):
    def __init__(self, name="dummy_fail", weight=1.0):
        super().__init__(name=name, weight=weight)

    def _extract_internal(self, segments):
        raise RuntimeError("Simulated crash inside extractor")


class DummySlowExtractor(BaseExtractor):
    def __init__(self, name="dummy_slow", delay=0.5, weight=1.0):
        super().__init__(name=name, weight=weight)
        self.delay = delay

    def _extract_internal(self, segments):
        time.sleep(self.delay)
        return [
            Candidate(
                kind="medicine",
                value="Amoxicillin",
                segment_id="seg-2",
                exact_quote="Amoxicillin 500mg",
                confidence=0.85,
                source=self.name,
                speaker="doctor"
            )
        ]


def test_candidate_dataclass_validation():
    # Valid candidate
    c = Candidate(
        kind="symptom",
        value="Fever",
        segment_id="seg-1",
        exact_quote="fever of 101",
        confidence=0.95,
        source="unit_test",
        speaker="patient",
        negated=False
    )
    assert c.value == "Fever"
    assert c.confidence == 0.95

    # Frozen immutability
    with pytest.raises(Exception):
        c.value = "Headache"  # type: ignore

    # Confidence out of bounds
    with pytest.raises(ValueError):
        Candidate(
            kind="symptom",
            value="Fever",
            segment_id="seg-1",
            exact_quote="fever",
            confidence=1.5,
            source="test"
        )


def test_base_extractor_fault_tolerance():
    fail_ext = DummyFailingExtractor()
    assert isinstance(fail_ext, Extractor)

    # Calling extract() must NOT raise an exception
    cands = fail_ext.extract([{"id": "seg-1", "text": "test"}])
    assert cands == []
    assert fail_ext.last_error is not None
    assert "Simulated crash" in fail_ext.last_error
    assert fail_ext.last_execution_time_ms >= 0.0


def test_registry_registration_and_config():
    reg = ExtractorRegistry()
    ext = DummySuccessExtractor("custom_ext", weight=1.5)
    reg.register("custom_ext", ext, timeout_seconds=1.0, enabled=True)

    assert reg.get("custom_ext") is ext
    assert reg.get_timeout("custom_ext") == 1.0
    assert reg.is_enabled("custom_ext") is True

    enabled = reg.get_enabled_extractors()
    names = [e[0].name for e in enabled]
    assert "custom_ext" in names


def test_ensemble_runner_parallel_execution_and_isolation():
    runner = EnsembleRunner(max_workers=3)
    success = DummySuccessExtractor("good_ext")
    failing = DummyFailingExtractor("bad_ext")
    slow = DummySlowExtractor("slow_ext", delay=0.3)

    reg = ExtractorRegistry()
    reg.register("good_ext", success, timeout_seconds=1.0, enabled=True)
    reg.register("bad_ext", failing, timeout_seconds=1.0, enabled=True)
    reg.register("slow_ext", slow, timeout_seconds=0.1, enabled=True)  # Will timeout (0.1s < 0.3s)

    segments = [{"id": "seg-1", "text": "Patient has dry cough."}]
    res = runner.run(segments, extractors_override=[(success, 1.0), (failing, 1.0), (slow, 0.1)])

    # The failing extractor should NOT crash the run
    # The slow extractor should time out gracefully
    assert len(res.candidates) == 1
    assert res.candidates[0].value == "Cough"
    assert "good_ext" in res.per_algorithm_stats
    assert res.per_algorithm_stats["good_ext"]["status"] == "success"
    assert res.per_algorithm_stats["bad_ext"]["status"] == "success"  # Extractor caught internally
    assert res.per_algorithm_stats["bad_ext"]["count"] == 0
    assert "bad_ext" in res.failed_extractors
    assert "slow_ext" in res.timed_out_extractors
