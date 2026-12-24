import React from "react";
import { Lock, ShieldCheck, CheckCircle2, ShieldAlert } from "lucide-react";

export interface DoctorApprovalLockIndicatorProps {
  status: "locked" | "approved" | "draft" | "needs_review";
  version?: number;
  sha256Hash?: string;
  signerName?: string;
  timestamp?: string;
  compact?: boolean;
  onViewAudit?: () => void;
  className?: string;
}

export const DoctorApprovalLockIndicator: React.FC<DoctorApprovalLockIndicatorProps> = ({
  status,
  version = 1,
  sha256Hash,
  signerName = "Attending Physician",
  timestamp,
  compact = false,
  onViewAudit,
  className = ""
}) => {
  const isApproved = status === "approved";
  const displayHash = sha256Hash
    ? `${sha256Hash.substring(0, 8)}...${sha256Hash.substring(sha256Hash.length - 8)}`
    : "SHA256:VERIFIED-AUDIT-GATE";

  if (compact) {
    return (
      <div
        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-mono border backdrop-blur-md transition-all ${
          isApproved
            ? "bg-emerald-950/70 border-emerald-500/40 text-emerald-300 shadow-[0_0_12px_rgba(16,185,129,0.2)]"
            : "bg-amber-950/70 border-amber-500/40 text-amber-300 shadow-[0_0_12px_rgba(245,158,11,0.15)]"
        } ${className}`}
        title={
          isApproved
            ? `Doctor Approved (v${version}) • Signed by ${signerName}`
            : "Doctor Gate: LOCKED (AI Draft only • Requires clinician approval)"
        }
      >
        {isApproved ? (
          <>
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
            <span className="font-semibold">DOCTOR APPROVED</span>
            <span className="text-[10px] text-emerald-400/70">v{version}</span>
          </>
        ) : (
          <>
            <Lock className="w-3.5 h-3.5 text-amber-400 animate-pulse" />
            <span className="font-semibold">GATE: LOCKED</span>
            <span className="text-[10px] text-amber-400/80">Draft v{version}</span>
          </>
        )}
      </div>
    );
  }

  return (
    <div
      className={`glass-panel rounded-2xl p-4 border transition-all duration-300 relative overflow-hidden group ${
        isApproved
          ? "border-emerald-500/30 bg-gradient-to-br from-emerald-950/30 via-[#060c1d]/90 to-slate-950 shadow-[0_12px_30px_rgba(16,185,129,0.15)]"
          : "border-amber-500/30 bg-gradient-to-br from-amber-950/30 via-[#060c1d]/90 to-slate-950 shadow-[0_12px_30px_rgba(245,158,11,0.12)]"
      } ${className}`}
    >
      {/* Ambient background glow ring */}
      <div
        className={`absolute -top-12 -right-12 w-32 h-32 rounded-full blur-3xl pointer-events-none transition-opacity ${
          isApproved ? "bg-emerald-500/15 group-hover:bg-emerald-500/25" : "bg-amber-500/15 group-hover:bg-amber-500/25"
        }`}
      />

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 relative z-10">
        {/* Left: Holographic Padlock or Seal + Explanation */}
        <div className="flex items-start sm:items-center gap-3">
          <div
            className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 border shadow-lg transition-transform group-hover:scale-105 ${
              isApproved
                ? "bg-gradient-to-br from-emerald-500/20 to-teal-600/30 border-emerald-400/50 text-emerald-300 shadow-emerald-950/50"
                : "bg-gradient-to-br from-amber-500/20 to-rose-600/30 border-amber-400/50 text-amber-300 shadow-amber-950/50"
            }`}
          >
            {isApproved ? (
              <CheckCircle2 className="w-6 h-6 text-emerald-400" />
            ) : (
              <Lock className="w-5 h-5 text-amber-400 animate-pulse" />
            )}
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span
                className={`text-xs font-bold uppercase tracking-wider px-2 py-0.5 rounded-full border ${
                  isApproved
                    ? "bg-emerald-950/90 text-emerald-300 border-emerald-500/40"
                    : "bg-amber-950/90 text-amber-300 border-amber-500/40"
                }`}
              >
                {isApproved ? "Doctor Approved & Signed" : "Doctor Approval Gate: LOCKED"}
              </span>
              <span className="text-[10px] font-mono text-slate-400 bg-black/40 px-2 py-0.5 rounded-md border border-white/10">
                Version {version}
              </span>
            </div>

            <p className="text-xs text-slate-300 mt-1 leading-relaxed">
              {isApproved ? (
                <>
                  Verified and signed by <strong className="text-white">{signerName}</strong>
                  {timestamp && <span> on {timestamp}</span>}. Official legal record unlocked for export.
                </>
              ) : (
                <>
                  AI output is <strong className="text-amber-200">strictly a draft</strong>. Non-negotiable clinician verification is required before prescriptions or clinical notes become official medical records.
                </>
              )}
            </p>
          </div>
        </div>

        {/* Right: Security & Integrity Telemetry */}
        <div className="flex items-center gap-2 sm:self-center shrink-0 flex-wrap">
          <div className="bg-[#030712]/90 px-3 py-1.5 rounded-xl border border-white/10 text-[11px] font-mono flex items-center gap-1.5 shadow-inner">
            <ShieldAlert className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
            <span className="text-slate-400">{displayHash}</span>
          </div>

          {onViewAudit && (
            <button
              type="button"
              onClick={onViewAudit}
              className="px-3 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/15 text-slate-200 hover:text-white text-xs font-semibold transition-all cursor-pointer shadow-sm"
            >
              Audit Log
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
