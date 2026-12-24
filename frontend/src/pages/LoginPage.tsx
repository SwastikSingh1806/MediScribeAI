import React, { useState } from "react";
import { useAuth } from "../store/authContext";
import { Stethoscope, Lock, Mail, ShieldAlert, ArrowRight, CheckCircle2 } from "lucide-react";

export const LoginPage: React.FC = () => {
  const { login } = useAuth();
  const [email, setEmail] = useState("doctor@mediscribe.local");
  const [password, setPassword] = useState("Doctor123!");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsLoading(true);
    try {
      await login(email, password);
    } catch (err: any) {
      setError(err.detail || "Authentication failed. Check server status.");
    } finally {
      setIsLoading(false);
    }
  };

  const selectDemoUser = (demoEmail: string) => {
    setEmail(demoEmail);
    setPassword(demoEmail.startsWith("admin") ? "Admin123!" : "Doctor123!");
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-[#030712] relative overflow-hidden text-slate-100 font-sans selection:bg-violet-600/30 selection:text-cyan-200">
      {/* Ambient Lighting & High-Tech Medical Matrix Depth */}
      <div className="fixed inset-0 bg-tech-grid opacity-30 pointer-events-none z-0" aria-hidden="true" />
      <div className="fixed -top-48 -left-48 w-[600px] h-[600px] rounded-full bg-violet-600/15 blur-[140px] pointer-events-none z-0 animate-pulse-subtle" aria-hidden="true" />
      <div className="fixed -bottom-48 -right-48 w-[600px] h-[600px] rounded-full bg-cyan-500/12 blur-[150px] pointer-events-none z-0" aria-hidden="true" />

      <div className="max-w-md w-full relative z-10">
        {/* Header Branding */}
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-gradient-to-tr from-violet-600 via-indigo-600 to-cyan-500 shadow-2xl shadow-violet-600/30 mb-4 ring-1 ring-white/20">
            <Stethoscope className="w-8 h-8 text-white" />
          </div>
          <h1 className="text-3xl font-extrabold bg-gradient-to-r from-white via-slate-100 to-cyan-200 bg-clip-text text-transparent tracking-tight">
            MediScribe AI
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Clinical Ambient Documentation & Scribe Assistant
          </p>
          <div className="mt-2 inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-violet-950/60 text-cyan-300 border border-violet-500/30 shadow-[0_0_12px_rgba(139,92,246,0.2)]">
            <ShieldAlert className="w-3.5 h-3.5 text-cyan-400" />
            <span>AI Drafts Only • Doctor Verification Mandate</span>
          </div>
        </div>

        {/* Card Form */}
        <div className="glass-panel border border-white/10 rounded-2xl p-6 sm:p-8 shadow-2xl relative overflow-hidden">
          <h2 className="text-lg font-bold text-white mb-4">Provider Authentication</h2>

          {error && (
            <div className="mb-4 p-3.5 rounded-xl bg-red-950/60 border border-red-500/50 text-red-200 text-xs flex items-start gap-2.5 shadow-sm">
              <ShieldAlert className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                Clinical Email
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-500 absolute left-3.5 top-3.5" />
                <input
                  type="text"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="doctor@hospital.org"
                  className="w-full bg-[#060c1d]/90 border border-white/10 rounded-xl pl-10 pr-4 py-2.5 text-sm text-white focus:outline-none focus:border-cyan-500/60 focus:ring-2 focus:ring-violet-500/30 transition-all shadow-inner"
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
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="w-full bg-[#060c1d]/90 border border-white/10 rounded-xl pl-10 pr-4 py-2.5 text-sm text-white focus:outline-none focus:border-cyan-500/60 focus:ring-2 focus:ring-violet-500/30 transition-all shadow-inner"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="w-full mt-2 py-3 px-4 rounded-xl bg-gradient-to-r from-violet-600 via-indigo-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 text-white font-bold text-sm shadow-xl shadow-violet-600/30 flex items-center justify-center gap-2 transition-all disabled:opacity-50 cursor-pointer"
            >
              {isLoading ? (
                <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
              ) : (
                <>
                  <span>Sign In to Clinical Console</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>

          {/* Quick Demo Logins */}
          <div className="mt-6 pt-5 border-t border-white/[0.08]">
            <p className="text-xs font-semibold text-slate-400 mb-2.5">Quick Demo Accounts (Synthetic):</p>
            <div className="space-y-1.5">
              <button
                type="button"
                onClick={() => selectDemoUser("doctor@mediscribe.local")}
                className={`w-full text-left px-3.5 py-2.5 rounded-xl text-xs flex items-center justify-between transition-all cursor-pointer ${
                  email === "doctor@mediscribe.local"
                    ? "bg-violet-950/60 border border-violet-500/60 text-cyan-200 shadow-md shadow-violet-950/40"
                    : "bg-[#060c1d]/60 hover:bg-[#080f24] border border-white/10 text-slate-300"
                }`}
              >
                <span>Dr. Sarah Chen, MD (Primary Doctor)</span>
                {email === "doctor@mediscribe.local" && <CheckCircle2 className="w-3.5 h-3.5 text-cyan-400" />}
              </button>

              <button
                type="button"
                onClick={() => selectDemoUser("dr.smith@mediscribe.local")}
                className={`w-full text-left px-3.5 py-2.5 rounded-xl text-xs flex items-center justify-between transition-all cursor-pointer ${
                  email === "dr.smith@mediscribe.local"
                    ? "bg-violet-950/60 border border-violet-500/60 text-cyan-200 shadow-md shadow-violet-950/40"
                    : "bg-[#060c1d]/60 hover:bg-[#080f24] border border-white/10 text-slate-300"
                }`}
              >
                <span>Dr. James Smith, MD (Doctor B - Isolation Test)</span>
                {email === "dr.smith@mediscribe.local" && <CheckCircle2 className="w-3.5 h-3.5 text-cyan-400" />}
              </button>

              <button
                type="button"
                onClick={() => selectDemoUser("admin@mediscribe.local")}
                className={`w-full text-left px-3.5 py-2.5 rounded-xl text-xs flex items-center justify-between transition-all cursor-pointer ${
                  email === "admin@mediscribe.local"
                    ? "bg-violet-950/60 border border-violet-500/60 text-cyan-200 shadow-md shadow-violet-950/40"
                    : "bg-[#060c1d]/60 hover:bg-[#080f24] border border-white/10 text-slate-300"
                }`}
              >
                <span>Clinical Administrator (Audit Log Viewer)</span>
                {email === "admin@mediscribe.local" && <CheckCircle2 className="w-3.5 h-3.5 text-cyan-400" />}
              </button>
            </div>
          </div>
        </div>

        {/* Footer Notice */}
        <p className="text-center text-xs text-slate-500 mt-6 font-mono">
          Phase 1 Foundation • Full-Stack Healthcare Software Architecture Prototype
        </p>
      </div>
    </div>
  );
};
