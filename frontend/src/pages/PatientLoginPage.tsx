import React, { useState, useCallback, useEffect } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  API_BASE,
  type PatientInfoSummary,
  type PatientPortalRecordsResponse,
  type DoctorOption,
} from "../api/client";
import {
  PatientReportsPanel,
  PatientRemindersPanel,
  PatientMessagesPanel,
  PatientFamilyPanel,
} from "../components/PatientAssistantPanels";
import {
  UserRound,
  MessageSquare,
  Users,
  Download,
  ArrowLeft,
  ArrowRight,
  Calendar,
  Hash,
  Mail,
  Lock,
  Eye,
  EyeOff,
  ShieldAlert,
  ShieldCheck,
  FileText,
  Pill,
  LogOut,
  Clock,
  Bell,
  Settings,
  Stethoscope,
  ClipboardList,
  FolderOpen,
  UserPlus,
  CheckCircle2,
} from "lucide-react";

interface PatientLoginPageProps {
  onBack: () => void;
  initialAuthMode?: AuthMode;
  onAuthModeChange?: (mode: AuthMode) => void;
  onAuthenticated?: () => void;
  onSignOut?: () => void;
}

type AuthMode = "password" | "mrn" | "register" | "forgot";
type DashTab =
  | "profile"
  | "history"
  | "prescriptions"
  | "consultations"
  | "appointments"
  | "reminders"
  | "messages"
  | "family"
  | "doctors"
  | "reports"
  | "notifications"
  | "settings";

