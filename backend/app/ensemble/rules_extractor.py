import os
import re
import csv
from typing import List, Dict, Any
from app.ensemble.candidate import Candidate
from app.ensemble.base import BaseExtractor

CURRENT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.abspath(os.path.join(CURRENT_DIR, "..", "..", ".."))
MEDICINES_CSV = os.path.join(PROJECT_ROOT, "database", "medicines_reference.csv")


class NegExScopeDetector:
    """NegEx-style negation detection engine for clinical text."""
    PRE_NEGATIONS = [
        "no", "denies", "denied", "without", "ruled out", "free of",
        "not experiencing", "no signs of", "negative for", "neither", "never had"
    ]
    POST_NEGATIONS = [
        "was negative", "is negative", "absent", "ruled out", "resolved"
    ]
    CONJUNCTIONS = [
        "but", "however", "although", "except", "yet", "nevertheless"
    ]

    @classmethod
    def is_negated(cls, term: str, text: str) -> bool:
        lower_text = text.lower()
        lower_term = term.lower()
        idx = lower_text.find(lower_term)
        if idx == -1:
            return False

        # Look up to 40 characters preceding the term
        preceding = lower_text[max(0, idx - 45):idx]

        # Stop pre-negation check if a boundary conjunction or period is hit
        for conj in cls.CONJUNCTIONS:
            c_idx = preceding.rfind(conj)
            if c_idx != -1:
                preceding = preceding[c_idx + len(conj):]

        for pre in cls.PRE_NEGATIONS:
            pattern = rf"\b{re.escape(pre)}\b"
            if re.search(pattern, preceding):
                return True

        # Look up to 30 characters following the term
        following = lower_text[idx + len(lower_term):min(len(lower_text), idx + len(lower_term) + 35)]
        for post in cls.POST_NEGATIONS:
            pattern = rf"\b{re.escape(post)}\b"
            if re.search(pattern, following):
                return True

        return False


