import React, { useCallback, useEffect, useState } from "react";
import { API_BASE, type DoctorOption } from "../api/client";
import {
  Upload,
  Download,
  Sparkles,
  Bell,
  MessageSquare,
  Users,
  Send,
  Pill,
  Calendar,
  ShieldCheck,
  AlertCircle,
  CheckCircle2,
} from "lucide-react";

interface BaseProps {
  token: string;
  doctors: DoctorOption[];
}

export const PatientReportsPanel: React.FC<
  BaseProps & { reports: any[]; onRefresh: () => void }
> = ({ token, reports, onRefresh }) => {
  const [uploading, setUploading] = useState(false);
  const [explanation, setExplanation] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setUploading(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch(`${API_BASE}/patient-portal/reports/upload`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: form,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || "Upload failed.");
      onRefresh();
    } catch (err: any) {
      setError(err?.message || "Could not upload medical report.");
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  };

  const handleDownload = async (docId: string, filename: string) => {
    setError(null);
    try {
      const res = await fetch(`${API_BASE}/patient-portal/reports/${docId}/download`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error("Download failed.");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: any) {
      setError(err?.message || "Could not download report.");
    }
  };

  const handleExplain = async (docId: string) => {
    setError(null);
    setExplanation(null);
    try {
      const res = await fetch(`${API_BASE}/patient-portal/reports/${docId}/explain`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || "Explanation failed.");
      setExplanation(data);
    } catch (err: any) {
      setError(err?.message || "Could not explain document.");
    }
  };

  return (
    <div className="space-y-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-sm font-bold text-white">Uploaded Medical Reports</h2>
        <label className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold inline-flex items-center gap-1.5 cursor-pointer">
          <Upload className="w-3.5 h-3.5" />
          <span>{uploading ? "Uploading..." : "Upload Report"}</span>
          <input
            type="file"
            accept=".pdf,.png,.jpg,.jpeg,.webp,.tiff"
            className="sr-only"
            onChange={handleUpload}
            disabled={uploading}
          />
        </label>
      </div>

      {error && (
        <div className="p-2.5 rounded-xl bg-red-950/60 border border-red-500/40 text-red-200 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {explanation && (
        <div className="p-4 rounded-xl bg-cyan-950/35 border border-cyan-500/30 space-y-2">
          <div className="font-bold text-cyan-300 flex items-center gap-1.5">
            <Sparkles className="w-4 h-4" />
            <span>AI Plain-Language Explanation: {explanation.filename}</span>
          </div>
          <p className="text-slate-200">{explanation.overview}</p>
          <ul className="space-y-1 text-slate-300">
            {(explanation.key_points || []).map((pt: string, idx: number) => (
              <li key={idx}>• {pt}</li>
            ))}
          </ul>
          <p className="text-[11px] text-amber-300 pt-1">{explanation.disclaimer}</p>
        </div>
      )}

      {reports.length === 0 ? (
        <p className="text-slate-400">No medical reports uploaded yet. Upload a PDF or scan above.</p>
      ) : (
        <div className="space-y-2.5">
          {reports.map((r: any) => (
            <div key={r.id} className="p-4 rounded-xl bg-[#060c1d]/80 border border-white/[0.08] flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="font-semibold text-white">{r.filename}</div>
                <p className="text-slate-400 mt-0.5">{r.summary}</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleExplain(r.id)}
                  className="px-3 py-1.5 rounded-lg bg-cyan-950/70 hover:bg-cyan-900 border border-cyan-500/30 text-cyan-300 font-semibold flex items-center gap-1 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" /> Explain with AI
                </button>
                <button
                  type="button"
                  onClick={() => handleDownload(r.id, r.filename)}
                  className="px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-slate-200 font-semibold flex items-center gap-1 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" /> Download
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const PatientRemindersPanel: React.FC<{ token: string }> = ({ token }) => {
  const [data, setData] = useState<any>(null);

  useEffect(() => {
    let active = true;
    fetch(`${API_BASE}/patient-portal/reminders`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (active && d) setData(d);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [token]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
      <div className="p-4 rounded-xl bg-[#060c1d]/80 border border-white/[0.08] space-y-2">
        <div className="font-bold text-emerald-300 flex items-center gap-1.5"><Pill className="w-4 h-4" /> Medicine Reminders</div>
        {!data?.medicine_reminders?.length ? (
          <p className="text-slate-400">No active approved medications.</p>
        ) : (
          data.medicine_reminders.map((m: any) => (
            <div key={m.id} className="p-2.5 rounded-lg bg-black/30 border border-white/[0.05]">
              <div className="font-semibold text-white">{m.medicine_name} {m.dose || ""}</div>
              <div className="text-slate-400">{m.frequency} {m.duration ? `• ${m.duration}` : ""}</div>
            </div>
          ))
        )}
      </div>
      <div className="p-4 rounded-xl bg-[#060c1d]/80 border border-white/[0.08] space-y-2">
        <div className="font-bold text-cyan-300 flex items-center gap-1.5"><Calendar className="w-4 h-4" /> Upcoming Appointments</div>
        {!data?.appointment_reminders?.length ? (
          <p className="text-slate-400">No upcoming appointments.</p>
        ) : (
          data.appointment_reminders.map((a: any) => (
            <div key={a.id} className="p-2.5 rounded-lg bg-black/30 border border-white/[0.05]">
              <div className="font-semibold text-white">{a.doctor_name}</div>
              <div className="text-slate-400">{new Date(a.scheduled_for).toLocaleString()}</div>
            </div>
          ))
        )}
      </div>
      <div className="p-4 rounded-xl bg-[#060c1d]/80 border border-white/[0.08] space-y-2">
        <div className="font-bold text-violet-300 flex items-center gap-1.5"><Bell className="w-4 h-4" /> Follow-Up Care</div>
        {!data?.follow_up_reminders?.length ? (
          <p className="text-slate-400">No pending follow-up instructions.</p>
        ) : (
          data.follow_up_reminders.map((f: any) => (
            <div key={f.id} className="p-2.5 rounded-lg bg-black/30 border border-white/[0.05]">
              <div className="font-semibold text-white">{f.instruction}</div>
              {f.timeframe_text && <div className="text-slate-400">{f.timeframe_text}</div>}
            </div>
          ))
        )}
      </div>
    </div>
  );
};

export const PatientMessagesPanel: React.FC<BaseProps> = ({ token, doctors }) => {
  const [messages, setMessages] = useState<any[]>([]);
  const [doctorId, setDoctorId] = useState(doctors[0]?.id || "");
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);

  const loadMessages = useCallback(async () => {
    const res = await fetch(`${API_BASE}/patient-portal/messages`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok) setMessages(await res.json());
  }, [token]);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) loadMessages().catch(() => {});
    });
    return () => {
      active = false;
    };
  }, [loadMessages]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!body.trim() || !doctorId) return;
    setError(null);
    try {
      const res = await fetch(`${API_BASE}/patient-portal/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ doctor_id: doctorId, body: body.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || "Could not send message.");
      setBody("");
      await loadMessages();
    } catch (err: any) {
      setError(err?.message || "Send failed.");
    }
  };

  return (
    <div className="space-y-4 text-xs">
      <h2 className="text-sm font-bold text-white flex items-center gap-2">
        <MessageSquare className="w-4 h-4 text-emerald-400" />
        <span>Secure Doctor-Patient Messaging</span>
      </h2>
      {error && <div className="text-red-300">{error}</div>}
      <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
        {messages.length === 0 ? (
          <p className="text-slate-400">No messages yet. Start a secure conversation with your doctor.</p>
        ) : (
          messages.map((m) => (
            <div
              key={m.id}
              className={`p-3 rounded-xl border ${
                m.sender_role === "patient"
                  ? "bg-emerald-950/40 border-emerald-500/30 ml-8"
                  : "bg-[#060c1d]/80 border-white/[0.08] mr-8"
              }`}
            >
              <div className="flex justify-between text-[10px] text-slate-400 mb-1">
                <span className="font-semibold text-white">
                  {m.sender_role === "patient" ? "You" : m.doctor_name}
                </span>
                <span>{m.created_at ? new Date(m.created_at).toLocaleString() : ""}</span>
              </div>
              <p className="text-slate-200">{m.body}</p>
            </div>
          ))
        )}
      </div>
      <form onSubmit={handleSend} className="flex flex-col sm:flex-row gap-2">
        <select value={doctorId} onChange={(e) => setDoctorId(e.target.value)} className="bg-[#060c1d] border border-white/10 rounded-xl px-3 py-2 text-white sm:w-56" required>
          {doctors.map((d) => (
            <option key={d.id} value={d.id}>{d.full_name}</option>
          ))}
        </select>
        <input type="text" value={body} onChange={(e) => setBody(e.target.value)} placeholder="Write a message to your doctor..." required className="flex-1 bg-[#060c1d] border border-white/10 rounded-xl px-3 py-2 text-white" />
        <button type="submit" className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer">
          <Send className="w-3.5 h-3.5" /> Send
        </button>
      </form>
    </div>
  );
};

export const PatientFamilyPanel: React.FC<{ token: string }> = ({ token }) => {
  const [members, setMembers] = useState<any[]>([]);
  const [fullName, setFullName] = useState("");
  const [rel, setRel] = useState("Spouse");
  const [dob, setDob] = useState("");
  const [consent, setConsent] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const loadMembers = useCallback(async () => {
    const res = await fetch(`${API_BASE}/patient-portal/family-members`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok) setMembers(await res.json());
  }, [token]);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) loadMembers().catch(() => {});
    });
    return () => {
      active = false;
    };
  }, [loadMembers]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    const res = await fetch(`${API_BASE}/patient-portal/family-members`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        full_name: fullName.trim(),
        relationship_type: rel,
        date_of_birth: dob,
        consent_granted: consent,
      }),
    });
    if (res.ok) {
      setFullName("");
      setDob("");
      setConsent(false);
      setNotice("Family member profile saved.");
      await loadMembers();
    }
  };

  const setConsentStatus = async (id: string, consentStatus: "granted" | "revoked") => {
    const res = await fetch(`${API_BASE}/patient-portal/family-members/${id}/consent`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ consent_status: consentStatus }),
    });
    if (res.ok) await loadMembers();
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 text-xs">
      <div className="space-y-2.5">
        <h2 className="text-sm font-bold text-white flex items-center gap-2">
          <Users className="w-4 h-4 text-emerald-400" />
          <span>Family Member Profiles</span>
        </h2>
        {notice && (
          <div className="p-2 rounded-lg bg-emerald-950/60 border border-emerald-500/40 text-emerald-200 flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5" /> {notice}
          </div>
        )}
        {members.length === 0 ? (
          <p className="text-slate-400">No family members linked yet.</p>
        ) : (
          members.map((m) => (
            <div key={m.id} className="p-3.5 rounded-xl bg-[#060c1d]/80 border border-white/[0.08] flex items-center justify-between gap-2">
              <div>
                <div className="font-semibold text-white">{m.full_name} <span className="text-slate-400 font-normal">({m.relationship_type})</span></div>
                <div className="text-slate-400">DOB: {m.date_of_birth} • Consent: <strong className={m.consent_status === "granted" ? "text-emerald-300" : m.consent_status === "revoked" ? "text-rose-300" : "text-amber-300"}>{m.consent_status}</strong></div>
              </div>
              <div className="flex gap-1.5">
                {m.consent_status !== "granted" && (
                  <button type="button" onClick={() => setConsentStatus(m.id, "granted")} className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-semibold cursor-pointer">Grant</button>
                )}
                {m.consent_status === "granted" && (
                  <button type="button" onClick={() => setConsentStatus(m.id, "revoked")} className="px-2.5 py-1 rounded-lg bg-rose-950/70 border border-rose-500/40 text-rose-200 font-semibold cursor-pointer">Revoke</button>
                )}
              </div>
            </div>
          ))
        )}
      </div>

      <form onSubmit={handleAdd} className="p-4 rounded-xl bg-[#060c1d]/70 border border-white/[0.08] space-y-2.5">
        <div className="font-bold text-white flex items-center gap-1.5"><ShieldCheck className="w-4 h-4 text-emerald-400" /> Add Family Member (With Consent)</div>
        <input type="text" value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Full name" required className="w-full bg-[#060c1d] border border-white/10 rounded-xl px-3 py-2 text-white" />
        <div className="grid grid-cols-2 gap-2">
          <select value={rel} onChange={(e) => setRel(e.target.value)} className="bg-[#060c1d] border border-white/10 rounded-xl px-3 py-2 text-white">
            <option>Spouse</option>
            <option>Child</option>
            <option>Parent</option>
            <option>Sibling</option>
            <option>Other Dependent</option>
          </select>
          <input type="date" value={dob} onChange={(e) => setDob(e.target.value)} required className="bg-[#060c1d] border border-white/10 rounded-xl px-3 py-2 text-white" />
        </div>
        <label className="flex items-start gap-2 text-slate-300 cursor-pointer">
          <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5 rounded border-slate-600 bg-slate-900 text-emerald-500" />
          <span>Explicit consent granted to link and manage this dependent&apos;s care profile.</span>
        </label>
        <button type="submit" className="w-full py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer">Save Family Profile</button>
      </form>
    </div>
  );
};
