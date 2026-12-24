# MediScribe AI - Supabase Integration & Setup Guide

This guide details the step-by-step setup, configuration, security controls, and operational practices for connecting MediScribe AI to Supabase on Windows (PowerShell).

---

## 1. Architecture Overview

MediScribe AI integrates with Supabase for managed PostgreSQL database hosting and cloud object storage (`audio` and `documents`).

```
+-------------------------------------------------------------------------+
|                              FastAPI Backend                            |
|  - Validates JWT authentication (doctor credentials)                    |
|  - Enforces per-doctor isolation & patient consent                      |
|  - Uses SQLAlchemy Connection Pool with SSL & retry logic               |
|  - Interacts with Supabase Storage via backend-only Service Role        |
|  - Generates short-lived (15 min) signed URLs after ownership checks    |
+-------------------------------------------------------------------------+
             |                                              |
     (Session Pooler: 5432)                     (HTTPS REST API)
     (SSL mode=require)                         (Bearer Service-Role Key)
             v                                              v
+-----------------------------+               +---------------------------+
|    Supabase PostgreSQL      |               |     Supabase Storage      |
|  - Schema: mediscribe       |               |  - Private bucket: audio  |
|  - RLS enabled on 12 tables |               |  - Private bucket:        |
|  - Immutable audit trigger  |               |    documents              |
|  - Synthetic data labeled   |               |  - Direct public access:  |
|    (is_synthetic = TRUE)    |               |    BLOCKED                |
+-----------------------------+               +---------------------------+
```

### Safety Principles
1. **Synthetic Data Only**: Real patient health information (PHI) must never be uploaded or stored in development or staging Supabase environments.
2. **Backend-Only Credentials**: The Supabase Service Role key and database connection string reside strictly in `backend/.env` (git-ignored). The frontend application never receives or uses the service role key.
3. **No Unverified Claims**: We do not claim HIPAA compliance or end-to-end encryption without formal verification; data in transit is protected via TLS 1.3 / SSL (`sslmode=require`).
4. **Append-Only Auditing**: The `audit_logs` table has a database-level PostgreSQL trigger that rejects any `UPDATE` or `DELETE` operations.

---

## 2. Step-by-Step Setup on Windows (PowerShell)

### Step 2.1: Prerequisites
- Python 3.10+ (with virtual environment in `backend/.venv`)
- PostgreSQL client libraries (`libpq` installed via PostgreSQL or `psycopg2-binary`)
- Git for Windows
- Node.js 18+ (for frontend)

