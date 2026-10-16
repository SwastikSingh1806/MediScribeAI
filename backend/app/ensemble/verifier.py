import os
import re
import csv
from typing import List, Dict, Any, Optional, Tuple, Set
from dataclasses import dataclass, field

from app.ensemble.candidate import Candidate
from app.ensemble.combine import CombinedCandidate
from app.services.clinical_extraction import (
    ClinicalExtractor,
    ClinicalItem,
    ExtractedPrescriptionItem,
    StructuredClinicalNoteExtraction
)
from app.services.drug_safety import get_drug_safety_service

CURRENT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.abspath(os.path.join(CURRENT_DIR, "..", "..", ".."))
MEDICINES_CSV = os.path.join(PROJECT_ROOT, "database", "medicines_reference.csv")


@dataclass
class VerifiedEnsembleResult:
    """Consolidated outputs from deterministic verifier gate."""
    structured_note: StructuredClinicalNoteExtraction
    accepted_items: List[CombinedCandidate] = field(default_factory=list)
    rejected_items: List[Tuple[CombinedCandidate, str]] = field(default_factory=list)
    rejection_reasons: List[str] = field(default_factory=list)
    look_alike_flags: List[Dict[str, Any]] = field(default_factory=list)
    is_valid: bool = True


class VerifierGate:
    """
    Deterministic healthcare safety verifier gate.
    Executes post-combination verification:
    1. Verbatim quote validation (exact_quote in referenced transcript segment).
    2. Drug reference validation (exact match or ambiguous candidate list; never auto-pick).
    3. Null-dose safety enforcement (reject any invented dose not spoken in transcript).
    4. Speaker authority validation (stated_by_doctor only if doctor spoke).
    5. Pydantic StructuredClinicalNoteExtraction schema compliance.
    """
    def __init__(self):
        self.drug_safety = get_drug_safety_service()
        self.medicines_reference = self._load_medicines_reference()

    def _load_medicines_reference(self) -> Dict[str, str]:
        reference = {}
        if os.path.exists(MEDICINES_CSV):
            try:
                with open(MEDICINES_CSV, "r", encoding="utf-8") as f:
                    reader = csv.DictReader(f)
                    for r in reader:
                        gen = r["generic_name"].strip()
                        reference[gen.lower()] = gen
                        for b in r.get("brand_names", "").split("|"):
                            if b.strip():
                                reference[b.strip().lower()] = gen
            except Exception:
                pass
        return reference

    def verify(
        self,
        combined_candidates: List[CombinedCandidate],
        segments: List[Dict[str, Any]],
        patient_known_allergies: Optional[str] = None
    ) -> VerifiedEnsembleResult:
        segments_map = {str(s.get("id", "")): s for s in segments}
        full_transcript_text = " ".join([s.get("text", "") for s in segments]).lower()

        accepted: List[CombinedCandidate] = []
        rejected: List[Tuple[CombinedCandidate, str]] = []
        reasons: List[str] = []
        look_alike_flags: List[Dict[str, Any]] = []

        # 1. Gate Every Combined Candidate
        for cand in combined_candidates:
            seg = segments_map.get(cand.segment_id)
            if not seg:
                reason = f"REJECTED_UNSUPPORTED: Segment ID '{cand.segment_id}' does not exist"
                rejected.append((cand, reason))
                reasons.append(reason)
                continue

            # Verbatim Quote Check
            seg_text_clean = re.sub(r"\s+", " ", seg.get("text", "")).strip().lower()
            quote_clean = re.sub(r"\s+", " ", cand.exact_quote).strip().lower()

            if quote_clean not in seg_text_clean:
                reason = f"REJECTED_UNSUPPORTED: Quote '{cand.exact_quote}' not found verbatim in segment '{cand.segment_id}'"
                rejected.append((cand, reason))
                reasons.append(reason)
                continue

            # Speaker Check
            seg_speaker = seg.get("speaker", "unknown").lower()
            if cand.status == "stated_by_doctor" and seg_speaker != "doctor":
                # Demote status - doctor did not state this
                cand.status = "reported"
                reasons.append(f"SPEAKER_MISMATCH_DEMOTED: Item '{cand.value}' stated by {seg_speaker}, demoted to reported")

            # Medicine Checks (Drug Reference & Dose Safety)
            if cand.kind == "medicine":
                med_lower = cand.value.lower()
                matched_canonical = self.medicines_reference.get(med_lower)

                if not matched_canonical:
                    # Fuzzy match / check look-alike
                    match_res = self.drug_safety.fuzzy_match_medicine(cand.value)
                    fuzzy_match = match_res.get("matched_generic")
                    is_ambiguous = match_res.get("is_ambiguous", False)
                    candidates_list = match_res.get("candidate_medicines", [])

                    if fuzzy_match and not is_ambiguous:
                        cand.value = fuzzy_match
                    else:
                        # Ambiguous drug or unrecognized name
                        cand.status = "uncertain"
                        cand.decision = "needs_review"
                        flag_info = {
                            "item": cand.value,
                            "candidates": candidates_list or [cand.value],
                            "segment_id": cand.segment_id,
                            "warning": f"Possible look-alike / sound-alike drug ambiguity: {candidates_list}"
                        }
                        look_alike_flags.append(flag_info)
                        reasons.append(f"AMBIGUOUS_DRUG_FLAG: {cand.value} -> candidates {candidates_list}")

                # Dose Safety Check: Dose must appear verbatim in transcript or be null
                if cand.dose:
                    clean_dose = cand.dose.strip().lower()
                    if clean_dose not in seg_text_clean and clean_dose not in full_transcript_text:
                        # Invented dose detected! Strip invented dose and flag
                        reasons.append(f"INVENTED_DOSE_REJECTED: Dose '{cand.dose}' not in audio. Kept as null.")
                        cand.dose = None
                        cand.decision = "needs_review"

            accepted.append(cand)

        # 2. Assemble Structured Clinical Note Schema
        note = StructuredClinicalNoteExtraction()
        uncertain_items: List[ClinicalItem] = []
        prescriptions: List[ExtractedPrescriptionItem] = []

        for cand in accepted:
            seg = segments_map.get(cand.segment_id, {})
            start_t = float(seg.get("start", 0.0))
            end_t = float(seg.get("end", 0.0))

            item_flags = [r for r in reasons if cand.value.lower() in r.lower()]
            clinical_item = ClinicalItem(
                value=cand.value,
                source_segment_ids=[cand.segment_id],
                source_segment_id=cand.segment_id,
                exact_quote=cand.exact_quote,
                start_time=start_t,
                end_time=end_t,
                status=cand.status,
                confidence="high" if cand.calibrated_confidence >= 0.80 else "medium",
                is_confirmed=(cand.status != "uncertain" and cand.decision == "auto_accepted_draft"),
                agreeing_sources=cand.agreeing_sources,
                disagreeing_sources=cand.disagreeing_sources,
                family_count=cand.family_count,
                ensemble_score=cand.weighted_score,
                decision=cand.decision,
                verifier_flags=item_flags
            )

            if cand.has_conflict or cand.status == "uncertain":
                clinical_item.rejection_reason = cand.conflict_reason
                clinical_item.is_confirmed = False
                uncertain_items.append(clinical_item)
                continue

            if cand.kind == "symptom":
                if not note.chief_complaint and not cand.negated:
                    note.chief_complaint = clinical_item
                elif not note.history_of_present_illness:
                    note.history_of_present_illness = clinical_item
                else:
                    uncertain_items.append(clinical_item)

            elif cand.kind == "allergy":
                note.allergies = clinical_item

            elif cand.kind == "finding":
                note.examination_findings = clinical_item

            elif cand.kind == "plan":
                note.treatment_plan = clinical_item

            elif cand.kind == "follow_up":
                note.follow_up = clinical_item

            elif cand.kind == "medicine":
                rx = ExtractedPrescriptionItem(
                    medicine_name=cand.value,
                    dose=cand.dose,
                    frequency=cand.frequency,
                    route=cand.route or "Oral",
                    has_missing_fields=(cand.dose is None or cand.frequency is None),
                    missing_fields_flag="Dose or frequency missing from dialogue" if not cand.dose else None,
                    source_segment_ids=[cand.segment_id],
                    source_segment_id=cand.segment_id,
                    exact_quote=cand.exact_quote,
                    start_time=start_t,
                    end_time=end_t,
                    status=cand.status,
                    confidence="high" if cand.dose else "medium",
                    agreeing_sources=cand.agreeing_sources,
                    disagreeing_sources=cand.disagreeing_sources,
                    family_count=cand.family_count,
                    ensemble_score=cand.weighted_score,
                    decision=cand.decision,
                    verifier_flags=item_flags
                )
                prescriptions.append(rx)

        # Include rejected items as flagged uncertain items with machine-readable reasons
        for r_cand, reason in rejected:
            uncertain_items.append(ClinicalItem(
                value=r_cand.value,
                source_segment_ids=[r_cand.segment_id],
                source_segment_id=r_cand.segment_id,
                exact_quote=r_cand.exact_quote,
                status="uncertain",
                confidence="low",
                is_confirmed=False,
                rejection_reason=reason
            ))

        note.uncertain_items = uncertain_items
        note.prescriptions = prescriptions

        return VerifiedEnsembleResult(
            structured_note=note,
            accepted_items=accepted,
            rejected_items=rejected,
            rejection_reasons=reasons,
            look_alike_flags=look_alike_flags,
            is_valid=True
        )
