# MediScribe AI — Software & Clinical Architecture

## 1. System Overview

MediScribe AI is a full-stack clinical documentation system that acts as an intelligent medical scribe for doctor-patient consultations. It records or intakes clinical audio, generates transcripts with timestamped segments, extracts structured SOAP clinical notes and prescription drafts, and strictly mandates attending doctor review and sign-off.

---

## 2. Architecture Diagram

```mermaid
graph TD
    Client["React + Vite Frontend (Port 5173)"]
    API["FastAPI Gateway (Port 8000 /api/v1)"]
    DB[("PostgreSQL Database (mediscribe schema)")]
    Vault[("Private Storage Vault (storage/private_clinical_records)")]
    Workers["Background Tasks / Async Worker"]
    STT["Speech-to-Text Service (Faster-Whisper / Mock)"]
    NLP["Clinical NLP Extractor (SOAP & Allergy Gate)"]
    CV["OpenCV DIP Pipeline (Deskew, CLAHE, Threshold)"]
    OCR["OCR Engine (Tesseract / Fallback)"]
    ML["Sentence Classifier (TF-IDF + LogReg)"]
    PDF["ReportLab PDF Generator"]
    Billing["Billing & CPT Coder (ICD-10 & AMA MDM Engine)"]
    DDI["Drug-Drug Interaction Matrix & Safety Engine"]
    FHIR["HL7 FHIR R4 Exporter Service"]
    Trends["Longitudinal Lab Trends & Critical Alert Engine"]

    Client -->|JWT Authenticated Requests| API
    API -->|Read/Write Records| DB
    API -->|Store Raw Audio & Scans| Vault
    API -->|Dispatch Background Jobs| Workers
    Workers -->|Process Audio| STT
    Workers -->|Extract Structured Data| NLP
    API -->|Preprocess Images| CV
    CV -->|OCR Text Extraction| OCR
    API -->|Classify Note Sections| ML
    API -->|Export Approved Records| PDF
    API -->|Suggest Diagnostic & E/M Codes| Billing
    API -->|Real-Time Interaction Screening| DDI
    API -->|Export Interoperable Bundles| FHIR
    API -->|Compute Biomarker Trends & Panics| Trends
```

---

## 3. End-to-End Clinical Data Flow

1. **Informed Consent Gate**: The consultation begins in `scheduled` status. The doctor requests consent from the patient; the consent gate marks `consent_status = 'granted'`. Audio recording and file processing are strictly blocked until this state is verified in the database.
2. **Audio Capture & Storage**: Audio recorded via `MediaRecorder` or uploaded as `.wav` / `.webm` is chunked or streamed into a private folder outside the web root (`storage/private_clinical_records`). The database only tracks a randomized `storage_key`.
3. **Speech-to-Text Transcription**: The background task queues the audio file to the `TranscriptionService`. The model segments dialogue with millisecond timestamps, speaker labels (`Doctor`, `Patient`), and confidence ratings.
4. **Structured Clinical Extraction (Rule 1 & 2)**:
   - The NLP extractor maps dialogue into standard SOAP format: Chief Complaint, HPI, Past Medical History, Allergies, Examination Findings, Assessment, Treatment Plan, and Follow-up.
   - **Negation Preservation**: Statements such as "no fever" or "denies chest pain" are retained verbatim in the HPI.
   - **Allergy Verification Status**: Any patient-reported allergy is tagged as `"reported, needs verification"`, preventing false confirmed clinical allergies.
   - **Segment Citation Traceability**: Every extracted clinical fact stores an array of `source_segment_ids`.
5. **Real-Time Drug-Drug Interaction (DDI) & Prescription Safety**:
   - Medication orders are parsed into structured items.
   - Prescriptions are cross-checked against the patient's active allergies and a curated offline drug interaction matrix covering major combinations (e.g., Warfarin + NSAIDs, ACEi + Potassium/Spironolactone, SSRIs + Tramadol, Statin + Macrolides).
   - High-risk (`CONTRAINDICATED`) interactions block approval unless the physician provides a mandatory, typed clinical rationale (minimum 10 characters).
6. **Automated ICD-10-CM & AMA 2021/2023 CPT Billing Suggester**:
   - The billing engine analyzes encounter diagnoses and clinical narratives against an ICD-10 catalog with confidence scoring and extracted clinical evidence.
   - Evaluates outpatient Medical Decision Making (MDM) using AMA 2021/2023 scoring across 3 elements: Number/Complexity of Problems, Amount/Complexity of Data Reviewed, and Risk of Complications/Morbidity.
   - Generates compliant CPT E&M code suggestions (99212–99215 for established, 99202–99205 for new patients), requiring explicit doctor review, adjustment, and sign-off.
7. **Longitudinal Lab Trends & Critical Panic Alerts**:
   - Analyzes OCR-parsed lab documents chronologically across encounters for key biomarkers (HbA1c, Fasting Blood Glucose, Serum Creatinine, Total Cholesterol, etc.).
   - Computes baseline vs. latest delta and percentage change with clinical trajectory indicators (`improving`, `deteriorating`, `stable`).
   - Flags critical panic thresholds (e.g., Potassium < 2.8 or > 6.2 mEq/L, Troponin I > 0.04 ng/mL, Platelets < 50,000 /uL) with high-visibility alerts.
8. **Doctor Sign-Off & Approval**:
   - Only the attending physician can approve the clinical note and prescription (`require_role(['doctor'])`).
   - Approval executes inside a database transaction (`SELECT ... FOR UPDATE`), setting `status = 'approved'` and capturing the physician's UUID and timestamp.
   - **Immutability Principle**: Once approved, rows are locked. Any subsequent doctor amendment creates version $N+1$ as a new draft.
9. **Tamper-Evident PDF & HL7 FHIR R4 Export**:
   - Approved records can be exported to official ReportLab PDFs with provider credentials and legal attestation banners.
   - Consultations can be exported as standard HL7 FHIR Release 4 JSON document bundles containing `Composition`, `Patient`, `Practitioner`, `Encounter`, `Condition`, `MedicationRequest`, and `Observation` resources.
10. **Audit Trail**: Every access, edit, consent update, approval, billing confirmation, and FHIR export is recorded in `audit_logs` with timestamps and IP addresses.