### Step 2.2: Create a Supabase Project
1. Log in to [supabase.com](https://supabase.com).
2. Click **New Project** and select your organization.
3. Enter Project Name (e.g., `mediscribe-ai-dev`), generate a strong database password, and choose your preferred cloud region.
4. Wait 1–2 minutes for the database cluster to provision.

---

### Step 2.3: Retrieve Dashboard Credentials

Navigate to your Supabase Project Dashboard:

#### A. Database Connection String (Pooler)
1. In the left navigation, click **Project Settings** (gear icon) > **Database**.
2. Scroll to the **Connection Pooling** section.
3. Select **Mode: Session** (port 5432) or **Transaction** (port 6543).
4. Copy the connection URI:
   ```
   postgresql://postgres.[PROJECT-REF]:[YOUR-PASSWORD]@aws-0-[REGION].pooler.supabase.com:5432/postgres?sslmode=require
   ```
   *Replace `[YOUR-PASSWORD]` with the actual database password.*

#### B. API URL and Service Role Key
1. In the left navigation, click **Project Settings** > **API**.
2. Under **Project URL**, copy the URL:
   ```
   https://[PROJECT-REF].supabase.co
   ```
3. Under **Project API Keys**, locate `service_role` (Secret).
4. Click **Reveal** and copy the secret key (starts with `sb_secret_` or JWT string).
   > **WARNING**: The `service_role` key bypasses Row Level Security. Never commit it to git, never expose it in frontend code, and never display it in application logs.

---

### Step 2.4: Create Storage Buckets
1. In the left navigation, click **Storage**.
2. Click **New Bucket**:
   - **Name**: `audio`
   - **Public bucket**: Leave **OFF** (Private).
   - Click **Save**.
3. Click **New Bucket** again:
   - **Name**: `documents`
   - **Public bucket**: Leave **OFF** (Private).
   - Click **Save**.

---

### Step 2.5: Configure Backend Environment

In PowerShell, copy `.env.example` to `backend/.env` (if not already present):

```powershell
Set-Location -Path "c:\Users\Swast\Desktop\MediScribe AI\backend"
if (-not (Test-Path ".env")) {
    Copy-Item ".env.example" ".env"
}
```

Edit `backend/.env` to configure your Supabase settings:

```dotenv
# Database Connection (Supabase Session Pooler)
DATABASE_URL=postgresql://postgres.[PROJECT-REF]:[YOUR-PASSWORD]@aws-0-[REGION].pooler.supabase.com:5432/postgres?sslmode=require

# Supabase Storage Configuration
SUPABASE_URL=https://[PROJECT-REF].supabase.co
SUPABASE_SERVICE_ROLE_KEY=[YOUR-SERVICE-ROLE-KEY]
STORAGE_BACKEND=supabase

# Pooler Optimization: Set to false if using PgBouncer transaction pooler (port 6543)
SUPABASE_DB_PREPARED_STATEMENTS=true
```

> **Note**: For local development or running tests offline without Supabase credentials, set:
> ```dotenv
> STORAGE_BACKEND=local
> DATABASE_URL=postgresql://mediscribe_user:mediscribe_pass@localhost:5432/mediscribe_dev
> ```

---

### Step 2.6: Run Database Migrations

Apply the complete database schema, Row Level Security policies, and audit log immutability triggers:

```powershell
Set-Location -Path "c:\Users\Swast\Desktop\MediScribe AI\backend"
python -m alembic upgrade head
```

Verify that the current head matches `b2c3d4e5f6a7`:

```powershell
python -m alembic current
```

---

### Step 2.7: Load Synthetic Seed Data

MediScribe AI includes a dedicated, idempotent synthetic seeder that tags all inserted records with `is_synthetic = TRUE`:

1. **Dry-Run Mode** (validates data integrity without writing to DB):
   ```powershell
   python scripts/seed_supabase.py --dry-run
   ```

2. **Live Seeding Mode**:
   ```powershell
   python scripts/seed_supabase.py
   ```

This seeds:
- 3 Doctor accounts (`dr.chen@mediscribe.local`, `dr.rodriguez@mediscribe.local`, `dr.patel@mediscribe.local`) with password `Password123!`
- 5 Synthetic patient records with mock demographics
- 3 Encounter records with consent flags (`CONSENTED_ALL`)
- Clinical notes, documents, and audit logs

---

### Step 2.8: Verify Readiness Probe

Start the backend server:

```powershell
uvicorn app.main:app --host 127.0.0.1 --port 8000
```

In another PowerShell terminal, query the readiness probe:

```powershell
Invoke-RestMethod -Uri "http://127.0.0.1:8000/ready" | ConvertTo-Json
```

Expected response when healthy:
```json
{
  "status": "ready",
  "database": "connected",
  "storage": "connected (supabase)",
  "environment": "development"
}
```

If the database or Supabase Storage is down or unreachable, the endpoint returns HTTP `503 Service Unavailable` with details on the failing component without leaking any passwords or keys.

---

## 3. Network & Connection Pooler Considerations

### IPv4 vs. IPv6 Resolution
- **Issue**: Supabase direct database hostnames (`db.[PROJECT-REF].supabase.co`) resolve exclusively to IPv6 addresses on free-tier projects. Windows machines or networks without IPv6 routing fail with:
  `could not translate host name "db.[...].supabase.co" to address` or timeout.
- **Solution**: Always use the **Supabase Connection Pooler** host (`aws-0-[REGION].pooler.supabase.com`), which has dual-stack IPv4 and IPv6 DNS records.

### Session Pooler (5432) vs. Transaction Pooler (6543)
| Parameter | Session Pooler (Port 5432) | Transaction Pooler (Port 6543) |
| :--- | :--- | :--- |
| **Protocol** | Full session state per connection | PgBouncer transaction-level pooling |
| **Prepared Statements** | Supported (`SUPABASE_DB_PREPARED_STATEMENTS=true`) | NOT supported across transactions |
| **Config Setting** | Default (`true`) | Must set `SUPABASE_DB_PREPARED_STATEMENTS=false` |
| **Best Used For** | Migrations (`alembic upgrade`), low concurrency | High-concurrency serverless / containerized tasks |

When `SUPABASE_DB_PREPARED_STATEMENTS=false`, MediScribe AI configures SQLAlchemy with `prepare_threshold=None` and `compiled_cache=None` in `app/db/session.py`, preventing `prepared statement "..." does not exist` errors.

---

## 4. Key Rotation Procedures

If the `SUPABASE_SERVICE_ROLE_KEY` or database password is compromised or rotated per policy:

### Rotating the Service Role Key
1. Go to Supabase Dashboard > **Project Settings** > **API**.
2. Scroll to **JWT Settings** > **JWT Secret**.
3. Click **Generate a new secret**. Note: This invalidates all existing Supabase API tokens.
4. Copy the new `service_role` key.
5. In your production environment or Windows host:
   - Update `backend/.env` with the new `SUPABASE_SERVICE_ROLE_KEY`.
   - Restart the FastAPI backend process:
     ```powershell
     Restart-Service mediscribe-backend # or stop and rerun uvicorn
     ```
6. Check `http://127.0.0.1:8000/ready` to verify storage connectivity.

### Rotating the Database Password
1. Go to Supabase Dashboard > **Project Settings** > **Database**.
2. Scroll to **Database Password** and click **Reset Database Password**.
3. Enter the new password and click **Confirm**.
4. Update `DATABASE_URL` in `backend/.env` with the new password.
5. Restart the backend process and verify with `/ready`.

---

## 5. Free Tier Limits & Boundaries

| Resource | Free Tier Limit | MediScribe AI Handling |
| :--- | :--- | :--- |
| **Database Size** | 500 MB | Sufficient for ~100k synthetic consultation text records. |
| **Storage Capacity** | 1 GB total | Audio recordings are capped at 25 MB per encounter; documents capped at 10 MB. |
| **Storage Operations** | 50,000 requests/month | Backend caches signed URLs and only requests URLs on-demand. |
| **Monthly Active Users** | 50,000 MAU | FastAPI manages its own JWT auth; does not consume Supabase Auth quotas. |
| **Inactivity Pausing** | Paused after 7 days inactive | If paused, navigate to Supabase Dashboard and click **Restore project**. |

---

## 6. Authentication Architecture & Migration Roadmap

### Current Architecture: FastAPI Independent JWT
MediScribe AI maintains its own authentication system:
- **Passwords**: Hashed with `bcrypt` (12 rounds) and stored in `mediscribe.doctors`.
- **JWT**: Signed using `SECRET_KEY` (HS256) with 60-minute expiration.
- **Why**: Keeps clinical auth isolated from third-party vendor outages, enables offline clinic operation, and enforces hospital-controlled role-based access control.

### Future Migration Path: Supabase Auth (GoTrue)
If migrating to Supabase Auth in the future:
1. Export doctor profiles from `mediscribe.doctors` into `auth.users` via Supabase Admin API.
2. Update `app/core/security.py` to verify JWTs using Supabase's public JWKS (`https://[PROJECT-REF].supabase.co/auth/v1/.well-known/jwks.json`).
3. Embed `doctor_id` as a custom claim in the Supabase user app_metadata.
4. Replace FastAPI `/auth/login` endpoint with a redirect to Supabase GoTrue or client-side `supabase.auth.signInWithPassword()`.
5. Update PostgreSQL RLS policies to inspect `auth.uid()` rather than relying solely on backend-enforced doctor filtering.

---

## 7. Security & Compliance Checklist

- [x] **No Secrets in Repo**: `backend/.env` is listed in `.gitignore`. Verified with git commands.
- [x] **No Service Role in Frontend**: Search confirms zero occurrences of `SUPABASE_SERVICE_ROLE_KEY` or service keys in `frontend/src`.
- [x] **Masked Database URL**: Config logging uses `get_masked_database_url()` to suppress database passwords in logs.
- [x] **Row Level Security (RLS)**: Enabled across all 12 tables in migration `a1e2f3b4c5d6`.
- [x] **Immutable Audit Trail**: PostgreSQL trigger `trg_audit_logs_immutable` prohibits `UPDATE` and `DELETE` queries on `audit_logs`.
- [x] **Signed URL Expiration**: Storage URLs expire after 900 seconds (15 minutes).
- [x] **Doctor Isolation**: Enforced in FastAPI endpoints (`patient.doctor_id == current_user.id`) and validated with integration tests.
- [x] **File Content Validation**: Uploads are checked for magic bytes (audio: WAV/MP3/M4A/WebM; docs: PDF/PNG/JPEG) and size limits prior to cloud transmission.
- [x] **Secret-Scrubbed Errors**: Supabase Storage failure handlers strip out API tokens and URLs before throwing HTTP exceptions.
