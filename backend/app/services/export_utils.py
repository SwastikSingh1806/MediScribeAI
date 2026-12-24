import os
import shutil
import uuid
import logging
from typing import Dict, Any, Optional, Union
from sqlalchemy.orm import Session
from app.core.config import settings
from app.db.models import Encounter, Transcript, Patient, User

logger = logging.getLogger("mediscribe.export_utils")


def export_live_recording(
    audio_content_or_path: Union[bytes, str],
    encounter_id: Union[uuid.UUID, str],
    original_filename: str = "live_consultation.webm"
) -> Optional[Dict[str, str]]:
    """
    Auto-exports the recorded audio to the outputs folder if AUTO_EXPORT_TO_OUTPUTS is enabled.
    Returns dict of output paths if successful, None otherwise.
    """
    if not getattr(settings, "AUTO_EXPORT_TO_OUTPUTS", True):
        return None

    outputs_dir = settings.OUTPUTS_DIR
    os.makedirs(outputs_dir, exist_ok=True)

    ext = os.path.splitext(original_filename)[1].lower() or ".webm"
    latest_path = os.path.join(outputs_dir, f"latest_live_recording{ext}")
    enc_path = os.path.join(outputs_dir, f"{str(encounter_id)}_recording{ext}")

    try:
        if isinstance(audio_content_or_path, bytes):
            with open(latest_path, "wb") as f:
                f.write(audio_content_or_path)
            shutil.copyfile(latest_path, enc_path)
        elif isinstance(audio_content_or_path, str) and os.path.exists(audio_content_or_path):
            shutil.copyfile(audio_content_or_path, latest_path)
            shutil.copyfile(audio_content_or_path, enc_path)
        else:
            return None

        logger.info(f"Auto-exported live recording to {latest_path}")
        return {
            "latest_recording": latest_path,
            "encounter_recording": enc_path
        }
    except Exception as e:
        logger.warning(f"Could not auto-export live recording to outputs: {e}")
        return None


