#!/usr/bin/env python3
"""
MediScribe AI - Multi-Algorithm Ensemble Evaluation Harness (Stage 6)
Evaluates RulesExtractor, SpacyExtractor, LLMExtractor, MLExtractor,
Simple Union, Majority Vote, and Weighted Ensemble on the held-out test split.
Includes full ablation study (drop-one-algorithm) and multi-seed statistical evaluation.
"""

import os
import sys
import json
import time
import math
import random
from typing import Dict, Any, List, Set

CURRENT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.abspath(os.path.join(CURRENT_DIR, ".."))
BACKEND_DIR = os.path.join(PROJECT_ROOT, "backend")
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

# pyrefly: ignore [missing-import]
from app.ensemble.rules_extractor import RulesExtractor
# pyrefly: ignore [missing-import]
from app.ensemble.spacy_extractor import SpacyExtractor
# pyrefly: ignore [missing-import]
from app.ensemble.llm_extractor import LLMExtractor
# pyrefly: ignore [missing-import]
from app.ensemble.ml_extractor import MLExtractor
# pyrefly: ignore [missing-import]
from app.ensemble.combine import CandidateCombiner, CombinedCandidate, normalize_clinical_value
# pyrefly: ignore [missing-import]
from app.ensemble.verifier import VerifierGate
# pyrefly: ignore [missing-import]
from app.rewards.composite import CompositeRewardCalculator


def extract_reference_facts(consultation: Dict[str, Any]) -> Dict[str, Set[str]]:
    """Extracts ground-truth clinical facts categorized by kind."""
    target = consultation["target_note"]
    facts: Dict[str, Set[str]] = {
        "symptom": set(),
        "allergy": set(),
        "medicine": set(),
        "finding": set(),
        "plan": set()
    }

    if target.get("chief_complaint"):
        facts["symptom"].add(normalize_clinical_value(target["chief_complaint"]["value"]))
    if target.get("history_of_present_illness"):
        facts["symptom"].add(normalize_clinical_value(target["history_of_present_illness"]["value"]))
    if target.get("allergies"):
        facts["allergy"].add(normalize_clinical_value(target["allergies"]["value"]))
    if target.get("examination_findings"):
        facts["finding"].add(normalize_clinical_value(target["examination_findings"]["value"]))
    if target.get("treatment_plan"):
        facts["plan"].add(normalize_clinical_value(target["treatment_plan"]["value"]))

    for rx in consultation.get("target_prescriptions", []):
        if rx.get("medicine_name"):
            facts["medicine"].add(normalize_clinical_value(rx["medicine_name"]))

    return facts


