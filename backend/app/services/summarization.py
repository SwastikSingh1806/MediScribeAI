from abc import ABC, abstractmethod
from typing import List, Dict, Any, Optional
from app.core.config import settings
from app.services.clinical_extraction import ClinicalExtractor, StructuredClinicalNoteExtraction


class SummarizationService(ABC):
    @abstractmethod
    def generate_clinical_note(
        self,
        segments: List[Dict[str, Any]],
        patient_allergies: Optional[str] = None
    ) -> StructuredClinicalNoteExtraction:
        pass


class MockSummarizationService(SummarizationService):
    def generate_clinical_note(
        self,
        segments: List[Dict[str, Any]],
        patient_allergies: Optional[str] = None
    ) -> StructuredClinicalNoteExtraction:
        return ClinicalExtractor.extract_from_segments(segments, patient_known_allergies=patient_allergies)


def get_summarization_service() -> SummarizationService:
    return MockSummarizationService()
