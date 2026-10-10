import os
import sys
import io
import uuid
import cv2
import numpy as np
import pytest
from PIL import Image, ImageDraw
from fastapi.testclient import TestClient

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
if REPO_ROOT not in sys.path:
    sys.path.insert(0, REPO_ROOT)

from app.main import app
from app.services.image_processing import ImageProcessingService
from app.services.ocr import OCRService
from app.services.lab_report_parser import LabReportParserService
from scripts.evaluate_dip_ocr import run_dip_benchmark

client = TestClient(app)


def create_test_image_bytes(text: str = "CLINICAL LAB REPORT WBC 12.4 HEMOGLOBIN 11.2") -> bytes:
    img = Image.new("RGB", (400, 200), color=(255, 255, 255))
    draw = ImageDraw.Draw(img)
    draw.text((20, 40), text, fill=(0, 0, 0))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def test_stage_e_dip_pipeline_all_nine_steps():
    """Verify all 9 separate OpenCV DIP steps execute and produce valid outputs."""
    img_bytes = create_test_image_bytes()

    # Step 1: Validate
    img = ImageProcessingService.validate_image(img_bytes)
    assert img is not None
    assert img.shape[0] >= 30 and img.shape[1] >= 30

    with pytest.raises(ValueError):
        ImageProcessingService.validate_image(b"too_short")

    # Step 2: Auto-Rotate
    rotated = ImageProcessingService.auto_rotate(img)
    assert rotated.shape == img.shape

    # Step 3: Deskew
    deskewed = ImageProcessingService.deskew(rotated)
    assert deskewed.shape == img.shape

    # Step 4: Perspective Correction
    warped = ImageProcessingService.perspective_correction(deskewed)
    assert warped is not None

    # Step 5: Shadow Removal
    shadow_free = ImageProcessingService.shadow_removal(warped)
    assert shadow_free.shape == warped.shape

    # Step 6: Grayscale
    gray = ImageProcessingService.grayscale(shadow_free)
    assert len(gray.shape) == 2 or gray.shape[2] == 1

    # Step 7: Denoise
    denoised = ImageProcessingService.denoise(gray)
    assert denoised.shape == gray.shape

    # Step 8: CLAHE
    clahe_img = ImageProcessingService.clahe(denoised)
    assert clahe_img.shape == gray.shape

    # Step 9: Adaptive Threshold
    thresh = ImageProcessingService.adaptive_threshold(clahe_img)
    assert thresh.shape == gray.shape
    # Check that threshold is strictly binary (only 0 or 255 values)
    unique_vals = set(np.unique(thresh))
    assert unique_vals.issubset({0, 255})

    # Complete pipeline
    pipeline_res = ImageProcessingService.process_pipeline(img_bytes)
    assert "steps" in pipeline_res
    steps = pipeline_res["steps"]
    expected_step_names = [
        "original", "auto_rotate", "deskew", "perspective_correction",
        "shadow_removal", "grayscale", "denoise", "clahe", "thresholded"
    ]
    for step_name in expected_step_names:
        assert step_name in steps
        assert steps[step_name].startswith("data:image/png;base64,")


def test_stage_e_ocr_word_confidences_and_highlighting():
    """Verify OCR extracts word confidences, flags low-confidence tokens, and marks mock data."""
    img_bytes = create_test_image_bytes()
    img = ImageProcessingService.validate_image(img_bytes)

    res = OCRService.extract_text(img, allow_mock=True)
    assert "extracted_text" in res
    assert "confidence_score" in res
    assert "words" in res
    assert len(res["words"]) > 0
    assert "highlighted_html" in res
    assert "is_mock" in res

    # Verify word structure
    for w in res["words"]:
        assert "word" in w
        assert "confidence" in w
        assert "is_low_confidence" in w
        if w["confidence"] < 70.0:
            assert w["is_low_confidence"] is True

    # If mock fallback was used, check banner
    if res["is_mock"]:
        assert "sample_data_banner" in res
        assert "SAMPLE DATA" in res["sample_data_banner"]


def test_stage_e_dip_ocr_measured_gain_benchmark():
    """Verify DIP OCR benchmark runs and measures positive error reduction across distortions."""
    summary = run_dip_benchmark()
    assert summary["sample_count"] == 5
    assert summary["average_wer_before"] > summary["average_wer_after"]
    assert summary["average_wer_reduction_gain_pct"] > 0
    assert summary["average_cer_before"] > summary["average_cer_after"]
    assert summary["average_cer_reduction_gain_pct"] > 0

    docs_dir = os.path.abspath(os.path.join(REPO_ROOT, "docs"))
    assert os.path.exists(os.path.join(docs_dir, "dip_ocr_benchmark.md"))
    assert os.path.exists(os.path.join(docs_dir, "dip_ocr_benchmark.json"))


