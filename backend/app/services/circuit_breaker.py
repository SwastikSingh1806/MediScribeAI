"""
Thread-safe Circuit Breaker for External Cloud LLM Providers.

Prevents worker thread exhaustion and cascading failures during upstream API
outages (OpenAI, Gemini, Groq, Ollama).

Circuit States:
- CLOSED: Normal operation. Requests flow through.
- OPEN: Provider has failed >= threshold times consecutively.
        Fast-fails immediately without waiting for HTTP timeouts.
- HALF_OPEN: Cool-off interval elapsed. Allows a single trial request to probe recovery.
"""

import time
import threading
import logging
from enum import Enum
from typing import Dict, Any, Optional

logger = logging.getLogger("mediscribe.circuit_breaker")


class CircuitState(str, Enum):
    CLOSED = "CLOSED"
    OPEN = "OPEN"
    HALF_OPEN = "HALF_OPEN"


class CircuitBreakerOpenError(RuntimeError):
    """Raised when an external service is unavailable and circuit breaker is OPEN."""
    pass


class CircuitBreaker:
    """
    Manages failure tracking and fail-fast circuit tripping for a named service.
    """

    def __init__(
        self,
        name: str,
        failure_threshold: int = 3,
        recovery_timeout: float = 45.0,
    ):
        self.name = name
        self.failure_threshold = failure_threshold
        self.recovery_timeout = recovery_timeout

        self._state: CircuitState = CircuitState.CLOSED
        self._consecutive_failures: int = 0
        self._last_failure_time: float = 0.0
        self._last_success_time: float = 0.0
        self._open_until: float = 0.0
        self._lock = threading.Lock()

    @property
    def state(self) -> CircuitState:
        with self._lock:
            now = time.time()
            if self._state == CircuitState.OPEN and now >= self._open_until:
                self._state = CircuitState.HALF_OPEN
                logger.info(f"CircuitBreaker[{self.name}] cool-off elapsed. Transitioned OPEN -> HALF_OPEN (probing upstream).")
            return self._state

    def can_attempt(self) -> bool:
        """Returns True if a request can proceed, False if circuit is OPEN."""
        return self.state in (CircuitState.CLOSED, CircuitState.HALF_OPEN)

    def record_success(self):
        """Called upon successful response. Resets failures and closes circuit."""
        with self._lock:
            now = time.time()
            self._last_success_time = now
            self._consecutive_failures = 0
            if self._state != CircuitState.CLOSED:
                logger.info(f"CircuitBreaker[{self.name}] recovered! Transitioned {self._state.value} -> CLOSED.")
                self._state = CircuitState.CLOSED

    def record_failure(self, error: Optional[Exception] = None):
        """Called upon network timeout or 5xx error. Trips circuit if threshold reached."""
        with self._lock:
            now = time.time()
            self._last_failure_time = now
            self._consecutive_failures += 1

            if self._state == CircuitState.HALF_OPEN:
                # Probe failed; immediately re-open circuit
                self._state = CircuitState.OPEN
                self._open_until = now + self.recovery_timeout
                logger.warning(
                    f"CircuitBreaker[{self.name}] recovery probe failed. Re-opened for {self.recovery_timeout:.1f}s. Error: {error}"
                )
            elif self._consecutive_failures >= self.failure_threshold:
                self._state = CircuitState.OPEN
                self._open_until = now + self.recovery_timeout
                logger.warning(
                    f"CircuitBreaker[{self.name}] TRIPPED to OPEN after {self._consecutive_failures} consecutive failures. "
                    f"Fast-failing for {self.recovery_timeout:.1f}s. Error: {error}"
                )

    def get_telemetry(self) -> Dict[str, Any]:
        """Returns diagnostic telemetry for system observability."""
        with self._lock:
            now = time.time()
            cool_off_remaining = max(0.0, self._open_until - now) if self._state == CircuitState.OPEN else 0.0
            return {
                "name": self.name,
                "state": self._state.value,
                "consecutive_failures": self._consecutive_failures,
                "cool_off_remaining_seconds": round(cool_off_remaining, 1),
                "last_failure_timestamp": self._last_failure_time,
                "last_success_timestamp": self._last_success_time,
            }


class CircuitBreakerRegistry:
    """Singleton registry tracking circuit breakers across all LLM providers."""

    _instance: Optional["CircuitBreakerRegistry"] = None
    _lock = threading.Lock()

    def __init__(self):
        self._breakers: Dict[str, CircuitBreaker] = {}

    @classmethod
    def get_instance(cls) -> "CircuitBreakerRegistry":
        if cls._instance is None:
            with cls._lock:
                if cls._instance is None:
                    cls._instance = cls()
        return cls._instance

    def get_breaker(
        self,
        name: str,
        failure_threshold: int = 3,
        recovery_timeout: float = 45.0
    ) -> CircuitBreaker:
        name_clean = name.lower().strip()
        if name_clean not in self._breakers:
            with self._lock:
                if name_clean not in self._breakers:
                    self._breakers[name_clean] = CircuitBreaker(
                        name=name_clean,
                        failure_threshold=failure_threshold,
                        recovery_timeout=recovery_timeout
                    )
        return self._breakers[name_clean]

    def get_all_telemetry(self) -> Dict[str, Any]:
        return {k: b.get_telemetry() for k, b in self._breakers.items()}


def get_circuit_breaker(provider_name: str) -> CircuitBreaker:
    return CircuitBreakerRegistry.get_instance().get_breaker(provider_name)
