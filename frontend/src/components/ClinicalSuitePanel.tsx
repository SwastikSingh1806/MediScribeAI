import React, { useCallback, useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { API_BASE, api, type Patient } from "../api/client";
import { useAuth } from "../store/authContext";
import { GlassSkeletonGrid } from "./PortalLoadingSkeleton";
import {
  Activity,
  AlertTriangle,
  Bell,
  CheckCircle2,
  Languages,
  ShieldAlert,
  TrendingUp,
  Send,
  Sparkles,
} from "lucide-react";

type SuiteTab = "productivity" | "comparison" | "translator" | "review";

interface ClinicalSuitePanelProps {
  recentEncounters: Array<{ id: string; patient_name: string; mrn: string }>;
}

function TrendSparkline({
  points,
  refLow,
  refHigh,
}: {
  points: Array<{ value: number; is_out_of_range: boolean }>;
  refLow?: number | null;
  refHigh?: number | null;
}) {
  if (!points || points.length === 0) return null;
  const values = points.map((p) => p.value);
  if (typeof refLow === "number") values.push(refLow);
  if (typeof refHigh === "number") values.push(refHigh);
  const minV = Math.min(...values);
  const maxV = Math.max(...values);
  const span = Math.max(0.001, maxV - minV);
  const w = 160;
  const h = 40;
  const coords = points.map((p, i) => {
    const x = points.length === 1 ? w / 2 : (i / (points.length - 1)) * (w - 16) + 8;
    const y = h - 6 - ((p.value - minV) / span) * (h - 12);
    return { x, y, out: p.is_out_of_range, val: p.value };
  });
  const lineD = coords.map((c, i) => `${i === 0 ? "M" : "L"} ${c.x} ${c.y}`).join(" ");
  const yFor = (v: number) => h - 6 - ((v - minV) / span) * (h - 12);

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-40 h-10 shrink-0" role="img" aria-label="Lab value trend chart">
      {typeof refLow === "number" && typeof refHigh === "number" && (
        <rect
          x={0}
          y={yFor(refHigh)}
          width={w}
          height={Math.max(2, yFor(refLow) - yFor(refHigh))}
          fill="rgba(16, 185, 129, 0.12)"
        />
      )}
      <path d={lineD} fill="none" stroke="rgba(56, 189, 248, 0.85)" strokeWidth="2" />
      {coords.map((c, i) => (
        <circle key={i} cx={c.x} cy={c.y} r="3" fill={c.out ? "#fb7185" : "#34d399"} />
      ))}
    </svg>
  );
}

