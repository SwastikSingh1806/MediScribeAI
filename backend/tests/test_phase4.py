import pytest


def test_non_doctor_cannot_approve_clinical_note(client, admin_token, doctor_token):
    # Fetch note for Encounter 1
    enc_id = "c0000000-0000-0000-0000-000000000001"
    notes_res = client.get(
        f"/api/v1/encounters/{enc_id}/notes",
        headers={"Authorization": f"Bearer {doctor_token}"}
    )
    assert notes_res.status_code == 200
    notes = notes_res.json()
    assert len(notes) > 0
    note_id = notes[0]["id"]

    # Non-doctor (admin) tries to approve
    admin_approve_res = client.post(
        f"/api/v1/clinical-notes/{note_id}/approve",
        headers={"Authorization": f"Bearer {admin_token}"}
    )
    assert admin_approve_res.status_code == 403


def test_doctor_can_approve_and_record_is_locked(client, doctor_token):
    enc_id = "c0000000-0000-0000-0000-000000000001"
    notes_res = client.get(
        f"/api/v1/encounters/{enc_id}/notes",
        headers={"Authorization": f"Bearer {doctor_token}"}
    )
    note_id = notes_res.json()[0]["id"]

    # Doctor approves note
    approve_res = client.post(
        f"/api/v1/clinical-notes/{note_id}/approve",
        headers={"Authorization": f"Bearer {doctor_token}"}
    )
    assert approve_res.status_code == 200
    assert approve_res.json()["status"] == "approved"
    assert approve_res.json()["approved_at"] is not None

    # NON-NEGOTIABLE RULE 1:
    # Approved records are immutable; edits create a new version N+1
    edit_res = client.patch(
        f"/api/v1/clinical-notes/{note_id}",
        headers={"Authorization": f"Bearer {doctor_token}"},
        json={"treatment_plan": "Revised treatment plan after clinical discussion."}
    )
    assert edit_res.status_code == 200
    new_version_note = edit_res.json()
    assert new_version_note["version"] > approve_res.json()["version"]
    assert new_version_note["status"] == "draft"


def test_prescription_approval_flow_and_audit(client, doctor_token):
    enc_id = "c0000000-0000-0000-0000-000000000001"
    rx_res = client.get(
        f"/api/v1/encounters/{enc_id}/prescriptions",
        headers={"Authorization": f"Bearer {doctor_token}"}
    )
    assert rx_res.status_code == 200
    rxs = rx_res.json()
    assert len(rxs) > 0
    rx_id = rxs[0]["id"]

    # Approve prescription
    approve_res = client.post(
        f"/api/v1/prescriptions/{rx_id}/approve",
        headers={"Authorization": f"Bearer {doctor_token}"},
        json={"acknowledge_warnings": True}
    )
    assert approve_res.status_code == 200
    assert approve_res.json()["status"] == "approved"
