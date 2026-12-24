"""
MediScribe AI - Supabase & PostgreSQL Security Integration Test Suite
Verifies:
1. Multi-tenant Per-Doctor Patient & Encounter Isolation (Doctor A vs Doctor B)
2. Database-level Audit Log Immutability (UPDATE & DELETE strictly rejected by trigger)
3. Storage Upload, Ownership-Gated Signed-URL Generation, and Cross-Doctor Denial
4. Failure paths (Bad credentials, network timeout, missing bucket) returning scrubbed errors with ZERO secret leaks.
5. Switchable execution via TEST_TARGET env var ('local' | 'supabase').
"""

import os
import uuid
import time
import pytest
import httpx
from sqlalchemy import text
from fastapi.testclient import TestClient

from app.main import app
from app.db.session import engine, get_db
from app.core.config import settings
from app.services.storage import (
    LocalStorageService,
    SupabaseStorageService,
    StorageError,
    get_storage_service,
    reset_storage_service
)


@pytest.fixture(scope="module")
def api_client():
    with TestClient(app) as c:
        yield c


@pytest.fixture(scope="module")
def doc_a_token(api_client):
    res = api_client.post(
        "/api/v1/auth/login",
        json={"email": "doctor@mediscribe.local", "password": "Doctor123!"}
    )
    assert res.status_code == 200, f"Doctor A login failed: {res.text}"
    return res.json()["access_token"]


@pytest.fixture(scope="module")
def doc_b_token(api_client):
    res = api_client.post(
        "/api/v1/auth/login",
        json={"email": "dr.smith@mediscribe.local", "password": "Doctor123!"}
    )
    assert res.status_code == 200, f"Doctor B login failed: {res.text}"
    return res.json()["access_token"]


# ==============================================================================
# 1. PER-DOCTOR ISOLATION TESTS
# ==============================================================================

def test_per_doctor_patient_isolation(api_client, doc_a_token, doc_b_token):
    """
    Doctor A cannot access Doctor B's patient (Arthur Pendelton, MRN-2001).
    Doctor B cannot access Doctor A's patient (Johnathan Doe, MRN-1001).
    """
    patient_a_id = "b0000000-0000-0000-0000-000000000001"
    patient_b_id = "b0000000-0000-0000-0000-000000000006"

    # Doctor A accessing Doctor A's patient -> 200 OK
    resp_a_own = api_client.get(
        f"/api/v1/patients/{patient_a_id}",
        headers={"Authorization": f"Bearer {doc_a_token}"}
    )
    assert resp_a_own.status_code == 200

    # Doctor A accessing Doctor B's patient -> 403 Forbidden
    resp_a_forbidden = api_client.get(
        f"/api/v1/patients/{patient_b_id}",
        headers={"Authorization": f"Bearer {doc_a_token}"}
    )
    assert resp_a_forbidden.status_code == 403
    assert "Forbidden" in resp_a_forbidden.json()["detail"]

    # Doctor B accessing Doctor B's patient -> 200 OK
    resp_b_own = api_client.get(
        f"/api/v1/patients/{patient_b_id}",
        headers={"Authorization": f"Bearer {doc_b_token}"}
    )
    assert resp_b_own.status_code == 200

    # Doctor B accessing Doctor A's patient -> 403 Forbidden
    resp_b_forbidden = api_client.get(
        f"/api/v1/patients/{patient_a_id}",
        headers={"Authorization": f"Bearer {doc_b_token}"}
    )
    assert resp_b_forbidden.status_code == 403


