from abc import ABC, abstractmethod
from typing import List, Dict, Any, Optional, Protocol, runtime_checkable
import time
import logging
from app.ensemble.candidate import Candidate

logger = logging.getLogger("mediscribe.ensemble")


@runtime_checkable
class Extractor(Protocol):
    """Protocol defining the interface for all candidate extraction algorithms."""
    name: str
    version: str
    weight: float

    def extract(self, segments: List[Dict[str, Any]]) -> List[Candidate]:
        """
        Extract clinical candidates from transcript segments.
        Must never raise an exception to the caller.
        """
        ...


class BaseExtractor(ABC):
    """
    Base implementation for extractors ensuring fault tolerance and latency tracking.
    If an extractor encounters an internal error, it catches it, logs it,
    records the failure record, and returns an empty list without crashing the pipeline.
    """
    def __init__(self, name: str, version: str = "1.0.0", weight: float = 1.0):
        self.name = name
        self.version = version
        self.weight = weight
        self.last_execution_time_ms: float = 0.0
        self.last_error: Optional[str] = None

    def extract(self, segments: List[Dict[str, Any]]) -> List[Candidate]:
        start = time.perf_counter()
        self.last_error = None
        try:
            candidates = self._extract_internal(segments)
            self.last_execution_time_ms = round((time.perf_counter() - start) * 1000.0, 2)
            return candidates
        except Exception as e:
            self.last_execution_time_ms = round((time.perf_counter() - start) * 1000.0, 2)
            self.last_error = f"{type(e).__name__}: {str(e)}"
            logger.error(f"Extractor '{self.name}' failed during extraction: {self.last_error}", exc_info=True)
            return []

    @abstractmethod
    def _extract_internal(self, segments: List[Dict[str, Any]]) -> List[Candidate]:
        """Internal extraction logic implemented by individual algorithm subclasses."""
        pass
