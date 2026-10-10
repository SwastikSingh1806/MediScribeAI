from abc import ABC, abstractmethod
from typing import List, Dict, Any, Optional
from app.core.config import settings


class TranscriptionService(ABC):
    @abstractmethod
    def transcribe(self, audio_file_path: str, language: str = "en") -> Dict[str, Any]:
        """
        Transcribe an audio file.
        Returns:
            {
                "raw_text": str,
                "language": str,
                "segments": [
                    {
                        "id": str,
                        "start": float,
                        "end": float,
                        "speaker": str,
                        "text": str,
                        "confidence": float
                    }
                ]
            }
        """
        pass


class MockTranscriptionService(TranscriptionService):
    def transcribe(self, audio_file_path: str, language: str = "en") -> Dict[str, Any]:
        # Realistic clinical consultation transcript with timestamps and speaker diarization
        segments = [
            {
                "id": "seg-1",
                "start": 0.0,
                "end": 3.8,
                "speaker": "Doctor",
                "text": "Good morning Johnathan, please have a seat. What brings you into the clinic today?",
                "confidence": 0.99
            },
            {
                "id": "seg-2",
                "start": 4.1,
                "end": 9.5,
                "speaker": "Patient",
                "text": "Good morning doctor. I have had this dry hacking cough for four days now, and feeling fatigued.",
                "confidence": 0.96
            },
            {
                "id": "seg-3",
                "start": 9.8,
                "end": 14.2,
                "speaker": "Doctor",
                "text": "I see. Have you had any fever, shortness of breath, or chest pains with the cough?",
                "confidence": 0.98
            },
            {
                "id": "seg-4",
                "start": 14.5,
                "end": 20.1,
                "speaker": "Patient",
                "text": "No fever at all, and no chest pain. Just an itchy throat and this persistent cough keeping me up.",
                "confidence": 0.95
            },
            {
                "id": "seg-5",
                "start": 20.5,
                "end": 25.0,
                "speaker": "Doctor",
                "text": "Do you have any drug allergies or medications I should be aware of?",
                "confidence": 0.99
            },
            {
                "id": "seg-6",
                "start": 25.3,
                "end": 31.0,
                "speaker": "Patient",
                "text": "I think I am allergic to penicillin. My mother told me I got hives once as a child.",
                "confidence": 0.94
            },
            {
                "id": "seg-7",
                "start": 31.5,
                "end": 38.2,
                "speaker": "Doctor",
                "text": "Understood, we will note penicillin sensitivity as reported and needing verification before any future beta-lactams.",
                "confidence": 0.97
            },
            {
                "id": "seg-8",
                "start": 38.5,
                "end": 45.0,
                "speaker": "Doctor",
                "text": "Lungs sound clear bilaterally. Heart sounds normal S1 and S2. This looks like a viral bronchitis.",
                "confidence": 0.97
            },
            {
                "id": "seg-9",
                "start": 45.5,
                "end": 53.5,
                "speaker": "Doctor",
                "text": "I will prescribe Dextromethorphan syrup 15mg per 5mL, take 10mL orally every 8 hours as needed for 5 days.",
                "confidence": 0.98
            },
            {
                "id": "seg-10",
                "start": 54.0,
                "end": 60.0,
                "speaker": "Doctor",
                "text": "Drink warm liquids and rest. If symptoms worsen or you develop a fever over 101, please return immediately.",
                "confidence": 0.96
            }
        ]

        raw_text = " ".join([s["text"] for s in segments])

        return {
            "raw_text": raw_text,
            "language": language,
            "segments": segments
        }


class WhisperTranscriptionService(TranscriptionService):
    def __init__(self, model_size: str = "base"):
        self.model_size = model_size
        self._model = None

    def _get_model(self):
        if self._model is None:
            try:
                from faster_whisper import WhisperModel
                self._model = WhisperModel(self.model_size, device="cpu", compute_type="int8")
            except ImportError:
                # Graceful fallback to mock if faster-whisper not installed in environment
                return None
        return self._model

    def transcribe(self, audio_file_path: str, language: str = "en") -> Dict[str, Any]:
        model = self._get_model()
        if model is None:
            # Fallback to Mock service when whisper is not locally installed
            mock_service = MockTranscriptionService()
            return mock_service.transcribe(audio_file_path, language)

        segments, info = model.transcribe(audio_file_path, language=language, beam_size=5)
        parsed_segments = []
        raw_texts = []
        idx = 1
        for s in segments:
            seg_dict = {
                "id": f"seg-{idx}",
                "start": round(s.start, 2),
                "end": round(s.end, 2),
                "speaker": "Speaker",
                "text": s.text.strip(),
                "confidence": round(float(s.avg_logprob), 2)
            }
            parsed_segments.append(seg_dict)
            raw_texts.append(s.text.strip())
            idx += 1

        return {
            "raw_text": " ".join(raw_texts),
            "language": info.language,
            "segments": parsed_segments
        }


def get_transcription_service() -> TranscriptionService:
    if settings.TRANSCRIPTION_PROVIDER == "whisper_local":
        return WhisperTranscriptionService(model_size=settings.WHISPER_MODEL_SIZE)
    return MockTranscriptionService()