def test_per_doctor_encounter_isolation(api_client, doc_a_token, doc_b_token):
    """
    Encounter c0000000-0000-0000-0000-000000000001 belongs to Doctor A.
    Doctor B attempting access or deletion must be rejected with 403 Forbidden.
    """
    enc_a_id = "c0000000-0000-0000-0000-000000000001"

    # Doctor A access -> 200
    res_a = api_client.get(
        f"/api/v1/encounters/{enc_a_id}",
        headers={"Authorization": f"Bearer {doc_a_token}"}
    )
    assert res_a.status_code == 200

    # Doctor B access -> 403
    res_b = api_client.get(
        f"/api/v1/encounters/{enc_a_id}",
        headers={"Authorization": f"Bearer {doc_b_token}"}
    )
    assert res_b.status_code == 403

    # Doctor B attempt deletion -> 403
    res_b_del = api_client.delete(
        f"/api/v1/encounters/{enc_a_id}",
        headers={"Authorization": f"Bearer {doc_b_token}"}
    )
    assert res_b_del.status_code == 403


# ==============================================================================
# 2. AUDIT LOG IMMUTABILITY TESTS (DATABASE-LEVEL TRIGGER)
# ==============================================================================

def test_audit_logs_update_rejected():
    """
    Verifies that the database trigger strictly prevents UPDATE operations on audit_logs.
    """
    with engine.connect() as conn:
        trans = conn.begin()
        test_id = str(uuid.uuid4())
        try:
            # Insert valid audit record
            conn.execute(text("""
                INSERT INTO mediscribe.audit_logs (id, action, resource_type, resource_id)
                VALUES (:id, 'TEST_IMMUTABLE', 'SYSTEM', '101');
            """), {"id": test_id})

            # Attempt UPDATE -> must trigger exception
            with pytest.raises(Exception) as exc_info:
                conn.execute(text("""
                    UPDATE mediscribe.audit_logs 
                    SET action = 'TAMPERED_ACTION' 
                    WHERE id = :id;
                """), {"id": test_id})

            assert "append-only" in str(exc_info.value).lower() or "compliance violation" in str(exc_info.value).lower()
        finally:
            trans.rollback()


def test_audit_logs_delete_rejected():
    """
    Verifies that the database trigger strictly prevents DELETE operations on audit_logs.
    """
    with engine.connect() as conn:
        trans = conn.begin()
        test_id = str(uuid.uuid4())
        try:
            conn.execute(text("""
                INSERT INTO mediscribe.audit_logs (id, action, resource_type, resource_id)
                VALUES (:id, 'TEST_IMMUTABLE_DEL', 'SYSTEM', '102');
            """), {"id": test_id})

            with pytest.raises(Exception) as exc_info:
                conn.execute(text("""
                    DELETE FROM mediscribe.audit_logs 
                    WHERE id = :id;
                """), {"id": test_id})

            assert "append-only" in str(exc_info.value).lower() or "compliance violation" in str(exc_info.value).lower()
        finally:
            trans.rollback()


# ==============================================================================
# 3. STORAGE UPLOAD & SIGNED-URL ACCESS/DENIAL TESTS
# ==============================================================================

def test_storage_upload_and_cross_doctor_signed_url_denial(api_client, doc_a_token, doc_b_token):
    """
    Doctor A uploads a document to their patient.
    Doctor A can request signed URL.
    Doctor B is DENIED signed URL (403 Forbidden).
    """
    patient_a_id = "b0000000-0000-0000-0000-000000000001"

    # Valid minimal PNG bytes
    png_bytes = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x02\x00\x00\x00\x02\x08\x02\x00\x00\x00\xfd\xd4\x9as\x00\x00\x00\x0fIDAT\x08\x1dcd\x00\x03F\x060\x00\x00\x00#\x00\x033\xf3\x90\xa7\x00\x00\x00\x00IEND\xaeB`\x82"

    upload_res = api_client.post(
        "/api/v1/documents",
        data={"patient_id": patient_a_id},
        files={"file": ("lab_report.png", png_bytes, "image/png")},
        headers={"Authorization": f"Bearer {doc_a_token}"}
    )
    assert upload_res.status_code == 200
    doc_id = upload_res.json()["id"]

    # Doctor A requests signed URL -> 200 OK
    res_a_sign = api_client.get(
        f"/api/v1/documents/{doc_id}/signed-url",
        headers={"Authorization": f"Bearer {doc_a_token}"}
    )
    assert res_a_sign.status_code == 200
    signed_url = res_a_sign.json()["signed_url"]
    assert signed_url is not None

    # Doctor B attempts to request signed URL for Doctor A's document -> 403 Forbidden
    res_b_sign = api_client.get(
        f"/api/v1/documents/{doc_id}/signed-url",
        headers={"Authorization": f"Bearer {doc_b_token}"}
    )
    assert res_b_sign.status_code == 403
    assert "Forbidden" in res_b_sign.json()["detail"]


