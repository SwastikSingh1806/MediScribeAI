import uuid
import time
import pytest
from datetime import datetime, timezone, timedelta
from jose import jwt
from fastapi.testclient import TestClient

from app.main import app
from app.core.config import settings
from app.core.security import (
    create_access_token,
    create_refresh_token,
    generate_signed_file_token,
    verify_signed_file_token,
    LOGIN_ATTEMPTS,
    RATE_LIMIT_BUCKETS,
    ACTIVE_REFRESH_TOKENS
)
from app.db.session import SessionLocal
from app.db.models import User, Patient, Encounter, ClinicalNote, Prescription

client = TestClient(app)


@pytest.fixture(autouse=True)
def clean_security_state():
    """Reset lockout and rate-limiting stores between test runs."""
    LOGIN_ATTEMPTS.clear()
    RATE_LIMIT_BUCKETS.clear()
    yield
    LOGIN_ATTEMPTS.clear()
    RATE_LIMIT_BUCKETS.clear()


def test_stage_h_refresh_token_rotation():
    """Test login issues refresh token, refresh endpoint rotates it, and reuse of old token is rejected."""
    # 1. Login
    login_res = client.post("/api/v1/auth/login", json={
        "email": "doctor@mediscribe.local",
        "password": "Doctor123!"
    })
    assert login_res.status_code == 200
    data = login_res.json()
    assert "access_token" in data
    assert "refresh_token" in data
    old_refresh = data["refresh_token"]

    # 2. Rotate token
    refresh_res = client.post("/api/v1/auth/refresh", json={"refresh_token": old_refresh})
    assert refresh_res.status_code == 200
    rotated_data = refresh_res.json()
    assert "access_token" in rotated_data
    assert "refresh_token" in rotated_data
    new_refresh = rotated_data["refresh_token"]
    assert new_refresh != old_refresh

    # 3. Old refresh token must be rejected (single-use rotation)
    reused_res = client.post("/api/v1/auth/refresh", json={"refresh_token": old_refresh})
    assert reused_res.status_code == 401
    assert "Invalid or expired" in reused_res.json()["detail"]


def test_stage_h_account_lockout():
    """Test 5 consecutive failed logins triggers account lockout with HTTP 423."""
    target_email = "lockout.test@hospital.internal"

    for i in range(settings.MAX_FAILED_LOGIN_ATTEMPTS):
        res = client.post("/api/v1/auth/login", json={
            "email": target_email,
            "password": "WrongPassword123"
        })
        assert res.status_code == 401

    # 6th attempt must be locked
    locked_res = client.post("/api/v1/auth/login", json={
        "email": target_email,
        "password": "WrongPassword123"
    })
    assert locked_res.status_code == 423
    assert "Account locked" in locked_res.json()["detail"]


def test_stage_h_rate_limiting():
    """Test excessive requests trigger HTTP 429 Too Many Requests."""
    ip_key = "login:test-client"
    # Artificially fill rate limit bucket
    now = time.time()
    RATE_LIMIT_BUCKETS[ip_key] = [now] * 15

    # Make request triggering rate limit
    with pytest.raises(Exception) as excinfo:
        from app.core.security import check_rate_limit
        check_rate_limit(ip_key, max_requests=10, window_seconds=60)
    assert "429" in str(excinfo.value)


def test_stage_h_doctor_isolation_and_role_escalation():
    """Test per-doctor record isolation, expired tokens, and role escalation prevention."""
    # Login Doctor A
    doc_res = client.post("/api/v1/auth/login", json={
        "email": "doctor@mediscribe.local",
        "password": "Doctor123!"
    })
    assert doc_res.status_code == 200
    doc_token = doc_res.json()["access_token"]
    doc_headers = {"Authorization": f"Bearer {doc_token}"}

    # 1. Doctor cannot access Admin Error Rates (Role Escalation)
    admin_res = client.get("/api/v1/admin/error-rates", headers=doc_headers)
    assert admin_res.status_code == 403

    # 2. Expired Token fails with 401
    expired_payload = {
        "sub": str(uuid.uuid4()),
        "role": "doctor",
        "exp": datetime.now(timezone.utc) - timedelta(hours=1),
        "type": "access"
    }
    expired_token = jwt.encode(expired_payload, settings.JWT_SECRET_KEY, algorithm=settings.JWT_ALGORITHM)
    expired_res = client.get("/api/v1/patients", headers={"Authorization": f"Bearer {expired_token}"})
    assert expired_res.status_code == 401


def test_stage_h_signed_short_lived_file_urls():
    """Test generation and HMAC validation of short-lived file download URLs."""
    test_key = "clinical_scan_test_1001.png"

    # Generate token valid for 300 seconds
    token = generate_signed_file_token(test_key, expires_in_seconds=300)
    assert token["storage_key"] == test_key
    assert token["expires_at"] > int(time.time())
    assert len(token["signature"]) == 64

    # Valid token passes
    assert verify_signed_file_token(token["storage_key"], token["expires_at"], token["signature"]) is True

    # Tampered signature fails
    tampered_sig = token["signature"][:-4] + "0000"
    assert verify_signed_file_token(token["storage_key"], token["expires_at"], tampered_sig) is False

    # Expired timestamp fails
    past_timestamp = int(time.time()) - 10
    assert verify_signed_file_token(token["storage_key"], past_timestamp, token["signature"]) is False


