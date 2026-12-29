import React, { useEffect, useState } from "react";
import { API_BASE, type Patient } from "../api/client";
import { GlassSkeletonGrid } from "./PortalLoadingSkeleton";
import {
  Brain,
  Search,
  Sparkles,
  TrendingUp,
  TrendingDown,
  Minus,
  FileText,
  FolderOpen,
  Pill,
  Stethoscope,
  AlertTriangle,
} from "lucide-react";

interface MedicalMemoryPanelProps {
  patients: Patient[];
  selectedPatientId: string;
  onSelectPatient: (id: string) => void;
  headers: () => Record<string, string>;
}

const EXAMPLE_QUERIES = [
  "Show the patient's previous blood test results and compare them with the latest report.",
  "Summarize previous consultation assessments and treatment plans.",
  "What medications were prescribed in past visits?",
  "Check allergies and follow-up reminders.",
];

export const MedicalMemoryPanel: React.FC<MedicalMemoryPanelProps> = ({
  patients,
  selectedPatientId,
  onSelectPatient,
  headers,
}) => {
  const [memory, setMemory] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [searchResult, setSearchResult] = useState<any>(null);
  const [bucket, setBucket] = useState<"comparisons" | "consultations" | "notes" | "reports" | "prescriptions">("comparisons");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedPatientId) return;
    let active = true;
    queueMicrotask(() => {
      if (active) {
        setLoading(true);
        setSearchResult(null);
        setError(null);
      }
    });
    fetch(`${API_BASE}/doctor/patients/${selectedPatientId}/memory`, { headers: headers() })
      .then(async (r) => {
        if (!r.ok) throw new Error((await r.json().catch(() => ({}))).detail || "Failed to load patient memory.");
        return r.json();
      })
      .then((data) => {
        if (active) setMemory(data);
      })
      .catch((err) => {
        if (active) setError(err?.message || "Could not load patient medical memory.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedPatientId, headers]);

  const runSearch = async (overrideQuery?: string) => {
    const q = (overrideQuery ?? query).trim();
    if (!q || !selectedPatientId) return;
    if (overrideQuery) setQuery(overrideQuery);
    setSearching(true);
    setError(null);
    try {
      const res = await fetch(`${API_BASE}/doctor/patients/${selectedPatientId}/memory/search`, {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({ query: q, use_llm: true }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || "Search failed.");
      setSearchResult(data);
    } catch (err: any) {
      setError(err?.message || "Natural-language memory search failed.");
    } finally {
      setSearching(false);
    }
  };

  const statusBadge = (status: string) => {
    if (status === "newly_abnormal" || status === "critical") {
      return "bg-rose-950/70 text-rose-300 border-rose-500/40";
    }
    if (status === "still_abnormal") {
      return "bg-amber-950/60 text-amber-300 border-amber-500/40";
    }
    if (status === "improved") {
      return "bg-emerald-950/60 text-emerald-300 border-emerald-500/40";
    }
    return "bg-slate-800 text-slate-300 border-slate-700";
  };

  const overview = memory?.overview || {};
  const comparisons: Array<any> = memory?.report_comparisons || [];

  return (
    <div className="space-y-4 text-xs">
      {/* Patient Selector + Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Brain className="w-4 h-4 text-violet-300" />
          <span className="font-bold text-white">AI Medical Memory</span>
          <select
            value={selectedPatientId}
            onChange={(e) => onSelectPatient(e.target.value)}
            className="bg-[#060c1d] border border-white/10 rounded-xl px-3 py-1.5 text-white"
          >
            {patients.map((p) => (
              <option key={p.id} value={p.id}>
                {p.first_name} {p.last_name} ({p.mrn})
              </option>
            ))}
          </select>
        </div>
        {memory?.known_allergies && (
          <span className="px-2.5 py-1 rounded-lg bg-rose-950/70 border border-rose-500/40 text-rose-300 font-mono text-[11px] flex items-center gap-1">
            <AlertTriangle className="w-3 h-3" /> Allergies: {memory.known_allergies}
          </span>
        )}
      </div>

      {/* Natural-Language Memory Search */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          runSearch();
        }}
        className="p-3.5 rounded-xl bg-[#060c1d]/80 border border-violet-500/25 space-y-2.5"
      >
        <div className="flex flex-wrap gap-2">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-3.5 h-3.5 text-violet-300 absolute left-3 top-2.5" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder='Ask patient memory, e.g. "Show previous blood test results and compare with latest report."'
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#030712] border border-white/15 text-white text-xs focus:border-violet-400 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={searching || !query.trim()}
            className="px-4 py-2 rounded-xl btn-medical-primary text-white font-semibold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{searching ? "Searching..." : "Ask Memory"}</span>
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {EXAMPLE_QUERIES.map((ex) => (
            <button
              key={ex}
              type="button"
              onClick={() => runSearch(ex)}
              className="px-2.5 py-1 rounded-full bg-white/[0.04] hover:bg-white/[0.09] border border-white/10 text-[10px] text-slate-300 cursor-pointer"
            >
              {ex}
            </button>
          ))}
        </div>
      </form>

      {error && (
        <div className="p-2.5 rounded-xl bg-red-950/60 border border-red-500/40 text-red-200">{error}</div>
      )}

      {/* Search Answer Card */}
      {searchResult && (
        <div className="p-4 rounded-xl bg-violet-950/25 border border-violet-500/35 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold text-violet-200 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-cyan-300" />
              Memory Answer
            </span>
            <span className="text-[10px] font-mono text-slate-400">
              engine: {searchResult.provider} • {searchResult.matches?.length || 0} record match(es)
            </span>
          </div>
          <p className="text-slate-100 leading-relaxed whitespace-pre-line">{searchResult.answer}</p>

          {searchResult.report_comparisons?.length > 0 && (
            <div className="pt-2 border-t border-white/10 overflow-x-auto">
              <div className="text-[10px] font-bold text-cyan-300 uppercase tracking-wider mb-1.5">
                Lab Comparisons (Previous vs. Latest)
              </div>
              <table className="w-full text-left border-collapse font-mono text-[11px]">
                <thead>
                  <tr className="text-slate-400 border-b border-white/10">
                    <th className="py-1.5 pr-3">Test</th>
                    <th className="py-1.5 pr-3">Previous</th>
                    <th className="py-1.5 pr-3">Latest</th>
                    <th className="py-1.5 pr-3">Delta</th>
                    <th className="py-1.5">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {searchResult.report_comparisons.map((c: any) => (
                    <tr key={c.test_name} className="border-b border-white/[0.05]">
                      <td className="py-1.5 pr-3 text-white font-sans font-medium">{c.test_name}</td>
                      <td className="py-1.5 pr-3 text-slate-300">{c.previous_value} {c.unit} ({c.previous_flag})</td>
                      <td className="py-1.5 pr-3 text-cyan-300">{c.latest_value} {c.unit} ({c.latest_flag})</td>
                      <td className="py-1.5 pr-3 text-slate-200">
                        {c.delta > 0 ? `+${c.delta}` : c.delta} {c.pct_change != null ? `(${c.pct_change > 0 ? "+" : ""}${c.pct_change}%)` : ""}
                      </td>
                      <td className="py-1.5">
                        <span className={`px-1.5 py-0.5 rounded border text-[9px] uppercase ${statusBadge(c.change_status)}`}>
                          {c.change_status.replace("_", " ")}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {searchResult.matches?.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 pt-2 border-t border-white/10">
              {searchResult.matches.slice(0, 6).map((m: any) => (
                <div key={`${m.source_type}-${m.id}`} className="p-2.5 rounded-lg bg-[#060c1d]/80 border border-white/[0.08] space-y-0.5">
                  <div className="flex justify-between gap-2 font-mono text-[10px]">
                    <span className="text-cyan-300 font-semibold truncate">{m.title}</span>
                    <span className="text-slate-500 shrink-0">{m.date ? new Date(m.date).toLocaleDateString() : m.source_type}</span>
                  </div>
                  <p className="text-[11px] text-slate-300 line-clamp-2">{m.text}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {loading && !memory ? (
        <GlassSkeletonGrid cards={4} columns="grid-cols-2 lg:grid-cols-4" label="Loading patient medical memory" />
      ) : memory ? (
        <>
          {/* Memory Overview KPIs */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-2.5">
            <div className="p-3 rounded-xl bg-[#060c1d]/80 border border-white/[0.08]"><span className="text-slate-400 block">Consultations</span><span className="text-lg font-bold text-white font-mono">{overview.total_consultations ?? 0}</span></div>
            <div className="p-3 rounded-xl bg-[#060c1d]/80 border border-white/[0.08]"><span className="text-slate-400 block">Notes (Approved)</span><span className="text-lg font-bold text-cyan-300 font-mono">{overview.total_notes ?? 0} ({overview.approved_notes ?? 0})</span></div>
            <div className="p-3 rounded-xl bg-[#060c1d]/80 border border-white/[0.08]"><span className="text-slate-400 block">Reports (Parsed)</span><span className="text-lg font-bold text-violet-300 font-mono">{overview.total_reports ?? 0} ({overview.parsed_lab_reports ?? 0})</span></div>
            <div className="p-3 rounded-xl bg-[#060c1d]/80 border border-white/[0.08]"><span className="text-slate-400 block">Prescriptions</span><span className="text-lg font-bold text-emerald-300 font-mono">{overview.total_prescriptions ?? 0}</span></div>
            <div className="p-3 rounded-xl bg-[#060c1d]/80 border border-white/[0.08]"><span className="text-slate-400 block">Important Shifts</span><span className="text-lg font-bold text-amber-300 font-mono">{overview.important_changes_count ?? 0}</span></div>
          </div>

          {/* Organized Memory Bucket Tabs */}
          <div className="flex flex-wrap gap-1.5">
            {[
              { id: "comparisons", label: `Report Changes (${comparisons.length})`, icon: TrendingUp },
              { id: "consultations", label: `Consultations (${memory.consultations.length})`, icon: Stethoscope },
              { id: "notes", label: `Notes (${memory.notes.length})`, icon: FileText },
              { id: "reports", label: `Reports (${memory.reports.length})`, icon: FolderOpen },
              { id: "prescriptions", label: `Prescriptions (${memory.prescriptions.length})`, icon: Pill },
            ].map((b) => {
              const Icon = b.icon;
              return (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => setBucket(b.id as any)}
                  className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold flex items-center gap-1 cursor-pointer ${
                    bucket === b.id ? "bg-violet-600 text-white border-violet-400/60" : "bg-[#060c1d] text-slate-400 border-white/10 hover:text-white"
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{b.label}</span>
                </button>
              );
            })}
          </div>

          {/* Bucket Content */}
          <div className="max-h-72 overflow-y-auto pr-1 space-y-2">
            {bucket === "comparisons" && (
              comparisons.length === 0 ? (
                <div className="p-3 rounded-xl bg-[#060c1d]/70 border border-white/[0.08] text-slate-400">
                  Upload or parse at least two lab reports for this patient to compare biomarker changes automatically.
                </div>
              ) : (
                comparisons.map((c) => (
                  <div key={c.test_name} className="p-3 rounded-xl bg-[#060c1d]/80 border border-white/[0.08] flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="font-semibold text-white flex items-center gap-1.5">
                        {c.direction === "increased" ? <TrendingUp className="w-3.5 h-3.5 text-amber-300" /> : c.direction === "decreased" ? <TrendingDown className="w-3.5 h-3.5 text-cyan-300" /> : <Minus className="w-3.5 h-3.5 text-slate-400" />}
                        <span>{c.test_name}</span>
                        <span className={`px-1.5 py-0.5 rounded border text-[9px] font-mono uppercase ${statusBadge(c.change_status)}`}>
                          {c.change_status.replace("_", " ")}
                        </span>
                      </div>
                      <div className="text-slate-400 font-mono text-[10px] mt-0.5">
                        Ref: {c.reference_range} • {c.previous_report} → {c.latest_report}
                      </div>
                    </div>
                    <div className="text-right font-mono">
                      <div className="text-slate-200">{c.previous_value} → <strong className="text-cyan-300">{c.latest_value}</strong> {c.unit}</div>
                      <div className="text-[10px] text-slate-400">
                        Δ {c.delta > 0 ? `+${c.delta}` : c.delta} ({c.pct_change != null ? `${c.pct_change > 0 ? "+" : ""}${c.pct_change}%` : "n/a"})
                      </div>
                    </div>
                  </div>
                ))
              )
            )}

            {bucket === "consultations" && memory.consultations.map((c: any) => (
              <div key={c.encounter_id} className="p-3 rounded-xl bg-[#060c1d]/80 border border-white/[0.08] space-y-1">
                <div className="flex justify-between gap-2">
                  <span className="font-semibold text-white">{c.chief_complaint || "Consultation"} ({c.status})</span>
                  <span className="text-slate-500 font-mono text-[10px]">{c.date ? new Date(c.date).toLocaleString() : ""}</span>
                </div>
                {c.assessment && <p className="text-slate-300">Assessment: {c.assessment}</p>}
                {c.medications?.length > 0 && <p className="text-emerald-300 font-mono text-[10px]">Meds: {c.medications.join(", ")}</p>}
              </div>
            ))}

            {bucket === "notes" && memory.notes.map((n: any) => (
              <div key={n.id} className="p-3 rounded-xl bg-[#060c1d]/80 border border-white/[0.08] space-y-0.5">
                <div className="flex justify-between gap-2">
                  <span className="font-semibold text-white">v{n.version} ({n.status}) — {n.chief_complaint || "Clinical Note"}</span>
                  <span className="text-slate-500 font-mono text-[10px]">{n.date ? new Date(n.date).toLocaleDateString() : ""}</span>
                </div>
                {n.assessment && <p className="text-slate-300">{n.assessment}</p>}
                {n.follow_up && <p className="text-cyan-300 text-[10px]">Follow-up: {n.follow_up}</p>}
              </div>
            ))}

            {bucket === "reports" && memory.reports.map((r: any) => (
              <div key={r.id} className="p-3 rounded-xl bg-[#060c1d]/80 border border-white/[0.08] space-y-0.5">
                <div className="flex justify-between gap-2">
                  <span className="font-semibold text-white">{r.filename}</span>
                  <span className="text-slate-500 font-mono text-[10px]">{r.tests_count} tests • {r.out_of_range_count} abnormal</span>
                </div>
                {r.simple_summary && <p className="text-slate-300 text-[11px]">{r.simple_summary}</p>}
              </div>
            ))}

            {bucket === "prescriptions" && memory.prescriptions.map((rx: any) => (
              <div key={rx.id} className="p-3 rounded-xl bg-[#060c1d]/80 border border-white/[0.08] space-y-0.5">
                <div className="flex justify-between gap-2">
                  <span className="font-semibold text-white">Prescription v{rx.version} ({rx.status})</span>
                  <span className="text-slate-500 font-mono text-[10px]">{rx.date ? new Date(rx.date).toLocaleDateString() : ""}</span>
                </div>
                <p className="text-emerald-300 font-mono text-[10px]">
                  {rx.items.map((it: any) => `${it.medicine_name} ${it.dose || ""}`.trim()).join(", ") || "No items"}
                </p>
              </div>
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
};
