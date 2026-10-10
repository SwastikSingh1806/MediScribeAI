import io
import pytest
import numpy as np
import cv2
from app.services.image_processing import ImageProcessingService


def test_dip_image_processing_pipeline():
    # Create synthetic test image
    img = np.ones((200, 300, 3), dtype=np.uint8) * 255
    cv2.putText(img, "RX REPORT 1001", (20, 100), cv2.FONT_HERSHEY_SIMPLEX, 0.8, (0, 0, 0), 2)
    _, buffer = cv2.imencode(".png", img)
    image_bytes = buffer.tobytes()

    results = ImageProcessingService.process_pipeline(image_bytes)
    assert "steps" in results
    steps = results["steps"]
    assert "original" in steps
    assert "grayscale" in steps
    assert "denoised" in steps
    assert "clahe" in steps
    assert "thresholded" in steps
    assert steps["original"].startswith("data:image/png;base64,")


def test_document_upload_and_extraction(client, doctor_token):
    patient_id = "b0000000-0000-0000-0000-000000000001"
    
    # Create test scan image
    img = np.ones((150, 250, 3), dtype=np.uint8) * 255
    cv2.putText(img, "LAB REPORT CBC", (10, 80), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (0, 0, 0), 2)
    _, buffer = cv2.imencode(".png", img)
    img_io = io.BytesIO(buffer.tobytes())

    # Upload document
    upload_res = client.post(
        "/api/v1/documents",
        headers={"Authorization": f"Bearer {doctor_token}"},
        data={"patient_id": patient_id},
        files={"file": ("lab_report.png", img_io, "image/png")}
    )
    assert upload_res.status_code == 200
    doc_id = upload_res.json()["id"]

    # Extract text with DIP + OCR
    extract_res = client.post(
        f"/api/v1/documents/{doc_id}/extract-text",
        headers={"Authorization": f"Bearer {doctor_token}"}
    )
    assert extract_res.status_code == 200
    ext_data = extract_res.json()
    assert ext_data["status"] == "processed"
    assert "extracted_text" in ext_data
    assert ext_data["confidence_score"] > 50.0
    assert "dip_steps" in ext_data


def test_ml_sentence_classifier_endpoint(client, doctor_token):
    res = client.post(
        "/api/v1/ml/classify-sentences",
        headers={"Authorization": f"Bearer {doctor_token}"},
        json={
            "sentences": [
                "Patient complains of severe throbbing headache and fever",
                "Prescribe Amoxicillin 500mg orally twice daily for seven days"
            ]
        }
    )
    assert res.status_code == 200
    items = res.json()
    assert len(items) == 2
    assert "predicted_category" in items[0]
    assert "confidence" in items[0]