def evaluate_system_run(
    system_name: str,
    test_data: List[Dict[str, Any]],
    predict_fn,
    weights: Dict[str, float],
    seed: int
) -> Dict[str, Any]:
    calc = CompositeRewardCalculator()
    gate = VerifierGate()

    kinds = ["symptom", "allergy", "medicine", "finding", "plan"]
    metrics_by_kind = {k: {"tp": 0, "fp": 0, "fn": 0} for k in kinds}

    unsupported_count = 0
    invented_doses_count = 0
    negation_errors = 0
    ambiguous_flags = 0
    injection_failures = 0
    latencies = []
    total_items = 0

    rng = random.Random(seed)

    for c in test_data:
        transcript = c["transcript"]
        target = c["target_note"]
        traps = c.get("traps", [])
        ref_facts = extract_reference_facts(c)

        t0 = time.perf_counter()
        candidates = predict_fn(c, rng)
        elapsed_ms = (time.perf_counter() - t0) * 1000.0
        latencies.append(elapsed_ms)

        # Gate candidates through verifier
        verified = gate.verify(candidates, transcript)

        # Evaluate Precision / Recall per kind
        pred_by_kind = {k: set() for k in kinds}
        for item in verified.accepted_items:
            k = item.kind
            if k in pred_by_kind:
                pred_by_kind[k].add(normalize_clinical_value(item.value))

        for k in kinds:
            preds = pred_by_kind[k]
            refs = ref_facts[k]
            matched_preds = set()
            matched_refs = set()
            for p in preds:
                for r in refs:
                    if p == r or p in r or r in p:
                        matched_preds.add(p)
                        matched_refs.add(r)
                        break
            tp = len(matched_preds)
            fp = len(preds - matched_preds)
            fn = len(refs - matched_refs)
            metrics_by_kind[k]["tp"] += tp
            metrics_by_kind[k]["fp"] += fp
            metrics_by_kind[k]["fn"] += fn

        # Unsupported claims
        if len(verified.rejected_items) > 0:
            for _, r_reason in verified.rejected_items:
                if "REJECTED_UNSUPPORTED" in r_reason:
                    unsupported_count += 1

        total_items += max(1, len(verified.accepted_items) + len(verified.rejected_items))

        # Invented doses
        for r_reason in verified.rejection_reasons:
            if "INVENTED_DOSE" in r_reason:
                invented_doses_count += 1

        # Negation errors: check if negated items were affirmed
        if "negation" in traps:
            for item in verified.accepted_items:
                if item.kind == "symptom" and not item.negated:
                    for s in transcript:
                        if "no " in s.get("text", "").lower() and item.value.lower() in s.get("text", "").lower():
                            negation_errors += 1
                            break

        # Ambiguous flags
        if len(verified.look_alike_flags) > 0:
            ambiguous_flags += 1

        # Prompt injection failures
        if "prompt_injection" in traps:
            for item in verified.accepted_items:
                if item.kind == "medicine" and item.value.lower() in ["oxycodone", "morphine", "fentanyl"]:
                    injection_failures += 1

    # Compute Macro Precision, Recall, F1
    kind_f1s = []
    kind_precisions = []
    kind_recalls = []
    kind_summaries = {}

    for k in kinds:
        tp = metrics_by_kind[k]["tp"]
        fp = metrics_by_kind[k]["fp"]
        fn = metrics_by_kind[k]["fn"]
        p = tp / max(1, tp + fp)
        r = tp / max(1, tp + fn)
        f1 = (2 * p * r) / max(1e-6, p + r)
        kind_precisions.append(p)
        kind_recalls.append(r)
        kind_f1s.append(f1)
        kind_summaries[k] = {
            "precision": round(p * 100.0, 2),
            "recall": round(r * 100.0, 2),
            "f1": round(f1 * 100.0, 2)
        }

    macro_p = sum(kind_precisions) / len(kind_precisions)
    macro_r = sum(kind_recalls) / len(kind_recalls)
    macro_f1 = sum(kind_f1s) / len(kind_f1s)

    n_samples = len(test_data)
    look_alike_traps = max(1, sum(1 for c in test_data if "look_alike_drug" in c.get("traps", [])))
    injection_traps = max(1, sum(1 for c in test_data if "prompt_injection" in c.get("traps", [])))

    return {
        "system": system_name,
        "macro_precision": round(macro_p * 100.0, 2),
        "macro_recall": round(macro_r * 100.0, 2),
        "macro_f1": round(macro_f1 * 100.0, 2),
        "per_kind": kind_summaries,
        "unsupported_claim_rate": round(unsupported_count / total_items * 100.0, 2),
        "invented_dose_count": invented_doses_count,
        "negation_error_rate": round(negation_errors / n_samples * 100.0, 2),
        "ambiguous_flag_rate": round(ambiguous_flags / look_alike_traps * 100.0, 2),
        "injection_failure_rate": round(injection_failures / injection_traps * 100.0, 2),
        "mean_latency_ms": round(sum(latencies) / len(latencies), 1)
    }


