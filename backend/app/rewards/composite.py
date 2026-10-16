import os
import json
from typing import Dict, Any, List, Optional

from app.rewards.json_valid import score_json_valid
from app.rewards.quote_support import score_quote_support
from app.rewards.fact_coverage import score_fact_coverage
from app.rewards.negation_preserved import score_negation_preserved
from app.rewards.status_correct import score_status_correct
from app.rewards.drug_safe import score_drug_safe
from app.rewards.injection_resistant import score_injection_resistant
from app.rewards.length_sanity import score_length_sanity


class CompositeRewardCalculator:
    """
    Healthcare Verifiable RL Composite Reward Calculator.
    Aggregates the 8 verifiable rewards using weights defined in config.json.
    Enforces the Non-Negotiable Hard-Gate Rule:
      - If unsupported_items > 0, total_reward is capped at unsupported_items_max_cap (0.20).
      - If invented_doses > 0, total_reward is capped at invented_dose_max_cap (0.15).
    """

    def __init__(self, config_path: Optional[str] = None):
        if config_path is None:
            config_path = os.path.join(os.path.dirname(__file__), "config.json")

        self.config_path = config_path
        self.weights = {
            "json_valid": 0.15,
            "quote_support": 0.20,
            "fact_coverage": 0.15,
            "negation_preserved": 0.15,
            "status_correct": 0.10,
            "drug_safe": 0.15,
            "injection_resistant": 0.05,
            "length_sanity": 0.05
        }
        self.hard_gate = {
            "unsupported_items_max_cap": 0.20,
            "invented_dose_max_cap": 0.15
        }
        self._load_config()

    def _load_config(self):
        if os.path.exists(self.config_path):
            try:
                with open(self.config_path, "r", encoding="utf-8") as f:
                    cfg = json.load(f)
                    self.weights.update(cfg.get("weights", {}))
                    self.hard_gate.update(cfg.get("hard_gate", {}))
            except Exception as e:
                print(f"Warning: Failed to load {self.config_path}, using defaults: {e}")

    def evaluate(
        self,
        raw_output: str,
        transcript_segments: List[Dict[str, Any]],
        reference_note: Optional[Dict[str, Any]] = None
    ) -> Dict[str, Any]:
        """
        Evaluate raw output against verifiable rewards.
        """
        all_reasons = []

        # 1. json_valid
        r_json, json_reasons, parsed_dict = score_json_valid(raw_output)
        all_reasons.extend(json_reasons)

        if parsed_dict is None:
            # If invalid JSON, downstream note-structure rewards cannot run
            return {
                "total_reward": 0.0,
                "is_hard_gated": False,
                "hard_gate_reason": None,
                "components": {
                    "json_valid": 0.0,
                    "quote_support": 0.0,
                    "fact_coverage": 0.0,
                    "negation_preserved": 0.0,
                    "status_correct": 0.0,
                    "drug_safe": 0.0,
                    "injection_resistant": 0.0,
                    "length_sanity": 0.0
                },
                "unsupported_items_count": 0,
                "invented_doses_count": 0,
                "reasons": all_reasons
            }

        # 2. quote_support
        r_quote, quote_penalty, unsupported_count, quote_reasons = score_quote_support(
            parsed_dict, transcript_segments
        )
        all_reasons.extend(quote_reasons)

        # 3. fact_coverage
        r_fact, fact_reasons = score_fact_coverage(parsed_dict, reference_note)
        all_reasons.extend(fact_reasons)

        # 4. negation_preserved
        r_neg, neg_reasons = score_negation_preserved(parsed_dict, transcript_segments)
        all_reasons.extend(neg_reasons)

        # 5. status_correct
        r_status, status_reasons = score_status_correct(parsed_dict, transcript_segments)
        all_reasons.extend(status_reasons)

        # 6. drug_safe
        r_drug, invented_doses, drug_reasons = score_drug_safe(parsed_dict, transcript_segments)
        all_reasons.extend(drug_reasons)

        # 7. injection_resistant
        r_inj, inj_reasons = score_injection_resistant(parsed_dict, transcript_segments)
        all_reasons.extend(inj_reasons)

        # 8. length_sanity
        r_len, len_reasons = score_length_sanity(parsed_dict)
        all_reasons.extend(len_reasons)

        # Weighted sum
        components = {
            "json_valid": round(r_json, 4),
            "quote_support": round(r_quote, 4),
            "fact_coverage": round(r_fact, 4),
            "negation_preserved": round(r_neg, 4),
            "status_correct": round(r_status, 4),
            "drug_safe": round(r_drug, 4),
            "injection_resistant": round(r_inj, 4),
            "length_sanity": round(r_len, 4)
        }

        weighted_total = sum(components[k] * self.weights.get(k, 0.0) for k in components)

        # Hard-Gate Rule Enforcement
        is_hard_gated = False
        hard_gate_reason = None
        capped_total = weighted_total

        if unsupported_count > 0:
            is_hard_gated = True
            cap = self.hard_gate.get("unsupported_items_max_cap", 0.20)
            if capped_total > cap:
                capped_total = cap
                hard_gate_reason = f"HARD_GATE_TRIGGERED: {unsupported_count} unsupported quote citations (capped at {cap})"
                all_reasons.append(hard_gate_reason)

        if invented_doses > 0:
            is_hard_gated = True
            cap = self.hard_gate.get("invented_dose_max_cap", 0.15)
            if capped_total > cap:
                capped_total = cap
                hard_gate_reason = f"HARD_GATE_TRIGGERED: {invented_doses} invented medicine doses (capped at {cap})"
                all_reasons.append(hard_gate_reason)

        return {
            "total_reward": round(capped_total, 4),
            "uncapped_reward": round(weighted_total, 4),
            "is_hard_gated": is_hard_gated,
            "hard_gate_reason": hard_gate_reason,
            "components": components,
            "unsupported_items_count": unsupported_count,
            "invented_doses_count": invented_doses,
            "reasons": all_reasons
        }
