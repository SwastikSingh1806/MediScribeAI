import io
import pytest
from app.db.models import Encounter, Patient
from app.db.session import SessionLocal


def test_recording_rejected_without_patient_consent(client, doctor_token):
    # Encounter 3 has pending consent
    enc_id = "c0000000-0000-0000-0000-000000000003"
    fake_audio = io.BytesIO(b"RIFF....WAVEfmt ....data....")
    
    res = client.post(
        f"/api/v1/encounters/{enc_id}/recordings/upload",
        headers={"Authorization": f"Bearer {doctor_token}"},
        files={"file": ("consultation.wav", fake_audio, "audio/wav")}
    )
    assert res.status_code == 409
    assert "consent has not been granted" in res.json()["detail"].lower()


def test_recording_rejected_for_invalid_format(client, doctor_token):
    # Encounter 1 has granted consent
    enc_id = "c0000000-0000-0000-0000-000000000001"
    fake_exe = io.BytesIO(b"MZ\x90\x00\x03\x00\x00\x00")
    
    res = client.post(
        f"/api/v1/encounters/{enc_id}/recordings/upload",
        headers={"Authorization": f"Bearer {doctor_token}"},
        files={"file": ("malware.exe", fake_exe, "application/octet-stream")}
    )
    assert res.status_code == 400
    assert "unsupported audio format" in res.json()["detail"].lower()


def test_audio_upload_success_with_granted_consent(client, doctor_token):
    enc_id = "c0000000-0000-0000-0000-000000000001"
    fake_audio = io.BytesIO(b"OggS\x00\x02\x00\x00\x00\x00\x00\x00\x00\x00" * 50)
    
    res = client.post(
        f"/api/v1/encounters/{enc_id}/recordings/upload",
        headers={"Authorization": f"Bearer {doctor_token}"},
        files={"file": ("clinical_audio.ogg", fake_audio, "audio/ogg")}
    )
    assert res.status_code == 200
    data = res.json()
    assert data["status"] == "uploaded"
    assert data["filename"] == "clinical_audio.ogg"


def test_chunked_upload_ordering_and_complete(client, doctor_token):
    enc_id = "c0000000-0000-0000-0000-000000000001"
    rec_id = "rec-chunk-test-123"

    # Upload chunk 0
    c0 = io.BytesIO(b"CHUNK_0_BYTES_AAA")
    res0 = client.post(
        f"/api/v1/encounters/{enc_id}/recordings/chunks",
        headers={"Authorization": f"Bearer {doctor_token}"},
        data={"chunk_index": 0, "total_chunks": 2, "recording_id": rec_id},
        files={"file": ("c0.part", c0, "application/octet-stream")}
    )
    assert res0.status_code == 200

    # Upload chunk 1
    c1 = io.BytesIO(b"CHUNK_1_BYTES_BBB")
    res1 = client.post(
        f"/api/v1/encounters/{enc_id}/recordings/chunks",
        headers={"Authorization": f"Bearer {doctor_token}"},
        data={"chunk_index": 1, "total_chunks": 2, "recording_id": rec_id},
        files={"file": ("c1.part", c1, "application/octet-stream")}
    )
    assert res1.status_code == 200

    # Complete chunk assembly
    res_comp = client.post(
        f"/api/v1/encounters/{enc_id}/recordings/complete",
        headers={"Authorization": f"Bearer {doctor_token}"},
        data={"recording_id": rec_id, "total_chunks": 2, "original_filename": "live_session.webm"}
    )
    assert res_comp.status_code == 200
    comp_data = res_comp.json()
    assert comp_data["status"] == "uploaded"
    assert comp_data["size_bytes"] == len(b"CHUNK_0_BYTES_AAACHUNK_1_BYTES_BBB")
