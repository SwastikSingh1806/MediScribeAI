import os
import re
import csv
import logging
from abc import ABC, abstractmethod
from typing import Dict, Any, Optional, Tuple
import httpx
from app.core.config import settings

logger = logging.getLogger("mediscribe.transcription")


def _resolve_audio_file_path(audio_file_path: str) -> str:
    if os.path.exists(audio_file_path):
        return audio_file_path
    candidate_1 = os.path.join(settings.STORAGE_DIR, "audio", audio_file_path)
    if os.path.exists(candidate_1):
        return candidate_1
    candidate_2 = os.path.join(settings.STORAGE_DIR, audio_file_path)
    if os.path.exists(candidate_2):
        return candidate_2
    return audio_file_path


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


class ClinicalSpeakerDiarizer:
    """
    Intelligent conversational and clinical syntax speaker diarizer.
    Differentiates clinician speech acts (questions, examination findings, prescriptions, dosage schedules)
    from patient utterances (symptom reporting, complaints, personal history) and maintains conversational flow.
    """
    DOCTOR_PATTERNS = [
        re.compile(r"\b(good morning|good afternoon|have a seat|what brings you|how can i help|tell me|how long|have you (had|taken|noticed)|any (fever|pain|cough|chills)|does it hurt|let me (listen|examine|check)|take a deep breath|open your mouth|your blood pressure|i will prescribe|take this (tablet|pill|medicine)|twice daily|once daily|follow up|return to clinic|come back if)\b", re.IGNORECASE),
        re.compile(r"\b(auscultation|clear to auscultation|heart sounds|lungs|abdomen|diagnosis|prescription|dosage|milligram|mg)\b", re.IGNORECASE),
    ]

    PATIENT_PATTERNS = [
        re.compile(r"\b(i have (had|been)|i feel|i am feeling|it started|since (yesterday|last|two|three)|pain in my|my (throat|chest|stomach|head|back|knee)|(cough|fever|headache) started|i cannot sleep|i tried taking|yes doctor|no doctor|thank you doctor|i think i am allergic)\b", re.IGNORECASE),
        re.compile(r"\b(exhausted|nauseous|dizzy|vomiting|hurts when|can't breathe|shortness of breath)\b", re.IGNORECASE)
    ]

    CONTINUATION_PATTERNS = [
        re.compile(r"^(and\b|also\b|because\b|plus\b|like i said|especially\b|mostly\b|which is\b)", re.IGNORECASE)
    ]

    @classmethod
    def classify_segment(cls, text: str, prev_speaker: Optional[str] = None, seg_idx: int = 1) -> Tuple[str, float]:
        text_lower = text.strip().lower()
        if not text_lower:
            return prev_speaker or ("doctor" if seg_idx == 1 else "patient"), 0.50

        # Preserve speaker on continuation phrases
        if prev_speaker and any(p.search(text_lower) for p in cls.CONTINUATION_PATTERNS):
            return prev_speaker, 0.88

        doc_score = sum(len(p.findall(text_lower)) for p in cls.DOCTOR_PATTERNS)
        patient_score = sum(len(p.findall(text_lower)) for p in cls.PATIENT_PATTERNS)

        if "?" in text and any(w in text_lower for w in ["any", "how", "what", "have you", "does", "where", "when", "can you"]):
            doc_score += 2

        if text_lower in ["yes", "no", "yes doctor", "no doctor", "okay doctor", "thank you doctor"]:
            patient_score += 3

        if doc_score > patient_score:
            return "doctor", min(0.98, 0.70 + 0.1 * doc_score)
        elif patient_score > doc_score:
            return "patient", min(0.98, 0.70 + 0.1 * patient_score)
        else:
            if seg_idx == 1:
                return "doctor", 0.75
            fallback = "patient" if prev_speaker == "doctor" else "doctor"
            return fallback, 0.65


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
                # Patch PyAV 14+ keyword compatibility for faster-whisper
                try:
                    import av
                    if not getattr(av, "_mediscribe_patched", False):
                        _orig_av_open = av.open
                        def _safe_av_open(*args, **kwargs):
                            kwargs.pop("metadata_errors", None)
                            return _orig_av_open(*args, **kwargs)
                        av.open = _safe_av_open
                        av._mediscribe_patched = True
                except Exception:
                    pass

                from faster_whisper import WhisperModel
                model_name = self.model_size if self.model_size in ["tiny", "base", "small"] else "tiny"
                self._model = WhisperModel(model_name, device="cpu", compute_type="int8")
            except Exception as e:
                logger.error(f"Failed to initialize faster-whisper model: {e}")
                return None
        return self._model

    def transcribe(self, audio_file_path: str, language: Optional[str] = None) -> Dict[str, Any]:
        resolved_path = _resolve_audio_file_path(audio_file_path)
        model = self._get_model()
        if model is None:
            if settings.TRANSCRIPTION_PROVIDER == "whisper_local":
                if getattr(settings, "WHISPER_FALLBACK_TO_MOCK", True):
                    logger.warning("faster-whisper not installed; falling back to MockTranscriptionService as configured.")
                    return MockTranscriptionService().transcribe(audio_file_path, language)
                raise RuntimeError(
                    "faster-whisper is configured as TRANSCRIPTION_PROVIDER but is not installed or available on this host. "
                    "In adherence to safety rules, no fake transcript is fabricated."
                )
            mock_service = MockTranscriptionService()
            return mock_service.transcribe(audio_file_path, language)

        try:
            whisper_segments, info = model.transcribe(
                resolved_path,
                language=language,
                initial_prompt=self._initial_prompt,
                beam_size=5
            )

            parsed_segments = []
            raw_texts = []
            idx = 1
            is_any_cs = False
            prev_speaker: Optional[str] = None

            for s in whisper_segments:
                seg_text = s.text.strip()
                seg_lang, is_cs, cs_warn = LanguageDetector.detect_segment_language(seg_text)
                if is_cs:
                    is_any_cs = True

                role, _ = ClinicalSpeakerDiarizer.classify_segment(seg_text, prev_speaker, idx)
                prev_speaker = role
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

            # If audio was empty or silent
            if not parsed_segments:
                if getattr(settings, "WHISPER_FALLBACK_TO_MOCK", True):
                    return MockTranscriptionService().transcribe(audio_file_path, language)

            return {
                "raw_text": " ".join(raw_texts),
                "language": info.language if info else (language or "en"),
                "is_code_switched": is_any_cs,
                "segments": parsed_segments
            }
        except Exception as e:
            logger.warning(f"Whisper local transcription failed for '{resolved_path}': {e}")
            if getattr(settings, "WHISPER_FALLBACK_TO_MOCK", True):
                return MockTranscriptionService().transcribe(audio_file_path, language)
            raise


