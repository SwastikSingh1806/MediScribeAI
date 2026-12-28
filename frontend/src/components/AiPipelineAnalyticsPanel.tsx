import React from "react";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Database,
  FileScan,
  FileText,
  Cpu,
} from "lucide-react";
import { GlassSkeletonGrid } from "./PortalLoadingSkeleton";

interface AiPipelineAnalyticsPanelProps {
  telemetry: any;
  loading: boolean;
}

const fmtVal = (v: number | null | undefined, suffix = ""): string =>
  v === null || v === undefined ? "No data" : `${v}${suffix}`;

export const AiPipelineAnalyticsPanel: React.FC<AiPipelineAnalyticsPanelProps> = ({
  telemetry,
  loading,
}) => {
  if (loading && !telemetry) {
    return (
      <div className="glass-panel rounded-2xl p-5 border border-cyan-500/20 space-y-3">
        <div className="text-xs text-slate-400 font-medium">Loading live AI pipeline telemetry...</div>
        <GlassSkeletonGrid cards={5} columns="grid-cols-2 lg:grid-cols-5" label="Loading live AI pipeline telemetry" />
      </div>
    );
  }
  if (!telemetry) return null;

  const cons = telemetry.consultations || {};
  const tr = telemetry.transcriptions || {};
  const ocr = telemetry.ocr || {};
  const notes = telemetry.clinical_notes || {};
  const fails = telemetry.failures || {};
  const bench = telemetry.benchmarks || {};
  const evalSum = bench.evaluation_summary || {};
  const clf = bench.classifier_metrics || {};
  const dip = bench.dip_ocr_benchmark || {};
  const failedJobs: Array<any> = fails.failed_transcription_jobs || [];
  const httpErrors: Array<any> = fails.recent_http_errors || [];

  return (
    <div className="glass-panel rounded-2xl p-5 border border-cyan-500/20 space-y-5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] pb-3">
        <div>
          <h2 className="text-sm font-bold text-white flex items-center gap-2">
            <Database className="w-4 h-4 text-cyan-400" />
            <span>Live AI Pipeline &amp; Operational Analytics</span>
          </h2>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Computed strictly from PostgreSQL records and evaluation output files — missing metrics show &quot;No data&quot;, never fabricated values.
          </p>
        </div>
        <span className="text-[10px] font-mono px-2.5 py-0.5 rounded-full bg-emerald-950/60 border border-emerald-500/30 text-emerald-300">
          source: {telemetry.source} ({telemetry.scope})
        </span>
      </div>

      {/* Live KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="p-3.5 rounded-xl bg-[#060c1d]/80 border border-white/[0.08]">
          <div className="text-slate-400 flex items-center gap-1.5">
            <Activity className="w-3.5 h-3.5 text-cyan-400" />
            <span>Consultations Processed</span>
          </div>
          <div className="text-xl font-bold text-white font-mono mt-1">{cons.total ?? 0}</div>
          <div className="text-[10px] text-slate-500 mt-0.5">
            {cons.completed ?? 0} completed • {cons.in_progress ?? 0} in progress
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-[#060c1d]/80 border border-white/[0.08]">
          <div className="text-slate-400 flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
            <span>Transcription Success</span>
          </div>
          <div className="text-xl font-bold text-emerald-300 font-mono mt-1">
            {fmtVal(tr.success_rate_pct, "%")}
          </div>
          <div className="text-[10px] text-slate-500 mt-0.5">
            {tr.completed ?? 0} ok / {tr.failed ?? 0} failed ({tr.total_jobs ?? 0} total)
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-[#060c1d]/80 border border-white/[0.08]">
          <div className="text-slate-400 flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-violet-400" />
            <span>Avg Processing Time</span>
          </div>
          <div className="text-xl font-bold text-violet-300 font-mono mt-1">
            {fmtVal(tr.avg_processing_seconds, "s")}
          </div>
          <div className="text-[10px] text-slate-500 mt-0.5">
            Note approval avg: {fmtVal(notes.avg_approval_turnaround_minutes, "m")}
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-[#060c1d]/80 border border-white/[0.08]">
          <div className="text-slate-400 flex items-center gap-1.5">
            <FileScan className="w-3.5 h-3.5 text-cyan-400" />
            <span>OCR Confidence</span>
          </div>
          <div className="text-xl font-bold text-cyan-300 font-mono mt-1">
            {fmtVal(ocr.avg_confidence_pct, "%")}
          </div>
          <div className="text-[10px] text-slate-500 mt-0.5">
            n={ocr.with_confidence_count ?? 0} • min {fmtVal(ocr.min_confidence_pct, "%")} / max {fmtVal(ocr.max_confidence_pct, "%")}
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-[#060c1d]/80 border border-white/[0.08]">
          <div className="text-slate-400 flex items-center gap-1.5">
            <FileText className="w-3.5 h-3.5 text-amber-400" />
            <span>AI Clinical Notes</span>
          </div>
          <div className="text-xl font-bold text-white font-mono mt-1">{notes.total ?? 0}</div>
          <div className="text-[10px] text-slate-500 mt-0.5">
            {notes.approved ?? 0} approved • {notes.draft ?? 0} draft ({notes.mock_count ?? 0} mock)
          </div>
        </div>
      </div>

      {/* Measured Evaluation Outputs & Processing Failures */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="p-4 rounded-xl bg-[#060c1d]/80 border border-white/[0.08] space-y-2.5">
          <div className="font-semibold text-white flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5">
              <Cpu className="w-3.5 h-3.5 text-violet-300" />
              <span>Measured Model Evaluation Outputs</span>
            </span>
            <span className="text-[10px] font-mono text-amber-300 bg-amber-950/40 border border-amber-500/30 px-1.5 py-0.5 rounded">
              evaluation_files
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2 font-mono text-[11px]">
            <div className="p-2 rounded-lg bg-white/[0.03] border border-white/[0.05]">
              <span className="text-slate-400 block">Eval Cases</span>
              <span className="text-white font-bold">{fmtVal(evalSum.total_cases_evaluated)}</span>
            </div>
            <div className="p-2 rounded-lg bg-white/[0.03] border border-white/[0.05]">
              <span className="text-slate-400 block">Measured WER</span>
              <span className="text-cyan-300 font-bold">{fmtVal(evalSum.word_error_rate_wer_pct, "%")}</span>
            </div>
            <div className="p-2 rounded-lg bg-white/[0.03] border border-white/[0.05]">
              <span className="text-slate-400 block">Fact Coverage</span>
              <span className="text-emerald-300 font-bold">{fmtVal(evalSum.fact_coverage_pct, "%")}</span>
            </div>
            <div className="p-2 rounded-lg bg-white/[0.03] border border-white/[0.05]">
              <span className="text-slate-400 block">Unsupported Claims</span>
              <span className="text-emerald-400 font-bold">{fmtVal(evalSum.unsupported_claim_rate_pct, "%")}</span>
            </div>
            <div className="p-2 rounded-lg bg-white/[0.03] border border-white/[0.05]">
              <span className="text-slate-400 block">Classifier Acc / F1</span>
              <span className="text-violet-300 font-bold">
                {fmtVal(clf.test_accuracy_pct, "%")} / {fmtVal(clf.test_macro_f1_pct, "%")}
              </span>
            </div>
            <div className="p-2 rounded-lg bg-white/[0.03] border border-white/[0.05]">
              <span className="text-slate-400 block">DIP OCR CER (Pre → Post)</span>
              <span className="text-cyan-300 font-bold">
                {fmtVal(dip.average_cer_before, "%")} → {fmtVal(dip.average_cer_after, "%")}
              </span>
            </div>
          </div>
        </div>

        <div className="p-4 rounded-xl bg-[#060c1d]/80 border border-white/[0.08] space-y-2.5">
          <div className="font-semibold text-white flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />
              <span>Processing Failures &amp; Error Logs</span>
            </span>
            <span className="text-[10px] font-mono text-slate-400">
              HTTP err rate: {fmtVal(fails.http_error_rate_pct, "%")}
            </span>
          </div>
          {failedJobs.length === 0 && httpErrors.length === 0 ? (
            <div className="p-3 rounded-lg bg-emerald-950/25 border border-emerald-500/20 text-emerald-300 text-[11px] flex items-center gap-2">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>No failed transcription jobs or HTTP errors recorded.</span>
            </div>
          ) : (
            <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1 font-mono text-[10px]">
              {failedJobs.map((j) => (
                <div key={j.id} className="p-2 rounded-lg bg-rose-950/30 border border-rose-500/25 text-rose-200">
                  <div className="flex justify-between gap-2">
                    <span className="font-bold">TRANSCRIPTION_FAILED</span>
                    <span className="text-slate-400">{j.created_at ? new Date(j.created_at).toLocaleString() : ""}</span>
                  </div>
                  <div className="text-slate-300 truncate">{j.error_message}</div>
                </div>
              ))}
              {httpErrors.slice(0, 5).map((e, idx) => (
                <div key={`${e.timestamp}-${idx}`} className="p-2 rounded-lg bg-amber-950/25 border border-amber-500/20 text-amber-200 flex justify-between gap-2">
                  <span>{e.status_code} {e.method} {e.path}</span>
                  <span className="text-slate-400 shrink-0">{e.duration_ms}ms</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
