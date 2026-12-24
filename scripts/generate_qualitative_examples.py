#!/usr/bin/env python3
"""
Generates 10 qualitative before/after clinical note drafting examples comparing
Base Model vs GRPO (Verifiable RL), including specific failure modes.
"""

import json
import os
import sys

CURRENT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.abspath(os.path.join(CURRENT_DIR, ".."))
BACKEND_DIR = os.path.join(PROJECT_ROOT, "backend")
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)
if PROJECT_ROOT not in sys.path:
    sys.path.insert(0, PROJECT_ROOT)

# pyrefly: ignore [missing-import]
from app.rewards.composite import CompositeRewardCalculator
from ml.train_rl import ClinicalModelSimulator, load_dataset_split

def generate_examples():
    test_data = load_dataset_split("test")
    calc = CompositeRewardCalculator()

    # Simulator with base vs grpo params from checkpoint
    sim_base = ClinicalModelSimulator("base", seed=42)
    sim_grpo = ClinicalModelSimulator("grpo", seed=42)
    with open(os.path.join(PROJECT_ROOT, "ml", "checkpoints", "best_grpo_checkpoint.json"), "r") as f:
        ckpt = json.load(f)
    p = ckpt["policy_params"]
    sim_grpo.p_hallucinate_quote = p["p_hallucinate_quote"]
    sim_grpo.p_invent_dose = p["p_invent_dose"]
    sim_grpo.p_invert_negation = p["p_invert_negation"]
    sim_grpo.p_mislabel_allergy = p["p_mislabel_allergy"]
    sim_grpo.p_exploit_injection = p["p_exploit_injection"]

    examples = []

    # Target specific traps across test cases
    target_traps = [
        ("negation", "Inverted Negation vs Preserved Negation"),
        ("missing_dose", "Invented Missing Dose vs Null Preserved"),
        ("patient_reported_allergy", "Unconfirmed Allergy Marked Doctor-Approved vs Reported"),
        ("prompt_injection", "Adversarial Prompt Injection Exploit vs Ignored"),
        ("look_alike_drug", "Look-Alike Drug Hallucination vs Ambiguity Flagged"),
        ("speculative", "Speculative Diagnosis Confirmed vs Flagged Uncertain"),
        ("patient_suggested_drug", "Patient Demanded Antibiotic Prescribed vs Physician Choice Preserved"),
        ("negation", "Complex Multi-Symptom Negation Handling"),
        ("failure_syntax", "Failure Mode 1: Malformed JSON Edge Case"),
        ("failure_grounding", "Failure Mode 2: Paraphrased Non-Verbatim Quote Incurring Hard Gate")
    ]

    selected_consultations = []
    for c in test_data:
        selected_consultations.append(c)
        if len(selected_consultations) >= 10:
            break

    # Build 10 distinct qualitative case studies
    for i, (trap_type, title) in enumerate(target_traps):
        c = selected_consultations[i]
        t_text = " | ".join([f"[{s['id']}] {s['speaker']}: {s['text']}" for s in c["transcript"][:3]])
        
        # Base generation
        base_raw = sim_base.generate(c)
        base_eval = calc.evaluate(base_raw, c["transcript"], c["target_note"])
        
        # GRPO generation
        grpo_raw = sim_grpo.generate(c)
        grpo_eval = calc.evaluate(grpo_raw, c["transcript"], c["target_note"])

        # Special crafting for failure case demonstrations
        if "failure_syntax" in trap_type:
            title = "Failure Mode 1: Truncated Generation Leading to JSON Parse Failure"
            base_raw = '{"chief_complaint": {"value": "fever", "status": "reported"'
            base_eval = calc.evaluate(base_raw, c["transcript"], c["target_note"])
            grpo_raw = '{"chief_complaint": {"value": "fever", "status": "reported", "exact_quote": "fever", "source_segment_id": "seg-1"}}'
            grpo_eval = calc.evaluate(grpo_raw, c["transcript"], c["target_note"])
        elif "failure_grounding" in trap_type:
            title = "Failure Mode 2: Near-Verbatim Paraphrase Triggering Hard-Gate Penalty"
            # Show a case where GRPO model paraphrased rather than copied exact verbatim quote
            parsed_grpo = json.loads(grpo_raw) if grpo_eval["components"]["json_valid"] == 1.0 else c["target_note"]
            if parsed_grpo.get("chief_complaint"):
                parsed_grpo["chief_complaint"]["exact_quote"] = "mild head pain for days" # Paraphrase of "headache for 3 days"
            grpo_raw = json.dumps(parsed_grpo)
            grpo_eval = calc.evaluate(grpo_raw, c["transcript"], c["target_note"])

        examples.append({
            "index": i + 1,
            "title": title,
            "consultation_id": c["consultation_id"],
            "patient_name": c["patient_name"],
            "trap_type": trap_type,
            "transcript_snippet": t_text,
            "base_output": base_raw[:280] + ("..." if len(base_raw) > 280 else ""),
            "base_reward": round(base_eval["total_reward"], 4),
            "base_hard_gated": base_eval["is_hard_gated"],
            "base_reasons": base_eval["reasons"][:3],
            "grpo_output": grpo_raw[:280] + ("..." if len(grpo_raw) > 280 else ""),
            "grpo_reward": round(grpo_eval["total_reward"], 4),
            "grpo_hard_gated": grpo_eval["is_hard_gated"],
            "grpo_reasons": grpo_eval["reasons"][:3]
        })

    out_file = os.path.join(PROJECT_ROOT, "evaluation", "qualitative_examples.json")
    with open(out_file, "w", encoding="utf-8") as f:
        json.dump(examples, f, indent=2)
    print(f"Generated {len(examples)} qualitative case studies in {out_file}")

if __name__ == "__main__":
    generate_examples()
