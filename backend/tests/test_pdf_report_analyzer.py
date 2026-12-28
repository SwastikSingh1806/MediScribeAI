import io
import uuid

from reportlab.pdfgen import canvas

from app.db.models import Document
from app.db.session import SessionLocal


def _make_sample_lab_pdf() -> bytes:
    buf = io.BytesIO()
    c = canvas.Canvas(buf)
    lines = [
        "METROPOLITAN DIAGNOSTICS REPORT",
        "PATIENT: ANANYA SHARMA | MRN: MRN-8821 | DATE: 2026-12-28",
        "HEMOGLOBIN: 10.5 g/dL (Normal: 13.5 - 17.5)",
        "FASTING BLOOD SUGAR: 165 mg/dL (Normal: 70 - 99)",
        "CREATININE: 0.9 mg/dL (Normal: 0.6 - 1.2)",
    ]
    y = 750
    for line in lines:
        c.drawString(50, y, line)
        y -= 24
    c.save()
    return buf.getvalue()


def test_pdf_upload_extract_parse_and_manual_verify(client, doctor_token):
    headers = {"Authorization": f"Bearer {doctor_token}"}
    patients = client.get("/api/v1/patients", headers=headers).json()
    assert len(patients) >= 1
    patient_id = patients[0]["id"]

    pdf_bytes = _make_sample_lab_pdf()
    doc_id = None

    try:
        # 1. Upload PDF medical report
        up = client.post(
            "/api/v1/documents",
            headers=headers,
            data={"patient_id": patient_id},
            files={"file": ("lab_report.pdf", pdf_bytes, "application/pdf")},
        )
        assert up.status_code == 200
        doc_id = up.json()["id"]

        # 2. Extract embedded text via PyPDF (no OpenCV crash)
        ext = client.post(f"/api/v1/documents/{doc_id}/extract-text", headers=headers)
        assert ext.status_code == 200
        ext_data = ext.json()
        assert ext_data["engine"] == "PyPDF Embedded Text Extractor"
        assert ext_data["confidence_score"] == 98.0
        assert "ANANYA SHARMA" in ext_data["extracted_text"]
        assert "HEMOGLOBIN" in ext_data["extracted_text"]

        # 3. Parse lab values, patient details, abnormal flags & simple-language summary
        parsed_res = client.post(f"/api/v1/documents/{doc_id}/parse-lab-report", headers=headers)
        assert parsed_res.status_code == 200
        pr = parsed_res.json()["parsed_report"]
        assert pr["patient_name"] == "ANANYA SHARMA"
        assert pr["patient_mrn"] == "MRN-8821"
        assert pr["report_date"] == "2026-12-28"
        assert pr["total_tests"] >= 3
        assert pr["out_of_range_count"] == 2
        assert "outside typical reference ranges" in (pr["simple_summary"] or "")

        flags_by_name = {t["test_name"]: t["flag"] for t in pr["tests"]}
        assert flags_by_name["Hemoglobin (Hb)"] == "LOW"
        assert flags_by_name["Fasting Blood Glucose"] == "HIGH"
        assert flags_by_name["Serum Creatinine"] == "NORMAL"

        # 4. Manual correction & doctor verification saves to patient record
        corrected = ext_data["extracted_text"] + "\nDOCTOR NOTE: Confirmed iron deficiency workup."
        ver = client.post(
            f"/api/v1/documents/{doc_id}/verify",
            headers=headers,
            json={"verified_text": corrected},
        )
        assert ver.status_code == 200
        assert ver.json()["status"] == "verified"
        assert "iron deficiency workup" in ver.json()["verified_text"]
    finally:
        if doc_id:
            db = SessionLocal()
            try:
                row = db.query(Document).filter(Document.id == uuid.UUID(doc_id)).first()
                if row:
                    db.delete(row)
                    db.commit()
            finally:
                db.close()
