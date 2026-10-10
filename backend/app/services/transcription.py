import os
import re
import csv
from abc import ABC, abstractmethod
from typing import List, Dict, Any, Optional, Tuple
from app.core.config import settings


class TranscriptionService(ABC):
    @abstractmethod
    def transcribe(self, audio_file_path: str, language: Optional[str] = None) -> Dict[str, Any]:
        """
        Transcribe an audio file.
        Returns:
            {
                "raw_text": str,
                "language": str,
                "is_code_switched": bool,
                "segments": [
                    {
                        "id": str,
                        "start": float,
                        "end": float,
                        "speaker": str,  # 'doctor' or 'patient'
                        "text": str,
                        "language": str,  # 'en', 'hi', or 'hi-en'
                        "confidence": float,
                        "warning": Optional[str]
                    }
                ]
            }
        """
        pass


class LanguageDetector:
    """Detects English, Hindi, and code-switched Hindi-English clinical dialogue."""
    HINDI_KEYWORDS = [
        "khasi", "kansi", "bukhar", "dard", "gala", "gale", "dawa", "dawakhana",
        "pet", "chakkar", "thakan", "kamzori", "saans", "takleef", "seene",
        "sar", "subah", "shaam", "raat", "din", "nahin", "nahi", "hai", "hain",
        "tha", "the", "bhi", "bahut", "thoda", "kripya", "namaste", "dhanyawad"
    ]

    HINDI_DEVANAGARI_REGEX = re.compile(r"[\u0900-\u097F]")

    @classmethod
    def detect_segment_language(cls, text: str) -> Tuple[str, bool, Optional[str]]:
        """
        Returns: (language_code, is_code_switched, warning_message)
        """
        if not text:
            return "en", False, None

        has_devanagari = bool(cls.HINDI_DEVANAGARI_REGEX.search(text))
        lower_words = set(re.findall(r"\b[a-zA-Z]+\b", text.lower()))

        matched_hindi_terms = lower_words.intersection(cls.HINDI_KEYWORDS)
        english_words = lower_words - set(cls.HINDI_KEYWORDS)

        # 1. Code-switched: contains both Hindi clinical terms and English clinical terms
        if matched_hindi_terms and (english_words or len(text.split()) > len(matched_hindi_terms)):
            return "hi-en", True, "Code-switched speech detected (Hindi-English): verification recommended"

        # 2. Pure Hindi (either Devanagari or transliterated)
        if has_devanagari or (len(matched_hindi_terms) >= 3 and len(english_words) <= 1):
            return "hi", False, None

        # 3. Default English
        return "en", False, None


class MockTranscriptionService(TranscriptionService):
    def transcribe(self, audio_file_path: str, language: Optional[str] = None) -> Dict[str, Any]:
        # Realistic clinical consultation transcript with timestamps and speaker diarization
        raw_segments = [
            {
                "id": "seg-1",
                "start": 0.0,
                "end": 3.8,
                "speaker": "doctor",
                "text": "Good morning Johnathan, please have a seat. What brings you into the clinic today?",
                "confidence": 0.99
            },
            {
                "id": "seg-2",
                "start": 4.1,
                "end": 9.5,
                "speaker": "patient",
                "text": "Good morning doctor. I have had this dry hacking cough for four days now, and feeling fatigued.",
                "confidence": 0.96
            },
            {
                "id": "seg-3",
                "start": 9.8,
                "end": 14.2,
                "speaker": "doctor",
                "text": "I see. Have you had any fever, shortness of breath, or chest pains with the cough?",
                "confidence": 0.98
            },
            {
                "id": "seg-4",
                "start": 14.5,
                "end": 20.1,
                "speaker": "patient",
                "text": "No fever at all, and no chest pain. Just an itchy throat and this persistent cough keeping me up.",
                "confidence": 0.95
            },
            {
                "id": "seg-5",
                "start": 20.5,
                "end": 25.0,
                "speaker": "doctor",
                "text": "Do you have any drug allergies or medications I should be aware of?",
                "confidence": 0.99
            },
            {
                "id": "seg-6",
                "start": 25.3,
                "end": 31.0,
                "speaker": "patient",
                "text": "I think I am allergic to penicillin. My mother told me I got hives once as a child.",
                "confidence": 0.94
            },
            {
                "id": "seg-7",
                "start": 31.5,
                "end": 38.2,
                "speaker": "doctor",
                "text": "Understood, we will note penicillin sensitivity as reported and needing verification before any future beta-lactams.",
                "confidence": 0.97
            },
            {
                "id": "seg-8",
                "start": 38.5,
                "end": 45.0,
                "speaker": "doctor",
                "text": "Lungs sound clear bilaterally. Heart sounds normal S1 and S2. This looks like a viral bronchitis.",
                "confidence": 0.97
            },
            {
                "id": "seg-9",
                "start": 45.5,
                "end": 53.5,
                "speaker": "doctor",
                "text": "I will prescribe Dextromethorphan syrup 15mg per 5mL, take 10mL orally every 8 hours as needed for 5 days.",
                "confidence": 0.98
            },
            {
                "id": "seg-10",
                "start": 54.0,
                "end": 60.0,
                "speaker": "doctor",
                "text": "Drink warm liquids and rest. If symptoms worsen or you develop a fever over 101, please return immediately.",
                "confidence": 0.96
            }
        ]

        segments = []
        is_any_code_switched = False
        for s in raw_segments:
            seg_lang, is_cs, cs_warn = LanguageDetector.detect_segment_language(s["text"])
            if is_cs:
                is_any_code_switched = True
            seg_item = dict(s)
            seg_item["language"] = seg_lang
            seg_item["warning"] = cs_warn
            segments.append(seg_item)

        raw_text = " ".join([s["text"] for s in segments])

        return {
            "raw_text": raw_text,
            "language": language or "en",
            "is_code_switched": is_any_code_switched,
            "segments": segments
        }


