import uuid
from typing import Optional, List, Dict, Any
from fastapi import APIRouter, Depends, HTTPException, status, Request
from sqlalchemy.orm import Session
from pydantic import BaseModel, Field

from app.db.session import get_db
from app.db.models import User, Patient, Encounter, Document, Transcript, ClinicalNote, Prescription
from app.core.security import get_current_user, record_audit
from app.services.medical_agent import (
    get_medical_agent,
    MedicalRecordType,
    ClinicalExaminationReport,
    MedicalAgentQueryRequest,
    MedicalAgentQueryResponse,
)
from app.services.image_processing import ImageProcessingService
from app.services.ocr import OCRService
from app.services.storage import get_storage_service, StorageError

router = APIRouter(prefix="/agent", tags=["Medical Records Examiner AI Agent"])


class ExamineRecordPayload(BaseModel):
    text: str = Field(..., description="Raw text of medical record, lab report, imaging note, etc.")
    title: Optional[str] = Field("Clinical Record", description="Document or report title")
    record_type: Optional[str] = Field(None, description="Optional hint for record type (e.g. lab_report, imaging_report)")
    patient_context: Optional[str] = Field(None, description="Known patient history, age, sex, conditions")
    patient_allergies: Optional[str] = Field(None, description="Known patient allergies")
    provider: Optional[str] = Field(None, description="AI engine override (gemini, groq, openai, ollama, mock)")
    model: Optional[str] = Field(None, description="Model override")


class MedicalAgentQueryPayload(BaseModel):
    question: str = Field(..., description="Clinical inquiry or question regarding patient records")
    patient_id: Optional[uuid.UUID] = Field(None, description="Target patient ID")
    encounter_id: Optional[uuid.UUID] = Field(None, description="Target encounter ID")
    document_id: Optional[uuid.UUID] = Field(None, description="Target document ID")
    custom_record_context: Optional[str] = Field(None, description="Additional custom text context")
    provider: Optional[str] = None
    model: Optional[str] = None


@router.get("/capabilities")
def get_agent_capabilities():
    """
    Returns the Medical AI Agent's clinical capabilities, specialties, and supported records.
    """
    from app.services.llm_service import LLMService
    return {
        "agent_name": "Dr. MediScribe Sentinel",
        "role": "Senior Clinical Records Examiner & Diagnostic Decision-Support Co-Pilot",
        "supported_record_types": [e.value for e in MedicalRecordType],
        "specialties": [
            "Internal Medicine & Clinical Diagnostics",
            "Laboratory Medicine (Hematology, Biochemistry, Renal, Hepatic, Endocrine)",
            "Diagnostic Radiology & Imaging (X-Ray, CT, MRI, Ultrasound)",
            "Clinical Pharmacology (Drug-Drug Interactions, Renal Dosing, Contraindications)",
            "Inpatient & Discharge Synthesis",
            "Ambulatory Doctor-Patient Dialogue & Scribing"
        ],
        "clinical_safety_policies": [
            "Zero hallucination: Verbatim quote citation required for all findings & alerts.",
            "Triage stratification: Immediate flagging of critical panic values & surgical/cardiac red flags.",
            "Physician review mandatory: Outputs act as clinical decision support co-pilot."
        ],
        "providers": LLMService.get_supported_providers()
    }


@router.post("/examine-record", response_model=ClinicalExaminationReport)
def examine_raw_record(
    payload: ExamineRecordPayload,
    current_user: User = Depends(get_current_user),
    request: Request = None,
    db: Session = Depends(get_db)
):
    """
    Examines arbitrary medical record text (lab panel, imaging note, clinical memo, discharge summary).
    Returns deep clinical triage, abnormal findings, differential diagnoses, and safety alerts.
    """
    agent = get_medical_agent()
    rec_type = None
    if payload.record_type:
        try:
            rec_type = MedicalRecordType(payload.record_type.lower())
        except ValueError:
            rec_type = None

    report = agent.examine_record(
        text=payload.text,
        title=payload.title,
        record_type=rec_type,
        patient_context=payload.patient_context,
        patient_allergies=payload.patient_allergies,
        provider=payload.provider,
        model=payload.model
    )

    record_audit(
        db=db,
        user=current_user,
        action="EXAMINE_RECORD_WITH_AI_AGENT",
        resource_type="MEDICAL_RECORD",
        resource_id=payload.title or "raw_record",
        request=request,
        details={
            "record_type": report.record_type.value,
            "triage_level": report.triage_level.value,
            "abnormal_count": len(report.abnormal_findings),
            "alerts_count": len(report.clinical_alerts),
            "provider": report.provider_info.get("provider")
        }
    )
    return report


