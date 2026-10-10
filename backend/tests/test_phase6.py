import io
import pytest


def test_pdf_export_refuses_unapproved_draft(client, doctor_token):
    # Create encounter draft note
    enc_id = "c0000000-0000-0000-0000-000000000002"
    gen_res = client.post(
        f"/api/v1/encounters/{enc_id}/notes/generate",
        headers={"Authorization": f"Bearer {doctor_token}"}
    )
    assert gen_res.status_code == 200
    draft_id = gen_res.json()["id"]
    assert gen_res.json()["status"] == "draft"

    # Try exporting unapproved draft to PDF
    pdf_res = client.get(
        f"/api/v1/clinical-notes/{draft_id}/pdf",
        headers={"Authorization": f"Bearer {doctor_token}"}
    )
    assert pdf_res.status_code == 400
    assert "Cannot export unapproved" in pdf_res.json()["detail"]


def test_pdf_export_succeeds_for_approved_note(client, doctor_token):
    enc_id = "c0000000-0000-0000-0000-000000000002"
    notes_res = client.get(
        f"/api/v1/encounters/{enc_id}/notes",
        headers={"Authorization": f"Bearer {doctor_token}"}
    )
    note_id = notes_res.json()[0]["id"]

    # Approve note
    client.post(
        f"/api/v1/clinical-notes/{note_id}/approve",
        headers={"Authorization": f"Bearer {doctor_token}"}
    )

    # Export PDF
    pdf_res = client.get(
        f"/api/v1/clinical-notes/{note_id}/pdf",
        headers={"Authorization": f"Bearer {doctor_token}"}
    )
    assert pdf_res.status_code == 200
    assert pdf_res.headers["content-type"] == "application/pdf"
    assert pdf_res.content.startswith(b"%PDF")


def test_encounter_deletion_flow(client, doctor_token):
    # Create a consultation encounter to test deletion
    patient_id = "b0000000-0000-0000-0000-000000000001"
    create_res = client.post(
        "/api/v1/encounters",
        headers={"Authorization": f"Bearer {doctor_token}"},
        json={"patient_id": patient_id}
    )
    assert create_res.status_code == 201
    enc_id = create_res.json()["id"]

    # Delete encounter
    del_res = client.delete(
        f"/api/v1/encounters/{enc_id}",
        headers={"Authorization": f"Bearer {doctor_token}"}
    )
    assert del_res.status_code == 200

    # Verify encounter no longer exists
    get_res = client.get(
        f"/api/v1/encounters/{enc_id}",
        headers={"Authorization": f"Bearer {doctor_token}"}
    )
    assert get_res.status_code == 404
