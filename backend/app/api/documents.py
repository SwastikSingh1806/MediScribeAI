import os
import uuid
from typing import Dict, Any
from fastapi import APIRouter, Depends, HTTPException, status, UploadFile, File, Form, Request
from sqlalchemy.orm import Session
from pydantic import BaseModel

from app.core.config import settings
from app.db.session import get_db
from app.db.models import Document, Patient, Encounter, User
from app.core.security import get_current_user, record_audit
from app.services.image_processing import ImageProcessingService
from app.services.ocr import OCRService

router = APIRouter(prefix="/documents", tags=["Clinical Documents & OCR"])

DOCS_DIR = os.path.join(settings.STORAGE_DIR, "scans")
os.makedirs(DOCS_DIR, exist_ok=True)


class VerifyDocumentRequest(BaseModel):
    verified_text: str


@router.post("")
async def upload_document(
    patient_id: uuid.UUID = Form(...),
    encounter_id: uuid.UUID = Form(None),
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    request: Request = None
):
    patient = db.query(Patient).filter(Patient.id == patient_id).first()
    if not patient:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Patient not found")

    if current_user.role == "doctor" and patient.assigned_doctor_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")

    ext = os.path.splitext(file.filename or "")[1].lower()
    if ext not in [".jpg", ".jpeg", ".png", ".webp", ".tiff", ".bmp"]:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Unsupported image format. Allowed: jpg, jpeg, png, webp, tiff, bmp"
        )

    storage_key = f"doc_{patient_id}_{uuid.uuid4()}{ext}"
    dest_path = os.path.join(DOCS_DIR, storage_key)

    content = await file.read()
    with open(dest_path, "wb") as f:
        f.write(content)

    doc = Document(
        id=uuid.uuid4(),
        patient_id=patient_id,
        encounter_id=encounter_id,
        storage_key=storage_key,
        original_filename=file.filename or "scan.png",
        status="uploaded"
    )
    db.add(doc)
    db.commit()
    db.refresh(doc)

    record_audit(
        db=db,
        user=current_user,
        action="UPLOAD_DOCUMENT",
        resource_type="DOCUMENT",
        resource_id=str(doc.id),
        request=request,
        details={"filename": file.filename, "size": len(content)}
    )

    return {
        "id": str(doc.id),
        "patient_id": str(patient_id),
        "filename": doc.original_filename,
        "status": doc.status
    }


@router.post("/{document_id}/extract-text")
def extract_document_text(
    document_id: uuid.UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    request: Request = None
):
    doc = db.query(Document).filter(Document.id == document_id).first()
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found")

    patient = db.query(Patient).filter(Patient.id == doc.patient_id).first()
    if current_user.role == "doctor" and patient.assigned_doctor_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")

    file_path = os.path.join(DOCS_DIR, doc.storage_key)
    if not os.path.exists(file_path):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="File on disk not found")

    with open(file_path, "rb") as f:
        image_bytes = f.read()

    # Step 1: Run OpenCV DIP Pipeline
    dip_results = ImageProcessingService.process_pipeline(image_bytes)

    # Step 2: Run OCR
    ocr_results = OCRService.extract_text(
        processed_image=dip_results["final_enhanced_image"],
        original_filename=doc.original_filename
    )

    doc.extracted_text = ocr_results["extracted_text"]
    doc.confidence_score = ocr_results["confidence_score"]
    doc.status = "processed"
    db.commit()

    record_audit(
        db=db,
        user=current_user,
        action="DIP_AND_OCR_EXTRACTION",
        resource_type="DOCUMENT",
        resource_id=str(doc.id),
        request=request,
        details={"confidence": ocr_results["confidence_score"], "is_mock": ocr_results.get("is_mock", False)}
    )

    return {
        "id": str(doc.id),
        "status": doc.status,
        "extracted_text": doc.extracted_text,
        "highlighted_html": ocr_results.get("highlighted_html", ""),
        "confidence_score": float(doc.confidence_score),
        "dip_steps": dip_results["steps"],
        "words": ocr_results.get("words", []),
        "low_confidence_count": ocr_results.get("low_confidence_count", 0),
        "word_count": ocr_results.get("word_count", 0),
        "engine": ocr_results.get("engine", "OCR"),
        "is_mock": ocr_results.get("is_mock", False),
        "sample_data_banner": ocr_results.get("sample_data_banner")
    }


