import re
import logging
from typing import List, Dict, Any
from app.ensemble.candidate import Candidate
from app.ensemble.base import BaseExtractor

logger = logging.getLogger("mediscribe.ensemble.spacy")


class SpacyEntityRulerEngine:
    """
    spaCy-compatible Entity Ruler and Linguistic Tokenizer engine.
    Executes clinical entity pattern dictionaries. If the 'spacy' library
    is installed, delegates to spaCy. Otherwise, executes equivalent
    pattern matching in pure Python to adhere to WDAC constraints.
    """
    DEFAULT_PATTERNS = [
        # Symptoms & Clinical Complaints
        {"label": "SYMPTOM", "pattern": "sore throat", "id": "symptom_sore_throat"},
        {"label": "SYMPTOM", "pattern": "nasal congestion", "id": "symptom_nasal_congestion"},
        {"label": "SYMPTOM", "pattern": "chest pain", "id": "symptom_chest_pain"},
        {"label": "SYMPTOM", "pattern": "dry cough", "id": "symptom_dry_cough"},
        {"label": "SYMPTOM", "pattern": "cough", "id": "symptom_cough"},
        {"label": "SYMPTOM", "pattern": "fever", "id": "symptom_fever"},
        {"label": "SYMPTOM", "pattern": "headache", "id": "symptom_headache"},
        {"label": "SYMPTOM", "pattern": "fatigue", "id": "symptom_fatigue"},
        {"label": "SYMPTOM", "pattern": "difficulty swallowing", "id": "symptom_dysphagia"},
        {"label": "SYMPTOM", "pattern": "ear pain", "id": "symptom_ear_pain"},
        {"label": "SYMPTOM", "pattern": "sinus pressure", "id": "symptom_sinus_pressure"},
        {"label": "SYMPTOM", "pattern": "knee pain", "id": "symptom_knee_pain"},
        {"label": "SYMPTOM", "pattern": "joint locking", "id": "symptom_locking"},
        {"label": "SYMPTOM", "pattern": "stiffness in the morning", "id": "symptom_morning_stiffness"},
        {"label": "SYMPTOM", "pattern": "palpitations", "id": "symptom_palpitations"},
        {"label": "SYMPTOM", "pattern": "itchy rash", "id": "symptom_rash"},
        {"label": "SYMPTOM", "pattern": "wheezing", "id": "symptom_wheezing"},
        {"label": "SYMPTOM", "pattern": "epigastric burning", "id": "symptom_epigastric_burning"},
        {"label": "SYMPTOM", "pattern": "bloating", "id": "symptom_bloating"},
        {"label": "SYMPTOM", "pattern": "exertional dyspnea", "id": "symptom_exertional_dyspnea"},
        {"label": "SYMPTOM", "pattern": "resting tremor", "id": "symptom_resting_tremor"},

        # Medications (RxNorm / WHO Core Reference)
        {"label": "MEDICINE", "pattern": "amoxicillin", "id": "med_amoxicillin"},
        {"label": "MEDICINE", "pattern": "augmentin", "id": "med_augmentin"},
        {"label": "MEDICINE", "pattern": "azithromycin", "id": "med_azithromycin"},
        {"label": "MEDICINE", "pattern": "ciprofloxacin", "id": "med_ciprofloxacin"},
        {"label": "MEDICINE", "pattern": "dextromethorphan", "id": "med_dextromethorphan"},
        {"label": "MEDICINE", "pattern": "ibuprofen", "id": "med_ibuprofen"},
        {"label": "MEDICINE", "pattern": "paracetamol", "id": "med_paracetamol"},
        {"label": "MEDICINE", "pattern": "metformin", "id": "med_metformin"},
        {"label": "MEDICINE", "pattern": "lisinopril", "id": "med_lisinopril"},
        {"label": "MEDICINE", "pattern": "naproxen", "id": "med_naproxen"},
        {"label": "MEDICINE", "pattern": "cetirizine", "id": "med_cetirizine"},
        {"label": "MEDICINE", "pattern": "prednisone", "id": "med_prednisone"},
        {"label": "MEDICINE", "pattern": "albuterol", "id": "med_albuterol"},
        {"label": "MEDICINE", "pattern": "pantoprazole", "id": "med_pantoprazole"},
        {"label": "MEDICINE", "pattern": "rosuvastatin", "id": "med_rosuvastatin"},
        {"label": "MEDICINE", "pattern": "atorvastatin", "id": "med_atorvastatin"},
        {"label": "MEDICINE", "pattern": "levothyroxine", "id": "med_levothyroxine"},
        {"label": "MEDICINE", "pattern": "sertraline", "id": "med_sertraline"},
        {"label": "MEDICINE", "pattern": "escitalopram", "id": "med_escitalopram"},
        {"label": "MEDICINE", "pattern": "telmisartan", "id": "med_telmisartan"},
        {"label": "MEDICINE", "pattern": "empagliflozin", "id": "med_empagliflozin"},
        {"label": "MEDICINE", "pattern": "clindamycin", "id": "med_clindamycin"},
        {"label": "MEDICINE", "pattern": "spironolactone", "id": "med_spironolactone"},
        {"label": "MEDICINE", "pattern": "furosemide", "id": "med_furosemide"},
        {"label": "MEDICINE", "pattern": "diltiazem", "id": "med_diltiazem"},
        {"label": "MEDICINE", "pattern": "glimepiride", "id": "med_glimepiride"},
        {"label": "MEDICINE", "pattern": "allopurinol", "id": "med_allopurinol"},
        {"label": "MEDICINE", "pattern": "ondansetron", "id": "med_ondansetron"},

        # Allergens
        {"label": "ALLERGY", "pattern": "penicillin", "id": "allergy_penicillin"},
        {"label": "ALLERGY", "pattern": "sulfa", "id": "allergy_sulfa"},
        {"label": "ALLERGY", "pattern": "aspirin", "id": "allergy_aspirin"},

        # Physical Findings
        {"label": "FINDING", "pattern": "lungs sound clear bilaterally", "id": "finding_clear_lungs"},
        {"label": "FINDING", "pattern": "lungs sound clear", "id": "finding_clear_lungs_short"},
        {"label": "FINDING", "pattern": "heart sounds normal s1 and s2", "id": "finding_normal_heart"},
        {"label": "FINDING", "pattern": "erythematous", "id": "finding_erythema"},
        {"label": "FINDING", "pattern": "no facial swelling", "id": "finding_no_angioedema"},
        {"label": "FINDING", "pattern": "normoactive bowel sounds", "id": "finding_bowel_sounds"},
        {"label": "FINDING", "pattern": "vesicular breath sounds", "id": "finding_vesicular"},

        # Plan & Followup
        {"label": "PLAN", "pattern": "rest and hydration", "id": "plan_rest"},
        {"label": "PLAN", "pattern": "drink warm liquids", "id": "plan_liquids"},
        {"label": "PLAN", "pattern": "supportive care", "id": "plan_supportive"},
        {"label": "PLAN", "pattern": "dash diet", "id": "plan_dash_diet"},
        {"label": "PLAN", "pattern": "sodium restriction", "id": "plan_sodium_restriction"},
        {"label": "FOLLOW_UP", "pattern": "return immediately if symptoms worsen", "id": "follow_up_worsen"},
        {"label": "FOLLOW_UP", "pattern": "follow up in 2 weeks", "id": "follow_up_2wks"},
    ]

    def __init__(self):
        self._nlp = None
        self._try_load_spacy()

    def _try_load_spacy(self):
        try:
            import spacy
            from spacy.pipeline import EntityRuler
            self._nlp = spacy.blank("en")
            ruler = self._nlp.add_pipe("entity_ruler")
            ruler.add_patterns(self.DEFAULT_PATTERNS)
            logger.info("SpacyEntityRulerEngine initialized with official spaCy library")
        except ImportError:
            self._nlp = None
            logger.info("Spacy library not available on host; running pure-Python EntityRuler engine")

    def match_entities(self, text: str) -> List[Dict[str, Any]]:
        """Matches clinical entities against text, returning span coordinates and labels."""
        if self._nlp is not None:
            doc = self._nlp(text)
            matches = []
            for ent in doc.ents:
                matches.append({
                    "label": ent.label_,
                    "text": ent.text,
                    "start": ent.start_char,
                    "end": ent.end_char
                })
            return matches

        # Pure-Python Token Ruler fallback
        matches = []
        lower = text.lower()
        for p in self.DEFAULT_PATTERNS:
            pattern_str = p["pattern"]
            label = p["label"]
            for m in re.finditer(rf"\b{re.escape(pattern_str)}\b", lower):
                start, end = m.start(), m.end()
                matches.append({
                    "label": label,
                    "text": text[start:end],
                    "start": start,
                    "end": end
                })
        # Sort by start offset
        matches.sort(key=lambda x: (x["start"], -(x["end"] - x["start"])))
        return matches


