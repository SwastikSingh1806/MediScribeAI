import os
import re
from typing import Dict, Any, List, Optional
import numpy as np


class OCRService:
    """
    Optical Character Recognition (OCR) Service for Clinical Documents.
    Extracts text, word-level confidences, and generates low-confidence highlights.
    Configurable Tesseract binary path with Windows support.
    """

    DEFAULT_TESSERACT_PATH = r"C:\Program Files\Tesseract-OCR\tesseract.exe"

    @classmethod
    def get_tesseract_path(cls) -> str:
        return os.getenv("TESSERACT_PATH", cls.DEFAULT_TESSERACT_PATH)

    @classmethod
    def is_tesseract_available(cls) -> bool:
        path = cls.get_tesseract_path()
        return os.path.exists(path) and os.path.isfile(path)

    @classmethod
    def extract_text(
        cls,
        processed_image: np.ndarray,
        original_filename: str = "",
        allow_mock: bool = True
    ) -> Dict[str, Any]:
        """
        Extracts text and word confidences.
        Words with confidence < 70.0% are flagged as is_low_confidence.
        """
        tesseract_path = cls.get_tesseract_path()
        has_tesseract = cls.is_tesseract_available()

        if has_tesseract:
            try:
                import pytesseract
                from PIL import Image

                pytesseract.pytesseract.tesseract_cmd = tesseract_path
                pil_img = Image.fromarray(processed_image)
                data = pytesseract.image_to_data(pil_img, output_type=pytesseract.Output.DICT)

                words_data: List[Dict[str, Any]] = []
                confidences: List[float] = []

                for word, conf in zip(data.get("text", []), data.get("conf", [])):
                    w = word.strip()
                    if w:
                        c = float(conf) if float(conf) >= 0 else 50.0
                        confidences.append(c)
                        is_low = c < 70.0
                        words_data.append({
                            "word": w,
                            "confidence": round(c, 1),
                            "is_low_confidence": is_low
                        })

                full_text = " ".join([item["word"] for item in words_data])
                avg_confidence = round(sum(confidences) / max(1, len(confidences)), 2) if confidences else 0.0

                # Generate highlighted HTML text
                highlighted_html = " ".join([
                    f'<mark class="low-conf-word bg-amber-100 text-amber-800 px-1 rounded" title="Confidence: {item["confidence"]}%">{item["word"]}</mark>'
                    if item["is_low_confidence"] else item["word"]
                    for item in words_data
                ])

                return {
                    "extracted_text": full_text,
                    "highlighted_html": highlighted_html,
                    "confidence_score": avg_confidence,
                    "words": words_data,
                    "low_confidence_count": sum(1 for w in words_data if w["is_low_confidence"]),
                    "word_count": len(words_data),
                    "engine": "Tesseract-OCR",
                    "is_mock": False
                }
            except Exception as e:
                if not allow_mock:
                    raise RuntimeError(f"Tesseract OCR failed during execution: {str(e)}")

        if not allow_mock:
            raise RuntimeError(
                f"Real OCR provider not available: Tesseract binary not found at '{tesseract_path}'. "
                "Install Tesseract or set TESSERACT_PATH environment variable."
            )

        # High-Fidelity Synthetic Clinical Laboratory Report (Explicitly Flagged Mock)
        mock_raw_words = [
            ("METROPOLITAN", 98.0), ("GENERAL", 97.0), ("HOSPITAL", 99.0), ("-", 95.0),
            ("CLINICAL", 96.0), ("LABORATORY", 97.0), ("REPORT", 98.0), ("\n", 100.0),
            ("PATIENT:", 95.0), ("RAHUL", 96.0), ("VERMA", 95.0), ("|", 90.0),
            ("MRN:", 98.0), ("MRN-1001", 99.0), ("|", 90.0),
            ("DATE:", 97.0), ("2026-10-08", 98.0), ("\n", 100.0),
            ("TEST:", 94.0), ("COMPLETE", 96.0), ("BLOOD", 97.0), ("COUNT", 98.0), ("(CBC)", 93.0), ("\n", 100.0),
            ("WBC:", 95.0), ("12.4", 94.0), ("x10^3/uL", 65.0), ("(Normal:", 90.0), ("4.5", 92.0), ("-", 95.0), ("11.0)", 93.0), ("[HIGH]", 96.0), ("\n", 100.0),
            ("RBC:", 96.0), ("4.85", 97.0), ("x10^6/uL", 68.0), ("(Normal:", 91.0), ("4.3", 94.0), ("-", 96.0), ("5.9)", 93.0), ("[NORMAL]", 95.0), ("\n", 100.0),
            ("HEMOGLOBIN:", 97.0), ("11.2", 96.0), ("g/dL", 94.0), ("(Normal:", 93.0), ("13.5", 96.0), ("-", 95.0), ("17.5)", 94.0), ("[LOW]", 97.0), ("\n", 100.0),
            ("PLATELETS:", 95.0), ("245", 96.0), ("x10^3/uL", 62.0), ("(Normal:", 90.0), ("150", 94.0), ("-", 95.0), ("450)", 93.0), ("[NORMAL]", 96.0), ("\n", 100.0),
            ("FASTING", 96.0), ("BLOOD", 95.0), ("SUGAR:", 94.0), ("148", 96.0), ("mg/dL", 92.0), ("(Normal:", 90.0), ("70", 94.0), ("-", 95.0), ("99)", 93.0), ("[HIGH]", 97.0), ("\n", 100.0),
            ("CREATININE:", 97.0), ("0.9", 96.0), ("mg/dL", 91.0), ("(Normal:", 92.0), ("0.6", 95.0), ("-", 94.0), ("1.2)", 93.0), ("[NORMAL]", 96.0), ("\n", 100.0),
            ("IMPRESSION:", 96.0), ("Mild", 92.0), ("leukocytosis", 64.0), ("and", 95.0),
            ("normocytic", 61.0), ("anemia.", 93.0), ("Elevated", 95.0), ("fasting", 96.0), ("glucose.", 97.0)
        ]

        words_data = []
        confidences = []
        for w, c in mock_raw_words:
            if w != "\n":
                is_low = c < 70.0
                words_data.append({
                    "word": w,
                    "confidence": c,
                    "is_low_confidence": is_low
                })
                confidences.append(c)

        full_text = "\n".join([
            "METROPOLITAN GENERAL HOSPITAL - CLINICAL LABORATORY REPORT",
            "PATIENT: RAHUL VERMA | MRN: MRN-1001 | DATE: 2026-10-08",
            "TEST: COMPLETE BLOOD COUNT (CBC)",
            "WBC: 12.4 x10^3/uL (Normal: 4.5 - 11.0) [HIGH]",
            "RBC: 4.85 x10^6/uL (Normal: 4.3 - 5.9) [NORMAL]",
            "HEMOGLOBIN: 11.2 g/dL (Normal: 13.5 - 17.5) [LOW]",
            "PLATELETS: 245 x10^3/uL (Normal: 150 - 450) [NORMAL]",
            "FASTING BLOOD SUGAR: 148 mg/dL (Normal: 70 - 99) [HIGH]",
            "CREATININE: 0.9 mg/dL (Normal: 0.6 - 1.2) [NORMAL]",
            "IMPRESSION: Mild leukocytosis and normocytic anemia. Elevated fasting glucose."
        ])

        highlighted_html = " ".join([
            f'<mark class="low-conf-word bg-amber-100 text-amber-800 px-1 rounded font-medium" title="Confidence: {item["confidence"]}%">{item["word"]}</mark>'
            if item["is_low_confidence"] else item["word"]
            for item in words_data
        ])

        avg_confidence = round(sum(confidences) / len(confidences), 2)

        return {
            "extracted_text": full_text,
            "highlighted_html": highlighted_html,
            "confidence_score": avg_confidence,
            "words": words_data,
            "low_confidence_count": sum(1 for w in words_data if w["is_low_confidence"]),
            "word_count": len(words_data),
            "engine": "MediScribe Sample OCR (Fallback)",
            "is_mock": True,
            "sample_data_banner": "SAMPLE DATA - REAL OCR PROVIDER NOT CONFIGURED"
        }