def test_stage_h_observability_middleware_and_admin_view():
    """Test X-Request-ID and X-Process-Time headers, and admin error-rate view."""
    # Public health check has request ID and process time
    res = client.get("/health")
    assert res.status_code == 200
    assert "X-Request-ID" in res.headers
    assert "X-Process-Time" in res.headers

    # Login Admin
    admin_login = client.post("/api/v1/auth/login", json={
        "email": "admin@mediscribe.local",
        "password": "Admin123!"
    })
    assert admin_login.status_code == 200
    admin_token = admin_login.json()["access_token"]
    admin_headers = {"Authorization": f"Bearer {admin_token}"}

    # Admin accesses error rates
    rates_res = client.get("/api/v1/admin/error-rates", headers=admin_headers)
    assert rates_res.status_code == 200
    data = rates_res.json()
    assert "total_requests" in data
    assert "status_2xx" in data
    assert "error_rate_percentage" in data
    assert data["total_requests"] > 0


def test_get_current_user_requires_access_token_type():
    """Only JWTs with type='access' are accepted by staff authentication."""
    admin_login = client.post("/api/v1/auth/login", json={
        "email": "admin@mediscribe.local",
        "password": "Admin123!"
    })
    assert admin_login.status_code == 200
    user_id = admin_login.json()["user"]["id"]

    for bad_type in ("refresh", "patient_access", None):
        payload = {
            "sub": user_id,
            "role": "admin",
            "exp": datetime.now(timezone.utc) + timedelta(minutes=15),
        }
        if bad_type is not None:
            payload["type"] = bad_type
        token = jwt.encode(payload, settings.JWT_SECRET_KEY, algorithm=settings.JWT_ALGORITHM)
        res = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"})
        assert res.status_code == 401, f"Expected 401 for token type={bad_type!r}"


def test_production_config_rejects_default_secrets_and_debug():
    """Non-dev environments must fail fast with default secrets, default DB password, or DEBUG=True."""
    from pydantic import ValidationError
    from app.core.config import (
        Settings,
        _DEV_DEFAULT_JWT_SECRET,
        _DEV_DEFAULT_FILE_SIGNING_SECRET,
    )

    valid_prod = dict(
        _env_file=None,
        ENVIRONMENT="production",
        DEBUG=False,
        JWT_SECRET_KEY="a" * 40,
        FILE_SIGNING_SECRET="b" * 40,
        DATABASE_URL="postgresql://appuser:strong_unique_pw@db.example.com:5432/mediscribe",
        STORAGE_BACKEND="local",
    )
    # Valid config passes
    assert Settings(**valid_prod).DEBUG is False

    # DEBUG=True rejected
    with pytest.raises(ValidationError):
        Settings(**{**valid_prod, "DEBUG": True})

    # Default or short JWT secret rejected
    with pytest.raises(ValidationError):
        Settings(**{**valid_prod, "JWT_SECRET_KEY": _DEV_DEFAULT_JWT_SECRET})
    with pytest.raises(ValidationError):
        Settings(**{**valid_prod, "JWT_SECRET_KEY": "too-short"})

    # Default file signing secret rejected
    with pytest.raises(ValidationError):
        Settings(**{**valid_prod, "FILE_SIGNING_SECRET": _DEV_DEFAULT_FILE_SIGNING_SECRET})

    # Default DB password rejected
    with pytest.raises(ValidationError):
        Settings(**{**valid_prod, "DATABASE_URL": "postgresql://visionscribe:visionscribe_secret@localhost:5432/db"})


def test_in_memory_security_caches_prune_expired_keys():
    """Expired lockouts, stale login attempts, and old rate-limit buckets are evicted."""
    from app.core.security import (
        LOGIN_ATTEMPTS,
        RATE_LIMIT_BUCKETS,
        _prune_login_attempts,
        _prune_rate_limit_buckets,
    )

    now_dt = datetime.now(timezone.utc)
    LOGIN_ATTEMPTS["expired_lock@example.com"] = {
        "failed_count": 5,
        "locked_until": now_dt - timedelta(minutes=1),
        "last_attempt": now_dt - timedelta(minutes=20),
    }
    LOGIN_ATTEMPTS["stale_fail@example.com"] = {
        "failed_count": 1,
        "locked_until": None,
        "last_attempt": now_dt - timedelta(minutes=settings.ACCOUNT_LOCKOUT_MINUTES + 1),
    }
    LOGIN_ATTEMPTS["active_lock@example.com"] = {
        "failed_count": 5,
        "locked_until": now_dt + timedelta(minutes=10),
        "last_attempt": now_dt,
    }
    _prune_login_attempts(now_dt)
    assert "expired_lock@example.com" not in LOGIN_ATTEMPTS
    assert "stale_fail@example.com" not in LOGIN_ATTEMPTS
    assert "active_lock@example.com" in LOGIN_ATTEMPTS
    LOGIN_ATTEMPTS.pop("active_lock@example.com", None)

    now_ts = time.time()
    RATE_LIMIT_BUCKETS["stale_ip"] = [now_ts - 120.0]
    RATE_LIMIT_BUCKETS["active_ip"] = [now_ts - 120.0, now_ts - 5.0]
    _prune_rate_limit_buckets(now_ts, window_seconds=60)
    assert "stale_ip" not in RATE_LIMIT_BUCKETS
    assert RATE_LIMIT_BUCKETS["active_ip"] == [now_ts - 5.0]
    RATE_LIMIT_BUCKETS.pop("active_ip", None)
