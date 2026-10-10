# MediScribe AI — API Specification

The MediScribe AI REST API runs under the `/api/v1` prefix. All endpoints enforce JSON schemas and require Bearer JWT authentication (except `/health` and `/auth/login`).

---

## Base Configuration
- **Base URL**: `http://localhost:8000/api/v1`
- **Health Check**: `GET http://localhost:8000/health`
- **Swagger Docs**: `http://localhost:8000/docs`
- **CORS Allowed Origin**: `http://localhost:5173`

---

## 1. Authentication & RBAC

| Method | Endpoint | Access | Description |
|---|---|:---:|---|
| `POST` | `/auth/login` | Public | Authenticates doctor or admin; returns JWT token. |
| `GET` | `/auth/me` | Doctor / Admin | Returns authenticated provider profile & role. |

### `POST /auth/login`
```json
// Request Body
{
  "email": "doctor@mediscribe.local",
  "password": "Doctor123!"
}

// Response (200 OK)
{
  "access_token": "eyJhbGciOi...",
  "token_type": "bearer",
  "user": {
    "id": "a0000000-0000-0000-0000-000000000001",
    "email": "doctor@mediscribe.local",
    "full_name": "Dr. Sarah Chen, MD",
    "role": "doctor",
    "license_number": "MD-94821",
    "is_active": true,
    "created_at": "2026-10-10T19:20:00Z"
  }
}
```

---

## 2. Patients (Doctor Isolation Enforced)

| Method | Endpoint | Access | Description |
|---|---|:---:|---|
| `GET` | `/patients` | Doctor / Admin | Lists assigned patients (doctors only see their own). |
| `POST` | `/patients` | Doctor / Admin | Creates a new synthetic patient record. |
| `GET` | `/patients/{id}` | Doctor / Admin | Retrieves detailed patient chart with encounter history. |

---

## 3. Encounters & Consent Management

| Method | Endpoint | Access | Description |
|---|---|:---:|---|
| `GET` | `/encounters` | Doctor | Lists consultations for the logged-in doctor. |
| `POST` | `/encounters` | Doctor | Creates a consultation for an assigned patient. |
| `GET` | `/encounters/{id}` | Doctor | Retrieves consultation details. |
| `POST` | `/encounters/{id}/consent` | Doctor | Updates consent (`granted` or `revoked`). |
| `DELETE` | `/encounters/{id}` | Doctor | Purges encounter audio, transcript, and notes with audit log. |
| `GET` | `/encounters/dashboard/stats`| Doctor | Summary stats (active consultations, draft count). |

---

## 4. Audio Recordings (Private Vault Storage)

| Method | Endpoint | Access | Description |
|---|---|:---:|---|
| `POST` | `/encounters/{id}/recordings/upload` | Doctor | Direct audio upload (`.wav`, `.mp3`, `.m4a`, `.webm`). Blocked if consent not granted. |
| `POST` | `/encounters/{id}/recordings/chunks` | Doctor | Uploads audio chunk with sequence verification. |
| `POST` | `/encounters/{id}/recordings/complete` | Doctor | Reassembles chunks into private storage file. |

---

## 5. Transcription & Structured Notes

| Method | Endpoint | Access | Description |
|---|---|:---:|---|
| `POST` | `/encounters/{id}/transcribe` | Doctor | Queues background transcription task. |
| `GET` | `/jobs/{job_id}` | Doctor / Admin | Polls async job progress (0-100%). |
| `GET` | `/encounters/{id}/transcript` | Doctor | Gets current transcript with timestamp segments. |
| `PATCH` | `/encounters/{id}/transcript` | Doctor | Amends transcript; creates version $N+1$. |
| `POST` | `/encounters/{id}/notes/generate` | Doctor | Extracts SOAP note and draft prescriptions. |
| `GET` | `/encounters/{id}/notes` | Doctor | Gets all versions of clinical notes for encounter. |
| `PATCH` | `/clinical-notes/{id}` | Doctor | Edits draft note; if approved, increments version to $N+1$. |
| `POST` | `/clinical-notes/{id}/approve` | Doctor Only | Cryptographically signs and locks note. |
| `GET` | `/clinical-notes/{id}/pdf` | Doctor | Generates ReportLab PDF (refuses unapproved drafts). |

---

## 6. Prescriptions & Safety Checks

| Method | Endpoint | Access | Description |
|---|---|:---:|---|
| `GET` | `/encounters/{id}/prescriptions` | Doctor | Gets extracted prescription items with safety flags. |
| `POST` | `/prescriptions/{id}/approve` | Doctor Only | Doctor signs prescription order. Requires explicit acknowledgment if warnings exist. |

---

## 7. Document OCR & Image Enhancement

| Method | Endpoint | Access | Description |
|---|---|:---:|---|
| `POST` | `/documents` | Doctor | Uploads medical document image (`.png`, `.jpg`). |
| `POST` | `/documents/{id}/extract-text` | Doctor | Runs OpenCV DIP pipeline & OCR extraction. |
| `POST` | `/documents/{id}/verify` | Doctor | Doctor attests to extracted text before chart attachment. |

---

## 8. Machine Learning & Audit Logs

| Method | Endpoint | Access | Description |
|---|---|:---:|---|
| `POST` | `/ml/classify-sentences` | Doctor | Classifies consultation sentences into SOAP sections. |
| `GET` | `/audit-logs` | Admin Only | Immutable security audit trail viewer. |