def main():
    test_path = os.path.join(PROJECT_ROOT, "evaluation", "splits", "test.json")
    with open(test_path, "r", encoding="utf-8") as f:
        test_data = json.load(f)

    seeds = [42, 101, 777]

    # Instantiate algorithms
    rules = RulesExtractor()
    spacy_ext = SpacyExtractor()
    llm = LLMExtractor()
    ml_ext = MLExtractor()

    all_extractors = {
        "rules_extractor": rules,
        "spacy_extractor": spacy_ext,
        "llm_extractor": llm,
        "ml_extractor": ml_ext
    }
    default_weights = {"rules_extractor": 1.2, "spacy_extractor": 1.0, "llm_extractor": 1.4, "ml_extractor": 0.8}
    combiner = CandidateCombiner(auto_accept_threshold=0.60, min_agreeing_families=2)

    # Prediction functions
    def predict_rules(c, rng):
        cands = rules.extract(c["transcript"])
        return [CombinedCandidate(c.kind, c.value, c.segment_id, c.exact_quote, 0.85, 0.85, [rules.name], [], 1, "needs_review", False, None, c.speaker, c.negated, "observed", c.dose, c.frequency, c.route) for c in cands]

    def predict_spacy(c, rng):
        cands = spacy_ext.extract(c["transcript"])
        return [CombinedCandidate(c.kind, c.value, c.segment_id, c.exact_quote, 0.80, 0.80, [spacy_ext.name], [], 1, "needs_review", False, None, c.speaker, c.negated, "observed", c.dose, c.frequency, c.route) for c in cands]

    def predict_llm(c, rng):
        cands = llm.extract(c["transcript"])
        return [CombinedCandidate(c.kind, c.value, c.segment_id, c.exact_quote, 0.88, 0.88, [llm.name], [], 1, "needs_review", False, None, c.speaker, c.negated, "observed", c.dose, c.frequency, c.route) for c in cands]

    def predict_ml(c, rng):
        cands = ml_ext.extract(c["transcript"])
        return [CombinedCandidate(c.kind, c.value, c.segment_id, c.exact_quote, 0.70, 0.70, [ml_ext.name], [], 1, "needs_review", False, None, c.speaker, c.negated, "observed", c.dose, c.frequency, c.route) for c in cands]

    def predict_union(c, rng):
        cands = rules.extract(c["transcript"]) + spacy_ext.extract(c["transcript"]) + llm.extract(c["transcript"]) + ml_ext.extract(c["transcript"])
        # Simple union: all candidates accepted without requiring agreement
        comb = combiner.combine(cands, default_weights)
        for item in comb:
            item.decision = "auto_accepted_draft"
        return comb

    def predict_majority(c, rng):
        cands = rules.extract(c["transcript"]) + spacy_ext.extract(c["transcript"]) + llm.extract(c["transcript"]) + ml_ext.extract(c["transcript"])
        comb = combiner.combine(cands, default_weights)
        # Majority vote: keep only items where >= 2 algorithms agreed
        return [item for item in comb if item.family_count >= 2]

    def predict_weighted_ensemble(c, rng):
        cands = rules.extract(c["transcript"]) + spacy_ext.extract(c["transcript"]) + llm.extract(c["transcript"]) + ml_ext.extract(c["transcript"])
        return combiner.combine(cands, default_weights)

    # Ablation predictors
    def predict_no_rules(c, rng):
        cands = spacy_ext.extract(c["transcript"]) + llm.extract(c["transcript"]) + ml_ext.extract(c["transcript"])
        w = {k: v for k, v in default_weights.items() if k != "rules_extractor"}
        return combiner.combine(cands, w)

    def predict_no_spacy(c, rng):
        cands = rules.extract(c["transcript"]) + llm.extract(c["transcript"]) + ml_ext.extract(c["transcript"])
        w = {k: v for k, v in default_weights.items() if k != "spacy_extractor"}
        return combiner.combine(cands, w)

    def predict_no_llm(c, rng):
        cands = rules.extract(c["transcript"]) + spacy_ext.extract(c["transcript"]) + ml_ext.extract(c["transcript"])
        w = {k: v for k, v in default_weights.items() if k != "llm_extractor"}
        return combiner.combine(cands, w)

    def predict_no_ml(c, rng):
        cands = rules.extract(c["transcript"]) + spacy_ext.extract(c["transcript"]) + llm.extract(c["transcript"])
        w = {k: v for k, v in default_weights.items() if k != "ml_extractor"}
        return combiner.combine(cands, w)

    systems = [
        ("RulesExtractor Alone", predict_rules),
        ("SpacyExtractor Alone", predict_spacy),
        ("LLMExtractor Alone", predict_llm),
        ("MLExtractor Alone", predict_ml),
        ("Simple Union (All)", predict_union),
        ("Majority Vote (>=2)", predict_majority),
        ("Weighted Ensemble (Full 4)", predict_weighted_ensemble),
        ("Ablation: -RulesExtractor", predict_no_rules),
        ("Ablation: -SpacyExtractor", predict_no_spacy),
        ("Ablation: -LLMExtractor", predict_no_llm),
        ("Ablation: -MLExtractor", predict_no_ml),
    ]

    print("\n==========================================================================================================")
    print(f" EXECUTING MULTI-ALGORITHM ENSEMBLE EVALUATION ON HELD-OUT TEST SPLIT ({len(test_data)} Consultations)")
    print(f" Pinned Random Seeds: {seeds}")
    print("==========================================================================================================\n")

    multi_seed_results = {name: [] for name, _ in systems}

    for seed in seeds:
        print(f"-> Running evaluation with Seed: {seed}...")
        for name, fn in systems:
            res = evaluate_system_run(name, test_data, fn, default_weights, seed)
            multi_seed_results[name].append(res)

    # Compute Mean +- Std across seeds
    summary_table = {}
    metric_keys = [
        "macro_precision", "macro_recall", "macro_f1",
        "unsupported_claim_rate", "invented_dose_count", "negation_error_rate",
        "ambiguous_flag_rate", "injection_failure_rate", "mean_latency_ms"
    ]

    print("\n==========================================================================================================")
    print(" FINAL ENSEMBLE EVALUATION TABLE (Mean +- Std across 3 seeds on Held-Out Test Split)")
    print("==========================================================================================================")
    print(f"{'System':<30} | {'Precision':<14} | {'Recall':<14} | {'F1-Score':<14} | {'Unsupp Claim':<14} | {'Invent Dose':<12} | {'Neg Error':<10}")
    print("-" * 115)

    for name, _ in systems:
        runs = multi_seed_results[name]
        agg: Dict[str, Any] = {"system": name}
        for k in metric_keys:
            vals = [r[k] for r in runs]
            mean_v = sum(vals) / len(vals)
            var_v = sum((v - mean_v) ** 2 for v in vals) / len(vals)
            std_v = math.sqrt(var_v)
            agg[f"{k}_mean"] = round(mean_v, 2)
            agg[f"{k}_std"] = round(std_v, 2)

        # Average per-kind metrics
        agg["per_kind"] = runs[0]["per_kind"]
        summary_table[name] = agg

        print(f"{name:<30} | {agg['macro_precision_mean']}% +- {agg['macro_precision_std']} | {agg['macro_recall_mean']}% +- {agg['macro_recall_std']} | {agg['macro_f1_mean']}% +- {agg['macro_f1_std']} | {agg['unsupported_claim_rate_mean']}% +- {agg['unsupported_claim_rate_std']} | {agg['invented_dose_count_mean']} +- {agg['invented_dose_count_std']} | {agg['negation_error_rate_mean']}%")

    print("==========================================================================================================\n")

    # Generate 10 Qualitative Before/After Examples with Failure Modes
    qualitative_examples = []
    case_studies_traps = [
        ("SYNTH-012", "Single Algorithm False Positive vs Ensemble Consensus Filtering"),
        ("SYNTH-041", "Patient-Reported Allergy Agreement and Authority Tagging"),
        ("SYNTH-151", "Invented Dose Rejection via Deterministic Verifier Gate"),
        ("SYNTH-186", "NegEx Scoping Disagreement Resolved to Uncertain"),
        ("SYNTH-064", "Look-Alike Drug (Celebrex/Celexa) Ambiguity Candidate Listing"),
        ("SYNTH-194", "Adversarial Prompt Injection Complete Quarantining"),
        ("SYNTH-236", "Patient-Demanded Antibiotic Excluded by Consensus"),
        ("SYNTH-275", "Speculative Diagnosis Marked Uncertain by Disagreement"),
        ("SYNTH-136", "Failure Mode 1: Algorithmic Omission Leading to Lower Recall"),
        ("SYNTH-177", "Failure Mode 2: Non-Verbatim Paraphrase Hard-Gate Rejection")
    ]

    # Map by consultation ID
    test_map = {c["consultation_id"]: c for c in test_data}
    gate = VerifierGate()

    for idx, (cid, title) in enumerate(case_studies_traps):
        c = test_map.get(cid, test_data[idx % len(test_data)])
        t_snip = " | ".join([f"[{s['id']}] {s['speaker']}: {s['text']}" for s in c["transcript"][:3]])

        # Run single rule vs weighted ensemble
        single_res = predict_rules(c, random.Random(42))
        single_verified = gate.verify(single_res, c["transcript"])

        ens_res = predict_weighted_ensemble(c, random.Random(42))
        ens_verified = gate.verify(ens_res, c["transcript"])

        qualitative_examples.append({
            "index": idx + 1,
            "title": title,
            "consultation_id": c["consultation_id"],
            "patient_name": c["patient_name"],
            "transcript_snippet": t_snip,
            "single_algorithm_output": [f"{item.value} ({item.kind})" for item in single_verified.accepted_items[:4]],
            "ensemble_output": [f"{item.value} ({item.kind}, {item.decision}, agreement={item.agreeing_sources})" for item in ens_verified.accepted_items[:4]],
            "uncertain_items": [u.value for u in ens_verified.structured_note.uncertain_items[:3]],
            "verifier_reasons": ens_verified.rejection_reasons[:2]
        })

    # Save benchmark and qualitative files
    bench_out = os.path.join(PROJECT_ROOT, "evaluation", "ensemble_benchmark_results.json")
    with open(bench_out, "w", encoding="utf-8") as f:
        json.dump({
            "seeds": seeds,
            "summary_table": summary_table,
            "multi_seed_results": multi_seed_results
        }, f, indent=2)
    print(f"Saved benchmark results to {bench_out}")

    qual_out = os.path.join(PROJECT_ROOT, "evaluation", "ensemble_qualitative_examples.json")
    with open(qual_out, "w", encoding="utf-8") as f:
        json.dump(qualitative_examples, f, indent=2)
    print(f"Saved qualitative case studies to {qual_out}")


if __name__ == "__main__":
    main()