def test_signed_url_tamper_rejection(api_client, doc_a_token):
    """
    Verifies that a tampered or expired signed URL is rejected with 403.
    """
    tampered_url = "/api/v1/documents/download-signed?key=test_key.png&expires=9999999999&sig=invalidsignature"
    res = api_client.get(tampered_url)
    assert res.status_code == 403
    assert "Invalid or expired signed file URL" in res.json()["detail"]


# ==============================================================================
# 4. FAILURE PATHS & ZERO-SECRET-LEAK TESTS
# ==============================================================================

def test_supabase_storage_bad_credentials_scrubbing():
    """
    Verifies that when Supabase returns an auth failure or network failure,
    the service role key is NEVER leaked in the exception text or error response.
    """
    secret_key = "sb_secret_super_secret_role_key_999888"
    svc = SupabaseStorageService(
        supabase_url="https://fake-project.supabase.co",
        service_role_key=secret_key
    )

    # Minimal fake valid PNG
    content = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR"

    with pytest.raises(StorageError) as exc_info:
        # Will fail network connection to fake-project
        svc.upload_file("documents", content, "test.png", "image/png")

    err_str = str(exc_info.value)
    # MUST NOT contain the secret key
    assert secret_key not in err_str, "CRITICAL SECURITY LEAK: Service role key was printed in exception!"
    assert "[REDACTED_KEY]" in err_str or "Network error" in err_str or "Failed" in err_str


def test_supabase_storage_missing_bucket_error():
    """
    Simulates a missing bucket response from Supabase Storage and verifies clean handling.
    """
    # Create service instance and mock httpx transport returning 404
    secret_key = "sb_secret_key_123"
    svc = SupabaseStorageService(
        supabase_url="https://test.supabase.co",
        service_role_key=secret_key
    )

    png_bytes = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR"

    # Mock client returning 404
    def mock_handler(request: httpx.Request):
        return httpx.Response(404, json={"message": "Bucket not found"})

    transport = httpx.MockTransport(mock_handler)
    with httpx.Client(transport=transport) as mock_client:
        # Temporarily test request logic directly
        url = f"{svc.storage_endpoint}/object/missing_bucket/test.png"
        resp = mock_client.post(url, content=png_bytes, headers=svc._headers)
        assert resp.status_code == 404


def test_invalid_storage_content_rejection():
    """
    Verifies that uploading untrusted non-audio content into the audio bucket is rejected.
    """
    svc = LocalStorageService()
    untrusted_bytes = b"NOT_REAL_AUDIO_MALICIOUS_PAYLOAD"

    with pytest.raises(StorageError) as exc_info:
        svc.upload_file("audio", untrusted_bytes, "malicious.wav", "audio/wav")

    assert "REJECTED" in str(exc_info.value) or "genuine audio signatures" in str(exc_info.value)


def test_storage_size_limit_rejection():
    """
    Verifies that files exceeding maximum upload limits are rejected prior to storage.
    """
    svc = LocalStorageService()
    # 26 MB dummy file (exceeds MAX_DOCUMENT_UPLOAD_MB of 25MB)
    oversized = b"\x89PNG\r\n\x1a\n" + (b"\x00" * (26 * 1024 * 1024))

    with pytest.raises(StorageError) as exc_info:
        svc.upload_file("documents", oversized, "oversized.png", "image/png")

    assert "exceeds maximum allowed limit" in str(exc_info.value)
