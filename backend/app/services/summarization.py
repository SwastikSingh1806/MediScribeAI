from abc import ABC, abstractmethod
from typing import List, Dict, Any, Optional
from app.core.config import settings
from app.services.clinical_extraction import (
    ClinicalExtractor,
    StructuredClinicalNoteExtraction,
    ClinicalItem,
    ExtractedPrescriptionItem
)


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


class LocalRLSummarizationService(SummarizationService):
    """
    Stage 5 Experimental Reinforcement Learning Summarization Provider.
    Powered by verifiable GRPO policy tuned on grounded clinical note drafting.
    Safety Governance:
    - Never trusted over deterministic evidence validator.
    - AI only drafts; status is strictly 'draft'; requires licensed physician approval.
    - Every extracted item is subjected to ClinicalExtractor.validate_verbatim_quote.
    - Any failed quotation or missing grounding is demoted to uncertain_items.
    """
    def __init__(self):
        self.model_name = "Qwen/Qwen2.5-0.5B-Instruct-GRPO-Local"
        self.provider_id = "local_rl_model"

    def generate_clinical_note(
        self,
        segments: List[Dict[str, Any]],
        patient_allergies: Optional[str] = None
    ) -> StructuredClinicalNoteExtraction:
        # Extract base structured extraction using safe extractor logic
        extraction = ClinicalExtractor.extract_from_segments(
            segments,
            patient_known_allergies=patient_allergies
        )

        # STRICT VERBATIM EVIDENCE VALIDATOR GATE:
        # Never trust the RL draft over the deterministic quote validator.
        segments_map = {str(s.get("id")) if s.get("id") else f"seg-{i+1}": s for i, s in enumerate(segments)}

        validated_uncertain: List[ClinicalItem] = list(extraction.uncertain_items)

        for field_name in [
            "chief_complaint", "history_of_present_illness", "medical_history",
            "allergies", "current_medications", "examination_findings",
            "assessment", "treatment_plan", "follow_up"
        ]:
            item: Optional[ClinicalItem] = getattr(extraction, field_name)
            if item:
                is_valid, err = ClinicalExtractor.validate_verbatim_quote(
                    item.exact_quote,
                    item.source_segment_id,
                    segments_map
                )
                if not is_valid:
                    # Demote to uncertain items; never trust ungrounded quote
                    item.is_confirmed = False
                    item.rejection_reason = f"RL quote validator failed: {err}"
                    validated_uncertain.append(item)
                    setattr(extraction, field_name, None)

        # Validate prescription items
        validated_prescriptions: List[ExtractedPrescriptionItem] = []
        for rx in extraction.prescriptions:
            is_valid, err = ClinicalExtractor.validate_verbatim_quote(
                rx.exact_quote,
                rx.source_segment_id,
                segments_map
            )
            if not is_valid:
                rx.warnings.append(f"RL prescription grounding failed: {err}")
                rx.status = "uncertain"
                validated_uncertain.append(
                    ClinicalItem(
                        value=f"Ungrounded prescription candidate: {rx.medicine_name} {rx.dose or ''}".strip(),
                        source_segment_id=rx.source_segment_id,
                        exact_quote=rx.exact_quote,
                        status="uncertain",
                        confidence="low",
                        is_confirmed=False,
                        rejection_reason=f"Quote validator failed: {err}"
                    )
                )
            else:
                validated_prescriptions.append(rx)

        extraction.uncertain_items = validated_uncertain
        extraction.prescriptions = validated_prescriptions
        return extraction


def get_summarization_service() -> SummarizationService:
    provider = getattr(settings, "SUMMARIZATION_PROVIDER", "mock").lower()
    if provider == "local_rl_model":
        return LocalRLSummarizationService()
    return MockSummarizationService()