def export_live_conversation(
    encounter_id: Union[uuid.UUID, str],
    transcript: Transcript,
    db: Session
) -> Optional[Dict[str, str]]:
    """
    Auto-exports the transcribed conversation and LLM prompt to the outputs folder
    if AUTO_EXPORT_TO_OUTPUTS is enabled.
    """
    if not getattr(settings, "AUTO_EXPORT_TO_OUTPUTS", True):
        return None

    outputs_dir = settings.OUTPUTS_DIR
    os.makedirs(outputs_dir, exist_ok=True)

    enc_uuid = uuid.UUID(str(encounter_id)) if isinstance(encounter_id, str) else encounter_id
    enc = db.query(Encounter).filter(Encounter.id == enc_uuid).first()
    p = db.query(Patient).filter(Patient.id == enc.patient_id).first() if enc else None
    doc = db.query(User).filter(User.id == enc.doctor_id).first() if enc else None

    patient_name = f"{p.first_name} {p.last_name}" if p else "Patient"
    patient_dob = str(p.date_of_birth) if p and p.date_of_birth else "N/A"
    patient_gender = p.gender if p else "Unknown"
    patient_allergies = p.known_allergies if p and p.known_allergies else "None reported"
    doctor_name = doc.full_name if doc else "Attending Physician"
    doc_lic = f" (Lic: {doc.license_number})" if doc and doc.license_number else ""

    # Build speaker-by-speaker transcript text
    segments = transcript.segments_json or []
    dialogue_lines = []
    dialogue_prompt_lines = []

    for s in segments:
        st = float(s.get("start", 0.0))
        et = float(s.get("end", 0.0))
        speaker = s.get("speaker", "speaker").capitalize()
        if speaker.lower() == "doctor" and doc:
            speaker_label = doc.full_name
        elif speaker.lower() == "patient" and p:
            speaker_label = f"{p.first_name} {p.last_name}"
        else:
            speaker_label = speaker

        text = s.get("text", "").strip()
        time_str = f"[{int(st // 60):02d}:{int(st % 60):02d} - {int(et // 60):02d}:{int(et % 60):02d}]"
        dialogue_lines.append(f"{time_str} {speaker_label}:\n{text}\n")
        dialogue_prompt_lines.append(f"{time_str} {speaker_label}: {text}")

    dialogue_text = "\n".join(dialogue_lines) if dialogue_lines else (transcript.raw_text or "")
    dialogue_prompt_block = "\n".join(dialogue_prompt_lines) if dialogue_prompt_lines else (transcript.raw_text or "")

    # 1. Plain text conversation file
    convo_content = f"""DOCTOR-PATIENT CONSULTATION CONVERSATION

Date: {enc.encounter_date.strftime('%B %d, %Y') if enc and enc.encounter_date else 'October 2026'}
Attending Physician: {doctor_name}{doc_lic}
Patient Name: {patient_name}
DOB: {patient_dob}
Gender: {patient_gender}
Reported Allergies: {patient_allergies}

================================================================================
CONVERSATION DIALOGUE (SPEAKER-BY-SPEAKER)
================================================================================

{dialogue_text}

================================================================================
RAW CONTINUOUS TRANSCRIPT TEXT
================================================================================

{transcript.raw_text}
"""

    # 2. Markdown LLM Prompt Template
    prompt_content = f"""# Clinical Scribe LLM Prompt: Consultation Summary & Prescription Extraction

You can copy and paste the prompt below directly into an LLM to generate the clinical summary (SOAP note) and prescription draft.

---

```markdown
You are an expert clinical documentation assistant and medical scribe.
Analyze the following doctor-patient consultation dialogue and produce:
1. A structured clinical SOAP Note (Subjective, Objective, Assessment, Plan).
2. A structured Prescription Table.

### Non-Negotiable Clinical Rules:
- Fact Integrity: Extract only facts directly stated in the consultation. Do not invent or assume missing dosages.
- Negation Preservation: Explicitly document negative findings (e.g., "denies fever", "no chest pain").
- Allergy Verification: Patient-reported childhood allergies must be documented as "reported, needs verification", not confirmed allergies.
- Traceability: For each medication and key fact, quote the exact statement from the conversation.

---

### Patient Demographics
- Patient Name: {patient_name}
- Date of Birth: {patient_dob}
- Gender: {patient_gender}
- Known Allergies: {patient_allergies}
- Attending Physician: {doctor_name}{doc_lic}

---

### Consultation Transcript

{dialogue_prompt_block}

---

### Desired Output Format

#### 1. SOAP Clinical Note
- **Subjective**:
  - Chief Complaint:
  - History of Present Illness (HPI):
  - Relevant Medical / Allergy History:
- **Objective**:
  - Physical Examination Findings:
- **Assessment**:
  - Clinical Impression / Diagnosis:
- **Plan**:
  - Treatment & Medications:
  - Patient Instructions / Lifestyle:
  - Follow-up Criteria / Red Flags:

#### 2. Prescription Draft
| Medicine Name | Strength / Formulation | Dose | Route | Frequency | Duration | Instructions | Safety Notes / Allergy Checks |
|---|---|---|---|---|---|---|---|
```
"""

    latest_convo_path = os.path.join(outputs_dir, "consultation_conversation.txt")
    enc_convo_path = os.path.join(outputs_dir, f"{str(encounter_id)}_conversation.txt")
    prompt_path = os.path.join(outputs_dir, "consultation_prompt.md")

    try:
        with open(latest_convo_path, "w", encoding="utf-8") as f:
            f.write(convo_content)
        with open(enc_convo_path, "w", encoding="utf-8") as f:
            f.write(convo_content)
        with open(prompt_path, "w", encoding="utf-8") as f:
            f.write(prompt_content)

        logger.info(f"Auto-exported conversation and prompt to {latest_convo_path} and {prompt_path}")
        return {
            "conversation_file": latest_convo_path,
            "encounter_conversation_file": enc_convo_path,
            "prompt_file": prompt_path
        }
    except Exception as e:
        logger.warning(f"Could not auto-export conversation to outputs: {e}")
        return None


