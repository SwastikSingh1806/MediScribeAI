import difflib
from dataclasses import dataclass, field
from typing import List, Dict, Any, Tuple, Optional
import jiwer


@dataclass
class AlignedWord:
    word: str
    confidence: float
    is_discrepancy: bool = False
    model_a_word: Optional[str] = None
    model_b_word: Optional[str] = None


@dataclass
class TranscriptionEnsembleResult:
    text: str
    aligned_words: List[AlignedWord]
    discrepancy_count: int
    agreement_rate_pct: float
    model_a_wer: Optional[float] = None
    model_b_wer: Optional[float] = None
    ensemble_wer: Optional[float] = None


class TranscriptionEnsemble:
    """
    Ensemble engine for speech transcription.
    Aligns words across two transcription models using sequence matching.
    Words with disagreement between engines are flagged as low-confidence for clinician review.
    """
    def __init__(self, weight_a: float = 0.6, weight_b: float = 0.4):
        self.weight_a = weight_a
        self.weight_b = weight_b

    def align_transcripts(self, text_a: str, text_b: str) -> Tuple[List[AlignedWord], int, float]:
        words_a = text_a.split()
        words_b = text_b.split()

        matcher = difflib.SequenceMatcher(None, [w.lower() for w in words_a], [w.lower() for w in words_b])
        aligned: List[AlignedWord] = []
        discrepancies = 0

        for tag, i1, i2, j1, j2 in matcher.get_opcodes():
            if tag == "equal":
                for idx in range(i1, i2):
                    aligned.append(AlignedWord(
                        word=words_a[idx],
                        confidence=0.98,
                        is_discrepancy=False,
                        model_a_word=words_a[idx],
                        model_b_word=words_b[j1 + (idx - i1)]
                    ))
            elif tag == "replace":
                for idx in range(min(i2 - i1, j2 - j1)):
                    w_a = words_a[i1 + idx]
                    w_b = words_b[j1 + idx]
                    discrepancies += 1
                    # Choose word from higher-weighted model, but mark as discrepancy
                    chosen = w_a if self.weight_a >= self.weight_b else w_b
                    aligned.append(AlignedWord(
                        word=chosen,
                        confidence=0.55,  # Demoted confidence on disagreement
                        is_discrepancy=True,
                        model_a_word=w_a,
                        model_b_word=w_b
                    ))
            elif tag == "delete":  # In A but not in B
                for idx in range(i1, i2):
                    discrepancies += 1
                    aligned.append(AlignedWord(
                        word=words_a[idx],
                        confidence=0.60,
                        is_discrepancy=True,
                        model_a_word=words_a[idx],
                        model_b_word=None
                    ))
            elif tag == "insert":  # In B but not in A
                for idx in range(j1, j2):
                    discrepancies += 1
                    aligned.append(AlignedWord(
                        word=words_b[idx],
                        confidence=0.60,
                        is_discrepancy=True,
                        model_a_word=None,
                        model_b_word=words_b[idx]
                    ))

        total_words = len(aligned) or 1
        agreement_rate = round(((total_words - discrepancies) / total_words) * 100.0, 2)
        return aligned, discrepancies, agreement_rate

    def evaluate_wer(self, reference: str, text_a: str, text_b: str) -> TranscriptionEnsembleResult:
        aligned, disc, agr = self.align_transcripts(text_a, text_b)
        ensemble_text = " ".join([item.word for item in aligned])

        clean_ref = reference.lower().strip()
        wer_a = round(jiwer.wer(clean_ref, text_a.lower().strip()) * 100.0, 2)
        wer_b = round(jiwer.wer(clean_ref, text_b.lower().strip()) * 100.0, 2)
        wer_ens = round(jiwer.wer(clean_ref, ensemble_text.lower().strip()) * 100.0, 2)

        return TranscriptionEnsembleResult(
            text=ensemble_text,
            aligned_words=aligned,
            discrepancy_count=disc,
            agreement_rate_pct=agr,
            model_a_wer=wer_a,
            model_b_wer=wer_b,
            ensemble_wer=wer_ens
        )
