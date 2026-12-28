import React, { useState } from "react";
import {
  API_BASE,
  type PatientInfoSummary,
  type PatientPortalRecordsResponse,
} from "../api/client";
import {
  UserRound,
  ArrowLeft,
  ArrowRight,
  Calendar,
  Hash,
  ShieldAlert,
  ShieldCheck,
  FileText,
  Pill,
  LogOut,
  Clock,
} from "lucide-react";

interface PatientLoginPageProps {
  onBack: () => void;
}

export const PatientLoginPage: React.FC<PatientLoginPageProps> = ({ onBack }) => {
  const [mrn, setMrn] = useState("");
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [patient, setPatient] = useState<PatientInfoSummary | null>(null);
  const [records, setRecords] = useState<PatientPortalRecordsResponse | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsLoading(true);
    try {
      const loginRes = await fetch(`${API_BASE}/patient-portal/auth/login-mrn`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mrn: mrn.trim(),
          date_of_birth: dateOfBirth.trim(),
        }),
      });
      const loginData = await loginRes.json().catch(() => ({}));
      if (!loginRes.ok) {
        throw new Error(loginData.detail || "Invalid MRN or date of birth.");
      }

      const recordsRes = await fetch(`${API_BASE}/patient-portal/records`, {
        headers: { Authorization: `Bearer ${loginData.access_token}` },
      });
      const recordsData = await recordsRes.json().catch(() => null);
      if (!recordsRes.ok || !recordsData) {
        throw new Error(
          recordsData?.detail || "Signed in, but could not load your approved health records."
        );
      }

      setPatient(loginData.patient);
      setRecords(recordsData);
    } catch (err: any) {
      setError(err?.message || "Patient sign-in failed. Please verify your MRN and date of birth.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleSignOut = () => {
    setPatient(null);
    setRecords(null);
    setError(null);
  };

  if (patient && records) {
    return (
      <div className="min-h-screen bg-[#030712] text-slate-100 p-4 sm:p-8 relative overflow-hidden">
        <div className="fixed inset-0 bg-tech-grid opacity-25 pointer-events-none z-0" aria-hidden="true" />
        <div className="fixed -top-48 -right-48 w-[520px] h-[520px] rounded-full bg-emerald-500/10 blur-[140px] pointer-events-none z-0" aria-hidden="true" />

        <div className="max-w-5xl mx-auto relative z-10 space-y-6">
          <div className="glass-panel rounded-2xl p-6 border border-emerald-500/25 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className="w-12 h-12 rounded-2xl bg-emerald-500/20 border border-emerald-400/35 flex items-center justify-center">
                <UserRound className="w-6 h-6 text-emerald-300" />
              </div>
              <div>
                <h1 className="text-xl font-bold text-white">{patient.full_name}</h1>
                <p className="text-xs text-slate-400 font-mono">
                  {patient.mrn} • DOB {patient.date_of_birth} • Approved records only
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleSignOut}
              className="px-3.5 py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-xs font-semibold text-slate-200 flex items-center gap-1.5 cursor-pointer self-start sm:self-auto"
            >
              <LogOut className="w-3.5 h-3.5 text-emerald-300" />
              <span>Sign Out</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="glass-panel rounded-2xl p-5 border border-white/10">
              <div className="flex items-center gap-2 text-xs text-slate-400 mb-1">
                <FileText className="w-4 h-4 text-cyan-400" />
                <span>Approved Consultations</span>
              </div>
              <div className="text-2xl font-bold text-white">{records.approved_consultations.length}</div>
            </div>
            <div className="glass-panel rounded-2xl p-5 border border-white/10">
              <div className="flex items-center gap-2 text-xs text-slate-400 mb-1">
                <Pill className="w-4 h-4 text-emerald-400" />
                <span>Approved Prescriptions</span>
              </div>
              <div className="text-2xl font-bold text-white">{records.approved_prescriptions.length}</div>
            </div>
            <div className="glass-panel rounded-2xl p-5 border border-white/10">
              <div className="flex items-center gap-2 text-xs text-slate-400 mb-1">
                <Clock className="w-4 h-4 text-violet-400" />
                <span>Appointments</span>
              </div>
              <div className="text-2xl font-bold text-white">{records.appointments.length}</div>
            </div>
          </div>

          <div className="glass-panel rounded-2xl p-6 border border-white/10 space-y-3">
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              <span>Doctor-Approved Consultation History</span>
            </h2>
            {records.approved_consultations.length === 0 ? (
              <p className="text-xs text-slate-400">No approved consultations on file yet.</p>
            ) : (
              records.approved_consultations.map((c) => (
                <div
                  key={c.encounter_id}
                  className="p-4 rounded-xl bg-[#060c1d]/80 border border-white/[0.08] space-y-1.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-white">{c.chief_complaint || "Clinical Visit"}</span>
                    <span className="text-slate-400 font-mono">{c.doctor_name}</span>
                  </div>
                  {c.patient_summary && <p className="text-slate-300">{c.patient_summary}</p>}
                  {c.treatment_plan && <p className="text-slate-400">Plan: {c.treatment_plan}</p>}
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    );
  }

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

        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-gradient-to-tr from-emerald-600 via-teal-600 to-cyan-500 shadow-2xl shadow-emerald-600/30 mb-4 ring-1 ring-white/20">
            <UserRound className="w-8 h-8 text-white" />
          </div>
          <h1 className="text-3xl font-extrabold bg-gradient-to-r from-white via-slate-100 to-emerald-200 bg-clip-text text-transparent tracking-tight">
            Patient Portal
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Access medical records, prescriptions, consultation history, and appointments
          </p>
          <div className="mt-2 inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-950/60 text-emerald-300 border border-emerald-500/30">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
            <span>Doctor-Approved Records Only</span>
          </div>
        </div>

        <div className="glass-panel border border-white/10 rounded-2xl p-6 sm:p-8 shadow-2xl relative overflow-hidden">
          <h2 className="text-lg font-bold text-white mb-4">Patient Sign In</h2>

          {error && (
            <div className="mb-4 p-3.5 rounded-xl bg-red-950/60 border border-red-500/50 text-red-200 text-xs flex items-start gap-2.5 shadow-sm">
              <ShieldAlert className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                Medical Record Number (MRN)
              </label>
              <div className="relative">
                <Hash className="w-4 h-4 text-slate-500 absolute left-3.5 top-3.5" />
                <input
                  type="text"
                  required
                  value={mrn}
                  onChange={(e) => setMrn(e.target.value)}
                  placeholder="MRN-1001"
                  className="w-full bg-[#060c1d]/90 border border-white/10 rounded-xl pl-10 pr-4 py-2.5 text-sm text-white focus:outline-none focus:border-emerald-500/60 focus:ring-2 focus:ring-emerald-500/30 transition-all shadow-inner"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                Date of Birth
              </label>
              <div className="relative">
                <Calendar className="w-4 h-4 text-slate-500 absolute left-3.5 top-3.5" />
                <input
                  type="date"
                  required
                  value={dateOfBirth}
                  onChange={(e) => setDateOfBirth(e.target.value)}
                  className="w-full bg-[#060c1d]/90 border border-white/10 rounded-xl pl-10 pr-4 py-2.5 text-sm text-white focus:outline-none focus:border-emerald-500/60 focus:ring-2 focus:ring-emerald-500/30 transition-all shadow-inner"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="w-full mt-2 py-3 px-4 rounded-xl bg-gradient-to-r from-emerald-600 via-teal-600 to-cyan-600 hover:from-emerald-500 hover:to-cyan-500 text-white font-bold text-sm shadow-xl shadow-emerald-600/30 flex items-center justify-center gap-2 transition-all disabled:opacity-50 cursor-pointer"
            >
              {isLoading ? (
                <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
              ) : (
                <>
                  <span>Access My Health Records</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>

          <p className="mt-5 pt-4 border-t border-white/[0.08] text-[11px] text-slate-400">
            Verify identity using your Hospital MRN and date of birth. Your session is scoped strictly to your own approved clinical records.
          </p>
        </div>
      </div>
    </div>
  );
};
