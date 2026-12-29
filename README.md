# MediScribe AI — BCA College Prototype

> **Clinical Ambient Scribe & Healthcare Documentation Platform**  
> Records doctor-patient consultations, transcribes speech, generates structured SOAP notes and prescription drafts, and mandates attending doctor verification and approval.

---

## 1. Non-Negotiable Clinical & Ethical Rules

1. **AI Only Drafts**: AI generates drafts with `status = 'draft'`. It never diagnoses, never issues prescriptions, and never modifies approved records. Approved records are immutable; amendments spawn version $N+1$.
2. **Zero Hallucination / Facts Integrity**: Missing dosages stay null and are flagged. Patient-reported allergies ("I think I had hives to penicillin") are recorded as `"reported, needs verification"`, never as confirmed allergies.
3. **Traceability**: Every extracted clinical item retains an array of `source_segment_ids` linking directly to the transcript utterances.
4. **Synthetic Data Only**: All demo and test patient records are 100% synthetic. Secrets live in `.env` (git-ignored).
5. **Informed Consent Gate**: Recording and transcription are blocked by API and UI until the patient's consent status is `granted`.
6. **Doctor Exclusivity**: Only authorized physicians can approve notes and prescriptions. Every access, edit, approval, and export is written to `audit_logs`.
7. **Doctor-Patient Isolation (RBAC)**: Doctors can only view their own assigned patients. Accessing another doctor's patient triggers HTTP 403 Forbidden and writes an audit event.
8. **Offline Mock Providers**: All AI providers sit behind abstract interfaces (`TranscriptionService`, `SummarizationService`) with offline mock fallbacks, allowing the full stack to run without cloud API keys.

---

## 2. Technology Stack & Key Modules

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS v4, Lucide Icons, Web Speech API (TTS)
- **Backend**: Python 3.14 / 3.11, FastAPI, SQLAlchemy 2, Pydantic v2, `pydantic-settings`, direct `bcrypt`, `python-jose`
- **Clinical Intelligence**:
  - **Billing Suggester**: ICD-10-CM diagnostic catalog + AMA 2021/2023 CPT E&M MDM calculation (99212–99215 / 99202–99205).
  - **DDI Safety**: Curated real-time drug-drug interaction matrix with blocking contraindications and mandatory doctor typed overrides.
  - **Interoperability**: Standard HL7 FHIR Release 4 JSON document bundle exporter.
  - **Longitudinal Lab Tracking**: Multi-visit biomarker trending (HbA1c, Glucose, Creatinine, Cholesterol) with interactive SVG charts and critical panic value detection.
  - **Doctor Macros**: Shorthand dot-phrase expansions (`.htn`, `.dm2`, `.normexam`, etc.).
  - **Accessible TTS Summary**: Browser SpeechSynthesis player in English, Hindi, and Kannada.
- **LLM Summarization Engines**: Google Gemini (Gemini 2.0 / 1.5 Flash), Groq (Llama 3.3 70B), OpenAI (GPT-4o / GPT-4o-mini), Ollama (Offline Local), and Deterministic Mock Fallback
- **Database**: PostgreSQL (schema `mediscribe`), UUID primary keys, versioning constraints
- **DIP & Machine Learning**: OpenCV (`cv2`), `scikit-learn` (TF-IDF + Logistic Regression), `pytesseract`, `jiwer`, `reportlab`

---

## 3. Quickstart Windows Setup (PowerShell)

### Step 1: Configure Backend Environment

```powershell
cd "c:\Users\Swast\Desktop\MediScribe AI"

# Create backend environment file (never commit .env!)
Copy-Item backend\.env.example backend\.env
```

Key environment variables in `backend/.env`:
- **Database:** `DATABASE_URL` (local PostgreSQL schema `mediscribe`, or Supabase Postgres with `sslmode=require`)
- **Security:** `JWT_SECRET_KEY`, `FILE_SIGNING_SECRET` (must be unique >=32 chars in non-dev environments)
- **Speech-to-Text:** `TRANSCRIPTION_PROVIDER=whisper_local` (`faster-whisper`), `WHISPER_MODEL_SIZE=tiny|base`
- **Clinical LLM:** `SUMMARIZATION_PROVIDER=llm`, `LLM_PROVIDER=gemini|groq|openai|ollama|mock`, plus matching `GEMINI_API_KEY`, `GROQ_API_KEY`, or `OPENAI_API_KEY` (kept strictly server-side)
- **OCR / PDF:** Embedded PDF extraction works out of the box via `pypdf`; for live image OCR install Tesseract-OCR and set `TESSERACT_PATH` (otherwise image OCR clearly falls back to `MediScribe Sample OCR (Fallback)`)
- **Storage:** `STORAGE_BACKEND=local` (or `supabase` with `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`, backend-only)

