import React, { useEffect, useState, useCallback } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { API_BASE } from "../api/client";
import { useAuth } from "../store/authContext";
import {
  AdminAnalyticsPanel,
  AdminPermissionsPanel,
  AdminAiPerformancePanel,
  AdminDatabasePanel,
} from "../components/AdminSystemPanels";
import { GlassSkeletonGrid } from "../components/PortalLoadingSkeleton";
import {
  ShieldCheck,
  Users,
  Stethoscope,
  Activity,
  BarChart3,
  FileSearch,
  Settings,
  CheckCircle2,
  XCircle,
  Lock,
  RefreshCw,
  LogOut,
  Cpu,
  AlertTriangle,
  Database,
  KeyRound,
  Search,
  Download,
  TrendingUp,
} from "lucide-react";

type AdminTab =
  | "overview"
  | "analytics"
  | "approvals"
  | "patients"
  | "users"
  | "permissions"
  | "ai"
  | "audit"
  | "database"
  | "settings";

interface AdminDashboardPageProps {
  onOpenClinicalConsole?: () => void;
  onLogout?: () => void;
}

function escapeCsvCell(value: unknown): string {
  let str = value == null ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = "'" + str;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

export const AdminDashboardPage: React.FC<AdminDashboardPageProps> = ({
  onOpenClinicalConsole,
  onLogout,
}) => {
  const { user, token, logout, updateCurrentUser } = useAuth();
  const [tab, setTab] = useState<AdminTab>("overview");
  const [overview, setOverview] = useState<any>(null);
  const [analytics, setAnalytics] = useState<any>(null);
  const [users, setUsers] = useState<any[]>([]);
  const [patients, setPatients] = useState<any[]>([]);
  const [permissionsData, setPermissionsData] = useState<{ valid_keys: string[]; grants: any[] } | null>(null);
  const [aiPerf, setAiPerf] = useState<any>(null);
  const [dbHealth, setDbHealth] = useState<any>(null);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [exportingSnapshot, setExportingSnapshot] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Filters
  const [userSearch, setUserSearch] = useState("");
  const [userRoleFilter, setUserRoleFilter] = useState("");
  const [patientSearch, setPatientSearch] = useState("");
  const [auditActionFilter, setAuditActionFilter] = useState("");
  const [auditResourceFilter, setAuditResourceFilter] = useState("");
  const [auditLimit, setAuditLimit] = useState(50);

  const authHeaders = useCallback(
    () => ({
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    }),
    [token]
  );

  const loadAuditLogs = useCallback(async () => {
    const params = new URLSearchParams({ limit: String(auditLimit) });
    if (auditActionFilter.trim()) params.set("action", auditActionFilter.trim());
    if (auditResourceFilter.trim()) params.set("resource_type", auditResourceFilter.trim());
    const aRes = await fetch(`${API_BASE}/audit-logs?${params.toString()}`, { headers: authHeaders() });
    if (aRes.ok) setAuditLogs(await aRes.json());
  }, [authHeaders, auditLimit, auditActionFilter, auditResourceFilter]);

  const loadAll = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ limit: String(auditLimit) });
      if (auditActionFilter.trim()) params.set("action", auditActionFilter.trim());
      if (auditResourceFilter.trim()) params.set("resource_type", auditResourceFilter.trim());

      const [ovRes, uRes, pRes, aRes, anRes, permRes, aiRes, dbRes] = await Promise.all([
        fetch(`${API_BASE}/admin/overview`, { headers: authHeaders() }),
        fetch(`${API_BASE}/admin/users`, { headers: authHeaders() }),
        fetch(`${API_BASE}/admin/patients`, { headers: authHeaders() }),
        fetch(`${API_BASE}/audit-logs?${params.toString()}`, { headers: authHeaders() }),
        fetch(`${API_BASE}/admin/analytics`, { headers: authHeaders() }),
        fetch(`${API_BASE}/admin/permissions`, { headers: authHeaders() }),
        fetch(`${API_BASE}/admin/ai-performance`, { headers: authHeaders() }),
        fetch(`${API_BASE}/admin/database-health`, { headers: authHeaders() }),
      ]);
      if (!ovRes.ok) {
        const d = await ovRes.json().catch(() => ({}));
        throw new Error(d.detail || "Administrator privileges required.");
      }
      setOverview(await ovRes.json());
      if (uRes.ok) setUsers(await uRes.json());
      if (pRes.ok) setPatients(await pRes.json());
      if (aRes.ok) setAuditLogs(await aRes.json());
      if (anRes.ok) setAnalytics(await anRes.json());
      if (permRes.ok) setPermissionsData(await permRes.json());
      if (aiRes.ok) setAiPerf(await aiRes.json());
      if (dbRes.ok) setDbHealth(await dbRes.json());
    } catch (err: any) {
      setError(err?.message || "Failed to load admin dashboard.");
    } finally {
      setIsLoading(false);
    }
  }, [authHeaders, auditLimit, auditActionFilter, auditResourceFilter]);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) loadAll();
    });
    return () => {
      active = false;
    };
  }, [loadAll]);

  const updateUser = async (userId: string, body: Record<string, any>, msg: string) => {
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`${API_BASE}/admin/users/${userId}`, {
        method: "PATCH",
        headers: authHeaders(),
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || "Update failed.");
      setNotice(msg);
      await loadAll();
    } catch (err: any) {
      setError(err?.message || "Could not update user.");
    }
  };

  const assignDoctor = async (patientId: string, doctorId: string) => {
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`${API_BASE}/admin/patients/${patientId}`, {
        method: "PATCH",
        headers: authHeaders(),
        body: JSON.stringify({ assigned_doctor_id: doctorId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || "Assignment failed.");
      setNotice("Assigned doctor updated and audited.");
      await loadAll();
    } catch (err: any) {
      setError(err?.message || "Could not update patient assignment.");
    }
  };

  const grantPermission = async (payload: {
    admin_user_id: string;
    permission_key: string;
    reason: string;
    expires_in_hours?: number;
  }) => {
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`${API_BASE}/admin/permissions`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || "Permission grant failed.");
      setNotice(`Granted ${payload.permission_key} and recorded audit log.`);
      await loadAll();
    } catch (err: any) {
      setError(err?.message || "Could not grant permission.");
    }
  };

  const revokePermission = async (permissionId: string) => {
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`${API_BASE}/admin/permissions/${permissionId}/revoke`, {
        method: "POST",
        headers: authHeaders(),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || "Revocation failed.");
      setNotice("Permission revoked and recorded audit log.");
      await loadAll();
    } catch (err: any) {
      setError(err?.message || "Could not revoke permission.");
    }
  };

  const exportSnapshot = async () => {
    setError(null);
    setNotice(null);
    setExportingSnapshot(true);
    try {
      const res = await fetch(`${API_BASE}/admin/backups/export`, {
        method: "POST",
        headers: authHeaders(),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        throw new Error(d.detail || "Snapshot export failed.");
      }
      const sha = res.headers.get("X-Snapshot-SHA256") || "";
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `mediscribe_snapshot_${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setNotice(`Non-PHI snapshot downloaded${sha ? ` (SHA-256: ${sha.slice(0, 16)}…)` : ""}.`);
      await loadAll();
    } catch (err: any) {
      setError(err?.message || "Could not export snapshot.");
    } finally {
      setExportingSnapshot(false);
    }
  };

  const exportAuditCsv = () => {
    const header = ["timestamp", "action", "resource_type", "resource_id", "ip_address", "details_json"];
    const rows = auditLogs.map((l) => [
      escapeCsvCell(l.timestamp),
      escapeCsvCell(l.action),
      escapeCsvCell(l.resource_type),
      escapeCsvCell(l.resource_id),
      escapeCsvCell(l.ip_address),
      escapeCsvCell(l.details_json ? JSON.stringify(l.details_json) : ""),
    ]);
    const csv = [header.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `mediscribe_audit_logs_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const toggleMyMfa = async () => {
    if (!user) return;
    const next = !(user as any).mfa_enabled;
    try {
      const res = await fetch(`${API_BASE}/auth/mfa/toggle`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({ enabled: next }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || "Failed to update MFA setting.");
      updateCurrentUser(data);
      setNotice(`MFA ${next ? "enabled" : "disabled"} for your administrator account.`);
      await loadAll();
    } catch (err: any) {
      setError(err?.message || "MFA toggle failed.");
    }
  };

  const doctors = users.filter((u) => u.role === "doctor");
  const pendingDoctors = doctors.filter((u) => u.approval_status === "pending");

  const filteredUsers = users.filter((u) => {
    if (userRoleFilter && u.role !== userRoleFilter) return false;
    if (!userSearch.trim()) return true;
    const q = userSearch.trim().toLowerCase();
    return (
      (u.full_name || "").toLowerCase().includes(q) ||
      (u.email || "").toLowerCase().includes(q) ||
      (u.license_number || "").toLowerCase().includes(q)
    );
  });

  const filteredPatients = patients.filter((p) => {
    if (!patientSearch.trim()) return true;
    const q = patientSearch.trim().toLowerCase();
    return (
      (p.full_name || "").toLowerCase().includes(q) ||
      (p.mrn || "").toLowerCase().includes(q) ||
      (p.email || "").toLowerCase().includes(q) ||
      (p.phone || "").toLowerCase().includes(q)
    );
  });

  const tabs: Array<{ id: AdminTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: "overview", label: "Overview", icon: BarChart3 },
    { id: "analytics", label: "Analytics", icon: TrendingUp },
    { id: "approvals", label: `Doctor Approvals (${pendingDoctors.length})`, icon: Stethoscope },
    { id: "patients", label: "Patients", icon: Users },
    { id: "users", label: "Users & Roles", icon: ShieldCheck },
    { id: "permissions", label: "Permissions", icon: KeyRound },
    { id: "ai", label: "AI Performance", icon: Cpu },
    { id: "audit", label: "Audit Logs", icon: FileSearch },
    { id: "database", label: "DB & Backups", icon: Database },
    { id: "settings", label: "Settings", icon: Settings },
  ];

  const kpis = overview?.kpis || {};
  const sys = overview?.system_metrics || {};
  const cfg = overview?.settings_summary || {};
  const recentErrors: Array<any> = sys.recent_errors || [];

  return (
    <div className="min-h-screen bg-[#030712] text-slate-100 p-4 sm:p-6 lg:p-8 relative overflow-hidden">
      <div className="fixed inset-0 bg-tech-grid opacity-25 pointer-events-none z-0" aria-hidden="true" />
      <div className="fixed -top-48 -left-48 w-[580px] h-[580px] rounded-full bg-violet-600/12 blur-[140px] pointer-events-none z-0" aria-hidden="true" />

      <div className="max-w-7xl mx-auto relative z-10 space-y-5">
        {/* Header */}
        <div className="glass-panel rounded-2xl p-5 border border-violet-500/25 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-violet-500/20 border border-violet-400/35 flex items-center justify-center">
              <ShieldCheck className="w-6 h-6 text-violet-300" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-white">Administrator Governance Console</h1>
              <p className="text-xs text-slate-400">
                {user?.full_name} • Explicit clinical access:{" "}
                <span className={overview?.admin_clinical_access_granted ? "text-amber-300 font-semibold" : "text-emerald-300 font-semibold"}>
                  {overview?.admin_clinical_access_granted ? "GRANTED (Audited)" : "RESTRICTED (Default)"}
                </span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={loadAll} className="px-3 py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-xs font-semibold flex items-center gap-1.5 cursor-pointer">
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? "animate-spin text-violet-300" : ""}`} />
              <span>Refresh</span>
            </button>
            {onOpenClinicalConsole && (
              <button type="button" onClick={onOpenClinicalConsole} className="px-3 py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-xs font-semibold cursor-pointer">
                Open Main Console
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                logout();
                onLogout?.();
              }}
              className="px-3 py-2 rounded-xl bg-rose-950/50 hover:bg-rose-900/60 border border-rose-500/30 text-rose-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>

        {/* Restricted Clinical Access Banner */}
        {!overview?.admin_clinical_access_granted && (
          <div className="p-3.5 rounded-xl bg-violet-950/35 border border-violet-500/30 text-xs text-violet-200 flex items-center gap-2.5">
            <Lock className="w-4 h-4 text-violet-300 shrink-0" />
            <span>
              By policy, administrators do not automatically have unrestricted access to clinical records (allergies, notes, prescriptions). Every sensitive read and permission change is immutably audit-logged.
            </span>
          </div>
        )}

        {error && (
          <div className="p-3 rounded-xl bg-red-950/60 border border-red-500/40 text-red-200 text-xs flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {notice && (
          <div className="p-3 rounded-xl bg-emerald-950/60 border border-emerald-500/40 text-emerald-200 text-xs flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{notice}</span>
          </div>
        )}

        {/* KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="glass-card-3d rounded-2xl p-4 border-t-violet-400/30">
            <div className="text-xs text-slate-400 font-medium">Total Registered Patients</div>
            <div className="text-2xl font-bold text-white mt-1 font-mono">{kpis.total_patients ?? "—"}</div>
          </div>
          <div className="glass-card-3d rounded-2xl p-4 border-t-cyan-400/30">
            <div className="text-xs text-slate-400 font-medium">Total Registered Doctors</div>
            <div className="text-2xl font-bold text-cyan-300 mt-1 font-mono">{kpis.total_doctors ?? "—"}</div>
          </div>
          <div className="glass-card-3d rounded-2xl p-4 border-t-emerald-400/30">
            <div className="text-xs text-slate-400 font-medium">Active Users</div>
            <div className="text-2xl font-bold text-emerald-300 mt-1 font-mono">{kpis.active_users ?? "—"}</div>
          </div>
          <div className="glass-card-3d rounded-2xl p-4 border-t-amber-400/30">
            <div className="text-xs text-slate-400 font-medium">Pending Doctor Approvals</div>
            <div className="text-2xl font-bold text-amber-300 mt-1 font-mono">{kpis.pending_doctor_approvals ?? "—"}</div>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="flex flex-wrap gap-2">
          {tabs.map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`px-3 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 border cursor-pointer transition-all ${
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

        {/* Tab Content */}
        <div className="glass-panel rounded-2xl p-6 border border-violet-500/20 border-t-white/15 overflow-x-auto shadow-[0_20px_55px_-15px_rgba(109,40,217,0.2)]">
          {isLoading && !overview ? (
            <GlassSkeletonGrid cards={4} columns="grid-cols-1 sm:grid-cols-2 lg:grid-cols-4" label="Loading administrator dashboard" />
          ) : (
          <AnimatePresence mode="wait">
            <motion.div
              key={tab}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.16, ease: "easeOut" }}
            >
              {tab === "overview" && (
                <div className="space-y-6 text-xs">
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    <div className="space-y-3">
                      <h2 className="text-sm font-bold text-white flex items-center gap-2">
                        <Activity className="w-4 h-4 text-violet-300" />
                        <span>System Activity & HTTP Health</span>
                      </h2>
                      <div className="grid grid-cols-2 gap-3">
                        <div className="p-3.5 rounded-xl bg-[#060c1d]/80 border border-white/[0.08]"><span className="text-slate-400 block">Total Requests</span><span className="text-lg font-bold text-white font-mono">{sys.total_requests ?? 0}</span></div>
                        <div className="p-3.5 rounded-xl bg-[#060c1d]/80 border border-white/[0.08]"><span className="text-slate-400 block">Error Rate</span><span className="text-lg font-bold text-emerald-300 font-mono">{sys.error_rate_percentage ?? 0}%</span></div>
                        <div className="p-3.5 rounded-xl bg-[#060c1d]/80 border border-white/[0.08]"><span className="text-slate-400 block">Total Encounters</span><span className="text-lg font-bold text-cyan-300 font-mono">{kpis.total_encounters ?? 0}</span></div>
                        <div className="p-3.5 rounded-xl bg-[#060c1d]/80 border border-white/[0.08]"><span className="text-slate-400 block">Audit Events</span><span className="text-lg font-bold text-violet-300 font-mono">{kpis.total_audit_logs ?? 0}</span></div>
                      </div>
                      <div className="flex flex-wrap gap-2 font-mono text-[10px]">
                        <span className="px-2 py-1 rounded bg-emerald-950/50 border border-emerald-500/30 text-emerald-300">2xx: {sys.status_2xx ?? 0}</span>
                        <span className="px-2 py-1 rounded bg-cyan-950/50 border border-cyan-500/30 text-cyan-300">3xx: {sys.status_3xx ?? 0}</span>
                        <span className="px-2 py-1 rounded bg-amber-950/50 border border-amber-500/30 text-amber-300">4xx: {sys.status_4xx ?? 0}</span>
                        <span className="px-2 py-1 rounded bg-rose-950/50 border border-rose-500/30 text-rose-300">5xx: {sys.status_5xx ?? 0}</span>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <h2 className="text-sm font-bold text-white">Recent System Activity</h2>
                      {(overview?.recent_activity || []).slice(0, 6).map((act: any) => (
                        <div key={act.id} className="p-2.5 rounded-xl bg-[#060c1d]/80 border border-white/[0.08] flex items-center justify-between gap-2">
                          <span className="font-mono text-violet-300 font-semibold">{act.action}</span>
                          <span className="text-slate-400 truncate">{act.resource_type}</span>
                          <span className="text-slate-500 font-mono text-[10px] shrink-0">
                            {act.timestamp ? new Date(act.timestamp).toLocaleTimeString() : ""}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {recentErrors.length > 0 && (
                    <div className="space-y-2">
                      <h3 className="text-xs font-bold text-rose-300 flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        <span>Recent HTTP Errors (Latest {Math.min(6, recentErrors.length)})</span>
                      </h3>
                      {recentErrors.slice(0, 6).map((e, idx) => (
                        <div key={`${e.timestamp}-${idx}`} className="p-2 rounded-lg bg-rose-950/25 border border-rose-500/20 flex flex-wrap justify-between gap-2 font-mono text-[10px]">
                          <span className="text-rose-300">{e.status_code} {e.method}</span>
                          <span className="text-slate-300 truncate">{e.path}</span>
                          <span className="text-slate-500">{e.duration_ms}ms • {new Date(e.timestamp).toLocaleTimeString()}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {tab === "analytics" && <AdminAnalyticsPanel analytics={analytics} />}

              {tab === "approvals" && (
                <div className="space-y-3 text-xs">
                  <h2 className="text-sm font-bold text-white">Doctor Registration Verification & Approvals</h2>
                  {doctors.map((d) => (
                    <div key={d.id} className="p-4 rounded-xl bg-[#060c1d]/80 border border-white/[0.08] flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <div className="font-semibold text-white flex flex-wrap items-center gap-2">
                          <span>{d.full_name}</span>
                          <span className="text-slate-400 font-normal">({d.email})</span>
                          <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${d.is_verified ? "bg-cyan-950/60 text-cyan-300 border border-cyan-500/30" : "bg-slate-800 text-slate-400 border border-slate-700"}`}>
                            {d.is_verified ? "Verified" : "Unverified"}
                          </span>
                          {!d.is_active && (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-rose-950/60 text-rose-300 border border-rose-500/30">
                              Suspended
                            </span>
                          )}
                        </div>
                        <div className="text-slate-400 font-mono mt-0.5">
                          License: {d.license_number || "—"} • Status:{" "}
                          <strong className={d.approval_status === "approved" ? "text-emerald-300" : d.approval_status === "pending" ? "text-amber-300" : "text-rose-300"}>
                            {d.approval_status}
                          </strong>
                          {d.created_at ? ` • Registered: ${new Date(d.created_at).toLocaleDateString()}` : ""}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => updateUser(d.id, { is_verified: !d.is_verified }, `${d.is_verified ? "Unverified" : "Verified"} ${d.full_name}.`)}
                          className="px-2.5 py-1.5 rounded-lg bg-cyan-950/60 hover:bg-cyan-900 border border-cyan-500/40 text-cyan-200 font-semibold cursor-pointer"
                        >
                          {d.is_verified ? "Unverify" : "Verify"}
                        </button>
                        {d.approval_status !== "approved" && (
                          <button type="button" onClick={() => updateUser(d.id, { approval_status: "approved", is_verified: true, is_active: true }, `Approved ${d.full_name}.`)} className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold flex items-center gap-1 cursor-pointer">
                            <CheckCircle2 className="w-3.5 h-3.5" /> Approve
                          </button>
                        )}
                        {d.approval_status !== "rejected" && (
                          <button type="button" onClick={() => updateUser(d.id, { approval_status: "rejected", is_verified: false }, `Rejected ${d.full_name}.`)} className="px-3 py-1.5 rounded-lg bg-rose-950/60 hover:bg-rose-900 border border-rose-500/40 text-rose-200 font-semibold flex items-center gap-1 cursor-pointer">
                            <XCircle className="w-3.5 h-3.5" /> Reject
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => updateUser(d.id, { is_active: !d.is_active }, `${d.is_active ? "Suspended" : "Reactivated"} ${d.full_name}.`)}
                          className={`px-2.5 py-1.5 rounded-lg border font-semibold cursor-pointer ${d.is_active ? "bg-amber-950/60 text-amber-300 border-amber-500/40" : "bg-emerald-950/60 text-emerald-300 border-emerald-500/40"}`}
                        >
                          {d.is_active ? "Suspend" : "Reactivate"}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {tab === "patients" && (
                <div className="space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-sm font-bold text-white">Patient Account Management (Metadata Only Unless Permitted)</h2>
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-2.5" />
                      <input
                        type="text"
                        value={patientSearch}
                        onChange={(e) => setPatientSearch(e.target.value)}
                        placeholder="Search MRN, name, email..."
                        className="pl-8 pr-3 py-1.5 rounded-lg bg-[#060c1d] border border-white/10 text-white text-xs w-60"
                      />
                    </div>
                  </div>
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="text-slate-400 border-b border-white/10">
                        <th className="py-2 pr-3">MRN</th>
                        <th className="py-2 pr-3">Patient</th>
                        <th className="py-2 pr-3">Email / Phone</th>
                        <th className="py-2 pr-3">Portal Login</th>
                        <th className="py-2">Assigned Doctor</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredPatients.map((p) => (
                        <tr key={p.id} className="border-b border-white/[0.05]">
                          <td className="py-2.5 pr-3 font-mono text-cyan-300">{p.mrn}</td>
                          <td className="py-2.5 pr-3 font-semibold text-white">{p.full_name}</td>
                          <td className="py-2.5 pr-3 text-slate-400">{p.email || "—"} / {p.phone || "—"}</td>
                          <td className="py-2.5 pr-3">{p.has_portal_account ? <span className="text-emerald-300">Active</span> : <span className="text-slate-500">MRN Only</span>}</td>
                          <td className="py-2.5">
                            <select
                              value={p.assigned_doctor_id || ""}
                              onChange={(e) => e.target.value && assignDoctor(p.id, e.target.value)}
                              className="bg-[#060c1d] border border-white/10 rounded-lg px-2 py-1 text-xs text-white"
                            >
                              <option value="">Unassigned</option>
                              {doctors.map((d) => (
                                <option key={d.id} value={d.id}>{d.full_name}</option>
                              ))}
                            </select>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {tab === "users" && (
                <div className="space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-sm font-bold text-white">User Role & Account Status Management</h2>
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={userRoleFilter}
                        onChange={(e) => setUserRoleFilter(e.target.value)}
                        className="bg-[#060c1d] border border-white/10 rounded-lg px-2.5 py-1.5 text-white text-xs"
                      >
                        <option value="">All roles</option>
                        <option value="doctor">doctor</option>
                        <option value="admin">admin</option>
                      </select>
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-2.5" />
                        <input
                          type="text"
                          value={userSearch}
                          onChange={(e) => setUserSearch(e.target.value)}
                          placeholder="Search name, email, license..."
                          className="pl-8 pr-3 py-1.5 rounded-lg bg-[#060c1d] border border-white/10 text-white text-xs w-60"
                        />
                      </div>
                    </div>
                  </div>
                  {filteredUsers.map((u) => (
                    <div key={u.id} className="p-4 rounded-xl bg-[#060c1d]/80 border border-white/[0.08] flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <div className="font-semibold text-white">{u.full_name}</div>
                        <div className="text-slate-400">
                          {u.email} • MFA: {u.mfa_enabled ? "On" : "Off"} • Status: {u.is_active ? "Active" : "Suspended"}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          value={u.role}
                          onChange={(e) => updateUser(u.id, { role: e.target.value }, `Updated role for ${u.email} to ${e.target.value}.`)}
                          className="bg-[#060c1d] border border-white/10 rounded-lg px-2.5 py-1.5 text-white"
                        >
                          <option value="doctor">doctor</option>
                          <option value="admin">admin</option>
                        </select>
                        <button
                          type="button"
                          onClick={() => updateUser(u.id, { is_active: !u.is_active }, `${u.is_active ? "Suspended" : "Activated"} ${u.email}.`)}
                          className={`px-2.5 py-1.5 rounded-lg border font-semibold cursor-pointer ${u.is_active ? "bg-emerald-950/50 text-emerald-300 border-emerald-500/30" : "bg-rose-950/60 text-rose-300 border-rose-500/40"}`}
                        >
                          {u.is_active ? "Active (Suspend)" : "Suspended (Activate)"}
                        </button>
                        <button
                          type="button"
                          onClick={() => updateUser(u.id, { can_access_clinical_records: !u.can_access_clinical_records }, `Updated clinical record permission for ${u.email}.`)}
                          className={`px-2.5 py-1.5 rounded-lg border font-semibold cursor-pointer ${u.can_access_clinical_records ? "bg-amber-950/60 text-amber-300 border-amber-500/40" : "bg-slate-900 text-slate-400 border-white/10"}`}
                        >
                          Clinical Access: {u.can_access_clinical_records ? "ON" : "OFF"}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {tab === "permissions" && (
                <AdminPermissionsPanel
                  permissionsData={permissionsData}
                  users={users}
                  onGrant={grantPermission}
                  onRevoke={revokePermission}
                />
              )}

              {tab === "ai" && (
                <AdminAiPerformancePanel aiPerf={aiPerf} fallbackAi={overview?.ai_performance} />
              )}

              {tab === "audit" && (
                <div className="space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-sm font-bold text-white">Immutable Audit Logs</h2>
                    <button
                      type="button"
                      onClick={exportAuditCsv}
                      className="px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 text-slate-200 font-semibold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" /> Export CSV
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-2 items-center">
                    <input
                      type="text"
                      value={auditActionFilter}
                      onChange={(e) => setAuditActionFilter(e.target.value)}
                      placeholder="Filter action (e.g. ADMIN_USER_UPDATED)"
                      className="px-2.5 py-1.5 rounded-lg bg-[#060c1d] border border-white/10 text-white font-mono text-xs w-64"
                    />
                    <input
                      type="text"
                      value={auditResourceFilter}
                      onChange={(e) => setAuditResourceFilter(e.target.value)}
                      placeholder="Filter resource (e.g. USER, PATIENT)"
                      className="px-2.5 py-1.5 rounded-lg bg-[#060c1d] border border-white/10 text-white font-mono text-xs w-52"
                    />
                    <select
                      value={auditLimit}
                      onChange={(e) => setAuditLimit(Number(e.target.value))}
                      className="px-2.5 py-1.5 rounded-lg bg-[#060c1d] border border-white/10 text-white font-mono text-xs"
                    >
                      <option value={50}>Limit 50</option>
                      <option value={100}>Limit 100</option>
                      <option value={200}>Limit 200</option>
                    </select>
                    <button
                      type="button"
                      onClick={loadAuditLogs}
                      className="px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-semibold cursor-pointer"
                    >
                      Apply
                    </button>
                  </div>
                  <div className="space-y-2">
                    {auditLogs.map((l) => (
                      <div key={l.id} className="p-2.5 rounded-xl bg-[#060c1d]/80 border border-white/[0.06] space-y-1 font-mono">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-violet-300 font-semibold">{l.action}</span>
                          <span className="text-slate-300">{l.resource_type}: {l.resource_id}</span>
                          <span className="text-slate-500 text-[10px]">{l.ip_address} • {l.timestamp ? new Date(l.timestamp).toLocaleString() : ""}</span>
                        </div>
                        {l.details_json && Object.keys(l.details_json).length > 0 && (
                          <div className="text-[10px] text-slate-400 break-all">
                            {JSON.stringify(l.details_json)}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {tab === "database" && (
                <AdminDatabasePanel
                  dbHealth={dbHealth}
                  onExportSnapshot={exportSnapshot}
                  exporting={exportingSnapshot}
                />
              )}

              {tab === "settings" && (
                <div className="space-y-4 text-xs max-w-xl">
                  <h2 className="text-sm font-bold text-white">Application & Security Settings</h2>
                  <div className="p-4 rounded-xl bg-[#060c1d]/80 border border-white/[0.08] space-y-2">
                    <div className="flex justify-between"><span className="text-slate-400">Environment</span><span className="font-mono text-white">{cfg.environment}</span></div>
                    <div className="flex justify-between"><span className="text-slate-400">Storage Backend</span><span className="font-mono text-white">{cfg.storage_backend}</span></div>
                    <div className="flex justify-between"><span className="text-slate-400">Supabase DB Connected</span><span className="font-mono text-white">{String(cfg.is_supabase_db)}</span></div>
                    <div className="flex justify-between"><span className="text-slate-400">Transcription Provider</span><span className="font-mono text-cyan-300">{cfg.transcription_provider}</span></div>
                    <div className="flex justify-between"><span className="text-slate-400">LLM Provider / Model</span><span className="font-mono text-cyan-300">{cfg.llm_provider} ({cfg.llm_model})</span></div>
                  </div>
                  <div className="p-4 rounded-xl bg-[#060c1d]/80 border border-white/[0.08] flex items-center justify-between gap-3">
                    <div>
                      <div className="font-semibold text-white">Administrator MFA / OTP</div>
                      <div className="text-slate-400">Require a 6-digit verification code on sign in.</div>
                    </div>
                    <button type="button" onClick={toggleMyMfa} className="px-3.5 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white font-semibold cursor-pointer">
                      {(user as any)?.mfa_enabled ? "Disable MFA" : "Enable MFA"}
                    </button>
                  </div>
                </div>
              )}
            </motion.div>
          </AnimatePresence>
          )}
        </div>
      </div>
    </div>
  );
};