export const PatientLoginPage: React.FC<PatientLoginPageProps> = ({
  onBack,
  initialAuthMode = "password",
  onAuthModeChange,
  onAuthenticated,
  onSignOut,
}) => {
  const [authMode, setAuthModeState] = useState<AuthMode>(initialAuthMode);
  const setAuthMode = (next: AuthMode) => {
    setAuthModeState(next);
    onAuthModeChange?.(next);
  };
  const [patientToken, setPatientToken] = useState<string | null>(() =>
    localStorage.getItem("mediscribe_patient_token") ||
    sessionStorage.getItem("mediscribe_patient_token")
  );
  const [patient, setPatient] = useState<PatientInfoSummary | null>(() => {
    const raw =
      localStorage.getItem("mediscribe_patient_profile") ||
      sessionStorage.getItem("mediscribe_patient_profile");
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  });
  const [records, setRecords] = useState<PatientPortalRecordsResponse | null>(null);
  const [profileDetails, setProfileDetails] = useState<any>(null);
  const [doctors, setDoctors] = useState<DoctorOption[]>([]);
  const [dashTab, setDashTab] = useState<DashTab>("consultations");

  // Password login form
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);

  // MRN login form
  const [mrn, setMrn] = useState("");
  const [dob, setDob] = useState("");

  // Registration form
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [regEmail, setRegEmail] = useState("");
  const [regPhone, setRegPhone] = useState("");
  const [regDob, setRegDob] = useState("");
  const [regGender, setRegGender] = useState("female");
  const [regPassword, setRegPassword] = useState("");

  // Forgot/Reset
  const [forgotIdent, setForgotIdent] = useState("");
  const [resetToken, setResetToken] = useState("");
  const [resetNewPw, setResetNewPw] = useState("");
  const [resetIssued, setResetIssued] = useState(false);

  // Profile edit
  const [editEmail, setEditEmail] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editEmergency, setEditEmergency] = useState("");
  const [editPassword, setEditPassword] = useState("");

  // Appointment booking
  const [apptDoctorId, setApptDoctorId] = useState("");
  const [apptDate, setApptDate] = useState(() => {
    const t = new Date();
    t.setDate(t.getDate() + 2);
    return t.toISOString().split("T")[0];
  });
  const [apptTime, setApptTime] = useState("10:00");
  const [apptReason, setApptReason] = useState("");
  const [apptType, setApptType] = useState<"in_person" | "telehealth">("in_person");

  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadDashboardData = useCallback(async (tok: string) => {
    const headers = { Authorization: `Bearer ${tok}` };
    const [recRes, profRes, docRes] = await Promise.all([
      fetch(`${API_BASE}/patient-portal/records`, { headers }),
      fetch(`${API_BASE}/patient-portal/profile`, { headers }),
      fetch(`${API_BASE}/patient-portal/doctors`, { headers }),
    ]);

    if (recRes.status === 401) {
      throw new Error("SESSION_EXPIRED");
    }
    const recData = await recRes.json().catch(() => null);
    if (recRes.ok && recData) setRecords(recData);

    const profData = await profRes.json().catch(() => null);
    if (profRes.ok && profData) {
      setProfileDetails(profData);
      setEditEmail(profData.email || "");
      setEditPhone(profData.phone || "");
      setEditEmergency(profData.emergency_contact || "");
    }

    const docData = await docRes.json().catch(() => []);
    if (docRes.ok && Array.isArray(docData)) {
      setDoctors(docData);
      if (docData.length > 0) {
        setApptDoctorId((prev) => prev || docData[0].id);
      }
    }
  }, []);

  useEffect(() => {
    if (!patientToken) return;
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      loadDashboardData(patientToken).catch((err) => {
        if (!active) return;
        if (err?.message === "SESSION_EXPIRED") {
          localStorage.removeItem("mediscribe_patient_token");
          localStorage.removeItem("mediscribe_patient_profile");
          sessionStorage.removeItem("mediscribe_patient_token");
          sessionStorage.removeItem("mediscribe_patient_profile");
          setPatientToken(null);
          setPatient(null);
        }
      });
    });
    return () => {
      active = false;
    };
  }, [patientToken, loadDashboardData]);

  const persistPatientSession = (tok: string, pat: PatientInfoSummary, remember: boolean) => {
    const store = remember ? localStorage : sessionStorage;
    const other = remember ? sessionStorage : localStorage;
    other.removeItem("mediscribe_patient_token");
    other.removeItem("mediscribe_patient_profile");
    store.setItem("mediscribe_patient_token", tok);
    store.setItem("mediscribe_patient_profile", JSON.stringify(pat));
    setPatientToken(tok);
    setPatient(pat);
    onAuthenticated?.();
  };

  const handlePasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setIsLoading(true);
    try {
      const res = await fetch(`${API_BASE}/patient-portal/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier: identifier.trim(), password, remember_me: rememberMe }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || "Invalid email/phone or password.");
      persistPatientSession(data.access_token, data.patient, rememberMe);
    } catch (err: any) {
      setError(err?.message || "Patient sign-in failed.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleMrnLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setIsLoading(true);
    try {
      const res = await fetch(`${API_BASE}/patient-portal/auth/login-mrn`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mrn: mrn.trim(), date_of_birth: dob.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || "Invalid MRN or date of birth.");
      persistPatientSession(data.access_token, data.patient, true);
    } catch (err: any) {
      setError(err?.message || "MRN sign-in failed.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setIsLoading(true);
    try {
      const res = await fetch(`${API_BASE}/patient-portal/auth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          first_name: firstName.trim(),
          last_name: lastName.trim(),
          email: regEmail.trim(),
          phone: regPhone.trim() || undefined,
          date_of_birth: regDob,
          gender: regGender,
          password: regPassword,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || "Could not create patient account.");
      persistPatientSession(data.access_token, data.patient, true);
    } catch (err: any) {
      setError(err?.message || "Account creation failed.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleForgot = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setIsLoading(true);
    try {
      const res = await fetch(`${API_BASE}/patient-portal/auth/forgot-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier: forgotIdent.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || "Could not process request.");
      setNotice(data.message);
      if (data.dev_reset_token) setResetToken(data.dev_reset_token);
      setResetIssued(true);
    } catch (err: any) {
      setError(err?.message || "Reset request failed.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setIsLoading(true);
    try {
      const res = await fetch(`${API_BASE}/patient-portal/auth/reset-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: resetToken.trim(), new_password: resetNewPw }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || "Could not reset password.");
      setNotice("Password reset successfully. You can now sign in.");
      setResetIssued(false);
      setResetNewPw("");
      setAuthMode("password");
    } catch (err: any) {
      setError(err?.message || "Password reset failed.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleSignOut = () => {
    if (patientToken) {
      fetch(`${API_BASE}/patient-portal/auth/logout`, {
        method: "POST",
        headers: { Authorization: `Bearer ${patientToken}` },
      }).catch(() => {});
    }
    localStorage.removeItem("mediscribe_patient_token");
    localStorage.removeItem("mediscribe_patient_profile");
    sessionStorage.removeItem("mediscribe_patient_token");
    sessionStorage.removeItem("mediscribe_patient_profile");
    setPatientToken(null);
    setPatient(null);
    setRecords(null);
    setProfileDetails(null);
    setError(null);
    setNotice(null);
    onSignOut?.();
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!patientToken) return;
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`${API_BASE}/patient-portal/profile`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${patientToken}`,
        },
        body: JSON.stringify({
          email: editEmail.trim() || undefined,
          phone: editPhone.trim() || undefined,
          emergency_contact: editEmergency.trim() || undefined,
          ...(editPassword ? { new_password: editPassword } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || "Could not update profile.");
      setEditPassword("");
      setNotice("Account settings saved.");
      await loadDashboardData(patientToken);
    } catch (err: any) {
      setError(err?.message || "Update failed.");
    }
  };

  const handleBookAppointment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!patientToken || !patient || !apptDoctorId || !apptReason.trim()) return;
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`${API_BASE}/patient-portal/appointments`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${patientToken}`,
        },
        body: JSON.stringify({
          patient_id: patient.id,
          doctor_id: apptDoctorId,
          scheduled_for: new Date(`${apptDate}T${apptTime}:00Z`).toISOString(),
          reason_for_visit: apptReason.trim(),
          visit_type: apptType,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || "Could not schedule appointment.");
      setApptReason("");
      setNotice("Appointment scheduled successfully.");
      await loadDashboardData(patientToken);
    } catch (err: any) {
      setError(err?.message || "Booking failed.");
    }
  };

  const handleCancelAppointment = async (id: string) => {
    if (!patientToken) return;
    try {
      const res = await fetch(`${API_BASE}/patient-portal/appointments/${id}/cancel`, {
        method: "PATCH",
        headers: { Authorization: `Bearer ${patientToken}` },
      });
      if (!res.ok) throw new Error("Failed to cancel appointment.");
      await loadDashboardData(patientToken);
    } catch (err: any) {
      setError(err?.message || "Cancellation failed.");
    }
  };

  // ---------------- Authenticated Patient Dashboard ----------------
  if (patientToken && patient) {
    const navItems: Array<{ id: DashTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
      { id: "consultations", label: "Consultations", icon: FileText },
      { id: "prescriptions", label: "Prescriptions", icon: Pill },
      { id: "appointments", label: "Appointments", icon: Clock },
      { id: "reports", label: "Medical Reports", icon: FolderOpen },
      { id: "reminders", label: "Reminders", icon: Bell },
      { id: "messages", label: "Messages", icon: MessageSquare },
      { id: "family", label: "Family", icon: Users },
      { id: "history", label: "Medical History", icon: ClipboardList },
      { id: "doctors", label: "Doctor Info", icon: Stethoscope },
      { id: "notifications", label: "Notifications", icon: Bell },
      { id: "profile", label: "Personal Profile", icon: UserRound },
      { id: "settings", label: "Account Settings", icon: Settings },
    ];

    const notifications = profileDetails?.notifications || [];

    return (
      <div className="min-h-screen bg-[#030712] text-slate-100 p-4 sm:p-6 lg:p-8 relative overflow-hidden">
        <div className="fixed inset-0 bg-tech-grid opacity-25 pointer-events-none z-0" aria-hidden="true" />
        <div className="fixed -top-48 -right-48 w-[520px] h-[520px] rounded-full bg-emerald-500/12 blur-[140px] pointer-events-none z-0" aria-hidden="true" />

        <div className="max-w-7xl mx-auto relative z-10 space-y-5">
          {/* Header */}
          <div className="glass-panel rounded-2xl p-5 border border-emerald-500/25 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className="w-12 h-12 rounded-2xl bg-emerald-500/20 border border-emerald-400/35 flex items-center justify-center">
                <UserRound className="w-6 h-6 text-emerald-300" />
              </div>
              <div>
                <h1 className="text-xl font-bold text-white">{patient.full_name}</h1>
                <p className="text-xs text-slate-400 font-mono">
                  {patient.mrn} • DOB {patient.date_of_birth} • Own authorized records only
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleSignOut}
              className="px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-xs font-semibold text-slate-200 flex items-center gap-1.5 cursor-pointer self-start sm:self-auto"
            >
              <LogOut className="w-3.5 h-3.5 text-emerald-300" />
              <span>Sign Out</span>
            </button>
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-red-950/60 border border-red-500/40 text-red-200 text-xs flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
          {notice && (
            <div className="p-3 rounded-xl bg-emerald-950/60 border border-emerald-500/40 text-emerald-200 text-xs flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{notice}</span>
            </div>
          )}

          {/* Tab Navigation */}
          <div className="flex flex-wrap gap-2">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = dashTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setDashTab(item.id)}
                  className={`px-3 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer border ${
                    active
                      ? "bg-emerald-600 text-white border-emerald-400/50 shadow-lg shadow-emerald-600/20"
                      : "bg-[#060c1d]/80 text-slate-300 border-white/10 hover:text-white hover:bg-white/[0.06]"
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>

          {/* Content Panel */}
          <div className="glass-panel rounded-2xl p-6 border border-emerald-500/15 border-t-white/15 min-h-[320px] shadow-[0_18px_50px_-15px_rgba(16,185,129,0.16)]">
            <AnimatePresence mode="wait">
              <motion.div
                key={dashTab}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16, ease: "easeOut" }}
              >
            {dashTab === "consultations" && (
              <div className="space-y-3">
                <h2 className="text-sm font-bold text-white flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                  <span>Doctor-Approved Consultation Records</span>
                </h2>
                {!records || records.approved_consultations.length === 0 ? (
                  <p className="text-xs text-slate-400">No approved consultations on file yet.</p>
                ) : (
                  records.approved_consultations.map((c) => (
                    <div key={c.encounter_id} className="p-4 rounded-xl bg-[#060c1d]/80 border border-white/[0.08] space-y-1.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-white">{c.chief_complaint || "Clinical Visit"}</span>
                        <span className="text-slate-400 font-mono">{c.doctor_name}</span>
                      </div>
                      {c.patient_summary && <p className="text-slate-300">{c.patient_summary}</p>}
                      {c.assessment && <p className="text-slate-400">Assessment: {c.assessment}</p>}
                      {c.treatment_plan && <p className="text-slate-400">Plan: {c.treatment_plan}</p>}
                      {c.follow_up && <p className="text-emerald-300/90">Follow-up: {c.follow_up}</p>}
                    </div>
                  ))
                )}
              </div>
            )}

            {dashTab === "prescriptions" && (
              <div className="space-y-3">
                <h2 className="text-sm font-bold text-white">Approved Prescriptions</h2>
                {!records || records.approved_prescriptions.length === 0 ? (
                  <p className="text-xs text-slate-400">No approved prescriptions yet.</p>
                ) : (
                  records.approved_prescriptions.map((rx) => (
                    <div key={rx.id} className="p-4 rounded-xl bg-[#060c1d]/80 border border-white/[0.08] space-y-2 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-white">Issued by {rx.doctor_name}</span>
                        <div className="flex items-center gap-2">
                          <span className="text-slate-400 font-mono">{rx.approved_at ? new Date(rx.approved_at).toLocaleDateString() : ""}</span>
                          <button
                            type="button"
                            onClick={async () => {
                              const res = await fetch(`${API_BASE}/patient-portal/prescriptions/${rx.id}/download`, {
                                headers: { Authorization: `Bearer ${patientToken}` },
                              });
                              if (!res.ok) return;
                              const blob = await res.blob();
                              const url = URL.createObjectURL(blob);
                              const a = document.createElement("a");
                              a.href = url;
                              a.download = `prescription_${rx.id}.txt`;
                              a.click();
                              URL.revokeObjectURL(url);
                            }}
                            className="px-2.5 py-1 rounded-lg bg-emerald-950/60 hover:bg-emerald-900 border border-emerald-500/30 text-emerald-300 font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Download className="w-3 h-3" /> Download
                          </button>
                        </div>
                      </div>
                      <ul className="space-y-1">
                        {rx.items.map((it) => (
                          <li key={it.id} className="text-slate-300">
                            • <strong className="text-emerald-300">{it.medicine_name}</strong>{" "}
                            {[it.dose, it.frequency, it.duration].filter(Boolean).join(" • ")}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))
                )}
              </div>
            )}

            {dashTab === "appointments" && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="space-y-3">
                  <h2 className="text-sm font-bold text-white">Upcoming & Past Appointments</h2>
                  {!records || records.appointments.length === 0 ? (
                    <p className="text-xs text-slate-400">No appointments scheduled.</p>
                  ) : (
                    records.appointments.map((a) => (
                      <div key={a.id} className="p-3.5 rounded-xl bg-[#060c1d]/80 border border-white/[0.08] text-xs flex items-center justify-between gap-3">
                        <div>
                          <div className="font-semibold text-white">{a.doctor_name}</div>
                          <div className="text-slate-400">{new Date(a.scheduled_for).toLocaleString()} • {a.visit_type}</div>
                          <div className="text-slate-300 mt-0.5">{a.reason_for_visit}</div>
                        </div>
                        <div className="flex flex-col items-end gap-1.5 shrink-0">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${a.status === "scheduled" ? "bg-emerald-950/60 text-emerald-300 border-emerald-500/30" : "bg-slate-800 text-slate-400 border-slate-700"}`}>
                            {a.status}
                          </span>
                          {a.status === "scheduled" && (
                            <button
                              type="button"
                              onClick={() => handleCancelAppointment(a.id)}
                              className="text-[11px] text-rose-400 hover:text-rose-300 cursor-pointer"
                            >
                              Cancel
                            </button>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>

                <form onSubmit={handleBookAppointment} className="space-y-3 p-4 rounded-xl bg-[#060c1d]/60 border border-white/[0.08]">
                  <h3 className="text-sm font-bold text-white">Book New Appointment</h3>
                  <select
                    value={apptDoctorId}
                    onChange={(e) => setApptDoctorId(e.target.value)}
                    className="w-full bg-[#060c1d] border border-white/10 rounded-xl px-3 py-2 text-xs text-white"
                    required
                  >
                    {doctors.map((d) => (
                      <option key={d.id} value={d.id}>{d.full_name}</option>
                    ))}
                  </select>
                  <div className="grid grid-cols-2 gap-2">
                    <input type="date" value={apptDate} onChange={(e) => setApptDate(e.target.value)} className="bg-[#060c1d] border border-white/10 rounded-xl px-3 py-2 text-xs text-white" required />
                    <input type="time" value={apptTime} onChange={(e) => setApptTime(e.target.value)} className="bg-[#060c1d] border border-white/10 rounded-xl px-3 py-2 text-xs text-white" required />
                  </div>
                  <select value={apptType} onChange={(e) => setApptType(e.target.value as "in_person" | "telehealth")} className="w-full bg-[#060c1d] border border-white/10 rounded-xl px-3 py-2 text-xs text-white">
                    <option value="in_person">In-Person Visit</option>
                    <option value="telehealth">Telehealth Video</option>
                  </select>
                  <input type="text" value={apptReason} onChange={(e) => setApptReason(e.target.value)} placeholder="Reason for visit" minLength={3} required className="w-full bg-[#060c1d] border border-white/10 rounded-xl px-3 py-2 text-xs text-white" />
                  <button type="submit" className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer">
                    Schedule Appointment
                  </button>
                </form>
              </div>
            )}

            {dashTab === "reports" && (
              <PatientReportsPanel
                token={patientToken}
                doctors={doctors}
                reports={records?.lab_reports || []}
                onRefresh={() => loadDashboardData(patientToken).catch(() => {})}
              />
            )}

            {dashTab === "reminders" && (
              <PatientRemindersPanel token={patientToken} />
            )}

            {dashTab === "messages" && (
              <PatientMessagesPanel token={patientToken} doctors={doctors} />
            )}

            {dashTab === "family" && (
              <PatientFamilyPanel token={patientToken} />
            )}

            {dashTab === "history" && (
              <div className="space-y-3 text-xs">
                <h2 className="text-sm font-bold text-white">Medical History & Allergies</h2>
                <div className="p-4 rounded-xl bg-[#060c1d]/80 border border-white/[0.08]">
                  <span className="text-slate-400 block mb-1">Known Allergies</span>
                  <span className="font-semibold text-rose-300">
                    {profileDetails?.known_allergies || patient.known_allergies || "No known allergies recorded"}
                  </span>
                </div>
                <div className="p-4 rounded-xl bg-[#060c1d]/80 border border-white/[0.08]">
                  <span className="text-slate-400 block mb-1">Approved Diagnoses Summary</span>
                  {records?.approved_consultations.length ? (
                    <ul className="space-y-1 text-slate-300">
                      {records.approved_consultations.map((c) => (
                        <li key={c.encounter_id}>• {c.assessment || c.chief_complaint} ({c.doctor_name})</li>
                      ))}
                    </ul>
                  ) : (
                    <span className="text-slate-400">No approved diagnostic history yet.</span>
                  )}
                </div>
              </div>
            )}

            {dashTab === "doctors" && (
              <div className="space-y-4 text-xs">
                <h2 className="text-sm font-bold text-white">Your Care Team & Doctors</h2>
                {profileDetails?.assigned_doctor && (
                  <div className="p-4 rounded-xl bg-emerald-950/30 border border-emerald-500/30">
                    <span className="text-[10px] uppercase tracking-wider text-emerald-300 font-bold">Assigned Attending Physician</span>
                    <div className="text-sm font-bold text-white mt-1">{profileDetails.assigned_doctor.full_name}</div>
                    <div className="text-slate-400">{profileDetails.assigned_doctor.email} • License {profileDetails.assigned_doctor.license_number || "N/A"}</div>
                  </div>
                )}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {doctors.map((d) => (
                    <div key={d.id} className="p-4 rounded-xl bg-[#060c1d]/80 border border-white/[0.08]">
                      <div className="font-semibold text-white">{d.full_name}</div>
                      <div className="text-slate-400">{d.email}</div>
                      <div className="text-slate-500 font-mono text-[11px] mt-0.5">License: {d.license_number || "Verified"}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {dashTab === "notifications" && (
              <div className="space-y-3 text-xs">
                <h2 className="text-sm font-bold text-white">Notifications</h2>
                {notifications.length === 0 ? (
                  <p className="text-slate-400">You're all caught up — no new notifications.</p>
                ) : (
                  notifications.map((n: any, idx: number) => (
                    <div key={n.id || idx} className="p-4 rounded-xl bg-[#060c1d]/80 border border-white/[0.08]">
                      <div className="font-semibold text-white">{n.title || "Portal Update"}</div>
                      <div className="text-slate-300 mt-0.5">{n.message}</div>
                    </div>
                  ))
                )}
              </div>
            )}

            {dashTab === "profile" && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div className="p-4 rounded-xl bg-[#060c1d]/80 border border-white/[0.08]"><span className="text-slate-400 block">Full Name</span><span className="text-white font-semibold text-sm">{patient.full_name}</span></div>
                <div className="p-4 rounded-xl bg-[#060c1d]/80 border border-white/[0.08]"><span className="text-slate-400 block">MRN</span><span className="text-emerald-300 font-mono font-bold text-sm">{patient.mrn}</span></div>
                <div className="p-4 rounded-xl bg-[#060c1d]/80 border border-white/[0.08]"><span className="text-slate-400 block">Date of Birth / Gender</span><span className="text-white font-semibold">{patient.date_of_birth} • {patient.gender}</span></div>
                <div className="p-4 rounded-xl bg-[#060c1d]/80 border border-white/[0.08]"><span className="text-slate-400 block">Email / Phone</span><span className="text-white font-semibold">{profileDetails?.email || "—"} / {profileDetails?.phone || patient.phone || "—"}</span></div>
              </div>
            )}

            {dashTab === "settings" && (
              <form onSubmit={handleSaveProfile} className="max-w-md space-y-3 text-xs">
                <h2 className="text-sm font-bold text-white">Account Settings</h2>
                <input type="email" value={editEmail} onChange={(e) => setEditEmail(e.target.value)} placeholder="Email address" className="w-full bg-[#060c1d] border border-white/10 rounded-xl px-3.5 py-2.5 text-white" />
                <input type="text" value={editPhone} onChange={(e) => setEditPhone(e.target.value)} placeholder="Phone number" className="w-full bg-[#060c1d] border border-white/10 rounded-xl px-3.5 py-2.5 text-white" />
                <input type="text" value={editEmergency} onChange={(e) => setEditEmergency(e.target.value)} placeholder="Emergency contact" className="w-full bg-[#060c1d] border border-white/10 rounded-xl px-3.5 py-2.5 text-white" />
                <input type="password" value={editPassword} onChange={(e) => setEditPassword(e.target.value)} placeholder="New password (optional, min 8 chars)" minLength={8} className="w-full bg-[#060c1d] border border-white/10 rounded-xl px-3.5 py-2.5 text-white" />
                <button type="submit" className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer">
                  Save Changes
                </button>
              </form>
            )}
              </motion.div>
            </AnimatePresence>
          </div>
        </div>
      </div>
    );
  }

  // ---------------- Unauthenticated Patient Login / Register ----------------
  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-[#030712] relative overflow-hidden text-slate-100 font-sans selection:bg-emerald-600/30 selection:text-emerald-200">
      <div className="fixed inset-0 bg-tech-grid opacity-30 pointer-events-none z-0" aria-hidden="true" />
      <div className="fixed -top-48 -left-48 w-[600px] h-[600px] rounded-full bg-emerald-500/12 blur-[140px] pointer-events-none z-0 animate-pulse-subtle" aria-hidden="true" />
      <div className="fixed -bottom-48 -right-48 w-[600px] h-[600px] rounded-full bg-cyan-500/10 blur-[150px] pointer-events-none z-0" aria-hidden="true" />

      <div className="max-w-md w-full relative z-10">
        <a
          href="/login"
          onClick={(e) => {
            if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
              e.preventDefault();
              onBack();
            }
          }}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-emerald-300 transition-colors mb-5"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Portal Selection</span>
        </a>

        <div className="text-center mb-7">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-gradient-to-tr from-emerald-600 via-teal-600 to-cyan-500 shadow-2xl shadow-emerald-600/30 mb-4 ring-1 ring-white/20">
            <UserRound className="w-8 h-8 text-white" />
          </div>
          <h1 className="text-3xl font-extrabold bg-gradient-to-r from-white via-slate-100 to-emerald-200 bg-clip-text text-transparent tracking-tight">
            Patient Portal
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Access medical records, prescriptions, consultation history, and appointments
          </p>
        </div>

        <div className="glass-panel border border-white/10 rounded-2xl p-6 sm:p-8 shadow-2xl space-y-4">
          {error && (
            <div className="p-3 rounded-xl bg-red-950/60 border border-red-500/50 text-red-200 text-xs flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}
          {notice && (
            <div className="p-3 rounded-xl bg-emerald-950/60 border border-emerald-500/40 text-emerald-200 text-xs flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <span>{notice}</span>
            </div>
          )}

          {(authMode === "password" || authMode === "mrn") && (
            <div className="grid grid-cols-2 gap-1.5 bg-[#060c1d]/80 p-1 rounded-xl border border-white/10 text-xs">
              <button
                type="button"
                onClick={() => { setAuthMode("password"); setError(null); }}
                className={`py-1.5 rounded-lg font-semibold cursor-pointer transition-all ${authMode === "password" ? "bg-emerald-600 text-white" : "text-slate-400 hover:text-white"}`}
              >
                Email / Phone
              </button>
              <button
                type="button"
                onClick={() => { setAuthMode("mrn"); setError(null); }}
                className={`py-1.5 rounded-lg font-semibold cursor-pointer transition-all ${authMode === "mrn" ? "bg-emerald-600 text-white" : "text-slate-400 hover:text-white"}`}
              >
                Hospital MRN
              </button>
            </div>
          )}

          {authMode === "password" && (
            <form onSubmit={handlePasswordLogin} className="space-y-4">
              <h2 className="text-lg font-bold text-white">Patient Sign In</h2>
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                  Email or Registered Phone
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-500 absolute left-3.5 top-3.5" />
                  <input
                    type="text"
                    required
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="you@example.com or +91..."
                    className="w-full bg-[#060c1d]/90 border border-white/10 rounded-xl pl-10 pr-4 py-2.5 text-sm text-white focus:outline-none focus:border-emerald-500/60"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                  Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-500 absolute left-3.5 top-3.5" />
                  <input
                    type={showPassword ? "text" : "password"}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full bg-[#060c1d]/90 border border-white/10 rounded-xl pl-10 pr-11 py-2.5 text-sm text-white focus:outline-none focus:border-emerald-500/60"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                    className="absolute right-3 top-2.5 p-1 text-slate-400 hover:text-white cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
              <div className="flex items-center justify-between text-xs">
                <label className="inline-flex items-center gap-2 text-slate-300 cursor-pointer">
                  <input type="checkbox" checked={rememberMe} onChange={(e) => setRememberMe(e.target.checked)} className="rounded border-slate-600 bg-slate-900 text-emerald-500" />
                  <span>Remember me</span>
                </label>
                <button type="button" onClick={() => { setAuthMode("forgot"); setForgotIdent(identifier); setResetIssued(false); setError(null); }} className="text-emerald-400 hover:text-emerald-300 cursor-pointer">
                  Forgot password?
                </button>
              </div>
              <button type="submit" disabled={isLoading} className="w-full py-3 rounded-xl bg-gradient-to-r from-emerald-600 via-teal-600 to-cyan-600 hover:from-emerald-500 hover:to-cyan-500 text-white font-bold text-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50">
                <span>{isLoading ? "Signing in..." : "Login"}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              <button type="button" onClick={() => { setAuthMode("register"); setError(null); }} className="w-full py-2.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 text-xs font-semibold text-emerald-300 flex items-center justify-center gap-1.5 cursor-pointer">
                <UserPlus className="w-3.5 h-3.5" />
                <span>Create patient account</span>
              </button>
            </form>
          )}

          {authMode === "mrn" && (
            <form onSubmit={handleMrnLogin} className="space-y-4">
              <h2 className="text-lg font-bold text-white">Sign In with MRN</h2>
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">Medical Record Number (MRN)</label>
                <div className="relative">
                  <Hash className="w-4 h-4 text-slate-500 absolute left-3.5 top-3.5" />
                  <input type="text" required value={mrn} onChange={(e) => setMrn(e.target.value)} placeholder="MRN-1001" className="w-full bg-[#060c1d]/90 border border-white/10 rounded-xl pl-10 pr-4 py-2.5 text-sm text-white focus:outline-none focus:border-emerald-500/60" />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">Date of Birth</label>
                <div className="relative">
                  <Calendar className="w-4 h-4 text-slate-500 absolute left-3.5 top-3.5" />
                  <input type="date" required value={dob} onChange={(e) => setDob(e.target.value)} className="w-full bg-[#060c1d]/90 border border-white/10 rounded-xl pl-10 pr-4 py-2.5 text-sm text-white focus:outline-none focus:border-emerald-500/60" />
                </div>
              </div>
              <button type="submit" disabled={isLoading} className="w-full py-3 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 text-white font-bold text-sm cursor-pointer disabled:opacity-50">
                {isLoading ? "Verifying..." : "Access My Health Records"}
              </button>
            </form>
          )}

          {authMode === "register" && (
            <form onSubmit={handleRegister} className="space-y-3">
              <h2 className="text-lg font-bold text-white">Create Patient Account</h2>
              <div className="grid grid-cols-2 gap-2">
                <input type="text" required value={firstName} onChange={(e) => setFirstName(e.target.value)} placeholder="First name" className="bg-[#060c1d]/90 border border-white/10 rounded-xl px-3 py-2 text-sm text-white" />
                <input type="text" required value={lastName} onChange={(e) => setLastName(e.target.value)} placeholder="Last name" className="bg-[#060c1d]/90 border border-white/10 rounded-xl px-3 py-2 text-sm text-white" />
              </div>
              <input type="email" required value={regEmail} onChange={(e) => setRegEmail(e.target.value)} placeholder="Email address" className="w-full bg-[#060c1d]/90 border border-white/10 rounded-xl px-3.5 py-2 text-sm text-white" />
              <input type="text" value={regPhone} onChange={(e) => setRegPhone(e.target.value)} placeholder="Phone number (optional)" className="w-full bg-[#060c1d]/90 border border-white/10 rounded-xl px-3.5 py-2 text-sm text-white" />
              <div className="grid grid-cols-2 gap-2">
                <input type="date" required value={regDob} onChange={(e) => setRegDob(e.target.value)} className="bg-[#060c1d]/90 border border-white/10 rounded-xl px-3 py-2 text-sm text-white" />
                <select value={regGender} onChange={(e) => setRegGender(e.target.value)} className="bg-[#060c1d]/90 border border-white/10 rounded-xl px-3 py-2 text-sm text-white">
                  <option value="female">Female</option>
                  <option value="male">Male</option>
                  <option value="other">Other</option>
                </select>
              </div>
              <input type="password" required minLength={8} value={regPassword} onChange={(e) => setRegPassword(e.target.value)} placeholder="Create password (min 8 chars)" className="w-full bg-[#060c1d]/90 border border-white/10 rounded-xl px-3.5 py-2 text-sm text-white" />
              <button type="submit" disabled={isLoading} className="w-full py-3 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 text-white font-bold text-sm cursor-pointer disabled:opacity-50">
                {isLoading ? "Creating account..." : "Create Account & Enter Portal"}
              </button>
              <button type="button" onClick={() => setAuthMode("password")} className="w-full text-xs text-slate-400 hover:text-white cursor-pointer">
                Back to sign in
              </button>
            </form>
          )}

          {authMode === "forgot" && (
            <div className="space-y-3">
              <h2 className="text-lg font-bold text-white">Reset Patient Password</h2>
              {!resetIssued ? (
                <form onSubmit={handleForgot} className="space-y-3">
                  <input type="text" required value={forgotIdent} onChange={(e) => setForgotIdent(e.target.value)} placeholder="Email or registered phone" className="w-full bg-[#060c1d]/90 border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-white" />
                  <button type="submit" disabled={isLoading} className="w-full py-2.5 rounded-xl bg-emerald-600 text-white font-semibold text-sm cursor-pointer">Request Reset Token</button>
                </form>
              ) : (
                <form onSubmit={handleReset} className="space-y-3">
                  <input type="text" required value={resetToken} onChange={(e) => setResetToken(e.target.value)} placeholder="Reset token" className="w-full bg-[#060c1d]/90 border border-white/10 rounded-xl px-3.5 py-2 text-xs font-mono text-white" />
                  <input type="password" required minLength={8} value={resetNewPw} onChange={(e) => setResetNewPw(e.target.value)} placeholder="New password (min 8 chars)" className="w-full bg-[#060c1d]/90 border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-white" />
                  <button type="submit" disabled={isLoading} className="w-full py-2.5 rounded-xl bg-emerald-600 text-white font-semibold text-sm cursor-pointer">Update Password</button>
                </form>
              )}
              <button type="button" onClick={() => setAuthMode("password")} className="w-full text-xs text-slate-400 hover:text-white cursor-pointer">Back to sign in</button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