### Step 2: Run Database Migrations (Alembic)

```powershell
cd backend
python -m alembic upgrade head
# Current head: f6a7b8c9d0e1 (17 RLS-protected application tables + immutable audit_logs trigger)
```

For fresh synthetic demo data (optional):
```powershell
python -c "
import psycopg2
conn = psycopg2.connect('postgresql://visionscribe:visionscribe_secret@localhost:5432/visionscribe_db')
conn.autocommit = True
cur = conn.cursor()
with open('../database/seed_synthetic.sql', 'r', encoding='utf-8') as f:
    cur.execute(f.read())
conn.close()
"
```

### Step 3: Provision an Administrator Account (CLI-Only)

Public users cannot self-register as administrators. Create or update an admin account via CLI:

```powershell
cd backend
python scripts/provision_admin.py --email admin@example.com --full-name "Platform Admin"
```

### Step 4: Start Backend & Frontend

```powershell
# Terminal 1 — Backend API (http://127.0.0.1:8000/docs)
cd backend
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload

# Terminal 2 — Frontend UI (http://localhost:5173)
cd frontend
npm install
npm run dev
```

### Step 5: Portal Routes

| Portal | Routes |
| --- | --- |
| Role Selection | `/login` |
| Doctor Portal | `/doctor/login`, `/doctor/dashboard` |
| Patient Portal | `/patient/login`, `/patient/register`, `/patient/dashboard` |
| Administrator Portal | `/admin/login`, `/admin/dashboard` |

### Step 6: Run Automated Tests & Build

```powershell
# Backend (187 tests)
cd backend
python -m pytest tests/ -q

# Frontend (37 tests, lint, production build)
cd frontend
npm test
npm run lint
npm run build
```

---

## 4. Synthetic Demo Accounts & AI Status

| Role | Name | Email | Password | Purpose |
| --- | --- | --- | --- | --- |
| **Primary Doctor** | Dr. Sarah Chen, MD | `doctor@mediscribe.local` | `Doctor123!` | Synthetic demo doctor managing assigned patients |
| **Doctor B** | Dr. James Smith, MD | `dr.smith@mediscribe.local` | `Doctor123!` | Verifies cross-doctor isolation (`403 Forbidden`) |
| **Administrator** | CLI-provisioned | *(set via `provision_admin.py`)* | *(prompted securely)* | Never hardcoded in frontend code |

Check live readiness for Whisper, LLM providers, and OCR/PDF via `GET /api/v1/ai/status` (or inside **Settings**). Missing API keys or binaries are explicitly reported as `fallback_only` / `partial` / `unconfigured` — never disguised as live.

---

## 5. Empirical Evaluation Results

From [docs/evaluation.md](file:///c:/Users/Swast/Desktop/MediScribe%20AI/docs/evaluation.md):

- **Speech Transcription**: **0.00% WER** on studio acoustics; **7.04% WER** under ambient clinic background chatter.
- **OpenCV DIP Preprocessing**: Multi-distortion benchmark (`docs/dip_ocr_benchmark.json`) reduced average WER from **59.09% → 23.64% (-60.0%)** and average CER from **30.0% → 4.4% (-85.3%)**.
- **Clinical Sentence Classifier**: TF-IDF + Logistic Regression baseline (`ml/model.joblib`) achieved **93.67% test accuracy / 93.65% Macro-F1** ($n=79$, 5-fold CV **92.68% ± 3.48%**).
- **Prescription Safety Checks**: **100% detection** of missing dosage fields and penicillin cross-reactivity conflicts.

---

## 6. Limitations & Future Work

1. **Academic Prototype**: Designed for BCA academic demonstration; not approved by the FDA / CDSCO for actual clinical use without full clinical trials and medical device certification.
2. **Streaming WebSocket Transcription**: Current implementation processes chunked and complete audio; future versions can stream PCM audio over secure WebSockets.
3. **Distributed Workers**: Background tasks run within FastAPI's async task pool; production deployment should swap to Celery + Redis for distributed worker queues.