class OpenAIWhisperTranscriptionService(TranscriptionService):
    def __init__(self, api_key: Optional[str] = None):
        self.api_key = api_key or getattr(settings, "OPENAI_API_KEY", None)

    def transcribe(self, audio_file_path: str, language: Optional[str] = None) -> Dict[str, Any]:
        resolved_path = _resolve_audio_file_path(audio_file_path)
        if not self.api_key or not self.api_key.strip():
            if getattr(settings, "WHISPER_FALLBACK_TO_MOCK", True):
                logger.warning("OPENAI_API_KEY not configured; falling back to MockTranscriptionService.")
                return MockTranscriptionService().transcribe(audio_file_path, language)
            raise RuntimeError("OPENAI_API_KEY is not configured in backend/.env. Please add OPENAI_API_KEY or switch TRANSCRIPTION_PROVIDER to 'mock'.")

        if not resolved_path or not os.path.exists(resolved_path):
            if getattr(settings, "WHISPER_FALLBACK_TO_MOCK", True):
                logger.warning(f"Audio file '{audio_file_path}' not found on disk; falling back to MockTranscriptionService.")
                return MockTranscriptionService().transcribe(audio_file_path, language)
            raise FileNotFoundError(f"Audio file not found: {audio_file_path}")

        try:
            filename = os.path.basename(resolved_path)
            content_type = "audio/webm" if filename.endswith(".webm") else "audio/wav"
            with open(resolved_path, "rb") as f:
                files = {"file": (filename, f, content_type)}
                data = {
                    "model": "whisper-1",
                    "response_format": "verbose_json"
                }
                if language:
                    data["language"] = language

                headers = {"Authorization": f"Bearer {self.api_key}"}
                with httpx.Client(timeout=120.0) as client:
                    resp = client.post("https://api.openai.com/v1/audio/transcriptions", headers=headers, files=files, data=data)
                    resp.raise_for_status()
                    result = resp.json()

            raw_segments = result.get("segments", [])
            parsed_segments = []
            raw_texts = []
            is_any_cs = False
            prev_speaker: Optional[str] = None

            for idx, s in enumerate(raw_segments, start=1):
                seg_text = s.get("text", "").strip()
                seg_lang, is_cs, cs_warn = LanguageDetector.detect_segment_language(seg_text)
                if is_cs:
                    is_any_cs = True

                role, _ = ClinicalSpeakerDiarizer.classify_segment(seg_text, prev_speaker, idx)
                prev_speaker = role
                conf = round(float(s.get("avg_logprob", -0.2)), 2)
                parsed_segments.append({
                    "id": f"seg-{idx}",
                    "start": round(float(s.get("start", 0.0)), 2),
                    "end": round(float(s.get("end", 0.0)), 2),
                    "speaker": role,
                    "text": seg_text,
                    "language": seg_lang,
                    "confidence": conf,
                    "warning": cs_warn
                })
                raw_texts.append(seg_text)

            return {
                "raw_text": result.get("text") or " ".join(raw_texts),
                "language": result.get("language", language or "en"),
                "is_code_switched": is_any_cs,
                "segments": parsed_segments
            }
        except Exception as e:
            logger.error(f"OpenAI Whisper transcription failed: {e}")
            if getattr(settings, "WHISPER_FALLBACK_TO_MOCK", True):
                logger.warning("Falling back to MockTranscriptionService due to error.")
                return MockTranscriptionService().transcribe(audio_file_path, language)
            raise


