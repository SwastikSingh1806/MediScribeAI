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
5. **Prescription Safety Review**: Medication orders are parsed into individual items. Missing fields (such as missing dosages or durations) are left null with a warning flag. Allergy conflicts (e.g. penicillin vs amoxicillin) are flagged.
6. **Doctor Sign-Off & Approval**:
   - Only the attending physician can approve the clinical note and prescription (`require_role(['doctor'])`).
   - Approval executes inside a database transaction (`SELECT ... FOR UPDATE`), setting `status = 'approved'` and capturing the physician's UUID and timestamp.
   - **Immutability Principle**: Once approved, rows are locked. Any subsequent doctor amendment creates version $N+1$ as a new draft.
7. **Tamper-Evident PDF Export**: Approved records are exported to official ReportLab PDFs featuring provider credentials, legal attestation banners, and version tags. Unapproved drafts are strictly rejected.
8. **Audit Trail**: Every access, edit, consent update, approval, and export is recorded in `audit_logs` with timestamps and IP addresses.