def test_stage_e_lab_report_parser_out_of_range():
    """Verify LabReportParser correctly parses tests and accurately flags HIGH/LOW values."""
    sample_text = (
        "METROPOLITAN GENERAL HOSPITAL CLINICAL LAB REPORT\n"
        "MRN: MRN-1001 DATE: 2026-10-08\n"
        "WBC: 12.4 x10^3/uL (Normal: 4.5 - 11.0)\n"
        "HEMOGLOBIN: 11.2 g/dL (Normal: 13.5 - 17.5)\n"
        "PLATELETS: 245 x10^3/uL (Normal: 150 - 450)\n"
        "FASTING BLOOD SUGAR: 148 mg/dL (Normal: 70 - 99)\n"
        "CREATININE: 0.9 mg/dL (Normal: 0.6 - 1.2)\n"
    )

    report = LabReportParserService.parse_report_text(sample_text)
    assert report.total_tests == 5
    assert report.patient_mrn == "MRN-1001"
    assert report.report_date == "2026-10-08"

    tests_by_name = {t.test_name: t for t in report.tests}

    # WBC: 12.4 > 11.0 -> HIGH
    wbc = [t for t in report.tests if "WBC" in t.test_name][0]
    assert wbc.value == 12.4
    assert wbc.flag == "HIGH"
    assert wbc.is_out_of_range is True

    # Hemoglobin: 11.2 < 13.5 -> LOW
    hb = [t for t in report.tests if "Hemoglobin" in t.test_name][0]
    assert hb.value == 11.2
    assert hb.flag == "LOW"
    assert hb.is_out_of_range is True

    # Platelets: 245 in [150, 450] -> NORMAL
    plt = [t for t in report.tests if "Platelet" in t.test_name][0]
    assert plt.value == 245.0
    assert plt.flag == "NORMAL"
    assert plt.is_out_of_range is False

    # Fasting Blood Glucose: 148 > 99 -> HIGH
    fbs = [t for t in report.tests if "Glucose" in t.test_name][0]
    assert fbs.value == 148.0
    assert fbs.flag == "HIGH"
    assert fbs.is_out_of_range is True

    # Creatinine: 0.9 in [0.6, 1.2] -> NORMAL
    cr = [t for t in report.tests if "Creatinine" in t.test_name][0]
    assert cr.value == 0.9
    assert cr.flag == "NORMAL"
    assert cr.is_out_of_range is False

    assert report.out_of_range_count == 3


def test_stage_e_lab_report_verification_and_attach_guardrail(client, doctor_token):
    """
    Verify safety guardrail:
    Unverified lab reports CANNOT be attached to a patient chart.
    Doctor verification is strictly enforced before attachment.
    """
    headers = {"Authorization": f"Bearer {doctor_token}"}

    # 1. Fetch Doctor's Patient
    patients_res = client.get("/api/v1/patients", headers=headers)
    assert patients_res.status_code == 200
    patients = patients_res.json()
    assert len(patients) > 0
    patient_id = patients[0]["id"]

    # 2. Upload Document
    img_bytes = create_test_image_bytes()
    files = {"file": ("test_scan.png", img_bytes, "image/png")}
    data = {"patient_id": patient_id}
    upload_res = client.post("/api/v1/documents", headers=headers, files=files, data=data)
    assert upload_res.status_code == 200
    doc_id = upload_res.json()["id"]

    # 3. Parse Lab Report
    parse_res = client.post(f"/api/v1/documents/{doc_id}/parse-lab-report", headers=headers)
    assert parse_res.status_code == 200
    parsed_data = parse_res.json()
    assert "parsed_report" in parsed_data
    assert parsed_data["status"] == "processed"
    assert parsed_data["is_verified"] is False

    # 4. Attempt to attach unverified lab report to patient chart -> MUST FAIL (400)
    attach_fail_res = client.post(f"/api/v1/documents/{doc_id}/attach-to-patient", headers=headers)
    assert attach_fail_res.status_code == 400
    assert "SAFETY REQUIREMENT" in attach_fail_res.json()["detail"]

    # 5. Doctor explicitly verifies the document
    verify_res = client.post(
        f"/api/v1/documents/{doc_id}/verify",
        headers=headers,
        json={"verified_text": "Doctor verified lab report: WBC 12.4 HIGH, Hb 11.2 LOW."}
    )
    assert verify_res.status_code == 200
    assert verify_res.json()["status"] == "verified"

    # 6. Now attach to patient chart -> MUST SUCCEED (200)
    attach_success_res = client.post(f"/api/v1/documents/{doc_id}/attach-to-patient", headers=headers)
    assert attach_success_res.status_code == 200
    assert attach_success_res.json()["status"] == "attached"
