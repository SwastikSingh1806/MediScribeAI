import re
from typing import List, Dict, Any, Optional
from pydantic import BaseModel


class LabTestItem(BaseModel):
    test_name: str
    value: float
    unit: str
    reference_range: str
    reference_low: Optional[float] = None
    reference_high: Optional[float] = None
    is_out_of_range: bool
    flag: str  # "NORMAL" | "HIGH" | "LOW"
    clinical_note: Optional[str] = None


class ParsedLabReport(BaseModel):
    tests: List[LabTestItem]
    total_tests: int
    out_of_range_count: int
    patient_mrn: Optional[str] = None
    report_date: Optional[str] = None
    is_verified: bool = False
    verified_by_doctor_id: Optional[str] = None
    verification_notes: Optional[str] = None
    is_mock: bool = False


class LabReportParserService:
    """
    Parser for clinical laboratory reports.
    Extracts test name, numeric value, unit, and reference range into structured fields.
    Automatically flags out-of-range clinical values.
    """

    KNOWN_REFERENCE_RANGES = {
        "wbc": {"name": "White Blood Cell Count (WBC)", "unit": "x10^3/uL", "low": 4.5, "high": 11.0},
        "rbc": {"name": "Red Blood Cell Count (RBC)", "unit": "x10^6/uL", "low": 4.3, "high": 5.9},
        "hemoglobin": {"name": "Hemoglobin (Hb)", "unit": "g/dL", "low": 13.5, "high": 17.5},
        "hb": {"name": "Hemoglobin (Hb)", "unit": "g/dL", "low": 13.5, "high": 17.5},
        "platelets": {"name": "Platelet Count", "unit": "x10^3/uL", "low": 150.0, "high": 450.0},
        "fasting blood sugar": {"name": "Fasting Blood Glucose", "unit": "mg/dL", "low": 70.0, "high": 99.0},
        "glucose": {"name": "Fasting Blood Glucose", "unit": "mg/dL", "low": 70.0, "high": 99.0},
        "creatinine": {"name": "Serum Creatinine", "unit": "mg/dL", "low": 0.6, "high": 1.2},
        "bun": {"name": "Blood Urea Nitrogen (BUN)", "unit": "mg/dL", "low": 7.0, "high": 20.0},
        "uric acid": {"name": "Uric Acid", "unit": "mg/dL", "low": 3.5, "high": 7.2},
        "tsh": {"name": "Thyroid Stimulating Hormone (TSH)", "unit": "mIU/L", "low": 0.4, "high": 4.0},
        "hba1c": {"name": "Glycated Hemoglobin (HbA1c)", "unit": "%", "low": 4.0, "high": 5.6},
        "cholesterol": {"name": "Total Cholesterol", "unit": "mg/dL", "low": 125.0, "high": 200.0},
        "triglycerides": {"name": "Triglycerides", "unit": "mg/dL", "low": 50.0, "high": 150.0},
        "hdl": {"name": "HDL Cholesterol", "unit": "mg/dL", "low": 40.0, "high": 60.0},
        "ldl": {"name": "LDL Cholesterol", "unit": "mg/dL", "low": 50.0, "high": 100.0},
    }

    @classmethod
    def parse_report_text(cls, text: str, is_mock: bool = False) -> ParsedLabReport:
        if not text:
            return ParsedLabReport(tests=[], total_tests=0, out_of_range_count=0, is_mock=is_mock)

        # Extract MRN and Date if present
        mrn_match = re.search(r"MRN[:\s\-]+([A-Za-z0-9\-]+)", text, re.IGNORECASE)
        patient_mrn = mrn_match.group(1) if mrn_match else None

        date_match = re.search(r"DATE[:\s\-]+(\d{4}-\d{2}-\d{2}|\d{2}/\d{2}/\d{4})", text, re.IGNORECASE)
        report_date = date_match.group(1) if date_match else None

        tests: List[LabTestItem] = []
        lines = text.split("\n")

        for line in lines:
            line_str = line.strip()
            if not line_str:
                continue

            lower_line = line_str.lower()
            if any(lower_line.startswith(p) for p in ["mrn", "date", "patient", "hospital", "doctor", "impression", "page", "clinical", "test: complete"]):
                continue

            # Pattern: <Test Name>: <Value> <Unit> (Normal[:]? <Low> - <High>)
            # Examples:
            # "WBC: 12.4 x10^3/uL (Normal: 4.5 - 11.0)"
            # "HEMOGLOBIN: 11.2 g/dL (Normal 13.5 - 17.5)"
            # "Fasting Blood Sugar: 148 mg/dL (Normal: 70 - 99)"
            regex_pattern = r"([A-Za-z\s]+)[:\-]\s*([0-9]+\.?[0-9]*)\s*([A-Za-z0-9\/\^\s]*?)(?:\s*\((?:Normal|Ref)?[:\s]*([0-9]+\.?[0-9]*)\s*-\s*([0-9]+\.?[0-9]*)\))?"
            match = re.search(regex_pattern, line_str, re.IGNORECASE)

            if match:
                raw_test_name = match.group(1).strip()
                val_str = match.group(2).strip()
                raw_unit = match.group(3).strip()
                low_str = match.group(4)
                high_str = match.group(5)

                try:
                    num_val = float(val_str)
                except ValueError:
                    continue

                lookup_key = raw_test_name.lower().strip()
                catalog_entry = None
                for k, v in cls.KNOWN_REFERENCE_RANGES.items():
                    if k in lookup_key or lookup_key in k:
                        catalog_entry = v
                        break

                canonical_name = catalog_entry["name"] if catalog_entry else raw_test_name.title()
                final_unit = raw_unit or (catalog_entry["unit"] if catalog_entry else "")

                ref_low = float(low_str) if low_str else (catalog_entry["low"] if catalog_entry else None)
                ref_high = float(high_str) if high_str else (catalog_entry["high"] if catalog_entry else None)

                flag = "NORMAL"
                is_out = False
                note = "Within normal reference range."

                if ref_high is not None and num_val > ref_high:
                    flag = "HIGH"
                    is_out = True
                    note = f"Elevated: {num_val} > {ref_high} {final_unit}"
                elif ref_low is not None and num_val < ref_low:
                    flag = "LOW"
                    is_out = True
                    note = f"Below normal threshold: {num_val} < {ref_low} {final_unit}"

                ref_range_str = f"{ref_low} - {ref_high} {final_unit}" if ref_low and ref_high else "Not specified"

                tests.append(
                    LabTestItem(
                        test_name=canonical_name,
                        value=num_val,
                        unit=final_unit,
                        reference_range=ref_range_str,
                        reference_low=ref_low,
                        reference_high=ref_high,
                        is_out_of_range=is_out,
                        flag=flag,
                        clinical_note=note
                    )
                )

        out_count = sum(1 for t in tests if t.is_out_of_range)

        return ParsedLabReport(
            tests=tests,
            total_tests=len(tests),
            out_of_range_count=out_count,
            patient_mrn=patient_mrn,
            report_date=report_date,
            is_verified=False,
            is_mock=is_mock
        )
