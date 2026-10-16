import time
import logging
from concurrent.futures import ThreadPoolExecutor, TimeoutError
from dataclasses import dataclass, field
from typing import List, Dict, Any, Optional

from app.ensemble.candidate import Candidate
from app.ensemble.base import BaseExtractor
from app.ensemble.registry import get_extractor_registry

logger = logging.getLogger("mediscribe.ensemble.runner")


@dataclass
class ExtractionRunResult:
    """Consolidated raw outputs from a parallel multi-algorithm extraction run."""
    candidates: List[Candidate] = field(default_factory=list)
    per_algorithm_stats: Dict[str, Dict[str, Any]] = field(default_factory=dict)
    total_wall_time_ms: float = 0.0
    failed_extractors: List[str] = field(default_factory=list)
    timed_out_extractors: List[str] = field(default_factory=list)


class EnsembleRunner:
    """
    Executes multiple diverse extraction algorithms concurrently.
    Guarantees isolation:
    - Thread pool execution ensures CPU-bound and I/O tasks run simultaneously.
    - Per-algorithm timeouts strictly enforced.
    - Exceptions are quarantined; a crash or timeout in one extractor never brings down the pipeline.
    """
    def __init__(self, max_workers: int = 4):
        self.max_workers = max_workers

    def run(
        self,
        segments: List[Dict[str, Any]],
        extractors_override: Optional[List[BaseExtractor]] = None
    ) -> ExtractionRunResult:
        start_wall = time.perf_counter()
        registry = get_extractor_registry()

        if extractors_override is not None:
            active_extractors = []
            for item in extractors_override:
                if isinstance(item, tuple):
                    active_extractors.append(item)
                else:
                    t = getattr(item, "timeout_seconds", registry.get_timeout(item.name))
                    active_extractors.append((item, t))
        else:
            active_extractors = registry.get_enabled_extractors()

        if not active_extractors:
            logger.warning("No active ensemble extractors configured!")
            return ExtractionRunResult()

        all_candidates: List[Candidate] = []
        stats: Dict[str, Dict[str, Any]] = {}
        failed: List[str] = []
        timed_out: List[str] = []

        with ThreadPoolExecutor(max_workers=min(len(active_extractors), self.max_workers)) as executor:
            future_to_extractor = {
                executor.submit(ext.extract, segments): (ext, timeout)
                for ext, timeout in active_extractors
            }

            for future, (ext, timeout) in future_to_extractor.items():
                t0 = time.perf_counter()
                try:
                    cands = future.result(timeout=timeout)
                    elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
                    all_candidates.extend(cands)
                    stats[ext.name] = {
                        "count": len(cands),
                        "latency_ms": elapsed_ms,
                        "status": "success",
                        "error": ext.last_error
                    }
                    if ext.last_error:
                        failed.append(ext.name)
                except TimeoutError:
                    elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
                    logger.warning(f"Extractor '{ext.name}' timed out after {timeout}s.")
                    timed_out.append(ext.name)
                    stats[ext.name] = {
                        "count": 0,
                        "latency_ms": elapsed_ms,
                        "status": "timeout",
                        "error": f"Execution exceeded per-algorithm timeout of {timeout}s"
                    }
                except Exception as e:
                    elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 2)
                    logger.error(f"Unexpected error running extractor '{ext.name}': {e}", exc_info=True)
                    failed.append(ext.name)
                    stats[ext.name] = {
                        "count": 0,
                        "latency_ms": elapsed_ms,
                        "status": "error",
                        "error": str(e)
                    }

        total_wall_ms = round((time.perf_counter() - start_wall) * 1000.0, 2)
        return ExtractionRunResult(
            candidates=all_candidates,
            per_algorithm_stats=stats,
            total_wall_time_ms=total_wall_ms,
            failed_extractors=failed,
            timed_out_extractors=timed_out
        )
