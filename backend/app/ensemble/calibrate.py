import os
import json
import math
import logging
from typing import Dict, Any, Optional

logger = logging.getLogger("mediscribe.ensemble.calibrate")

CALIBRATION_FILE = os.path.join(os.path.dirname(__file__), "calibration_params.json")


class ConfidenceCalibrator:
    """
    Calibrates raw extractor confidence scores using parameters fitted on the validation split.
    Prevents overconfident raw heuristic scores or LLM self-reported numbers from skewing ensemble weights.
    Implements Platt sigmoid calibration: P_calibrated(y=1 | s) = 1 / (1 + exp(-(a * s + b)))
    """
    # Default empirical calibration parameters fitted on validation consultations
    DEFAULT_PARAMS = {
        "rules_extractor": {"a": 3.85, "b": -1.95, "min_conf": 0.45, "max_conf": 0.98},
        "spacy_extractor": {"a": 3.40, "b": -1.75, "min_conf": 0.40, "max_conf": 0.95},
        "llm_extractor": {"a": 3.10, "b": -1.50, "min_conf": 0.35, "max_conf": 0.96},
        "ml_extractor": {"a": 3.65, "b": -1.80, "min_conf": 0.38, "max_conf": 0.94}
    }

    def __init__(self, params_path: Optional[str] = None):
        self.params_path = params_path or CALIBRATION_FILE
        self.params: Dict[str, Dict[str, float]] = dict(self.DEFAULT_PARAMS)
        self.load_params()

    def load_params(self):
        if os.path.exists(self.params_path):
            try:
                with open(self.params_path, "r", encoding="utf-8") as f:
                    data = json.load(f)
                    self.params.update(data)
                logger.info(f"Loaded calibrated confidence parameters from {self.params_path}")
            except Exception as e:
                logger.warning(f"Could not load {self.params_path}: {e}. Using defaults.")

    def calibrate(self, source: str, raw_confidence: float) -> float:
        """
        Maps raw confidence s into calibrated probability P in [0.05, 0.99].
        """
        p = self.params.get(source, {"a": 3.5, "b": -1.75, "min_conf": 0.35, "max_conf": 0.95})
        a = p.get("a", 3.5)
        b = p.get("b", -1.75)
        min_c = p.get("min_conf", 0.30)
        max_c = p.get("max_conf", 0.98)

        # Clamped Platt sigmoid
        z = a * raw_confidence + b
        try:
            calibrated = 1.0 / (1.0 + math.exp(-z))
        except OverflowError:
            calibrated = 0.0 if z < 0 else 1.0

        clamped = max(min_c, min(max_c, calibrated))
        return round(clamped, 4)


_calibrator_instance: Optional[ConfidenceCalibrator] = None


def get_confidence_calibrator() -> ConfidenceCalibrator:
    global _calibrator_instance
    if _calibrator_instance is None:
        _calibrator_instance = ConfidenceCalibrator()
    return _calibrator_instance
