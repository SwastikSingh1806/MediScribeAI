import pytest
from app.services.clinical_extraction import ClinicalExtractor


def test_transcription_job_trigger_and_poll(client, doctor_token):
    enc_id = "c0000000-0000-0000-0000-000000000001"
    res = client.post(
        f"/api/v1/encounters/{enc_id}/transcribe",
        headers={"Authorization": f"Bearer {doctor_token}"}
    )
    assert res.status_code == 200
    data = res.json()
    assert "job_id" in data
    job_id = data["job_id"]

    # Poll status (authenticated after security hardening)
    job_res = client.get(
        f"/api/v1/jobs/{job_id}",
        headers={"Authorization": f"Bearer {doctor_token}"},
    )
    assert job_res.status_code == 200
    job_info = job_res.json()
    assert job_info["type"] == "TRANSCRIPTION"
    assert job_info["status"] in ["pending", "processing", "completed"]


def test_transcript_edit_creates_new_version(client, doctor_token):
    enc_id = "c0000000-0000-0000-0000-000000000001"
    # Get or create initial transcript
    patch_res = client.patch(
        f"/api/v1/encounters/{enc_id}/transcript",
        headers={"Authorization": f"Bearer {doctor_token}"},
        json={
            "raw_text": "Good morning Johnathan. Patient reports mild fever and dry cough.",
            "segments": [
                {"id": "seg-1", "start": 0.0, "end": 3.0, "speaker": "Doctor", "text": "Good morning Johnathan.", "confidence": 0.99},
                {"id": "seg-2", "start": 3.2, "end": 7.0, "speaker": "Patient", "text": "Patient reports mild fever and dry cough.", "confidence": 0.96}
            ]
        }
    )
    assert patch_res.status_code == 200
    ver1 = patch_res.json()["version"]

    # Edit again
    patch_res2 = client.patch(
        f"/api/v1/encounters/{enc_id}/transcript",
        headers={"Authorization": f"Bearer {doctor_token}"},
        json={"raw_text": "Amended transcript text."}
    )
    assert patch_res2.status_code == 200
    ver2 = patch_res2.json()["version"]
    assert ver2 > ver1


def test_negation_preservation_and_allergy_verification():
    # Unit test on clinical extraction service
    segments = [
        {"id": "seg-1", "text": "Patient has dry cough for 4 days.", "speaker": "Patient"},
        {"id": "seg-2", "text": "No fever at all and no chest pain.", "speaker": "Patient"},
        {"id": "seg-3", "text": "I think I am allergic to penicillin as a child.", "speaker": "Patient"}
    ]

    extraction = ClinicalExtractor.extract_from_segments(segments, patient_known_allergies="Reported penicillin")
    
    # Check negation preservation in HPI
    hpi = extraction.history_of_present_illness.value.lower()
    assert "denies fever" in hpi or "no fever" in hpi
    assert "chest pain" in hpi

    # Check NON-NEGOTIABLE RULE 2:
    # Patient-reported allergy stored as 'reported, needs verification', NOT confirmed
    assert extraction.allergies.status == "reported, needs verification"
    assert "penicillin" in extraction.allergies.value.lower()
    assert len(extraction.allergies.source_segment_ids) > 0


def test_generate_clinical_note_endpoint(client, doctor_token):
    enc_id = "c0000000-0000-0000-0000-000000000001"
    res = client.post(
        f"/api/v1/encounters/{enc_id}/notes/generate",
        headers={"Authorization": f"Bearer {doctor_token}"}
    )
    assert res.status_code == 200
    note = res.json()
    assert note["status"] == "draft"
    assert note["chief_complaint"] is not None
    assert note["history_of_present_illness"] is not None
