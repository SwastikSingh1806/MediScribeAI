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

### Step 1: Clone & Configure Environment

```powershell
cd "c:\Users\Swast\Desktop\MediScribe AI"

# Backend configuration
Copy-Item backend\.env.example backend\.env
```

### Step 2: Database Initialization & Seeding

```powershell
python -c "
import psycopg2
conn = psycopg2.connect('postgresql://visionscribe:visionscribe_secret@localhost:5432/visionscribe_db')
conn.autocommit = True
cur = conn.cursor()
with open('database/schema.sql', 'r', encoding='utf-8') as f:
    cur.execute(f.read())
with open('database/seed_synthetic.sql', 'r', encoding='utf-8') as f:
    cur.execute(f.read())
print('PostgreSQL schema and synthetic seed loaded successfully!')
conn.close()
"
```

### Step 3: Run Automated Test Suite (154 Backend + 29 Frontend Tests)

```powershell
# Run the complete verification pipeline (Pytest, Vitest, Linter, Build, DB)
powershell scripts/verify.ps1

# Or run backend pytest suite individually (154 tests)
python -m pytest backend/tests/ -v
```

### Step 4: Start Backend API Server

```powershell
cd backend
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

*API available at `http://127.0.0.1:8000/docs` (Swagger UI).*

### Step 5: Start Frontend Dev Server (Separate Terminal)

```powershell
cd frontend
npm install
npm run dev
```

*Frontend available at `http://localhost:5173`.*

---

## 4. Synthetic Demo Accounts

| Role | Name | Email | Password | Purpose |
| --- | --- | --- | --- | --- |
| **Primary Doctor** | Dr. Sarah Chen, MD | `doctor@mediscribe.local` | `Doctor123!` | Manages 5 synthetic patients, records, and approves notes |
| **Doctor B** | Dr. James Smith, MD | `dr.smith@mediscribe.local` | `Doctor123!` | Verifies patient isolation (cannot access Dr. Chen's patients) |
| **Administrator** | Clinical Admin | `admin@mediscribe.local` | `Admin123!` | System monitoring and viewing `audit_logs` |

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
