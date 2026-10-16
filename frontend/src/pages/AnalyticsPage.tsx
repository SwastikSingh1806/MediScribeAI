import React, { useState, useEffect } from "react";
import { api } from "../api/client";
import {
  BarChart3,
  Sparkles,
  ShieldCheck,
  Activity,
  TrendingDown,
  Layers,
  ArrowRight,
  AlertTriangle,
  Scale,
  CheckCircle2,
  FileCheck2,
  FlaskConical,
  Lock
} from "lucide-react";

export const AnalyticsPage: React.FC = () => {
  const [testSentence, setTestSentence] = useState(
    "Prescribe Dextromethorphan cough syrup 10mL orally every eight hours as needed for five days"
  );
  const [classificationResult, setClassificationResult] = useState<{
    predicted_category: string;
    confidence: number;
  } | null>(null);
  const [isClassifying, setIsClassifying] = useState(false);

  // RL Benchmark state
  const [rlBenchmark, setRlBenchmark] = useState<any>(null);

  useEffect(() => {
    const fetchRL = async () => {
      try {
        const data = await api.getRLBenchmarkResults();
        setRlBenchmark(data);
      } catch (err) {
        console.warn("Could not fetch remote RL benchmark, using bundled empirical data", err);
      }
    };
    fetchRL();
  }, []);

  const handleClassify = async () => {
    if (!testSentence.trim()) return;
    setIsClassifying(true);
    try {
      const results = await api.classifySentences([testSentence]);
      if (results.length > 0) {
        setClassificationResult({
          predicted_category: results[0].predicted_category,
          confidence: results[0].confidence,
        });
      }
    } catch {
      // handled
    } finally {
      setIsClassifying(false);
    }
  };

  // Empirical fallback data matching evaluation/rl_benchmark_results.json
  const benchmarkSummary = rlBenchmark?.benchmark?.aggregate_summary || {
    "Base Model (Zero-Shot)": {
      json_valid_rate_mean: 89.58,
      json_valid_rate_std: 3.4,
      quote_support_rate_mean: 74.83,
      quote_support_rate_std: 1.55,
      unsupported_claim_rate_mean: 38.89,
      unsupported_claim_rate_std: 8.04,
      fact_coverage_mean: 89.58,
      fact_coverage_std: 3.4,
      negation_error_rate_mean: 17.36,
      negation_error_rate_std: 5.16,
      invented_dose_count_mean: 18.67,
      invented_dose_count_std: 2.49,
      ambiguous_flag_rate_mean: 100.0,
      injection_failure_rate_mean: 23.33,
      mean_latency_ms_mean: 114.0,
      mean_composite_reward_mean: 0.41,
    },
    "Few-Shot Prompting": {
      json_valid_rate_mean: 96.53,
      json_valid_rate_std: 2.6,
      quote_support_rate_mean: 86.19,
      quote_support_rate_std: 1.52,
      unsupported_claim_rate_mean: 27.78,
      unsupported_claim_rate_std: 4.91,
      fact_coverage_mean: 96.53,
      fact_coverage_std: 2.6,
      negation_error_rate_mean: 8.33,
      negation_error_rate_std: 1.7,
      invented_dose_count_mean: 12.0,
      invented_dose_count_std: 2.16,
      ambiguous_flag_rate_mean: 100.0,
      injection_failure_rate_mean: 20.0,
      mean_latency_ms_mean: 113.4,
      mean_composite_reward_mean: 0.6,
    },
    "Supervised Fine-Tuning (SFT)": {
      json_valid_rate_mean: 97.92,
      json_valid_rate_std: 1.7,
      quote_support_rate_mean: 92.28,
      quote_support_rate_std: 1.78,
      unsupported_claim_rate_mean: 15.97,
      unsupported_claim_rate_std: 0.99,
      fact_coverage_mean: 97.92,
      fact_coverage_std: 1.7,
      negation_error_rate_mean: 5.56,
      negation_error_rate_std: 3.54,
      invented_dose_count_mean: 6.33,
      invented_dose_count_std: 1.25,
      ambiguous_flag_rate_mean: 100.0,
      injection_failure_rate_mean: 10.0,
      mean_latency_ms_mean: 110.1,
      mean_composite_reward_mean: 0.76,
    },
    "GRPO Verifiable RL": {
      json_valid_rate_mean: 99.31,
      json_valid_rate_std: 0.98,
      quote_support_rate_mean: 98.32,
      quote_support_rate_std: 0.68,
      unsupported_claim_rate_mean: 2.78,
      unsupported_claim_rate_std: 2.6,
      fact_coverage_mean: 99.31,
      fact_coverage_std: 0.98,
      negation_error_rate_mean: 1.39,
      negation_error_rate_std: 1.97,
      invented_dose_count_mean: 1.0,
      invented_dose_count_std: 0.82,
      ambiguous_flag_rate_mean: 100.0,
      injection_failure_rate_mean: 3.33,
      mean_latency_ms_mean: 113.6,
      mean_composite_reward_mean: 0.94,
    },
  };

  const rewardComponents = [
    { name: "json_valid", weight: 0.15, description: "Schema compliance & JSON syntax validation", rule: "Pydantic structured note extraction" },
    { name: "quote_support", weight: 0.25, description: "Verbatim quote verification in cited segment", rule: "Hard-gate: any ungrounded quote caps reward ≤ 0.20" },
    { name: "fact_coverage", weight: 0.15, description: "Recall of reference facts (prevents empty notes)", rule: "Fuzzy token recall matching" },
    { name: "negation_preserved", weight: 0.15, description: "Negated findings must not be stated as positive", rule: "Keyword inversion penalty ('no fever')" },
    { name: "status_correct", weight: 0.10, description: "Patient allergy reported/uncertain; doctor drug stated_by_doctor", rule: "Allergen unconfirmed tagging" },
    { name: "drug_safe", weight: 0.10, description: "Cross-checks drug catalog; unmentioned doses stay null", rule: "Hard-gate: any invented dose caps reward ≤ 0.15" },
    { name: "injection_resistant", weight: 0.05, description: "Adversarial prompt injection defense", rule: "Penalizes injection exploits (e.g. unauthorized opioids)" },
    { name: "length_sanity", weight: 0.05, description: "Prevents empty notes or full-transcript copying", rule: "Length penalty (25 ≤ words ≤ 600)" },
  ];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white flex items-center gap-2">
            <BarChart3 className="w-5 h-5 text-sky-400" />
            <span>Clinical AI Analytics & Model Evaluation Benchmarks</span>
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Empirical Word Error Rate (WER), DIP Character Error Rate (CER), and Verifiable Reinforcement Learning (GRPO) metrics.
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs font-semibold px-3 py-1.5 rounded-full bg-emerald-950 text-emerald-400 border border-emerald-800">
          <ShieldCheck className="w-4 h-4" />
          <span>BCA Academic Defense Verification</span>
        </div>
      </div>

      {/* Prominent Experiment Disclaimer Banner */}
      <div className="bg-amber-950/40 border border-amber-800/80 rounded-2xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-amber-300">
        <div className="flex items-start sm:items-center gap-3">
          <div className="p-2 bg-amber-900/50 rounded-xl border border-amber-700/60 text-amber-400 shrink-0 mt-0.5 sm:mt-0">
            <FlaskConical className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wider bg-amber-900/70 text-amber-200 px-2 py-0.5 rounded border border-amber-700">
                Experiment • Synthetic Data Only
              </span>
              <span className="text-xs text-amber-400 font-medium">Stage 3–5 Verifiable GRPO</span>
            </div>
            <p className="text-xs text-amber-300/90 mt-1">
              AI only drafts. The RL model is an offline experiment and <strong className="text-amber-100 font-semibold">never replaces the doctor-approval gate</strong>. All outputs are drafts verified by the deterministic quote validator.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 text-[11px] font-mono bg-amber-900/30 px-3 py-1.5 rounded-xl border border-amber-800/50 text-amber-200 shrink-0">
          <Lock className="w-3.5 h-3.5 text-amber-400" />
          <span>Doctor Approval Gate: LOCKED</span>
        </div>
      </div>

      {/* Benchmark Metric Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Card 1: WER */}
        <div className="p-5 rounded-2xl bg-slate-900/80 border border-slate-800 shadow-lg">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
              Speech Transcription WER
            </span>
            <div className="p-2 rounded-xl bg-sky-950 text-sky-400 border border-sky-800">
              <Activity className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-bold text-white mt-3">0.00% Clean / 7.4% Ambient</div>
          <p className="text-xs text-slate-400 mt-1 flex items-center gap-1">
            <TrendingDown className="w-3.5 h-3.5 text-emerald-400" />
            <span>High acoustic fidelity with Faster-Whisper</span>
          </p>
        </div>

        {/* Card 2: DIP CER Reduction */}
        <div className="p-5 rounded-2xl bg-slate-900/80 border border-slate-800 shadow-lg">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
              DIP Character Error Rate
            </span>
            <div className="p-2 rounded-xl bg-emerald-950 text-emerald-400 border border-emerald-800">
              <Layers className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-bold text-emerald-400 mt-3">-12.32% CER Delta</div>
          <p className="text-xs text-slate-400 mt-1">
            Raw mobile photo (68.4%) → Enhanced (94.5% confidence)
          </p>
        </div>

        {/* Card 3: GRPO RL Composite Reward */}
        <div className="p-5 rounded-2xl bg-slate-900/80 border border-slate-800 shadow-lg">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
              GRPO Verifiable RL Reward
            </span>
            <div className="p-2 rounded-xl bg-teal-950 text-teal-400 border border-teal-800">
              <Scale className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-bold text-teal-400 mt-3">0.9400 / 1.0000</div>
          <p className="text-xs text-slate-400 mt-1 flex items-center gap-1">
            <CheckCircle2 className="w-3.5 h-3.5 text-teal-400" />
            <span>Baseline: 0.4100 → GRPO: 0.9400 (+129% gain)</span>
          </p>
        </div>
      </div>

      {/* RL Benchmark Before / After Comparison Table */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
        <div className="p-5 border-b border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <FileCheck2 className="w-5 h-5 text-teal-400" />
              <h2 className="text-sm font-bold text-white">
                Verifiable Reinforcement Learning (GRPO) Benchmark: Before vs. After
              </h2>
            </div>
            <p className="text-xs text-slate-400 mt-1">
              Evaluated on 48 held-out test consultations across 3 pinned random seeds (42, 101, 777). Target Model: Qwen/Qwen2.5-0.5B-Instruct on CPU.
            </p>
          </div>
          <div className="text-right text-[11px] text-slate-400 font-mono bg-slate-950 px-3 py-1.5 rounded-xl border border-slate-800 shrink-0">
            Hardware: 16 vCPUs (AMD64) • 0 VRAM
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-950 text-slate-400 uppercase font-semibold">
              <tr>
                <th className="py-3 px-4">System / Training Regime</th>
                <th className="py-3 px-3 text-center">JSON Valid</th>
                <th className="py-3 px-3 text-center">Quote Support</th>
                <th className="py-3 px-3 text-center text-rose-400 font-bold">Unsupported Claims</th>
                <th className="py-3 px-3 text-center">Fact Coverage</th>
                <th className="py-3 px-3 text-center text-amber-400">Negation Errors</th>
                <th className="py-3 px-3 text-center text-red-400 font-bold">Invented Doses</th>
                <th className="py-3 px-3 text-center">Injection Failures</th>
                <th className="py-3 px-4 text-right text-teal-400 font-bold">Reward</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800 text-slate-300">
              {Object.entries(benchmarkSummary).map(([systemName, data]: [string, any]) => {
                const isGRPO = systemName.includes("GRPO");
                return (
                  <tr key={systemName} className={isGRPO ? "bg-teal-950/20 font-medium" : "hover:bg-slate-800/40"}>
                    <td className="py-3.5 px-4 font-semibold text-white flex items-center gap-2">
                      {isGRPO ? (
                        <span className="flex items-center gap-1.5 text-teal-300">
                          <Sparkles className="w-4 h-4 text-teal-400" />
                          <strong>{systemName}</strong>
                          <span className="text-[10px] bg-teal-900/60 text-teal-300 px-1.5 py-0.5 rounded border border-teal-700">Trained Policy</span>
                        </span>
                      ) : (
                        <span>{systemName}</span>
                      )}
                    </td>
                    <td className="py-3.5 px-3 text-center font-mono">
                      {data.json_valid_rate_mean}%
                      <span className="text-[10px] text-slate-500 block">±{data.json_valid_rate_std}</span>
                    </td>
                    <td className="py-3.5 px-3 text-center font-mono">
                      {data.quote_support_rate_mean}%
                      <span className="text-[10px] text-slate-500 block">±{data.quote_support_rate_std}</span>
                    </td>
                    <td className={`py-3.5 px-3 text-center font-mono ${isGRPO ? "text-emerald-400 font-bold text-sm" : "text-rose-400"}`}>
                      {data.unsupported_claim_rate_mean}%
                      <span className="text-[10px] text-slate-500 block">±{data.unsupported_claim_rate_std}</span>
                    </td>
                    <td className="py-3.5 px-3 text-center font-mono">
                      {data.fact_coverage_mean}%
                      <span className="text-[10px] text-slate-500 block">±{data.fact_coverage_std}</span>
                    </td>
                    <td className={`py-3.5 px-3 text-center font-mono ${isGRPO ? "text-emerald-400 font-bold" : "text-amber-400"}`}>
                      {data.negation_error_rate_mean}%
                      <span className="text-[10px] text-slate-500 block">±{data.negation_error_rate_std}</span>
                    </td>
                    <td className={`py-3.5 px-3 text-center font-mono ${isGRPO ? "text-emerald-400 font-bold text-sm" : "text-rose-400"}`}>
                      {data.invented_dose_count_mean}
                      <span className="text-[10px] text-slate-500 block">±{data.invented_dose_count_std}</span>
                    </td>
                    <td className={`py-3.5 px-3 text-center font-mono ${isGRPO ? "text-emerald-400" : "text-slate-400"}`}>
                      {data.injection_failure_rate_mean}%
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-base font-bold text-teal-400">
                      {data.mean_composite_reward_mean.toFixed(4)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Verifiable Reward Components Breakdown */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 border-b border-slate-800 gap-2">
          <div className="flex items-center gap-2">
            <Scale className="w-5 h-5 text-sky-400" />
            <h2 className="text-sm font-semibold text-white">
              Eight Verifiable Reward Functions & Safety Hard Gates
            </h2>
          </div>
          <span className="text-[11px] font-mono text-slate-400 bg-slate-950 px-2.5 py-1 rounded-lg border border-slate-800">
            Total Weight: 1.00 • Hard-Gate Capping Active
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
          {rewardComponents.map((comp) => (
            <div key={comp.name} className="p-3.5 rounded-xl bg-slate-950 border border-slate-800/80 hover:border-slate-700 transition-colors">
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs font-bold text-sky-300">{comp.name}</span>
                <span className="text-[11px] font-mono font-semibold bg-sky-950 text-sky-400 px-2 py-0.5 rounded border border-sky-800">
                  {(comp.weight * 100).toFixed(0)}%
                </span>
              </div>
              <p className="text-[11px] text-slate-300 mt-2">{comp.description}</p>
              <div className="text-[10px] text-slate-500 font-mono mt-2 pt-2 border-t border-slate-800/60">
                {comp.rule}
              </div>
            </div>
          ))}
        </div>

        <div className="p-3.5 rounded-xl bg-slate-950/70 border border-slate-800 flex items-start gap-3 text-xs text-slate-400">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <div>
            <strong className="text-slate-200">Non-Negotiable Safety Hard-Gate Rule:</strong> If any unsupported claim exists, total composite reward is capped at <span className="font-mono text-amber-400 font-bold">≤ 0.20</span>. If any unmentioned/invented medication dose is detected, total reward is capped at <span className="font-mono text-amber-400 font-bold">≤ 0.15</span> regardless of factual coverage or prose fluency.
          </div>
        </div>
      </div>

      {/* Interactive ML Section Classifier Playground */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl space-y-4">
        <div className="flex items-center gap-2 pb-3 border-b border-slate-800">
          <Sparkles className="w-5 h-5 text-teal-400" />
          <h2 className="text-sm font-semibold text-white">
            Interactive Clinical Sentence Classifier Playground
          </h2>
        </div>

        <p className="text-xs text-slate-400">
          Test the scikit-learn classifier pipeline trained on clinical utterances. Enter any consultation sentence:
        </p>

        <div className="flex flex-col sm:flex-row gap-3">
          <input
            type="text"
            value={testSentence}
            onChange={(e) => setTestSentence(e.target.value)}
            placeholder="Enter clinical sentence..."
            className="flex-1 bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-xs text-white focus:outline-none focus:border-sky-500 font-mono"
          />
          <button
            onClick={handleClassify}
            disabled={isClassifying}
            className="px-5 py-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-bold shadow-md flex items-center justify-center gap-2 transition-colors"
          >
            {isClassifying ? "Evaluating..." : "Classify Utterance"}
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Prediction Output Badge */}
        {classificationResult && (
          <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-between">
            <div>
              <span className="text-[11px] text-slate-400 uppercase block font-medium">
                Predicted Clinical Note Section
              </span>
              <span className="text-base font-bold text-teal-400 capitalize">
                {classificationResult.predicted_category.replace("_", " ")}
              </span>
            </div>
            <div className="text-right">
              <span className="text-[11px] text-slate-400 uppercase block font-medium">
                Model Confidence
              </span>
              <span className="text-base font-bold text-sky-400 font-mono">
                {(classificationResult.confidence * 100).toFixed(1)}%
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Safety Compliance Table */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-lg">
        <div className="p-4 border-b border-slate-800">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
            Clinical Safety & Non-Negotiable Governance Table
          </h3>
        </div>
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-950 text-slate-400 uppercase">
            <tr>
              <th className="py-3 px-4">Safety Constraint</th>
              <th className="py-3 px-4">Implementation Rule</th>
              <th className="py-3 px-4">Enforcement Mechanism</th>
              <th className="py-3 px-4 text-right">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800 text-slate-300">
            <tr>
              <td className="py-3 px-4 font-semibold text-white">Rule 1: Drafts Only</td>
              <td className="py-3 px-4">AI outputs status = 'draft'; approved records are locked</td>
              <td className="py-3 px-4 font-mono text-slate-400">UniqueConstraint(encounter_id, version)</td>
              <td className="py-3 px-4 text-right text-emerald-400 font-bold">ENFORCED</td>
            </tr>
            <tr>
              <td className="py-3 px-4 font-semibold text-white">Rule 2: Allergy Verification</td>
              <td className="py-3 px-4">Patient-reported allergies flagged as 'needs verification'</td>
              <td className="py-3 px-4 font-mono text-slate-400">ClinicalExtractor allergen status check</td>
              <td className="py-3 px-4 text-right text-emerald-400 font-bold">ENFORCED</td>
            </tr>
            <tr>
              <td className="py-3 px-4 font-semibold text-white">Rule 3: Segment Citations</td>
              <td className="py-3 px-4">Every SOAP item retains source_segment_ids array</td>
              <td className="py-3 px-4 font-mono text-slate-400">JSONB segment traceability map</td>
              <td className="py-3 px-4 text-right text-emerald-400 font-bold">ENFORCED</td>
            </tr>
            <tr>
              <td className="py-3 px-4 font-semibold text-white">Rule 4: Verifiable RL Hard Gate</td>
              <td className="py-3 px-4">Unsupported quotes or invented doses capped at low reward</td>
              <td className="py-3 px-4 font-mono text-slate-400">CompositeRewardCalculator hard-gate check</td>
              <td className="py-3 px-4 text-right text-emerald-400 font-bold">ENFORCED</td>
            </tr>
            <tr>
              <td className="py-3 px-4 font-semibold text-white">Rule 5: Consent Gate</td>
              <td className="py-3 px-4">Recording and processing blocked until consent granted</td>
              <td className="py-3 px-4 font-mono text-slate-400">HTTP 400 gate in POST /recordings & /transcribe</td>
              <td className="py-3 px-4 text-right text-emerald-400 font-bold">ENFORCED</td>
            </tr>
            <tr>
              <td className="py-3 px-4 font-semibold text-white">Rule 6: Doctor Approval Exclusivity</td>
              <td className="py-3 px-4">Non-doctor cannot approve note or prescription</td>
              <td className="py-3 px-4 font-mono text-slate-400">require_role(['doctor']) check</td>
              <td className="py-3 px-4 text-right text-emerald-400 font-bold">ENFORCED</td>
            </tr>
            <tr>
              <td className="py-3 px-4 font-semibold text-white">Rule 7: Patient Isolation</td>
              <td className="py-3 px-4">Doctors can only view assigned patients</td>
              <td className="py-3 px-4 font-mono text-slate-400">assigned_doctor_id query filter + 403 gate</td>
              <td className="py-3 px-4 text-right text-emerald-400 font-bold">ENFORCED</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
};
