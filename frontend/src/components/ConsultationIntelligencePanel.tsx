import React, { useState } from "react";
import { API_BASE } from "../api/client";
import {
  Sparkles,
  AlertTriangle,
  CheckCircle2,
  ShieldAlert,
  Stethoscope,
  FileCheck2,
  RefreshCw,
} from "lucide-react";

interface ConsultationIntelligencePanelProps {
  encounterId: string;
}

export const ConsultationIntelligencePanel: React.FC<ConsultationIntelligencePanelProps> = ({
  encounterId,
}) => {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);

  const runAnalysis = async () => {
    setLoading(true);
    setError(null);
    setOpen(true);
    try {
      const token =
        localStorage.getItem("mediscribe_token") ||
        sessionStorage.getItem("mediscribe_token");
      const res = await fetch(`${API_BASE}/encounters/${encounterId}/intelligence`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.detail || "Could not analyze consultation.");
      setData(json);
    } catch (err: any) {
      setError(err?.message || "Consultation intelligence request failed.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="rounded-xl bg-slate-950 border border-violet-700/50 p-3 space-y-2.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-violet-300 shrink-0" />
          <span className="font-semibold text-white">AI Consultation Intelligence</span>
          <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-violet-950 text-violet-300 border border-violet-700/60">
            Non-Diagnostic
          </span>
        </div>
        <button
          id="btn-analyze-consultation"
          type="button"
          onClick={runAnalysis}
          disabled={loading}
          className="px-2.5 py-1 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
        >
          <RefreshCw className={`w-3 h-3 ${loading ? "animate-spin" : ""}`} />
          <span>{data ? "Refresh Analysis" : "Analyze Consultation"}</span>
        </button>
      </div>

      {error && (
        <div className="p-2 rounded-lg bg-red-950/60 border border-red-700/50 text-red-200 text-[11px]">
          {error}
        </div>
      )}

      {open && data && (
        <div className="space-y-3 pt-1 border-t border-slate-800/80">
          <p className="text-[10px] text-amber-300 bg-amber-950/35 border border-amber-800/50 rounded-lg p-2">
            {data.disclaimer}
          </p>

          {/* Grounded Summary */}
          <div>
            <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">
              Consultation Recap
            </div>
            <p className="text-slate-200 leading-relaxed text-[11px]">{data.consultation_summary}</p>
          </div>

          {/* Symptoms */}
          {data.detected_symptoms?.length > 0 && (
            <div className="space-y-1">
              <div className="text-[10px] font-bold text-cyan-300 uppercase tracking-wider flex items-center gap-1">
                <Stethoscope className="w-3 h-3" /> Detected Symptoms
              </div>
              <div className="flex flex-wrap gap-1.5">
                {data.detected_symptoms.map((s: any, idx: number) => (
                  <span
                    key={`${s.symptom}-${idx}`}
                    title={s.quote}
                    className={`px-2 py-0.5 rounded-full text-[10px] border font-medium ${
                      s.negated
                        ? "bg-slate-900 text-slate-400 border-slate-700 line-through"
                        : s.is_red_flag
                        ? "bg-rose-950/70 text-rose-300 border-rose-500/40"
                        : "bg-cyan-950/50 text-cyan-200 border-cyan-700/50"
                    }`}
                  >
                    {s.negated ? `Denies ${s.symptom}` : s.symptom}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Missing Information */}
          {data.missing_information?.length > 0 && (
            <div className="p-2.5 rounded-lg bg-amber-950/30 border border-amber-700/40 space-y-1">
              <div className="text-[10px] font-bold text-amber-300 flex items-center gap-1">
                <AlertTriangle className="w-3 h-3" /> Missing Information ({data.missing_information.length})
              </div>
              <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-amber-100/90">
                {data.missing_information.map((m: any, i: number) => (
                  <li key={i}>
                    <strong>{m.field}:</strong> {m.reason}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Statements Needing Doctor Verification */}
          {data.verification_flags?.length > 0 && (
            <div className="p-2.5 rounded-lg bg-rose-950/25 border border-rose-600/35 space-y-1">
              <div className="text-[10px] font-bold text-rose-300 flex items-center gap-1">
                <ShieldAlert className="w-3 h-3" /> Needs Doctor Verification ({data.verification_flags.length})
              </div>
              <div className="space-y-1">
                {data.verification_flags.slice(0, 6).map((f: any, i: number) => (
                  <div key={i} className="text-[10px] text-slate-300 bg-black/25 rounded p-1.5 border border-white/[0.05]">
                    <span className="font-mono text-rose-300 uppercase mr-1">{f.category.replace(/_/g, " ")}:</span>
                    <span className="italic">&ldquo;{f.statement}&rdquo;</span>
                    <span className="block text-slate-400 mt-0.5">{f.reason}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Doctor-Approved Follow-up Instructions */}
          <div className="p-2.5 rounded-lg bg-emerald-950/25 border border-emerald-700/40 space-y-1">
            <div className="text-[10px] font-bold text-emerald-300 flex items-center gap-1">
              <FileCheck2 className="w-3 h-3" /> Doctor-Approved Follow-Up Instructions
            </div>
            {data.doctor_approved_follow_ups?.length > 0 ? (
              <ul className="space-y-0.5 text-[11px] text-emerald-100">
                {data.doctor_approved_follow_ups.map((fu: any, i: number) => (
                  <li key={i} className="flex items-start gap-1.5">
                    <CheckCircle2 className="w-3 h-3 text-emerald-400 mt-0.5 shrink-0" />
                    <span>{fu.instruction}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[11px] text-slate-400">
                No doctor-approved follow-up instructions yet. Approve the clinical note or add a follow-up reminder.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