@router.post("/examine-document/{document_id}", response_model=ClinicalExaminationReport)
def examine_uploaded_document(
    document_id: uuid.UUID,
    provider: Optional[str] = None,
    model: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    request: Request = None
):
    """
    Examines an uploaded document (scan, lab sheet, radiology report) in the MediScribe AI database.
    Automatically runs OpenCV DIP & OCR if text has not yet been extracted.
    """
    doc = db.query(Document).filter(Document.id == document_id).first()
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found")

    patient = db.query(Patient).filter(Patient.id == doc.patient_id).first()
    if not patient:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Linked patient not found")

    if current_user.role == "doctor" and patient.assigned_doctor_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden: Patient not assigned to you")

    # If document has not undergone OCR, run it now
    if not doc.extracted_text:
        storage_svc = get_storage_service()
        try:
            image_bytes = storage_svc.download_file("documents", doc.storage_key)
        except StorageError:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document file missing from storage")

        dip_results = ImageProcessingService.process_pipeline(image_bytes)
        ocr_results = OCRService.extract_text(dip_results["final_enhanced_image"], doc.original_filename)
        doc.extracted_text = ocr_results["extracted_text"]
        doc.confidence_score = ocr_results["confidence_score"]
        doc.status = "processed"
        db.commit()

    agent = get_medical_agent()
    patient_context = f"Patient: {patient.first_name} {patient.last_name}, MRN: {patient.mrn or patient.id}, DOB: {patient.date_of_birth or 'N/A'}"
    patient_allergies = patient.known_allergies or "None documented"

    report = agent.examine_record(
        text=doc.extracted_text,
        title=f"Document: {doc.original_filename}",
        patient_context=patient_context,
        patient_allergies=patient_allergies,
        provider=provider,
        model=model
    )
    report.patient_identifier = f"{patient.first_name} {patient.last_name} ({patient.mrn or str(patient.id)[:8]})"

    record_audit(
        db=db,
        user=current_user,
        action="EXAMINE_DOCUMENT_WITH_AI_AGENT",
        resource_type="DOCUMENT",
        resource_id=str(doc.id),
        request=request,
        details={
            "filename": doc.original_filename,
            "triage_level": report.triage_level.value,
            "abnormal_count": len(report.abnormal_findings),
            "alerts_count": len(report.clinical_alerts)
        }
    )
    return report


