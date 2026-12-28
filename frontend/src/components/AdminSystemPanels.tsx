import React, { useState } from "react";
import {
  BarChart3,
  Cpu,
  Database,
  Download,
  KeyRound,
  Lock,
  ShieldCheck,
  ShieldOff,
  CheckCircle2,
  AlertTriangle,
  HardDrive,
} from "lucide-react";

interface AnalyticsPanelProps {
  analytics: any;
}

export const AdminAnalyticsPanel: React.FC<AnalyticsPanelProps> = ({ analytics }) => {
  if (!analytics) {
    return <div className="text-xs text-slate-400">Loading platform analytics...</div>;
  }

  const acc = analytics.accounts || {};
  const clin = analytics.clinical_activity || {};
  const daily: Array<{ date: string; count: number }> = analytics.daily_encounters_14d || [];
  const topActions: Array<{ action: string; count: number }> = analytics.top_audit_actions || [];
  const runtime = analytics.runtime_security || {};
  const maxDaily = Math.max(1, ...daily.map((d) => d.count));
  const maxAction = Math.max(1, ...topActions.map((a) => a.count));

  return (
    <div className="space-y-6 text-xs">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <h2 className="text-sm font-bold text-white flex items-center gap-2">
          <BarChart3 className="w-4 h-4 text-violet-300" />
          <span>Platform Analytics (Aggregate Only — Zero PHI)</span>
        </h2>
        <span className="text-[10px] font-mono text-emerald-300 px-2 py-0.5 rounded-full bg-emerald-950/50 border border-emerald-500/30">
          Live Database Counts
        </span>
      </div>

      {/* Account Breakdown */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-3.5 rounded-xl bg-[#060c1d]/80 border border-white/[0.08]">
          <span className="text-slate-400 block">Doctors Approved / Pending</span>
          <span className="text-lg font-bold text-cyan-300 font-mono">
            {acc.doctors_approved ?? 0} / {acc.doctors_pending ?? 0}
          </span>
          <span className="text-[10px] text-slate-500 block mt-0.5">
            {acc.doctors_verified ?? 0} verified • {acc.doctors_suspended ?? 0} suspended
          </span>
        </div>
        <div className="p-3.5 rounded-xl bg-[#060c1d]/80 border border-white/[0.08]">
          <span className="text-slate-400 block">Patients (Portal / MRN-only)</span>
          <span className="text-lg font-bold text-emerald-300 font-mono">
            {acc.patients_with_portal_login ?? 0} / {acc.patients_mrn_only ?? 0}
          </span>
          <span className="text-[10px] text-slate-500 block mt-0.5">
            {acc.patients_total ?? 0} total records
          </span>
        </div>
        <div className="p-3.5 rounded-xl bg-[#060c1d]/80 border border-white/[0.08]">
          <span className="text-slate-400 block">Documents / Messages / Family</span>
          <span className="text-lg font-bold text-violet-300 font-mono">
            {clin.documents_total ?? 0} / {clin.portal_messages_total ?? 0} / {clin.family_members_total ?? 0}
          </span>
          <span className="text-[10px] text-slate-500 block mt-0.5">
            {clin.follow_up_reminders_open ?? 0} open follow-up reminders
          </span>
        </div>
        <div className="p-3.5 rounded-xl bg-[#060c1d]/80 border border-white/[0.08]">
          <span className="text-slate-400 block">Active Auth Sessions (In-Memory)</span>
          <span className="text-lg font-bold text-amber-300 font-mono">
            {runtime.active_refresh_tokens ?? 0}
          </span>
          <span className="text-[10px] text-slate-500 block mt-0.5">
            {runtime.revoked_access_tokens ?? 0} revoked • {runtime.tracked_lockout_entries ?? 0} lockout keys
          </span>
        </div>
      </div>

      {/* 14-day Encounter Volume */}
      <div className="p-4 rounded-xl bg-[#060c1d]/80 border border-white/[0.08]">
        <div className="flex items-center justify-between mb-3">
          <span className="font-semibold text-white">Daily Encounters (Last 14 Days)</span>
          <span className="text-[10px] text-slate-400 font-mono">
            Total: {daily.reduce((s, d) => s + d.count, 0)}
          </span>
        </div>
        <div className="grid grid-cols-14 gap-1.5 items-end h-28">
          {daily.map((d) => {
            const pct = Math.max(4, Math.round((d.count / maxDaily) * 100));
            return (
              <div key={d.date} className="flex flex-col items-center gap-1 h-full justify-end" title={`${d.date}: ${d.count}`}>
                <span className="text-[9px] text-slate-400 font-mono">{d.count > 0 ? d.count : ""}</span>
                <div
                  className={`w-full rounded-t-md transition-all ${d.count > 0 ? "bg-gradient-to-t from-violet-600 to-cyan-400" : "bg-white/[0.06]"}`}
                  style={{ height: `${pct}%` }}
                />
                <span className="text-[9px] text-slate-500 font-mono">{d.date.slice(8)}</span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Status Breakdown + Top Audit Actions */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="p-4 rounded-xl bg-[#060c1d]/80 border border-white/[0.08] space-y-3">
          <div className="font-semibold text-white">Clinical Workflow Totals</div>
          {[
            { label: "Encounters", map: clin.encounters_by_status || {} },
            { label: "Clinical Notes", map: clin.notes_by_status || {} },
            { label: "Prescriptions", map: clin.prescriptions_by_status || {} },
            { label: "Appointments", map: clin.appointments_by_status || {} },
          ].map((group) => (
            <div key={group.label} className="space-y-1">
              <div className="text-slate-400 font-medium">{group.label}</div>
              <div className="flex flex-wrap gap-1.5">
                {Object.keys(group.map).length === 0 ? (
                  <span className="text-slate-600 text-[10px]">No records</span>
                ) : (
                  Object.entries(group.map).map(([k, v]) => (
                    <span key={k} className="px-2 py-0.5 rounded-md bg-white/[0.05] border border-white/10 font-mono text-[10px] text-slate-200">
                      {k}: <strong className="text-cyan-300">{String(v)}</strong>
                    </span>
                  ))
                )}
              </div>
            </div>
          ))}
        </div>

        <div className="p-4 rounded-xl bg-[#060c1d]/80 border border-white/[0.08] space-y-2">
          <div className="font-semibold text-white mb-2">Top Audit Actions</div>
          {topActions.length === 0 ? (
            <div className="text-slate-500">No audit events recorded yet.</div>
          ) : (
            topActions.map((item) => (
              <div key={item.action} className="space-y-1">
                <div className="flex justify-between font-mono text-[10px]">
                  <span className="text-violet-300 truncate pr-2">{item.action}</span>
                  <span className="text-slate-300 shrink-0">{item.count}</span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-white/[0.06] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-violet-500 to-cyan-400"
                    style={{ width: `${Math.max(4, Math.round((item.count / maxAction) * 100))}%` }}
                  />
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

interface PermissionsPanelProps {
  permissionsData: { valid_keys: string[]; grants: any[] } | null;
  users: any[];
  onGrant: (payload: { admin_user_id: string; permission_key: string; reason: string; expires_in_hours?: number }) => Promise<void>;
  onRevoke: (permissionId: string) => Promise<void>;
}

export const AdminPermissionsPanel: React.FC<PermissionsPanelProps> = ({
  permissionsData,
  users,
  onGrant,
  onRevoke,
}) => {
  const validKeys = permissionsData?.valid_keys || [
    "clinical_records.read",
    "users.manage",
    "doctors.approve",
    "patients.manage",
    "audit_logs.read",
    "settings.manage",
  ];
  const grants = permissionsData?.grants || [];

  const [targetUserId, setTargetUserId] = useState("");
  const [permKey, setPermKey] = useState(validKeys[0] || "clinical_records.read");
  const [reason, setReason] = useState("");
  const [expiresHours, setExpiresHours] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleGrant = async (e: React.FormEvent) => {
    e.preventDefault();
    const uid = targetUserId || users[0]?.id;
    if (!uid || reason.trim().length < 5) return;
    setSubmitting(true);
    try {
      await onGrant({
        admin_user_id: uid,
        permission_key: permKey,
        reason: reason.trim(),
        ...(expiresHours ? { expires_in_hours: Number(expiresHours) } : {}),
      });
      setReason("");
      setExpiresHours("");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5 text-xs">
      <div>
        <h2 className="text-sm font-bold text-white flex items-center gap-2">
          <KeyRound className="w-4 h-4 text-violet-300" />
          <span>Granular Permissions & Access Grants</span>
        </h2>
        <p className="text-slate-400 mt-1">
          Every grant requires an explicit justification and is immutably audit-logged. Administrators have no clinical PHI access unless <code className="text-amber-300">clinical_records.read</code> is actively granted.
        </p>
      </div>

      <form onSubmit={handleGrant} className="p-4 rounded-xl bg-[#060c1d]/80 border border-violet-500/20 grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
        <label className="space-y-1">
          <span className="text-slate-400 block">Target User</span>
          <select
            value={targetUserId || users[0]?.id || ""}
            onChange={(e) => setTargetUserId(e.target.value)}
            className="w-full bg-[#030712] border border-white/15 rounded-lg px-2.5 py-2 text-white"
          >
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.full_name} ({u.role})
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1">
          <span className="text-slate-400 block">Permission Key</span>
          <select
            value={permKey}
            onChange={(e) => setPermKey(e.target.value)}
            className="w-full bg-[#030712] border border-white/15 rounded-lg px-2.5 py-2 text-white font-mono"
          >
            {validKeys.map((k) => (
              <option key={k} value={k}>{k}</option>
            ))}
          </select>
        </label>
        <label className="space-y-1">
          <span className="text-slate-400 block">Reason (min 5 chars)</span>
          <input
            type="text"
            required
            minLength={5}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g., Compliance audit review"
            className="w-full bg-[#030712] border border-white/15 rounded-lg px-2.5 py-2 text-white"
          />
        </label>
        <div className="flex gap-2 items-end">
          <label className="space-y-1 w-24 shrink-0">
            <span className="text-slate-400 block">TTL (hrs)</span>
            <input
              type="number"
              min={1}
              max={8760}
              value={expiresHours}
              onChange={(e) => setExpiresHours(e.target.value)}
              placeholder="Opt"
              className="w-full bg-[#030712] border border-white/15 rounded-lg px-2 py-2 text-white font-mono"
            />
          </label>
          <button
            type="submit"
            disabled={submitting || reason.trim().length < 5}
            className="flex-1 px-3 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white font-semibold cursor-pointer"
          >
            Grant
          </button>
        </div>
      </form>

      <div className="space-y-2">
        {grants.length === 0 ? (
          <div className="p-4 rounded-xl bg-[#060c1d]/80 border border-white/[0.08] text-slate-400 flex items-center gap-2">
            <Lock className="w-4 h-4 text-emerald-300" />
            <span>No elevated permission grants recorded yet (least-privilege baseline).</span>
          </div>
        ) : (
          grants.map((g) => (
            <div key={g.id} className="p-3.5 rounded-xl bg-[#060c1d]/80 border border-white/[0.08] flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-mono font-semibold text-violet-300">{g.permission_key}</span>
                  <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${g.is_active ? "bg-amber-950/60 text-amber-300 border border-amber-500/30" : "bg-slate-800 text-slate-400 border border-slate-700"}`}>
                    {g.is_active ? "ACTIVE" : "REVOKED"}
                  </span>
                  <span className="text-white font-medium">{g.admin_name}</span>
                  <span className="text-slate-500">({g.admin_email})</span>
                </div>
                <div className="text-slate-400">
                  Reason: {g.reason} • By: {g.granted_by_name}
                  {g.expires_at ? ` • Expires: ${new Date(g.expires_at).toLocaleString()}` : ""}
                  {g.revoked_at ? ` • Revoked: ${new Date(g.revoked_at).toLocaleString()}` : ""}
                </div>
              </div>
              {g.is_active && (
                <button
                  type="button"
                  onClick={() => onRevoke(g.id)}
                  className="px-3 py-1.5 rounded-lg bg-rose-950/60 hover:bg-rose-900 border border-rose-500/40 text-rose-200 font-semibold flex items-center gap-1 cursor-pointer"
                >
                  <ShieldOff className="w-3.5 h-3.5" /> Revoke
                </button>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
};

interface AiPerformancePanelProps {
  aiPerf: any;
  fallbackAi: any;
}

export const AdminAiPerformancePanel: React.FC<AiPerformancePanelProps> = ({ aiPerf, fallbackAi }) => {
  const bench = aiPerf?.offline_benchmarks || fallbackAi || {};
  const live = aiPerf?.live_telemetry || {};
  const providers = aiPerf?.providers || {};

  return (
    <div className="space-y-6 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-bold text-white flex items-center gap-2">
          <Cpu className="w-4 h-4 text-cyan-300" />
          <span>AI Model Performance & Runtime Telemetry</span>
        </h2>
        <span className="font-mono text-[10px] text-cyan-300 bg-cyan-950/50 border border-cyan-500/30 px-2.5 py-0.5 rounded-full">
          {providers.transcription_provider || "whisper"} • {providers.llm_provider || "llm"} ({providers.llm_model || "—"})
        </span>
      </div>

      {/* Offline / Synthetic Benchmarks */}
      <div className="space-y-2">
        <div className="flex items-center gap-2 text-slate-300 font-semibold">
          <span>Offline / Synthetic Evaluation Benchmarks</span>
          <span className="text-[10px] font-mono text-amber-300 bg-amber-950/40 border border-amber-500/30 px-1.5 py-0.5 rounded">
            offline_benchmark
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div className="p-4 rounded-xl bg-[#060c1d]/80 border border-white/[0.08]"><span className="text-slate-400 block">Classifier Accuracy</span><span className="text-2xl font-bold text-cyan-300">{bench.classifier_accuracy_pct ?? "—"}%</span></div>
          <div className="p-4 rounded-xl bg-[#060c1d]/80 border border-white/[0.08]"><span className="text-slate-400 block">Classifier Macro-F1</span><span className="text-2xl font-bold text-violet-300">{bench.classifier_macro_f1_pct ?? "—"}%</span></div>
          <div className="p-4 rounded-xl bg-[#060c1d]/80 border border-white/[0.08]"><span className="text-slate-400 block">Synthetic Fact Coverage</span><span className="text-2xl font-bold text-emerald-300">{bench.fact_coverage_pct ?? "—"}%</span></div>
          <div className="p-4 rounded-xl bg-[#060c1d]/80 border border-white/[0.08]"><span className="text-slate-400 block">Unsupported Claim Rate</span><span className="text-2xl font-bold text-emerald-400">{bench.unsupported_claim_rate_pct ?? "—"}%</span></div>
          <div className="p-4 rounded-xl bg-[#060c1d]/80 border border-white/[0.08]"><span className="text-slate-400 block">DIP OCR Avg CER (Post)</span><span className="text-2xl font-bold text-cyan-300">{bench.dip_ocr_cer_after_pct ?? "—"}%</span></div>
          <div className="p-4 rounded-xl bg-[#060c1d]/80 border border-white/[0.08]"><span className="text-slate-400 block">DIP OCR WER Gain</span><span className="text-2xl font-bold text-violet-300">+{bench.dip_ocr_wer_gain_pct ?? "—"}%</span></div>
        </div>
      </div>

      {/* Live DB Telemetry */}
      <div className="space-y-2">
        <div className="flex items-center gap-2 text-slate-300 font-semibold">
          <span>Live Production / Dev Telemetry</span>
          <span className="text-[10px] font-mono text-emerald-300 bg-emerald-950/40 border border-emerald-500/30 px-1.5 py-0.5 rounded">
            live_database
          </span>
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="p-3.5 rounded-xl bg-[#060c1d]/80 border border-white/[0.08]">
            <span className="text-slate-400 block">Avg Transcription Duration</span>
            <span className="text-lg font-bold text-white font-mono">
              {live.transcription_avg_duration_sec != null ? `${live.transcription_avg_duration_sec}s` : "—"}
            </span>
          </div>
          <div className="p-3.5 rounded-xl bg-[#060c1d]/80 border border-white/[0.08]">
            <span className="text-slate-400 block">Doctor Feedback Samples</span>
            <span className="text-lg font-bold text-cyan-300 font-mono">{live.feedback_samples_total ?? 0}</span>
          </div>
          <div className="p-3.5 rounded-xl bg-[#060c1d]/80 border border-white/[0.08]">
            <span className="text-slate-400 block">Significant Edits</span>
            <span className="text-lg font-bold text-amber-300 font-mono">{live.significant_doctor_edits ?? 0}</span>
          </div>
          <div className="p-3.5 rounded-xl bg-[#060c1d]/80 border border-white/[0.08]">
            <span className="text-slate-400 block">Avg Doctor Edit Ratio</span>
            <span className="text-lg font-bold text-violet-300 font-mono">
              {live.avg_doctor_edit_ratio != null ? `${(live.avg_doctor_edit_ratio * 100).toFixed(1)}%` : "—"}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};

interface DatabasePanelProps {
  dbHealth: any;
  onExportSnapshot: () => Promise<void>;
  exporting: boolean;
}

export const AdminDatabasePanel: React.FC<DatabasePanelProps> = ({
  dbHealth,
  onExportSnapshot,
  exporting,
}) => {
  if (!dbHealth) {
    return <div className="text-xs text-slate-400">Loading database & backup health...</div>;
  }

  const tables: Array<any> = dbHealth.tables || [];

  return (
    <div className="space-y-5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-white flex items-center gap-2">
            <Database className="w-4 h-4 text-emerald-300" />
            <span>Database, RLS & Backup Monitoring</span>
          </h2>
          <p className="text-slate-400 mt-0.5 font-mono text-[10px] truncate max-w-2xl">
            {dbHealth.server_version || dbHealth.dialect}
          </p>
        </div>
        <button
          type="button"
          onClick={onExportSnapshot}
          disabled={exporting}
          className="px-3.5 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white font-semibold flex items-center gap-1.5 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          <span>{exporting ? "Exporting..." : "Export Non-PHI Snapshot (JSON)"}</span>
        </button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="p-3.5 rounded-xl bg-[#060c1d]/80 border border-white/[0.08]">
          <span className="text-slate-400 block">Status / Latency</span>
          <span className="text-lg font-bold text-emerald-300 font-mono">{dbHealth.ping_ms ?? "—"} ms</span>
        </div>
        <div className="p-3.5 rounded-xl bg-[#060c1d]/80 border border-white/[0.08]">
          <span className="text-slate-400 block">DB Size</span>
          <span className="text-lg font-bold text-cyan-300 font-mono">
            {dbHealth.database_size_mb != null ? `${dbHealth.database_size_mb} MB` : "—"}
          </span>
        </div>
        <div className="p-3.5 rounded-xl bg-[#060c1d]/80 border border-white/[0.08]">
          <span className="text-slate-400 block">Active Connections</span>
          <span className="text-lg font-bold text-white font-mono">{dbHealth.active_connections ?? "—"}</span>
        </div>
        <div className="p-3.5 rounded-xl bg-[#060c1d]/80 border border-white/[0.08]">
          <span className="text-slate-400 block">Alembic Revision</span>
          <span className="text-sm font-bold text-violet-300 font-mono break-all">
            {dbHealth.alembic_revision || "—"}
          </span>
        </div>
        <div className="p-3.5 rounded-xl bg-[#060c1d]/80 border border-white/[0.08]">
          <span className="text-slate-400 block">RLS Coverage</span>
          <span className={`text-lg font-bold font-mono ${dbHealth.rls_all_enabled ? "text-emerald-300" : "text-amber-300"}`}>
            {dbHealth.rls_protected_tables}/{dbHealth.table_count}
          </span>
        </div>
      </div>

      {/* Storage & Backup Policy */}
      <div className="p-3.5 rounded-xl bg-[#060c1d]/80 border border-white/[0.08] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <HardDrive className="w-4 h-4 text-cyan-300 shrink-0" />
          <div>
            <div className="font-semibold text-white">
              Storage Backend: <span className="font-mono text-cyan-300">{dbHealth.storage_backend}</span> ({dbHealth.storage_health?.status || "unknown"})
            </div>
            <div className="text-slate-400 text-[11px]">{dbHealth.backup_policy?.note}</div>
          </div>
        </div>
        <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${dbHealth.rls_all_enabled ? "bg-emerald-950/60 text-emerald-300 border-emerald-500/30" : "bg-amber-950/60 text-amber-300 border-amber-500/30"}`}>
          {dbHealth.rls_all_enabled ? (
            <span className="flex items-center gap-1"><CheckCircle2 className="w-3 h-3" /> All Tables RLS Protected</span>
          ) : (
            <span className="flex items-center gap-1"><AlertTriangle className="w-3 h-3" /> Check RLS Status</span>
          )}
        </span>
      </div>

      {/* Table Inventory */}
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="text-slate-400 border-b border-white/10">
              <th className="py-2 pr-3">Table (mediscribe)</th>
              <th className="py-2 pr-3">Rows</th>
              <th className="py-2 pr-3">Size</th>
              <th className="py-2">RLS</th>
            </tr>
          </thead>
          <tbody>
            {tables.map((t) => (
              <tr key={t.table} className="border-b border-white/[0.05] font-mono">
                <td className="py-2 pr-3 text-white">{t.table}</td>
                <td className="py-2 pr-3 text-cyan-300">{t.row_count}</td>
                <td className="py-2 pr-3 text-slate-400">{t.size_pretty}</td>
                <td className="py-2">
                  {t.rls_enabled ? (
                    <span className="inline-flex items-center gap-1 text-emerald-300">
                      <ShieldCheck className="w-3.5 h-3.5" /> Enabled
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-rose-300">
                      <AlertTriangle className="w-3.5 h-3.5" /> Disabled
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