class SpacyExtractor(BaseExtractor):
    """
    Clinical Extractor based on spaCy Entity Ruler and Linguistic Tokenization.
    Extracts structured entities, detects token-level negation, and parses dosage attributes.
    """
    NEGATION_TOKENS = {"no", "not", "denies", "denied", "without", "absent", "negative"}

    def __init__(self, name: str = "spacy_extractor", version: str = "1.0.0", weight: float = 1.0):
        super().__init__(name=name, version=version, weight=weight)
        self.ruler_engine = SpacyEntityRulerEngine()

    def _is_token_negated(self, text: str, start_char: int) -> bool:
        """Inspects preceding token window (up to 5 tokens) for negation markers."""
        preceding = text[:start_char].lower()
        # Look at the last clause before punctuation
        clause = re.split(r"[,;.]", preceding)[-1]
        tokens = re.findall(r"\b[a-zA-Z]+\b", clause)
        for t in reversed(tokens[-4:]):
            if t in self.NEGATION_TOKENS:
                return True
        return False

    def _extract_internal(self, segments: List[Dict[str, Any]]) -> List[Candidate]:
        candidates: List[Candidate] = []

        for seg in segments:
            seg_id = str(seg.get("id", "seg-unknown"))
            text = seg.get("text", "")
            speaker = seg.get("speaker", "unknown")

            entities = self.ruler_engine.match_entities(text)

            for ent in entities:
                label = ent["label"]
                val = ent["text"].strip()
                exact_quote = val
                start = ent["start"]
                negated = self._is_token_negated(text, start)

                kind_map = {
                    "SYMPTOM": "symptom",
                    "ALLERGY": "allergy",
                    "MEDICINE": "medicine",
                    "FINDING": "finding",
                    "PLAN": "plan",
                    "FOLLOW_UP": "follow_up"
                }
                cand_kind = kind_map.get(label, "symptom")

                # Parse dose if medicine
                dose_str = None
                freq_str = None
                if cand_kind == "medicine":
                    dose_m = re.search(rf"\b(\d+(?:\.\d+)?\s*(?:mg|ml|mcg|g))\b", text, re.IGNORECASE)
                    if dose_m:
                        dose_str = dose_m.group(1)
                    freq_m = re.search(
                        r"\b(once daily|twice daily|every \d+ hours|every \d+ to \d+ hours|as needed)\b",
                        text,
                        re.IGNORECASE
                    )
                    if freq_m:
                        freq_str = freq_m.group(1)

                candidates.append(Candidate(
                    kind=cand_kind,  # type: ignore
                    value=val.title(),
                    segment_id=seg_id,
                    exact_quote=exact_quote,
                    confidence=0.90 if not negated else 0.82,
                    source=self.name,
                    speaker=speaker,
                    negated=negated,
                    dose=dose_str,
                    frequency=freq_str,
                    route="Oral" if cand_kind == "medicine" else None
                ))

        return candidates
