import pytest
import time
from app.services.circuit_breaker import CircuitBreaker, CircuitState, CircuitBreakerOpenError


def test_circuit_breaker_transitions():
    cb = CircuitBreaker(name="test_llm", failure_threshold=3, recovery_timeout=0.2)

    # Initial state is CLOSED
    assert cb.state == CircuitState.CLOSED
    assert cb.can_attempt() is True

    # 1st and 2nd failure: remains CLOSED
    cb.record_failure(RuntimeError("503 Service Unavailable"))
    assert cb.state == CircuitState.CLOSED
    cb.record_failure(RuntimeError("504 Gateway Timeout"))
    assert cb.state == CircuitState.CLOSED

    # 3rd failure: trips to OPEN
    cb.record_failure(RuntimeError("Connection Refused"))
    assert cb.state == CircuitState.OPEN
    assert cb.can_attempt() is False

    # Wait for recovery timeout (0.2s)
    time.sleep(0.25)

    # Now state should be HALF_OPEN, allowing a single probe attempt
    assert cb.state == CircuitState.HALF_OPEN
    assert cb.can_attempt() is True

    # If probe succeeds: transitions back to CLOSED
    cb.record_success()
    assert cb.state == CircuitState.CLOSED
    assert cb.can_attempt() is True


def test_circuit_breaker_probe_failure_reopens():
    cb = CircuitBreaker(name="test_probe_fail", failure_threshold=2, recovery_timeout=0.1)

    cb.record_failure(RuntimeError("Err 1"))
    cb.record_failure(RuntimeError("Err 2"))
    assert cb.state == CircuitState.OPEN

    time.sleep(0.12)
    assert cb.state == CircuitState.HALF_OPEN

    # If probe fails, immediately re-opens
    cb.record_failure(RuntimeError("Probe failed"))
    assert cb.state == CircuitState.OPEN
    assert cb.can_attempt() is False


def test_circuit_breaker_telemetry():
    cb = CircuitBreaker(name="telemetry_test", failure_threshold=3, recovery_timeout=10.0)
    cb.record_success()
    t = cb.get_telemetry()
    assert t["name"] == "telemetry_test"
    assert t["state"] == "CLOSED"
    assert t["consecutive_failures"] == 0
    assert t["last_success_timestamp"] > 0