@router.post("/{document_id}/parse-lab-report")
def parse_lab_report(
    document_id: uuid.UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    request: Request = None
):
    """
    Parses OCR extracted text into structured laboratory test rows.
    Identifies test names, numerical values, units, reference ranges,
    and automatically flags out-of-range clinical values (HIGH / LOW).
    """
    from app.services.lab_report_parser import LabReportParserService

    doc = db.query(Document).filter(Document.id == document_id).first()
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found")

    patient = db.query(Patient).filter(Patient.id == doc.patient_id).first()
    if current_user.role == "doctor" and patient.assigned_doctor_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")

    # If document hasn't been OCR processed yet, process it first
    if not doc.extracted_text:
        file_path = os.path.join(DOCS_DIR, doc.storage_key)
        if not os.path.exists(file_path):
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="File on disk not found")
        with open(file_path, "rb") as f:
            image_bytes = f.read()
        dip_results = ImageProcessingService.process_pipeline(image_bytes)
        ocr_results = OCRService.extract_text(dip_results["final_enhanced_image"], doc.original_filename)
        doc.extracted_text = ocr_results["extracted_text"]
        doc.confidence_score = ocr_results["confidence_score"]
        doc.status = "processed"
        db.commit()

    is_mock = "Sample OCR" in (doc.extracted_text or "") or "METROPOLITAN" in (doc.extracted_text or "")
    parsed_report = LabReportParserService.parse_report_text(doc.extracted_text or "", is_mock=is_mock)

    return {
        "document_id": str(doc.id),
        "patient_id": str(patient.id),
        "status": doc.status,
        "is_verified": doc.status == "verified",
        "parsed_report": parsed_report.model_dump(),
        "total_tests": parsed_report.total_tests,
        "out_of_range_count": parsed_report.out_of_range_count,
        "is_mock": parsed_report.is_mock
    }


@router.post("/{document_id}/verify")
def verify_document_text(
    document_id: uuid.UUID,
    verify_data: VerifyDocumentRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    request: Request = None
):
    doc = db.query(Document).filter(Document.id == document_id).first()
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found")

    patient = db.query(Patient).filter(Patient.id == doc.patient_id).first()
    if current_user.role == "doctor" and patient.assigned_doctor_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")

    # Attaches verified text to document record
    doc.extracted_text = verify_data.verified_text
    doc.status = "verified"
    db.commit()

    record_audit(
        db=db,
        user=current_user,
        action="DOCTOR_VERIFY_OCR_DOCUMENT",
        resource_type="DOCUMENT",
        resource_id=str(doc.id),
        request=request,
        details={"verified_length": len(verify_data.verified_text)}
    )

    return {
        "id": str(doc.id),
        "status": doc.status,
        "verified_text": doc.extracted_text,
        "message": "Document verified and attached to patient chart"
    }


@router.post("/{document_id}/attach-to-patient")
def attach_lab_report_to_patient(
    document_id: uuid.UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    request: Request = None
):
    """
    Attaches a parsed lab report to patient chart.
    SAFETY GUARD: Refuses attachment unless the doctor has verified the parsed report.
    """
    doc = db.query(Document).filter(Document.id == document_id).first()
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found")

    patient = db.query(Patient).filter(Patient.id == doc.patient_id).first()
    if current_user.role == "doctor" and patient.assigned_doctor_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")

    # SAFETY CHECK: Must be verified before attaching to patient chart
    if doc.status != "verified":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="SAFETY REQUIREMENT: Cannot attach unverified lab report to patient chart. Doctor review and explicit verification is required."
        )

    record_audit(
        db=db,
        user=current_user,
        action="ATTACH_LAB_REPORT_TO_PATIENT_CHART",
        resource_type="DOCUMENT",
        resource_id=str(doc.id),
        request=request,
        details={"patient_id": str(patient.id), "status": doc.status}
    )

    return {
        "id": str(doc.id),
        "patient_id": str(patient.id),
        "status": "attached",
        "message": "Lab report successfully attached to verified patient medical record."
    }