def export_llm_summary(
    encounter_id: Union[uuid.UUID, str],
    clinical_note: Any,
    extracted: Any,
    db: Session
) -> Optional[Dict[str, str]]:
    """
    Auto-exports the LLM consultation summary and structured clinical note
    to the outputs folder if AUTO_EXPORT_TO_OUTPUTS is enabled.
    """
    import json
    if not getattr(settings, "AUTO_EXPORT_TO_OUTPUTS", True):
        return None

    outputs_dir = settings.OUTPUTS_DIR
    os.makedirs(outputs_dir, exist_ok=True)

    enc_uuid = uuid.UUID(str(encounter_id)) if isinstance(encounter_id, str) else encounter_id
    enc = db.query(Encounter).filter(Encounter.id == enc_uuid).first()
    p = db.query(Patient).filter(Patient.id == enc.patient_id).first() if enc else None
    doc = db.query(User).filter(User.id == enc.doctor_id).first() if enc else None

    patient_name = f"{p.first_name} {p.last_name}" if p else "Patient"
    doctor_name = doc.full_name if doc else "Attending Physician"
    prov_info = extracted.provider_info if hasattr(extracted, "provider_info") and extracted.provider_info else {}
    prov_name = prov_info.get("provider", "LLM") if isinstance(prov_info, dict) else "LLM"
    mod_name = prov_info.get("model", "standard") if isinstance(prov_info, dict) else "standard"

    summary_md = f"""# MediScribe AI — LLM Clinical Consultation Summary

**Attending Physician:** {doctor_name}  
**Patient:** {patient_name}  
**Encounter Date:** {enc.encounter_date.strftime('%B %d, %Y') if enc and enc.encounter_date else 'October 2026'}  
**AI Provider:** {prov_name.upper()} ({mod_name})  
**Draft Version:** {clinical_note.version}  
**Status:** {clinical_note.status.upper()} (Requires physician review and approval)  

---

## 📋 Executive Consultation Summary
{getattr(extracted, 'conversation_summary', '') or "No narrative summary provided."}

---

## 🩺 Structured SOAP Note Draft

### 1. Subjective
- **Chief Complaint:** {clinical_note.chief_complaint or "None reported"}
- **History of Present Illness (HPI):** {clinical_note.history_of_present_illness or "None documented"}
- **Past Medical History:** {clinical_note.medical_history or "None reported"}
- **Allergies:** {clinical_note.allergies or "No allergies reported"}
- **Current Medications:** {clinical_note.current_medications or "None documented"}

### 2. Objective
- **Physical Examination Findings:** {clinical_note.examination_findings or "Normal / non-contributory"}

### 3. Assessment
- **Clinical Impression / Diagnosis:** {clinical_note.assessment or "Pending clinical review"}

### 4. Plan
- **Treatment Plan:** {clinical_note.treatment_plan or "Supportive care as advised"}
- **Safety-Net & Follow-Up:** {clinical_note.follow_up or "Follow up if symptoms worsen"}

---

## 💊 Prescriptions Draft
"""
    rxs = getattr(extracted, "prescriptions", [])
    if rxs:
        summary_md += "| Medicine | Strength | Dose | Route | Frequency | Duration | Instructions |\n|---|---|---|---|---|---|---|\n"
        for rx in rxs:
            summary_md += f"| {rx.medicine_name} | {rx.strength or '-'} | {rx.dose or '-'} | {rx.route or 'Oral'} | {rx.frequency or '-'} | {rx.duration or '-'} | {rx.instructions or '-'} |\n"
    else:
        summary_md += "_No medications prescribed during this consultation._\n"

    summary_md += "\n---\n*Disclaimer: AI drafts preliminary records only. All clinical judgments, diagnoses, and orders require attending physician authorization.*\n"

    latest_summary_path = os.path.join(outputs_dir, "latest_consultation_summary.md")
    enc_summary_path = os.path.join(outputs_dir, f"{str(encounter_id)}_summary.md")
    json_path = os.path.join(outputs_dir, "latest_summary.json")

    try:
        with open(latest_summary_path, "w", encoding="utf-8") as f:
            f.write(summary_md)
        with open(enc_summary_path, "w", encoding="utf-8") as f:
            f.write(summary_md)
        with open(json_path, "w", encoding="utf-8") as f:
            f.write(json.dumps(extracted.model_dump() if hasattr(extracted, "model_dump") else {}, indent=2, default=str))

        logger.info(f"Auto-exported LLM consultation summary to {latest_summary_path}")
        return {
            "summary_md": latest_summary_path,
            "encounter_summary_md": enc_summary_path,
            "summary_json": json_path
        }
    except Exception as e:
        logger.warning(f"Could not auto-export LLM summary to outputs: {e}")
        return None