export const ClinicalSuitePanel: React.FC<ClinicalSuitePanelProps> = ({ recentEncounters }) => {
  const { user, token } = useAuth();
  const [tab, setTab] = useState<SuiteTab>("productivity");
  const [patients, setPatients] = useState<Patient[]>([]);
  const [selectedPatientId, setSelectedPatientId] = useState("");
  const [selectedEncounterId, setSelectedEncounterId] = useState("");
  const [productivity, setProductivity] = useState<any>(null);
  const [comparison, setComparison] = useState<any>(null);
  const [reviewAlerts, setReviewAlerts] = useState<any>(null);
  const [reviewNote, setReviewNote] = useState("");

  // Translator
  const [trText, setTrText] = useState("HbA1c elevated; monitor creatinine and hypertension.");
  const [trLang, setTrLang] = useState<"en" | "hi" | "kn">("en");
  const [trResult, setTrResult] = useState<any>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const headers = useCallback(
    () => ({
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    }),
    [token]
  );

  const loadProductivity = useCallback(async () => {
    if (user?.role !== "doctor") return;
    try {
      const [pts, prodRes] = await Promise.all([
        api.getPatients(),
        fetch(`${API_BASE}/clinical-suite/productivity-summary`, { headers: headers() }),
      ]);
      setPatients(pts);
      if (pts.length > 0) setSelectedPatientId((prev) => prev || pts[0].id);
      if (recentEncounters.length > 0) setSelectedEncounterId((prev) => prev || recentEncounters[0].id);
      if (prodRes.ok) setProductivity(await prodRes.json());
    } catch {
      // Non-fatal
    }
  }, [headers, user?.role, recentEncounters]);

  useEffect(() => {
    if (user?.role !== "doctor") return;
    let active = true;
    queueMicrotask(() => {
      if (active) loadProductivity();
    });
    return () => {
      active = false;
    };
  }, [loadProductivity, user?.role]);

  useEffect(() => {
    if (tab !== "comparison" || !selectedPatientId || user?.role !== "doctor") return;
    let active = true;
    fetch(`${API_BASE}/clinical-suite/patients/${selectedPatientId}/report-comparison`, { headers: headers() })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (active && d) setComparison(d);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [tab, selectedPatientId, headers, user?.role]);

  useEffect(() => {
    if (tab !== "review" || !selectedEncounterId || user?.role !== "doctor") return;
    let active = true;
    fetch(`${API_BASE}/clinical-suite/encounters/${selectedEncounterId}/review-alerts`, { headers: headers() })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (active && d) setReviewAlerts(d);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [tab, selectedEncounterId, headers, user?.role]);

  if (user?.role !== "doctor") return null;

  const notifyPatient = async (reminderId: string) => {
    setError(null);
    setNotice(null);
    const res = await fetch(`${API_BASE}/clinical-suite/follow-up-reminders/${reminderId}/notify`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({}),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(data.detail || "Could not send reminder.");
      return;
    }
    setNotice(data.external_sms_email_note || "In-app notification sent.");
  };

  const submitComparisonReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPatientId || reviewNote.trim().length < 3) return;
    setError(null);
    setNotice(null);
    const res = await fetch(`${API_BASE}/clinical-suite/patients/${selectedPatientId}/report-comparison/review`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ doctor_notes: reviewNote.trim() }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(data.detail || "Review save failed.");
      return;
    }
    setReviewNote("");
    setNotice(`Comparison reviewed by ${data.reviewed_by} and audit-logged.`);
  };

  const runTranslate = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`${API_BASE}/clinical-suite/translate`, {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({ text: trText, language: trLang, use_llm: true }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || "Translation failed.");
      setTrResult(data);
    } catch (err: any) {
      setError(err?.message || "Translation failed.");
    } finally {
      setBusy(false);
    }
  };

  const tabs: Array<{ id: SuiteTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: "productivity", label: "Productivity & Missed Follow-Ups", icon: Activity },
    { id: "comparison", label: "Report Comparison", icon: TrendingUp },
    { id: "translator", label: "Patient Translator (EN/HI/KN)", icon: Languages },
    { id: "review", label: "Smart Review Queue", icon: ShieldAlert },
  ];

  return (
    <div className="glass-panel rounded-2xl p-5 border border-violet-500/20 space-y-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] pb-3">
        <div>
          <h2 className="type-headline text-white font-bold flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-violet-300" />
            <span>MediScribe AI Intelligence Suite</span>
          </h2>
          <p className="type-caption text-slate-400 mt-0.5">
            Daily productivity, multi-report lab trends, patient-friendly EN/HI/KN translator, and explainable review suggestions
          </p>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {tabs.map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3 py-1.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
                tab === t.id
                  ? "bg-violet-600 text-white border-violet-400/60 shadow-lg shadow-violet-600/20"
                  : "bg-[#060c1d]/80 text-slate-300 border-white/10 hover:text-white"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {error && <div className="p-2.5 rounded-xl bg-red-950/60 border border-red-500/40 text-red-200">{error}</div>}
      {notice && <div className="p-2.5 rounded-xl bg-emerald-950/60 border border-emerald-500/40 text-emerald-200">{notice}</div>}

      <AnimatePresence mode="wait">
        <motion.div
          key={tab}
          initial={{ opacity: 0, y: 5 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.15 }}
        >
          {tab === "productivity" && (
            !productivity ? (
              <GlassSkeletonGrid cards={4} label="Loading productivity summary" />
            ) : (
              <div className="space-y-4">
                <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
                  <div className="p-3 rounded-xl bg-[#060c1d]/80 border border-white/[0.08]"><span className="text-slate-400 block">Today&apos;s Consults</span><span className="text-xl font-bold text-white font-mono">{productivity.today_consultations}</span></div>
                  <div className="p-3 rounded-xl bg-[#060c1d]/80 border border-white/[0.08]"><span className="text-slate-400 block">Pending Draft Notes</span><span className="text-xl font-bold text-amber-300 font-mono">{productivity.pending_draft_notes}</span></div>
                  <div className="p-3 rounded-xl bg-[#060c1d]/80 border border-white/[0.08]"><span className="text-slate-400 block">Pending Draft Rx</span><span className="text-xl font-bold text-cyan-300 font-mono">{productivity.pending_draft_prescriptions}</span></div>
                  <div className="p-3 rounded-xl bg-[#060c1d]/80 border border-white/[0.08]"><span className="text-slate-400 block">Upcoming Appts</span><span className="text-xl font-bold text-emerald-300 font-mono">{productivity.upcoming_appointments}</span></div>
                  <div className="p-3 rounded-xl bg-[#060c1d]/80 border border-white/[0.08]"><span className="text-slate-400 block">Daily Activity</span><span className="text-xl font-bold text-violet-300 font-mono">{productivity.daily_activity_count}</span></div>
                </div>
                <div className="p-3.5 rounded-xl bg-[#060c1d]/80 border border-white/[0.08] space-y-2">
                  <div className="font-semibold text-white flex items-center gap-1.5">
                    <Bell className="w-3.5 h-3.5 text-rose-400" />
                    <span>Missed Follow-Ups ({productivity.missed_follow_ups_count})</span>
                    <span className="text-[10px] text-slate-500 font-normal ml-auto">
                      Pending: {productivity.pending_follow_ups} • Completed: {productivity.completed_follow_ups}
                    </span>
                  </div>
                  {productivity.missed_follow_ups?.length === 0 ? (
                    <div className="text-emerald-300 flex items-center gap-1.5 text-[11px]">
                      <CheckCircle2 className="w-3.5 h-3.5" /> No overdue follow-ups.
                    </div>
                  ) : (
                    productivity.missed_follow_ups.map((m: any) => (
                      <div key={m.id} className="p-2.5 rounded-lg bg-rose-950/25 border border-rose-500/25 flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="font-semibold text-white">{m.patient_name}</div>
                          <div className="text-slate-300 text-[11px]">{m.instruction}</div>
                        </div>
                        <button
                          type="button"
                          onClick={() => notifyPatient(m.id)}
                          className="px-2.5 py-1 rounded-lg bg-cyan-700 hover:bg-cyan-600 text-white font-semibold flex items-center gap-1 cursor-pointer"
                        >
                          <Send className="w-3 h-3" /> Notify Patient
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )
          )}

          {tab === "comparison" && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-slate-400 font-semibold">Patient:</span>
                <select value={selectedPatientId} onChange={(e) => setSelectedPatientId(e.target.value)} className="bg-[#060c1d] border border-white/10 rounded-xl px-3 py-1.5 text-white">
                  {patients.map((p) => (
                    <option key={p.id} value={p.id}>{p.first_name} {p.last_name} ({p.mrn})</option>
                  ))}
                </select>
              </div>
              {comparison?.trends?.length ? (
                <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                  {comparison.trends.map((tr: any) => (
                    <div key={tr.test_name} className={`p-3 rounded-xl bg-[#060c1d]/80 border flex flex-wrap items-center justify-between gap-3 ${tr.is_out_of_range ? "border-rose-500/35" : "border-white/[0.08]"}`}>
                      <div className="min-w-[200px] flex-1">
                        <div className="font-semibold text-white">{tr.test_name} <span className="font-mono text-[10px] text-cyan-300">({tr.latest_value} {tr.unit} • {tr.latest_flag})</span></div>
                        <p className="text-[11px] text-slate-400 mt-0.5">{tr.explanation}</p>
                      </div>
                      <TrendSparkline points={tr.points} refLow={tr.reference_low} refHigh={tr.reference_high} />
                    </div>
                  ))}
                </div>
              ) : (
                <div className="p-3 rounded-xl bg-[#060c1d]/70 border border-white/[0.08] text-slate-400">
                  No parsed multi-report lab trends available yet for this patient.
                </div>
              )}
              <form onSubmit={submitComparisonReview} className="flex flex-wrap gap-2 pt-2 border-t border-white/[0.08]">
                <input type="text" value={reviewNote} onChange={(e) => setReviewNote(e.target.value)} placeholder="Doctor review note on report comparison..." minLength={3} required className="flex-1 min-w-[200px] bg-[#060c1d] border border-white/10 rounded-xl px-3 py-1.5 text-white" />
                <button type="submit" className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer">
                  Save Review
                </button>
              </form>
            </div>
          )}

          {tab === "translator" && (
            <div className="space-y-3">
              <form onSubmit={runTranslate} className="space-y-2.5">
                <textarea rows={3} value={trText} onChange={(e) => setTrText(e.target.value)} required className="w-full bg-[#060c1d] border border-white/15 rounded-xl p-3 text-white" placeholder="Paste medical report text or doctor-approved instructions..." />
                <div className="flex flex-wrap items-center gap-2">
                  <select value={trLang} onChange={(e) => setTrLang(e.target.value as "en" | "hi" | "kn")} className="bg-[#060c1d] border border-white/15 rounded-xl px-3 py-1.5 text-white font-semibold">
                    <option value="en">English</option>
                    <option value="hi">हिन्दी (Hindi)</option>
                    <option value="kn">ಕನ್ನಡ (Kannada)</option>
                  </select>
                  <button type="submit" disabled={busy} className="px-4 py-1.5 rounded-xl btn-medical-primary text-white font-semibold cursor-pointer disabled:opacity-50">
                    {busy ? "Simplifying..." : "Simplify & Translate"}
                  </button>
                </div>
              </form>
              {trResult && (
                <div className="p-3.5 rounded-xl bg-[#060c1d]/80 border border-cyan-500/30 space-y-2">
                  <div className="whitespace-pre-line text-slate-100 leading-relaxed">{trResult.simplified_text}</div>
                  <p className="text-[10px] text-amber-300 bg-amber-950/35 border border-amber-800/50 rounded-lg p-2">
                    {trResult.warning}
                  </p>
                </div>
              )}
            </div>
          )}

          {tab === "review" && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-slate-400 font-semibold">Encounter:</span>
                <select value={selectedEncounterId} onChange={(e) => setSelectedEncounterId(e.target.value)} className="bg-[#060c1d] border border-white/10 rounded-xl px-3 py-1.5 text-white">
                  {recentEncounters.map((enc) => (
                    <option key={enc.id} value={enc.id}>{enc.patient_name} ({enc.mrn})</option>
                  ))}
                </select>
              </div>
              {reviewAlerts && (
                <div className="space-y-2">
                  <p className="text-[10px] text-amber-300 bg-amber-950/35 border border-amber-800/50 rounded-lg p-2">
                    {reviewAlerts.disclaimer}
                  </p>
                  {reviewAlerts.alerts?.length === 0 ? (
                    <div className="p-3 rounded-xl bg-emerald-950/30 border border-emerald-500/25 text-emerald-300 flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4" /> No review suggestions flagged for this encounter.
                    </div>
                  ) : (
                    reviewAlerts.alerts.map((al: any, i: number) => (
                      <div key={i} className="p-2.5 rounded-xl bg-[#060c1d]/80 border border-amber-500/30 flex items-start gap-2">
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-300 mt-0.5 shrink-0" />
                        <div>
                          <span className="font-mono text-[10px] uppercase text-amber-300 mr-1.5">{al.category.replace(/_/g, " ")}</span>
                          <span className="text-slate-200">{al.suggestion}</span>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  );
};
