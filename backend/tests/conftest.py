import pytest
from fastapi.testclient import TestClient
from app.main import app


@pytest.fixture(scope="session")
def client():
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture(scope="session")
def doctor_token(client):
    res = client.post(
        "/api/v1/auth/login",
        json={"email": "doctor@mediscribe.local", "password": "Doctor123!"}
    )
    assert res.status_code == 200
    return res.json()["access_token"]


@pytest.fixture(scope="session")
def doctor_b_token(client):
    res = client.post(
        "/api/v1/auth/login",
        json={"email": "dr.smith@mediscribe.local", "password": "Doctor123!"}
    )
    assert res.status_code == 200
    return res.json()["access_token"]


@pytest.fixture(scope="session")
def admin_token(client):
    res = client.post(
        "/api/v1/auth/login",
        json={"email": "admin@mediscribe.local", "password": "Admin123!"}
    )
    assert res.status_code == 200
    return res.json()["access_token"]