@router.post("/examine-encounter/{encounter_id}", response_model=ClinicalExaminationReport)
def examine_encounter_records(
    encounter_id: uuid.UUID,
    provider: Optional[str] = None,
    model: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    request: Request = None
):
    """
    Comprehensive multi-source examination of an entire clinical encounter:
    Audits consultation transcript, clinical SOAP notes, prescriptions, and all attached lab/imaging documents.
    """
    enc = db.query(Encounter).filter(Encounter.id == encounter_id).first()
    if not enc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Encounter not found")

    patient = db.query(Patient).filter(Patient.id == enc.patient_id).first()
    if not patient:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Patient not found")

    if current_user.role == "doctor" and enc.doctor_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden: Encounter not assigned to you")

    # Aggregate all records within this encounter
    sections: List[str] = []

    # 1. Transcript
    transcripts = db.query(Transcript).filter(Transcript.encounter_id == encounter_id, Transcript.is_current == True).all()
    if transcripts:
        t_lines = ["--- CONSULTATION DIALOGUE TRANSCRIPT ---"]
        for t in transcripts:
            if t.segments_json and isinstance(t.segments_json, list):
                for s in t.segments_json:
                    t_lines.append(f"[{s.get('id', 'seg')}] {s.get('speaker', 'Speaker')}: {s.get('text', '')}")
            elif t.raw_text:
                t_lines.append(t.raw_text)
        sections.append("\n".join(t_lines))

    # 2. Clinical Notes
    notes = db.query(ClinicalNote).filter(ClinicalNote.encounter_id == encounter_id).all()
    if notes:
        n_lines = ["--- CLINICAL SOAP NOTES ---"]
        for n in notes:
            if n.chief_complaint:
                n_lines.append(f"Chief Complaint: {n.chief_complaint}")
            if n.history_of_present_illness:
                n_lines.append(f"HPI: {n.history_of_present_illness}")
            if n.examination_findings:
                n_lines.append(f"Physical Exam: {n.examination_findings}")
            if n.assessment:
                n_lines.append(f"Assessment: {n.assessment}")
            if n.treatment_plan:
                n_lines.append(f"Treatment Plan: {n.treatment_plan}")
        sections.append("\n".join(n_lines))

    # 3. Prescriptions
    prescriptions = db.query(Prescription).filter(Prescription.encounter_id == encounter_id).all()
    if prescriptions:
        rx_lines = ["--- PRESCRIBED MEDICATIONS ---"]
        for p in prescriptions:
            for it in p.items:
                rx_lines.append(f"Rx: {it.medicine_name} {it.dose or ''} {it.frequency or ''} for {it.duration or ''}. Instructions: {it.instructions or 'N/A'}")
        sections.append("\n".join(rx_lines))

    # 4. Attached Documents / Labs
    docs = db.query(Document).filter(Document.encounter_id == encounter_id).all()
    if docs:
        doc_lines = ["--- ATTACHED CLINICAL DOCUMENTS & LAB REPORTS ---"]
        for d in docs:
            doc_lines.append(f"[File: {d.original_filename}]")
            if d.extracted_text:
                doc_lines.append(d.extracted_text)
            else:
                doc_lines.append("(Pending OCR / Not yet extracted)")
        sections.append("\n".join(doc_lines))

    combined_text = "\n\n".join(sections) if sections else "No clinical data recorded for this encounter."

    agent = get_medical_agent()
    patient_context = f"Patient: {patient.first_name} {patient.last_name}, MRN: {patient.mrn or patient.id}, DOB: {patient.date_of_birth or 'N/A'}"
    patient_allergies = patient.known_allergies or "None documented"

    report = agent.examine_record(
        text=combined_text,
        title=f"Encounter Dossier Examination - {patient.first_name} {patient.last_name}",
        record_type=MedicalRecordType.PATIENT_DOSSIER,
        patient_context=patient_context,
        patient_allergies=patient_allergies,
        provider=provider,
        model=model
    )
    report.patient_identifier = f"{patient.first_name} {patient.last_name} ({patient.mrn or str(patient.id)[:8]})"

    record_audit(
        db=db,
        user=current_user,
        action="EXAMINE_ENCOUNTER_WITH_AI_AGENT",
        resource_type="ENCOUNTER",
        resource_id=str(encounter_id),
        request=request,
        details={
            "triage_level": report.triage_level.value,
            "abnormal_count": len(report.abnormal_findings),
            "alerts_count": len(report.clinical_alerts)
        }
    )
    return report