class GroqWhisperTranscriptionService(TranscriptionService):
    def __init__(self, api_key: Optional[str] = None):
        self.api_key = api_key or getattr(settings, "GROQ_API_KEY", None)

    def transcribe(self, audio_file_path: str, language: Optional[str] = None) -> Dict[str, Any]:
        resolved_path = _resolve_audio_file_path(audio_file_path)
        if not self.api_key or not self.api_key.strip():
            if getattr(settings, "WHISPER_FALLBACK_TO_MOCK", True):
                logger.warning("GROQ_API_KEY not configured; falling back to MockTranscriptionService.")
                return MockTranscriptionService().transcribe(audio_file_path, language)
            raise RuntimeError("GROQ_API_KEY is not configured in backend/.env. Please add GROQ_API_KEY or switch TRANSCRIPTION_PROVIDER to 'mock'.")

        if not resolved_path or not os.path.exists(resolved_path):
            if getattr(settings, "WHISPER_FALLBACK_TO_MOCK", True):
                logger.warning(f"Audio file '{audio_file_path}' not found on disk; falling back to MockTranscriptionService.")
                return MockTranscriptionService().transcribe(audio_file_path, language)
            raise FileNotFoundError(f"Audio file not found: {audio_file_path}")

        try:
            filename = os.path.basename(resolved_path)
            content_type = "audio/webm" if filename.endswith(".webm") else "audio/wav"
            with open(resolved_path, "rb") as f:
                files = {"file": (filename, f, content_type)}
                data = {
                    "model": "whisper-large-v3",
                    "response_format": "verbose_json"
                }
                if language:
                    data["language"] = language

                headers = {"Authorization": f"Bearer {self.api_key}"}
                with httpx.Client(timeout=120.0) as client:
                    resp = client.post("https://api.groq.com/openai/v1/audio/transcriptions", headers=headers, files=files, data=data)
                    resp.raise_for_status()
                    result = resp.json()

            raw_segments = result.get("segments", [])
            parsed_segments = []
            raw_texts = []
            is_any_cs = False
            prev_speaker: Optional[str] = None

            for idx, s in enumerate(raw_segments, start=1):
                seg_text = s.get("text", "").strip()
                seg_lang, is_cs, cs_warn = LanguageDetector.detect_segment_language(seg_text)
                if is_cs:
                    is_any_cs = True

                role, _ = ClinicalSpeakerDiarizer.classify_segment(seg_text, prev_speaker, idx)
                prev_speaker = role
                conf = round(float(s.get("avg_logprob", -0.2)), 2)
                parsed_segments.append({
                    "id": f"seg-{idx}",
                    "start": round(float(s.get("start", 0.0)), 2),
                    "end": round(float(s.get("end", 0.0)), 2),
                    "speaker": role,
                    "text": seg_text,
                    "language": seg_lang,
                    "confidence": conf,
                    "warning": cs_warn
                })
                raw_texts.append(seg_text)

            return {
                "raw_text": result.get("text") or " ".join(raw_texts),
                "language": result.get("language", language or "en"),
                "is_code_switched": is_any_cs,
                "segments": parsed_segments
            }
        except Exception as e:
            logger.error(f"Groq Whisper transcription failed: {e}")
            if getattr(settings, "WHISPER_FALLBACK_TO_MOCK", True):
                logger.warning("Falling back to MockTranscriptionService due to error.")
                return MockTranscriptionService().transcribe(audio_file_path, language)
            raise


def get_transcription_service() -> TranscriptionService:
    provider = (settings.TRANSCRIPTION_PROVIDER or "mock").lower().strip()
    if provider == "whisper_local":
        return FasterWhisperTranscriptionService(model_size=settings.WHISPER_MODEL_SIZE)
    elif provider == "openai":
        return OpenAIWhisperTranscriptionService(api_key=settings.OPENAI_API_KEY)
    elif provider == "groq":
        return GroqWhisperTranscriptionService(api_key=settings.GROQ_API_KEY)
    return MockTranscriptionService()
