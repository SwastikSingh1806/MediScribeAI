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
    <div className="min-h-screen flex items-center justify-center p-4 bg-gradient-to-br from-slate-950 via-slate-900 to-sky-950">
      <div className="max-w-md w-full">
        {/* Header Branding */}
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-gradient-to-tr from-sky-500 to-teal-400 shadow-xl shadow-sky-500/25 mb-4">
            <Stethoscope className="w-8 h-8 text-white" />
          </div>
          <h1 className="text-3xl font-extrabold text-white tracking-tight">MediScribe AI</h1>
          <p className="text-sm text-slate-400 mt-1">
            Clinical Ambient Documentation & Scribe Assistant
          </p>
          <div className="mt-2 inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-sky-950/80 text-sky-400 border border-sky-800">
            <ShieldAlert className="w-3.5 h-3.5" />
            <span>AI Drafts Only • Doctor Verification Mandate</span>
          </div>
        </div>

        {/* Card Form */}
        <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-6 sm:p-8 shadow-2xl backdrop-blur-xl">
          <h2 className="text-lg font-semibold text-white mb-4">Provider Authentication</h2>

          {error && (
            <div className="mb-4 p-3.5 rounded-xl bg-red-950/60 border border-red-800/80 text-red-200 text-xs flex items-start gap-2.5">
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
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-10 pr-4 py-2.5 text-sm text-white focus:outline-none focus:border-sky-500 focus:ring-1 focus:ring-sky-500 transition-colors"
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
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-10 pr-4 py-2.5 text-sm text-white focus:outline-none focus:border-sky-500 focus:ring-1 focus:ring-sky-500 transition-colors"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="w-full mt-2 py-3 px-4 rounded-xl bg-gradient-to-r from-sky-500 to-teal-500 hover:from-sky-600 hover:to-teal-600 text-white font-semibold text-sm shadow-lg shadow-sky-500/20 flex items-center justify-center gap-2 transition-all disabled:opacity-50"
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
          <div className="mt-6 pt-5 border-t border-slate-800/80">
            <p className="text-xs font-medium text-slate-400 mb-2.5">Quick Demo Accounts (Synthetic):</p>
            <div className="space-y-1.5">
              <button
                type="button"
                onClick={() => selectDemoUser("doctor@mediscribe.local")}
                className={`w-full text-left px-3 py-2 rounded-lg text-xs flex items-center justify-between transition-colors ${
                  email === "doctor@mediscribe.local"
                    ? "bg-sky-950 border border-sky-800 text-sky-200"
                    : "bg-slate-950/60 hover:bg-slate-800 text-slate-300"
                }`}
              >
                <span>Dr. Sarah Chen, MD (Primary Doctor)</span>
                {email === "doctor@mediscribe.local" && <CheckCircle2 className="w-3.5 h-3.5 text-sky-400" />}
              </button>

              <button
                type="button"
                onClick={() => selectDemoUser("dr.smith@mediscribe.local")}
                className={`w-full text-left px-3 py-2 rounded-lg text-xs flex items-center justify-between transition-colors ${
                  email === "dr.smith@mediscribe.local"
                    ? "bg-sky-950 border border-sky-800 text-sky-200"
                    : "bg-slate-950/60 hover:bg-slate-800 text-slate-300"
                }`}
              >
                <span>Dr. James Smith, MD (Doctor B - Isolation Test)</span>
                {email === "dr.smith@mediscribe.local" && <CheckCircle2 className="w-3.5 h-3.5 text-sky-400" />}
              </button>

              <button
                type="button"
                onClick={() => selectDemoUser("admin@mediscribe.local")}
                className={`w-full text-left px-3 py-2 rounded-lg text-xs flex items-center justify-between transition-colors ${
                  email === "admin@mediscribe.local"
                    ? "bg-sky-950 border border-sky-800 text-sky-200"
                    : "bg-slate-950/60 hover:bg-slate-800 text-slate-300"
                }`}
              >
                <span>Clinical Administrator (Audit Log Viewer)</span>
                {email === "admin@mediscribe.local" && <CheckCircle2 className="w-3.5 h-3.5 text-sky-400" />}
              </button>
            </div>
          </div>
        </div>

        {/* Footer Notice */}
        <p className="text-center text-xs text-slate-500 mt-6">
          Phase 1 Foundation • Full-Stack Healthcare Software Architecture Prototype
        </p>
      </div>
    </div>
  );
};
