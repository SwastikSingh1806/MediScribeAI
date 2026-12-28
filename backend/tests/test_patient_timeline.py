import uuid


def test_unified_patient_timeline_search_filter_and_sort(client, doctor_token):
    headers = {"Authorization": f"Bearer {doctor_token}"}
    patients = client.get("/api/v1/patients", headers=headers).json()
    assert len(patients) >= 1
    patient_id = patients[0]["id"]

    # Default descending timeline returns counts and all event categories
    base = client.get(f"/api/v1/doctor/patients/{patient_id}/timeline", headers=headers)
    assert base.status_code == 200
    data = base.json()
    assert data["sort"] == "desc"
    assert isinstance(data["events"], list)
    assert isinstance(data["type_counts"], dict)
    assert data["total_events"] >= len(data["events"])

    # Verify chronological descending order
    timestamps_desc = [e.get("timestamp") or "" for e in data["events"]]
    assert timestamps_desc == sorted(timestamps_desc, reverse=True)

    # Ascending chronological sort
    asc = client.get(f"/api/v1/doctor/patients/{patient_id}/timeline?sort=asc", headers=headers)
    assert asc.status_code == 200
    timestamps_asc = [e.get("timestamp") or "" for e in asc.json()["events"]]
    assert timestamps_asc == sorted(timestamps_asc)

    # Event type filter
    notes_only = client.get(
        f"/api/v1/doctor/patients/{patient_id}/timeline?event_type=clinical_note,prescription",
        headers=headers,
    )
    assert notes_only.status_code == 200
    assert all(e["type"] in ("clinical_note", "prescription") for e in notes_only.json()["events"])

    # Important-only filter
    imp = client.get(
        f"/api/v1/doctor/patients/{patient_id}/timeline?important_only=true",
        headers=headers,
    )
    assert imp.status_code == 200
    assert all(e.get("important") is True for e in imp.json()["events"])

    # Keyword search returns only matching events
    q = "note"
    srch = client.get(f"/api/v1/doctor/patients/{patient_id}/timeline?search={q}", headers=headers)
    assert srch.status_code == 200
    for e in srch.json()["events"]:
        blob = f"{e.get('title','')} {e.get('detail','')} {e.get('status','')} {e.get('type','')}".lower()
        assert q in blob

    # Unknown patient returns 404
    assert client.get(f"/api/v1/doctor/patients/{uuid.uuid4()}/timeline", headers=headers).status_code == 404
