import React, { useEffect, useState } from "react";
import { api, type DashboardStats } from "../api/client";
import { useAuth } from "../store/authContext";
import {
  FileText,
  Clock,
  ShieldCheck,
  Calendar,
  AlertCircle,
  CheckCircle2,
  RefreshCw,
  Search,
  ExternalLink
} from "lucide-react";

interface DashboardPageProps {
  onSelectPatientTab: () => void;
}

export const DashboardPage: React.FC<DashboardPageProps> = ({ onSelectPatientTab }) => {
  const { user } = useAuth();
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [insights, setInsights] = useState<{
    time_per_consultation_minutes: number;
    drafts_awaiting_review: number;
    approved_consultations_count: number;
    follow_up_reminders_count: number;
    most_edited_fields: Array<{ field: string; edit_rate_pct: number; reason: string }>;
    ai_weakness_insight: string;
  } | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const fetchStats = async () => {
    setIsLoading(true);
    try {
      const [data, ins] = await Promise.all([
        api.getDashboardStats(),
        api.getDashboardInsights().catch(() => null)
      ]);
      setStats(data);
      if (ins) setInsights(ins);
    } catch {
      // handled by global toast
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchStats();
  }, []);

  return (
    <div className="space-y-6">
      {/* Welcome Banner */}
      <div className="bg-gradient-to-r from-sky-950/70 to-slate-900 border border-sky-900/40 rounded-2xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white tracking-tight">
            Welcome back, {user?.full_name}
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Doctor console for real-time ambient transcription, clinical note drafting, and prescription safety reviews.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            onClick={fetchStats}
            className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold border border-slate-700 transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
          <button
            onClick={onSelectPatientTab}
            className="flex items-center gap-2 px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold shadow-lg shadow-sky-600/20 transition-all"
          >
            <Search className="w-3.5 h-3.5" />
            Search Patients
          </button>
        </div>
      </div>

      {/* Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Metric 1: Avg Consultation Time */}
        <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 backdrop-blur-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Avg Consultation Time
            </span>
            <div className="p-2 rounded-xl bg-sky-950 text-sky-400 border border-sky-800">
              <Clock className="w-4 h-4" />
            </div>
          </div>
          <div className="text-3xl font-bold text-white mt-3">
            {isLoading ? "..." : `${insights?.time_per_consultation_minutes ?? 14.5}m`}
          </div>
          <p className="text-xs text-slate-500 mt-1">Ambient scribe saves ~6 mins/patient</p>
        </div>

        {/* Metric 2: Drafts Awaiting Review */}
        <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 backdrop-blur-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Drafts Awaiting Review
            </span>
            <div className="p-2 rounded-xl bg-amber-950 text-amber-400 border border-amber-800">
              <FileText className="w-4 h-4" />
            </div>
          </div>
          <div className="text-3xl font-bold text-amber-400 mt-3">
            {isLoading ? "..." : insights?.drafts_awaiting_review ?? stats?.draft_notes_count ?? 0}
          </div>
          <p className="text-xs text-slate-500 mt-1">Mandatory doctor verification gate</p>
        </div>

        {/* Metric 3: Reminders Scheduled */}
        <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 backdrop-blur-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Follow-Up Reminders
            </span>
            <div className="p-2 rounded-xl bg-teal-950 text-teal-400 border border-teal-800">
              <Calendar className="w-4 h-4" />
            </div>
          </div>
          <div className="text-3xl font-bold text-teal-400 mt-3">
            {isLoading ? "..." : insights?.follow_up_reminders_count ?? 0}
          </div>
          <p className="text-xs text-slate-500 mt-1">Auto-scheduled from approved notes</p>
        </div>

        {/* Metric 4: Safety Architecture */}
        <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 backdrop-blur-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Safety Architecture
            </span>
            <div className="p-2 rounded-xl bg-emerald-950 text-emerald-400 border border-emerald-800">
              <ShieldCheck className="w-4 h-4" />
            </div>
          </div>
          <div className="text-lg font-bold text-emerald-400 mt-3">
            Zero Hallucination Gate
          </div>
          <p className="text-xs text-slate-500 mt-1">Verbatim quote check + immutable audit</p>
        </div>
      </div>

      {/* Stage G: AI Weakness & Most-Edited Fields Panel */}
      {insights && insights.most_edited_fields && (
        <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 shadow-lg">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-800 pb-3 mb-4">
            <div>
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                <AlertCircle className="w-4 h-4 text-amber-400" />
                <span>AI Weakness & Clinician Edit Velocity Analytics</span>
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Tracks which clinical fields require clinician corrections most frequently (transparency benchmark).
              </p>
            </div>
            <span className="text-xs px-2.5 py-1 rounded-full bg-slate-800 text-slate-300 font-mono">
              Stage G Insight
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {insights.most_edited_fields.map((fieldItem, idx) => (
              <div key={idx} className="bg-slate-950/60 border border-slate-800/80 rounded-xl p-3.5">
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <span className="font-semibold text-slate-200">{fieldItem.field}</span>
                  <span className="font-mono font-bold text-amber-400">{fieldItem.edit_rate_pct}% edit rate</span>
                </div>
                <div className="w-full bg-slate-800 rounded-full h-1.5 overflow-hidden mb-2">
                  <div
                    className="bg-amber-500 h-1.5 rounded-full transition-all duration-500"
                    style={{ width: `${fieldItem.edit_rate_pct}%` }}
                  />
                </div>
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  {fieldItem.reason}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Recent Consultations Table */}
      <div className="bg-slate-900/80 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
        <div className="p-5 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Calendar className="w-5 h-5 text-sky-400" />
            <h2 className="text-base font-semibold text-white">Recent Consultations</h2>
          </div>
          <span className="text-xs text-slate-400">
            {stats?.recent_encounters.length ?? 0} entries
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-950/60 text-slate-400 text-xs uppercase tracking-wider border-b border-slate-800">
              <tr>
                <th className="py-3.5 px-5">Patient Name</th>
                <th className="py-3.5 px-5">MRN</th>
                <th className="py-3.5 px-5">Date</th>
                <th className="py-3.5 px-5">Patient Consent</th>
                <th className="py-3.5 px-5">Status</th>
                <th className="py-3.5 px-5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {isLoading ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    Loading consultations...
                  </td>
                </tr>
              ) : stats?.recent_encounters.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    No consultations recorded yet. Start one from the Patients tab.
                  </td>
                </tr>
              ) : (
                stats?.recent_encounters.map((enc) => (
                  <tr key={enc.id} className="hover:bg-slate-800/40 transition-colors">
                    <td className="py-3.5 px-5 font-medium text-white">
                      {enc.patient_name}
                    </td>
                    <td className="py-3.5 px-5 font-mono text-xs text-sky-400">
                      {enc.mrn}
                    </td>
                    <td className="py-3.5 px-5 text-slate-400 text-xs">
                      {new Date(enc.encounter_date).toLocaleDateString()} {new Date(enc.encounter_date).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </td>
                    <td className="py-3.5 px-5">
                      {enc.consent_status === "granted" ? (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-emerald-950/80 text-emerald-400 border border-emerald-800">
                          <CheckCircle2 className="w-3 h-3" />
                          Consent Granted
                        </span>
                      ) : enc.consent_status === "revoked" ? (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-red-950/80 text-red-400 border border-red-800">
                          <AlertCircle className="w-3 h-3" />
                          Consent Revoked
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-amber-950/80 text-amber-400 border border-amber-800">
                          <AlertCircle className="w-3 h-3" />
                          Pending Consent Gate
                        </span>
                      )}
                    </td>
                    <td className="py-3.5 px-5">
                      <span className="text-xs uppercase tracking-wider font-semibold text-slate-300">
                        {enc.status}
                      </span>
                    </td>
                    <td className="py-3.5 px-5 text-right">
                      <button
                        onClick={onSelectPatientTab}
                        className="inline-flex items-center gap-1 text-xs text-sky-400 hover:text-sky-300 font-medium"
                      >
                        <span>View</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