@router.post("/examine-patient/{patient_id}", response_model=ClinicalExaminationReport)
def examine_patient_longitudinal_dossier(
    patient_id: uuid.UUID,
    provider: Optional[str] = None,
    model: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    request: Request = None
):
    """
    Longitudinal Patient Dossier Examination:
    Aggregates all historical encounters, notes, prescriptions, and documents across the patient's entire medical record.
    Identifies chronic disease trends, rising renal/metabolic markers, and cross-encounter medication safety conflicts.
    """
    patient = db.query(Patient).filter(Patient.id == patient_id).first()
    if not patient:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Patient not found")

    if current_user.role == "doctor" and patient.assigned_doctor_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")

    sections: List[str] = [
        f"PATIENT DEMOGRAPHICS & BASELINE:",
        f"Name: {patient.first_name} {patient.last_name}",
        f"MRN: {patient.mrn or patient.id}",
        f"DOB: {patient.date_of_birth or 'N/A'}",
        f"Known Allergies: {patient.known_allergies or 'None documented'}"
    ]

    # Gather all encounters in reverse chronological order
    encounters = db.query(Encounter).filter(Encounter.patient_id == patient_id).order_by(Encounter.created_at.desc()).all()
    for idx, enc in enumerate(encounters, 1):
        enc_header = f"\n=== ENCOUNTER #{idx} (Date: {enc.created_at.strftime('%Y-%m-%d') if enc.created_at else 'N/A'}, Status: {enc.status}) ==="
        sections.append(enc_header)

        # Notes
        notes = db.query(ClinicalNote).filter(ClinicalNote.encounter_id == enc.id).all()
        for n in notes:
            if n.assessment:
                sections.append(f"Assessment: {n.assessment}")
            if n.treatment_plan:
                sections.append(f"Plan: {n.treatment_plan}")

        # Prescriptions
        rx_list = db.query(Prescription).filter(Prescription.encounter_id == enc.id).all()
        for rx in rx_list:
            for item in rx.items:
                sections.append(f"Prescribed: {item.medicine_name} {item.dose or ''} ({item.frequency or ''})")

    # Gather all documents for patient
    docs = db.query(Document).filter(Document.patient_id == patient_id).order_by(Document.created_at.desc()).all()
    if docs:
        sections.append("\n=== HISTORICAL CLINICAL DOCUMENTS & LABS ===")
        for d in docs:
            sections.append(f"--- Document: {d.original_filename} (Uploaded: {d.created_at.strftime('%Y-%m-%d') if d.created_at else 'N/A'}) ---")
            if d.extracted_text:
                sections.append(d.extracted_text)

    combined_text = "\n".join(sections)
    agent = get_medical_agent()

    report = agent.examine_record(
        text=combined_text,
        title=f"Longitudinal Chart Review - {patient.first_name} {patient.last_name}",
        record_type=MedicalRecordType.PATIENT_DOSSIER,
        patient_context=f"Patient {patient.first_name} {patient.last_name}, MRN: {patient.mrn or patient.id}",
        patient_allergies=patient.known_allergies,
        provider=provider,
        model=model
    )
    report.patient_identifier = f"{patient.first_name} {patient.last_name} ({patient.mrn or str(patient.id)[:8]})"

    record_audit(
        db=db,
        user=current_user,
        action="EXAMINE_PATIENT_CHART_WITH_AI_AGENT",
        resource_type="PATIENT",
        resource_id=str(patient_id),
        request=request,
        details={
            "triage_level": report.triage_level.value,
            "abnormal_count": len(report.abnormal_findings),
            "alerts_count": len(report.clinical_alerts)
        }
    )
    return report


@router.post("/query", response_model=MedicalAgentQueryResponse)
def query_medical_agent_copilot(
    payload: MedicalAgentQueryPayload,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    request: Request = None
):
    """
    Interactive clinical co-pilot chat: Ask Dr. MediScribe Sentinel questions about a patient's records,
    lab trajectories, drug interactions, or differential diagnoses.
    """
    context_parts: List[str] = []

    # 1. Custom context if provided
    if payload.custom_record_context:
        context_parts.append(payload.custom_record_context)

    # 2. Document context
    if payload.document_id:
        doc = db.query(Document).filter(Document.id == payload.document_id).first()
        if doc and doc.extracted_text:
            context_parts.append(f"DOCUMENT ({doc.original_filename}):\n{doc.extracted_text}")

    # 3. Encounter context
    if payload.encounter_id:
        notes = db.query(ClinicalNote).filter(ClinicalNote.encounter_id == payload.encounter_id).all()
        for n in notes:
            context_parts.append(f"ENCOUNTER NOTE:\nAssessment: {n.assessment}\nPlan: {n.treatment_plan}")

    # 4. Patient context
    if payload.patient_id:
        patient = db.query(Patient).filter(Patient.id == payload.patient_id).first()
        if patient:
            context_parts.append(f"PATIENT: {patient.first_name} {patient.last_name}, Allergies: {patient.known_allergies or 'None'}")

    record_ctx = "\n\n".join(context_parts) if context_parts else "No specific record context supplied."

    agent = get_medical_agent()
    req = MedicalAgentQueryRequest(
        question=payload.question,
        record_context=record_ctx,
        provider=payload.provider,
        model=payload.model
    )
    resp = agent.query_agent(req)

    record_audit(
        db=db,
        user=current_user,
        action="QUERY_AI_AGENT_COPILOT",
        resource_type="MEDICAL_AGENT_QUERY",
        resource_id="query",
        request=request,
        details={"question_preview": payload.question[:80], "provider": resp.provider_info.get("provider")}
    )
    return resp
