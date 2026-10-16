"""
MediScribe AI - Multi-Algorithm Ensemble Package
Combines diverse extraction engines (Rules, spaCy Entity Ruler, LLM, and ML Classifier),
calibrates confidence scores, merges agreement, and validates results through deterministic safety gates.
"""

from app.ensemble.candidate import Candidate, CandidateKind, SpeakerRole
from app.ensemble.base import Extractor, BaseExtractor
from app.ensemble.registry import ExtractorRegistry, get_extractor_registry
from app.ensemble.runner import EnsembleRunner, ExtractionRunResult

__all__ = [
    "Candidate",
    "CandidateKind",
    "SpeakerRole",
    "Extractor",
    "BaseExtractor",
    "ExtractorRegistry",
    "get_extractor_registry",
    "EnsembleRunner",
    "ExtractionRunResult",
]