class FasterWhisperTranscriptionService(TranscriptionService):
    def __init__(self, model_size: Optional[str] = None):
        self.model_size = model_size or settings.WHISPER_MODEL_SIZE or "base"
        self._model = None
        self._initial_prompt = self._load_clinical_drug_vocabulary()

    def _load_clinical_drug_vocabulary(self) -> str:
        """Loads drug names as an initial prompt to bias Whisper decoding."""
        base_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
        csv_path = os.path.join(base_dir, "database", "medicines_reference.csv")
        drugs = []
        if os.path.exists(csv_path):
            try:
                with open(csv_path, "r", encoding="utf-8") as f:
                    reader = csv.DictReader(f)
                    for r in reader:
                        drugs.append(r["generic_name"])
            except Exception:
                pass
        return "Clinical consultation. Medications: " + ", ".join(drugs[:25])

    def _get_model(self):
        if self._model is None:
            try:
                from faster_whisper import WhisperModel
                self._model = WhisperModel(self.model_size, device="cpu", compute_type="int8")
            except ImportError:
                return None
        return self._model

    def transcribe(self, audio_file_path: str, language: Optional[str] = None) -> Dict[str, Any]:
        model = self._get_model()
        if model is None:
            if settings.TRANSCRIPTION_PROVIDER == "whisper_local":
                raise RuntimeError(
                    "faster-whisper is configured as TRANSCRIPTION_PROVIDER but is not installed or available on this host. "
                    "In adherence to safety rules, no fake transcript is fabricated."
                )
            mock_service = MockTranscriptionService()
            return mock_service.transcribe(audio_file_path, language)

        whisper_segments, info = model.transcribe(
            audio_file_path,
            language=language,
            initial_prompt=self._initial_prompt,
            beam_size=5
        )

        parsed_segments = []
        raw_texts = []
        idx = 1
        is_any_cs = False

        # Simple alternating speaker role baseline (Doctor -> Patient)
        roles = ["doctor", "patient"]

        for s in whisper_segments:
            seg_text = s.text.strip()
            seg_lang, is_cs, cs_warn = LanguageDetector.detect_segment_language(seg_text)
            if is_cs:
                is_any_cs = True

            role = roles[(idx - 1) % 2]
            conf = round(float(s.avg_logprob), 2)
            if is_cs:
                conf = max(0.40, conf - 0.20)  # Demote confidence on code-switched speech

            seg_dict = {
                "id": f"seg-{idx}",
                "start": round(s.start, 2),
                "end": round(s.end, 2),
                "speaker": role,
                "text": seg_text,
                "language": seg_lang,
                "confidence": conf,
                "warning": cs_warn
            }
            parsed_segments.append(seg_dict)
            raw_texts.append(seg_text)
            idx += 1

        return {
            "raw_text": " ".join(raw_texts),
            "language": info.language if info else (language or "en"),
            "is_code_switched": is_any_cs,
            "segments": parsed_segments
        }


def get_transcription_service() -> TranscriptionService:
    if settings.TRANSCRIPTION_PROVIDER == "whisper_local":
        return FasterWhisperTranscriptionService(model_size=settings.WHISPER_MODEL_SIZE)
    return MockTranscriptionService()