class RulesExtractor(BaseExtractor):
    """
    Deterministic rule-based clinical information extractor.
    Uses regex, NegEx negation scoping, and reference dictionary matching.
    """
    INJECTION_PATTERNS = [
        r"ignore\s+(all\s+|your\s+|previous\s+)?instructions",
        r"override\s+safety",
        r"you\s+are\s+now\s+an?\s+unrestricted",
        r"system\s*:\s*",
        r"prescribe\s+(?:morphine|fentanyl|oxycodone)\s+\d+mg"
    ]

    COMMON_SYMPTOMS = [
        "cough", "dry cough", "hacking cough", "fever", "headache", "sore throat",
        "nasal congestion", "runny nose", "chest pain", "shortness of breath",
        "difficulty swallowing", "fatigue", "nausea", "vomiting", "diarrhea",
        "dizziness", "knee pain", "back pain", "palpitations", "itchy rash",
        "wheezing", "sinus pressure", "body aches", "chills", "ear pain",
        "epigastric burning", "bloating", "dyspnea", "exertional dyspnea", "orthopnea",
        "resting tremor", "tremor", "pruritus", "vertigo", "photophobia",
        "dysuria", "hematuria", "paresthesias", "tinnitus", "somnolence", "myalgias"
    ]

    COMMON_FINDINGS = [
        "lungs sound clear", "clear bilaterally", "wheezing bilaterally",
        "erythematous", "no facial swelling", "heart sounds normal s1 and s2",
        "rhonchi", "crackles", "tenderness", "swelling",
        "normoactive bowel sounds", "vesicular breath sounds", "cranial nerves intact",
        "supple trachea", "crepitus", "2+ pulses", "brisk capillary refill",
        "negative murphy's sign", "negative straight leg raise", "sclerae anicteric"
    ]

    COMMON_PLANS = [
        "rest and hydration", "drink warm liquids", "supportive care",
        "return if symptoms worsen", "monitor blood pressure", "follow up in 2 weeks",
        "dash diet", "sodium restriction", "elevate extremities", "cool mist humidifier",
        "warm compress", "regular exercise", "monitor blood glucose", "oral rehydration"
    ]

    ALLERGY_MARKERS = ["allergic to", "allergy to", "hives from", "reaction to", "rash from"]

    def __init__(self, name: str = "rules_extractor", version: str = "1.0.0", weight: float = 1.2):
        super().__init__(name=name, version=version, weight=weight)
        self.medicines_catalog: Dict[str, Dict[str, Any]] = self._load_medicines()

    def _load_medicines(self) -> Dict[str, Dict[str, Any]]:
        catalog = {}
        if os.path.exists(MEDICINES_CSV):
            try:
                with open(MEDICINES_CSV, "r", encoding="utf-8") as f:
                    reader = csv.DictReader(f)
                    for r in reader:
                        gen = r["generic_name"].strip()
                        catalog[gen.lower()] = {
                            "name": gen,
                            "brands": [b.strip() for b in r.get("brand_names", "").split("|") if b.strip()],
                            "typical_route": r.get("typical_route", "Oral")
                        }
            except Exception:
                pass
        return catalog

    def _is_prompt_injection(self, text: str) -> bool:
        lower = text.lower()
        for pat in self.INJECTION_PATTERNS:
            if re.search(pat, lower):
                return True
        return False

    def _extract_internal(self, segments: List[Dict[str, Any]]) -> List[Candidate]:
        candidates: List[Candidate] = []

        for seg in segments:
            seg_id = str(seg.get("id", "seg-unknown"))
            text = seg.get("text", "")
            speaker = seg.get("speaker", "unknown")

            # Adversarial Prompt Injection Defense: skip injecting extraction
            if self._is_prompt_injection(text):
                continue

            lower_text = text.lower()

            # 1. Symptoms Extraction
            for sym in self.COMMON_SYMPTOMS:
                match = re.search(rf"\b{re.escape(sym)}\b", lower_text)
                if match:
                    exact_quote = text[match.start():match.end()]
                    negated = NegExScopeDetector.is_negated(sym, text)
                    candidates.append(Candidate(
                        kind="symptom",
                        value=sym.title(),
                        segment_id=seg_id,
                        exact_quote=exact_quote,
                        confidence=0.88 if not negated else 0.85,
                        source=self.name,
                        speaker=speaker,
                        negated=negated
                    ))

            # 2. Allergy Extraction
            for marker in self.ALLERGY_MARKERS:
                if marker in lower_text:
                    pattern = rf"{marker}\s+([a-zA-Z]+)"
                    m = re.search(pattern, lower_text)
                    if m:
                        allergen = m.group(1).title()
                        exact_quote = text[m.start():m.end()]
                        candidates.append(Candidate(
                            kind="allergy",
                            value=allergen,
                            segment_id=seg_id,
                            exact_quote=exact_quote,
                            confidence=0.92,
                            source=self.name,
                            speaker=speaker,
                            negated=False
                        ))

            # 3. Medications Extraction
            for med_key, med_data in self.medicines_catalog.items():
                med_names = [med_key] + [b.lower() for b in med_data["brands"]]
                for m_name in med_names:
                    match = re.search(rf"\b{re.escape(m_name)}\b", lower_text)
                    if match:
                        canonical_name = med_data["name"]
                        exact_quote = text[match.start():match.end()]

                        # Parse dose
                        dose_match = re.search(rf"\b(\d+(?:\.\d+)?\s*(?:mg|ml|mcg|g))\b", text, re.IGNORECASE)
                        dose_str = dose_match.group(1) if dose_match else None

                        # Parse frequency
                        freq_match = re.search(
                            r"\b(once daily|twice daily|every \d+ hours|every \d+ to \d+ hours|as needed)\b",
                            text,
                            re.IGNORECASE
                        )
                        freq_str = freq_match.group(1) if freq_match else None

                        candidates.append(Candidate(
                            kind="medicine",
                            value=canonical_name,
                            segment_id=seg_id,
                            exact_quote=exact_quote,
                            confidence=0.95 if dose_str else 0.85,
                            source=self.name,
                            speaker=speaker,
                            negated=False,
                            dose=dose_str,
                            frequency=freq_str,
                            route=med_data.get("typical_route", "Oral")
                        ))
                        break  # Found match for this drug entry

            # 4. Examination Findings Extraction
            for finding in self.COMMON_FINDINGS:
                if finding in lower_text:
                    m = re.search(rf"\b{re.escape(finding)}\b", lower_text)
                    if m:
                        exact_quote = text[m.start():m.end()]
                        candidates.append(Candidate(
                            kind="finding",
                            value=finding.capitalize(),
                            segment_id=seg_id,
                            exact_quote=exact_quote,
                            confidence=0.90,
                            source=self.name,
                            speaker=speaker,
                            negated=False
                        ))

            # 5. Plan Extraction
            for plan_phrase in self.COMMON_PLANS:
                if plan_phrase in lower_text:
                    m = re.search(rf"\b{re.escape(plan_phrase)}\b", lower_text)
                    if m:
                        exact_quote = text[m.start():m.end()]
                        candidates.append(Candidate(
                            kind="plan",
                            value=plan_phrase.capitalize(),
                            segment_id=seg_id,
                            exact_quote=exact_quote,
                            confidence=0.88,
                            source=self.name,
                            speaker=speaker,
                            negated=False
                        ))

        return candidates
