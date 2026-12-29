import React, { useCallback, useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { API_BASE, api, type Patient } from "../api/client";
import { useAuth } from "../store/authContext";
import { MedicalMemoryPanel } from "./MedicalMemoryPanel";
import {
  Brain,
  Calendar,
  Bell,
  History,
  FileSignature,
  CheckCircle2,
  XCircle,
  Clock,
  Pill,
  FileText,
  FolderOpen,
  Stethoscope,
  ShieldCheck,
  AlertCircle,
  Search,
  ArrowUpDown,
  AlertTriangle,
} from "lucide-react";

type WorkspaceTab = "appointments" | "reminders" | "timeline" | "memory" | "signature";

interface DoctorWorkspacePanelProps {
  recentEncounters: Array<{ id: string; patient_name: string; mrn: string; note_status?: string | null }>;
}

export const DoctorWorkspacePanel: React.FC<DoctorWorkspacePanelProps> = ({
  recentEncounters,
}) => {
  const { user, token } = useAuth();
  const [tab, setTab] = useState<WorkspaceTab>("appointments");
  const [patients, setPatients] = useState<Patient[]>([]);
  const [appointments, setAppointments] = useState<any[]>([]);
  const [reminders, setReminders] = useState<any[]>([]);
  const [timeline, setTimeline] = useState<any>(null);
  const [selectedPatientId, setSelectedPatientId] = useState<string>("");
  const [tlSearch, setTlSearch] = useState<string>("");
  const [tlType, setTlType] = useState<string>("");
  const [tlSort, setTlSort] = useState<"desc" | "asc">("desc");
  const [tlImportantOnly, setTlImportantOnly] = useState<boolean>(false);
  const [tlDateFrom, setTlDateFrom] = useState<string>("");
  const [tlDateTo, setTlDateTo] = useState<string>("");

  // Schedule form
  const [apptPatientId, setApptPatientId] = useState("");
  const [apptDate, setApptDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return d.toISOString().split("T")[0];
  });
  const [apptTime, setApptTime] = useState("11:00");
  const [apptType, setApptType] = useState<"in_person" | "telehealth">("in_person");
  const [apptReason, setApptReason] = useState("");

  // Reminder form
  const [remEncounterId, setRemEncounterId] = useState("");
  const [remText, setRemText] = useState("");
  const [remTimeframe, setRemTimeframe] = useState("In 2 weeks");

  // Digital signature form
  const [sigEncounterId, setSigEncounterId] = useState("");
  const [sigNotes, setSigNotes] = useState<any[]>([]);
  const [sigNoteId, setSigNoteId] = useState("");
  const [typedSig, setTypedSig] = useState(user?.full_name || "");
  const [attestChecked, setAttestChecked] = useState(false);
  const [sigResult, setSigResult] = useState<any>(null);

  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const headers = useCallback(
    () => ({
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    }),
    [token]
  );

  const loadWorkspace = useCallback(async () => {
    if (user?.role !== "doctor") return;
    try {
      const [pts, aRes, rRes] = await Promise.all([
        api.getPatients(),
        fetch(`${API_BASE}/doctor/appointments`, { headers: headers() }),
        fetch(`${API_BASE}/doctor/follow-up-reminders`, { headers: headers() }),
      ]);
      setPatients(pts);
      if (pts.length > 0) {
        setSelectedPatientId((prev) => prev || pts[0].id);
        setApptPatientId((prev) => prev || pts[0].id);
      }
      if (aRes.ok) setAppointments(await aRes.json());
      if (rRes.ok) setReminders(await rRes.json());
    } catch {
      // Non-fatal; dashboard still renders
    }
  }, [headers, user?.role]);

  useEffect(() => {
    if (user?.role !== "doctor") return;
    let active = true;
    queueMicrotask(() => {
      if (active) loadWorkspace();
    });
    return () => {
      active = false;
    };
  }, [loadWorkspace, user?.role]);

  useEffect(() => {
    if (!selectedPatientId || user?.role !== "doctor") return;
    let active = true;
    const params = new URLSearchParams({ sort: tlSort });
    if (tlType) params.set("event_type", tlType);
    if (tlImportantOnly) params.set("important_only", "true");
    if (tlSearch.trim()) params.set("search", tlSearch.trim());
    if (tlDateFrom) params.set("date_from", tlDateFrom);
    if (tlDateTo) params.set("date_to", tlDateTo);

    fetch(`${API_BASE}/doctor/patients/${selectedPatientId}/timeline?${params.toString()}`, { headers: headers() })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (active && data) setTimeline(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [selectedPatientId, tlSort, tlType, tlImportantOnly, tlSearch, tlDateFrom, tlDateTo, headers, user?.role]);

  useEffect(() => {
    if (!sigEncounterId || user?.role !== "doctor") return;
    let active = true;
    fetch(`${API_BASE}/encounters/${sigEncounterId}/notes`, { headers: headers() })
      .then((r) => (r.ok ? r.json() : []))
      .then((notes) => {
        if (!active) return;
        const list = Array.isArray(notes) ? notes : [];
        setSigNotes(list);
        setSigNoteId(list[0]?.id || "");
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [sigEncounterId, headers, user?.role]);

  if (user?.role !== "doctor") return null;

  const scheduleAppointment = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`${API_BASE}/doctor/appointments`, {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({
          patient_id: apptPatientId,
          scheduled_for: new Date(`${apptDate}T${apptTime}:00Z`).toISOString(),
          reason_for_visit: apptReason.trim(),
          visit_type: apptType,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || "Could not schedule appointment.");
      setApptReason("");
      setNotice("Appointment scheduled.");
      await loadWorkspace();
    } catch (err: any) {
      setError(err?.message || "Appointment scheduling failed.");
    }
  };

  const setApptStatus = async (id: string, status: "completed" | "cancelled") => {
    setError(null);
    try {
      const res = await fetch(`${API_BASE}/doctor/appointments/${id}/status`, {
        method: "PATCH",
        headers: headers(),
        body: JSON.stringify({ status }),
      });
      if (!res.ok) throw new Error("Could not update appointment.");
      await loadWorkspace();
    } catch (err: any) {
      setError(err?.message || "Update failed.");
    }
  };

  const createReminder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!remEncounterId) return;
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`${API_BASE}/doctor/follow-up-reminders`, {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({
          encounter_id: remEncounterId,
          instruction: remText.trim(),
          timeframe_text: remTimeframe.trim() || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || "Could not create reminder.");
      setRemText("");
      setNotice("Follow-up reminder added.");
      await loadWorkspace();
    } catch (err: any) {
      setError(err?.message || "Reminder creation failed.");
    }
  };

  const toggleReminder = async (id: string, isCompleted: boolean) => {
    setError(null);
    try {
      const res = await fetch(`${API_BASE}/doctor/follow-up-reminders/${id}`, {
        method: "PATCH",
        headers: headers(),
        body: JSON.stringify({ is_completed: isCompleted }),
      });
      if (!res.ok) throw new Error("Could not update reminder.");
      await loadWorkspace();
    } catch (err: any) {
      setError(err?.message || "Reminder update failed.");
    }
  };

  const handleDigitalSign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sigNoteId) return;
    setError(null);
    setNotice(null);
    setSigResult(null);
    try {
      const res = await fetch(`${API_BASE}/doctor/clinical-notes/${sigNoteId}/sign`, {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({
          typed_signature: typedSig.trim(),
          attestation_confirmed: attestChecked,
          license_number: user.license_number,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || "Digital signature failed.");
      setSigResult(data);
      setNotice("Clinical note approved & digitally signed (HMAC-SHA256).");
    } catch (err: any) {
      setError(err?.message || "Signing failed.");
    }
  };

  const tabList: Array<{ id: WorkspaceTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: "appointments", label: `Appointments (${appointments.length})`, icon: Calendar },
    { id: "reminders", label: `Follow-Up Reminders (${reminders.filter((r) => !r.is_completed).length})`, icon: Bell },
    { id: "timeline", label: "Patient Timeline", icon: History },
    { id: "memory", label: "AI Medical Memory", icon: Brain },
    { id: "signature", label: "Approval & Digital Signature", icon: FileSignature },
  ];

  const eventIcon = (type: string) => {
    if (type === "clinical_note") return <FileText className="w-3.5 h-3.5 text-cyan-400" />;
    if (type === "prescription") return <Pill className="w-3.5 h-3.5 text-emerald-400" />;
    if (type === "document") return <FolderOpen className="w-3.5 h-3.5 text-violet-400" />;
    if (type === "appointment") return <Calendar className="w-3.5 h-3.5 text-amber-400" />;
    if (type === "reminder") return <Bell className="w-3.5 h-3.5 text-pink-400" />;
    if (type === "health_record") return <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />;
    return <Stethoscope className="w-3.5 h-3.5 text-blue-400" />;
  };

  return (
    <div className="glass-panel rounded-2xl p-5 shadow-xl border border-cyan-500/15 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-white/[0.08] pb-3">
        <div>
          <h2 className="type-headline text-white font-bold flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-cyan-400" />
            <span>Doctor Clinical Workspace Tools</span>
          </h2>
          <p className="type-caption text-slate-400 mt-0.5">
            Appointments, follow-up reminders, chronological patient history, and verifiable digital sign-off
          </p>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {tabList.map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 border cursor-pointer transition-all ${
                tab === t.id
                  ? "bg-cyan-600 text-white border-cyan-400/60 shadow-lg shadow-cyan-600/20"
                  : "bg-[#060c1d]/80 text-slate-300 border-white/10 hover:text-white"
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {error && (
        <div className="p-2.5 rounded-xl bg-red-950/60 border border-red-500/40 text-red-200 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="p-2.5 rounded-xl bg-emerald-950/60 border border-emerald-500/40 text-emerald-200 text-xs flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      <AnimatePresence mode="wait">
        <motion.div
          key={tab}
          initial={{ opacity: 0, y: 5 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.15 }}
        >
          {tab === "appointments" && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 text-xs">
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {appointments.length === 0 ? (
                  <p className="text-slate-400">No appointments scheduled yet.</p>
                ) : (
                  appointments.map((a) => (
                    <div key={a.id} className="p-3 rounded-xl bg-[#060c1d]/80 border border-white/[0.08] flex items-center justify-between gap-2">
                      <div>
                        <div className="font-semibold text-white">{a.patient_name} <span className="font-mono text-cyan-400">{a.patient_mrn}</span></div>
                        <div className="text-slate-400">{new Date(a.scheduled_for).toLocaleString()} • {a.visit_type}</div>
                        <div className="text-slate-300 mt-0.5">{a.reason_for_visit}</div>
                      </div>
                      <div className="flex flex-col items-end gap-1 shrink-0">
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-slate-800 text-slate-300">{a.status}</span>
                        {a.status === "scheduled" && (
                          <div className="flex gap-1.5">
                            <button type="button" onClick={() => setApptStatus(a.id, "completed")} className="text-emerald-400 hover:text-emerald-300 cursor-pointer" title="Mark completed">
                              <CheckCircle2 className="w-4 h-4" />
                            </button>
                            <button type="button" onClick={() => setApptStatus(a.id, "cancelled")} className="text-rose-400 hover:text-rose-300 cursor-pointer" title="Cancel">
                              <XCircle className="w-4 h-4" />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>

              <form onSubmit={scheduleAppointment} className="p-4 rounded-xl bg-[#060c1d]/70 border border-white/[0.08] space-y-2.5">
                <div className="font-bold text-white">Schedule Patient Appointment</div>
                <select value={apptPatientId} onChange={(e) => setApptPatientId(e.target.value)} className="w-full bg-[#060c1d] border border-white/10 rounded-xl px-3 py-2 text-white" required>
                  {patients.map((p) => (
                    <option key={p.id} value={p.id}>{p.first_name} {p.last_name} ({p.mrn})</option>
                  ))}
                </select>
                <div className="grid grid-cols-2 gap-2">
                  <input type="date" value={apptDate} onChange={(e) => setApptDate(e.target.value)} className="bg-[#060c1d] border border-white/10 rounded-xl px-3 py-2 text-white" required />
                  <input type="time" value={apptTime} onChange={(e) => setApptTime(e.target.value)} className="bg-[#060c1d] border border-white/10 rounded-xl px-3 py-2 text-white" required />
                </div>
                <select value={apptType} onChange={(e) => setApptType(e.target.value as "in_person" | "telehealth")} className="w-full bg-[#060c1d] border border-white/10 rounded-xl px-3 py-2 text-white">
                  <option value="in_person">In-Person Consultation</option>
                  <option value="telehealth">Telehealth Video</option>
                </select>
                <input type="text" value={apptReason} onChange={(e) => setApptReason(e.target.value)} placeholder="Reason for visit" minLength={3} required className="w-full bg-[#060c1d] border border-white/10 rounded-xl px-3 py-2 text-white" />
                <button type="submit" className="w-full py-2 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-semibold cursor-pointer">
                  Schedule Appointment
                </button>
              </form>
            </div>
          )}

          {tab === "reminders" && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 text-xs">
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {reminders.length === 0 ? (
                  <p className="text-slate-400">No follow-up reminders yet.</p>
                ) : (
                  reminders.map((r) => (
                    <label key={r.id} className="p-3 rounded-xl bg-[#060c1d]/80 border border-white/[0.08] flex items-start gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={r.is_completed}
                        onChange={(e) => toggleReminder(r.id, e.target.checked)}
                        className="mt-0.5 rounded border-slate-600 bg-slate-900 text-cyan-500"
                      />
                      <div className="min-w-0">
                        <div className={`font-semibold ${r.is_completed ? "line-through text-slate-500" : "text-white"}`}>{r.instruction}</div>
                        <div className="text-slate-400 mt-0.5 flex items-center gap-1.5">
                          <span>{r.patient_name} ({r.patient_mrn})</span>
                          {r.timeframe_text && <span className="inline-flex items-center gap-0.5 text-cyan-300"><Clock className="w-3 h-3" /> {r.timeframe_text}</span>}
                        </div>
                      </div>
                    </label>
                  ))
                )}
              </div>

              <form onSubmit={createReminder} className="p-4 rounded-xl bg-[#060c1d]/70 border border-white/[0.08] space-y-2.5">
                <div className="font-bold text-white">Add Follow-Up Reminder</div>
                <select value={remEncounterId} onChange={(e) => setRemEncounterId(e.target.value)} className="w-full bg-[#060c1d] border border-white/10 rounded-xl px-3 py-2 text-white" required>
                  <option value="">Select encounter...</option>
                  {recentEncounters.map((enc) => (
                    <option key={enc.id} value={enc.id}>{enc.patient_name} ({enc.mrn})</option>
                  ))}
                </select>
                <input type="text" value={remText} onChange={(e) => setRemText(e.target.value)} placeholder="e.g. Repeat HbA1c and BP review" minLength={3} required className="w-full bg-[#060c1d] border border-white/10 rounded-xl px-3 py-2 text-white" />
                <input type="text" value={remTimeframe} onChange={(e) => setRemTimeframe(e.target.value)} placeholder="Timeframe (e.g. In 2 weeks)" className="w-full bg-[#060c1d] border border-white/10 rounded-xl px-3 py-2 text-white" />
                <button type="submit" className="w-full py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white font-semibold cursor-pointer">
                  Save Reminder
                </button>
              </form>
            </div>
          )}

          {tab === "timeline" && (
            <div className="space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="text-slate-400 font-semibold">Patient:</label>
                  <select value={selectedPatientId} onChange={(e) => setSelectedPatientId(e.target.value)} className="bg-[#060c1d] border border-white/10 rounded-xl px-3 py-1.5 text-white">
                    {patients.map((p) => (
                      <option key={p.id} value={p.id}>{p.first_name} {p.last_name} ({p.mrn})</option>
                    ))}
                  </select>
                  {timeline?.known_allergies && (
                    <span className="px-2 py-0.5 rounded bg-rose-950/70 border border-rose-500/40 text-rose-300 font-mono text-[11px]">
                      Allergies: {timeline.known_allergies}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-2" />
                    <input
                      type="text"
                      value={tlSearch}
                      onChange={(e) => setTlSearch(e.target.value)}
                      placeholder="Search timeline..."
                      className="pl-8 pr-3 py-1.5 rounded-xl bg-[#060c1d] border border-white/10 text-white text-xs w-48"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setTlImportantOnly((v) => !v)}
                    className={`px-2.5 py-1.5 rounded-xl border font-semibold cursor-pointer ${
                      tlImportantOnly
                        ? "bg-rose-950/70 text-rose-300 border-rose-500/50"
                        : "bg-[#060c1d] text-slate-300 border-white/10"
                    }`}
                  >
                    Important ({timeline?.important_count ?? 0})
                  </button>
                  <button
                    type="button"
                    onClick={() => setTlSort((s) => (s === "desc" ? "asc" : "desc"))}
                    className="px-2.5 py-1.5 rounded-xl bg-[#060c1d] border border-white/10 text-slate-200 font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <ArrowUpDown className="w-3.5 h-3.5 text-cyan-400" />
                    <span>{tlSort === "desc" ? "Newest First" : "Oldest First"}</span>
                  </button>
                  <input
                    type="date"
                    aria-label="Filter timeline from date"
                    value={tlDateFrom}
                    onChange={(e) => setTlDateFrom(e.target.value)}
                    className="px-2 py-1.5 rounded-xl bg-[#060c1d] border border-white/10 text-slate-200 text-xs"
                  />
                  <input
                    type="date"
                    aria-label="Filter timeline to date"
                    value={tlDateTo}
                    onChange={(e) => setTlDateTo(e.target.value)}
                    className="px-2 py-1.5 rounded-xl bg-[#060c1d] border border-white/10 text-slate-200 text-xs"
                  />
                </div>
              </div>

              {/* Record Type Filter Chips */}
              <div className="flex flex-wrap gap-1.5">
                {[
                  { id: "", label: `All (${timeline?.total_events ?? 0})` },
                  { id: "encounter", label: `Consultations (${timeline?.type_counts?.encounter ?? 0})` },
                  { id: "clinical_note", label: `Notes (${timeline?.type_counts?.clinical_note ?? 0})` },
                  { id: "document", label: `Reports (${timeline?.type_counts?.document ?? 0})` },
                  { id: "prescription", label: `Prescriptions (${timeline?.type_counts?.prescription ?? 0})` },
                  { id: "appointment", label: `Appointments (${timeline?.type_counts?.appointment ?? 0})` },
                  { id: "reminder", label: `Reminders (${timeline?.type_counts?.reminder ?? 0})` },
                  { id: "health_record", label: `Health Records (${timeline?.type_counts?.health_record ?? 0})` },
                ].map((chip) => (
                  <button
                    key={chip.id || "all"}
                    type="button"
                    onClick={() => setTlType(chip.id)}
                    className={`px-2.5 py-1 rounded-full text-[10px] font-semibold border cursor-pointer transition-colors ${
                      tlType === chip.id
                        ? "bg-cyan-600/80 text-white border-cyan-400/60"
                        : "bg-[#060c1d] text-slate-400 border-white/10 hover:text-white"
                    }`}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>

              <div className="space-y-2 border-l-2 border-cyan-500/30 pl-4 ml-1 max-h-80 overflow-y-auto">
                {!timeline || timeline.events.length === 0 ? (
                  <p className="text-slate-400">No matching timeline events found for this patient.</p>
                ) : (
                  timeline.events.map((ev: any) => (
                    <div
                      key={`${ev.type}-${ev.id}`}
                      className={`relative p-3 rounded-xl bg-[#060c1d]/80 border ${
                        ev.type === "health_record"
                          ? "border-rose-500/40"
                          : ev.important
                          ? "border-cyan-500/25"
                          : "border-white/[0.08]"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-white flex items-center gap-1.5">
                          {eventIcon(ev.type)}
                          {ev.title}
                          {ev.signed && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-950/60 border border-emerald-500/30 text-emerald-300 font-mono">SIGNED</span>
                          )}
                          {ev.important && (
                            <span className="text-[10px] px-1.5 py-0.5 rounded bg-rose-950/50 border border-rose-500/30 text-rose-300 font-mono">KEY</span>
                          )}
                        </span>
                        <span className="text-slate-500 font-mono text-[10px]">
                          {ev.timestamp ? new Date(ev.timestamp).toLocaleString() : ""}
                        </span>
                      </div>
                      <p className="text-slate-400 mt-1">{ev.detail}</p>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {tab === "memory" && (
            <MedicalMemoryPanel
              patients={patients}
              selectedPatientId={selectedPatientId}
              onSelectPatient={setSelectedPatientId}
              headers={headers}
            />
          )}

          {tab === "signature" && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 text-xs">
              <form onSubmit={handleDigitalSign} className="space-y-3 p-4 rounded-xl bg-[#060c1d]/70 border border-white/[0.08]">
                <div className="font-bold text-white">Approve & Digitally Sign Clinical Note</div>
                <select value={sigEncounterId} onChange={(e) => setSigEncounterId(e.target.value)} className="w-full bg-[#060c1d] border border-white/10 rounded-xl px-3 py-2 text-white" required>
                  <option value="">Select encounter...</option>
                  {recentEncounters.map((enc) => (
                    <option key={enc.id} value={enc.id}>{enc.patient_name} ({enc.mrn})</option>
                  ))}
                </select>
                <select value={sigNoteId} onChange={(e) => setSigNoteId(e.target.value)} className="w-full bg-[#060c1d] border border-white/10 rounded-xl px-3 py-2 text-white" required>
                  <option value="">Select clinical note version...</option>
                  {sigNotes.map((n) => (
                    <option key={n.id} value={n.id}>v{n.version} — {n.status} ({n.chief_complaint || "SOAP Note"})</option>
                  ))}
                </select>
                <input type="text" value={typedSig} onChange={(e) => setTypedSig(e.target.value)} placeholder="Type full name as digital signature" minLength={2} required className="w-full bg-[#060c1d] border border-white/10 rounded-xl px-3 py-2 text-white font-serif italic text-sm" />
                <label className="flex items-start gap-2 text-slate-300 cursor-pointer">
                  <input type="checkbox" checked={attestChecked} onChange={(e) => setAttestChecked(e.target.checked)} required className="mt-0.5 rounded border-slate-600 bg-slate-900 text-emerald-500" />
                  <span>I attest that I have reviewed this AI-drafted note and approve it as part of the official patient record.</span>
                </label>
                <button type="submit" disabled={!sigNoteId || !attestChecked} className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer disabled:opacity-50">
                  Approve & Apply Digital Signature
                </button>
              </form>

              <div className="p-4 rounded-xl bg-[#060c1d]/70 border border-white/[0.08] space-y-2">
                <div className="font-bold text-white">Signature Verification Receipt</div>
                {sigResult ? (
                  <div className="space-y-1.5 font-mono text-[11px] break-all">
                    <div className="text-emerald-300 font-semibold">STATUS: {sigResult.status.toUpperCase()} &amp; DIGITALLY SIGNED</div>
                    <div className="text-slate-300">Signer: {sigResult.digital_signature?.signed_by_name}</div>
                    <div className="text-slate-300">License: {sigResult.digital_signature?.license_number || "N/A"}</div>
                    <div className="text-slate-400">SHA-256: {sigResult.integrity_hash}</div>
                    <div className="text-cyan-400">HMAC-SHA256: {sigResult.digital_signature?.signature_hmac}</div>
                    <div className="text-slate-500">Signed At: {sigResult.digital_signature?.signed_at}</div>
                  </div>
                ) : (
                  <p className="text-slate-400">
                    Select an encounter and note version to apply a tamper-evident SHA-256 integrity hash and HMAC-SHA256 physician attestation signature.
                  </p>
                )}
              </div>
            </div>
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  );
};
