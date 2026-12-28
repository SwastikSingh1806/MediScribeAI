import React, { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { useAuth } from "../store/authContext";
import { API_BASE, type User } from "../api/client";
import {
  Stethoscope,
  Lock,
  Mail,
  ShieldAlert,
  ShieldCheck,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  UserPlus,
  BadgeCheck,
} from "lucide-react";

interface LoginPageProps {
  portalMode?: "doctor" | "admin";
  onBack?: () => void;
  onOpenRoleSelect?: () => void;
  onAuthenticated?: (user?: User) => void;
}

type ActivePanel = "login" | "mfa" | "forgot" | "register";

export const LoginPage: React.FC<LoginPageProps> = ({
  portalMode,
  onBack,
  onOpenRoleSelect,
  onAuthenticated,
}) => {
  const { login, verifyMfa } = useAuth();
  const isAdminMode = portalMode === "admin";
  const isDoctorMode = portalMode === "doctor";

  const [panel, setPanel] = useState<ActivePanel>("login");
  // Never hardcode administrator credentials in frontend code.
  const [email, setEmail] = useState(isAdminMode ? "" : "doctor@mediscribe.local");
  const [password, setPassword] = useState(isAdminMode ? "" : "Doctor123!");
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // MFA state
  const [mfaChallengeId, setMfaChallengeId] = useState<string>("");
  const [mfaCode, setMfaCode] = useState<string>("");
  const [devOtpHint, setDevOtpHint] = useState<string | null>(null);

  // Forgot / Reset state
  const [forgotEmail, setForgotEmail] = useState("");
  const [resetToken, setResetToken] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [resetIssued, setResetIssued] = useState(false);

  // Doctor onboarding state
  const [regName, setRegName] = useState("");
  const [regEmail, setRegEmail] = useState("");
  const [regLicense, setRegLicense] = useState("");
  const [regPassword, setRegPassword] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setIsLoading(true);
    try {
      const result = await login(email, password, rememberMe);
      if (result.mfaRequired && result.challengeId) {
        setMfaChallengeId(result.challengeId);
        setDevOtpHint(result.devOtpHint || null);
        setMfaCode("");
        setPanel("mfa");
        return;
      }
      onAuthenticated?.(result.user);
    } catch (err: any) {
      setError(err.detail || "Authentication failed. Check server status.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleMfaSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsLoading(true);
    try {
      const user = await verifyMfa(mfaChallengeId, mfaCode);
      onAuthenticated?.(user);
    } catch (err: any) {
      setError(err.detail || "Invalid verification code.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setIsLoading(true);
    try {
      const res = await fetch(`${API_BASE}/auth/forgot-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: forgotEmail.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || "Could not process reset request.");
      setSuccessMsg(data.message || "Reset instructions issued.");
      if (data.dev_reset_token) {
        setResetToken(data.dev_reset_token);
      }
      setResetIssued(true);
    } catch (err: any) {
      setError(err?.message || "Reset request failed.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setIsLoading(true);
    try {
      const res = await fetch(`${API_BASE}/auth/reset-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: resetToken.trim(), new_password: newPassword }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || "Could not reset password.");
      setSuccessMsg("Password updated. You can now sign in with your new password.");
      setResetIssued(false);
      setNewPassword("");
      setPanel("login");
    } catch (err: any) {
      setError(err?.message || "Password reset failed.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleRegisterDoctor = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setIsLoading(true);
    try {
      const res = await fetch(`${API_BASE}/auth/register-doctor`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          full_name: regName.trim(),
          email: regEmail.trim(),
          license_number: regLicense.trim(),
          password: regPassword,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || "Registration failed.");
      setSuccessMsg(
        `Registration submitted for ${data.full_name}. Account status is 'pending' until an administrator approves verification.`
      );
      setRegName("");
      setRegEmail("");
      setRegLicense("");
      setRegPassword("");
      setPanel("login");
    } catch (err: any) {
      setError(err?.message || "Doctor registration failed.");
    } finally {
      setIsLoading(false);
    }
  };

  const selectDemoUser = (demoEmail: string) => {
    setEmail(demoEmail);
    setPassword("Doctor123!");
    setError(null);
  };

  const headingTitle = isAdminMode
    ? "Administrator Portal"
    : isDoctorMode
    ? "Doctor Portal"
    : "MediScribe AI";

  const formHeading = isAdminMode
    ? "Administrator Authentication"
    : isDoctorMode
    ? "Doctor Authentication"
    : "Provider Authentication";

  const subtitle = isAdminMode
    ? "Secure platform governance, approvals, analytics, and audit oversight"
    : isDoctorMode
    ? "Manage consultations, AI clinical notes, prescriptions, and patient records"
    : "Clinical Ambient Documentation & Scribe Assistant";

  const buttonLabel = isAdminMode
    ? "Secure Admin Login"
    : isDoctorMode
    ? "Secure Doctor Login"
    : "Sign In to Clinical Console";

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-[#030712] relative overflow-hidden text-slate-100 font-sans selection:bg-violet-600/30 selection:text-cyan-200">
      <div className="fixed inset-0 bg-tech-grid opacity-30 pointer-events-none z-0" aria-hidden="true" />
      <div
        className={`fixed -top-48 -left-48 w-[600px] h-[600px] rounded-full blur-[140px] pointer-events-none z-0 animate-pulse-subtle ${
          isAdminMode ? "bg-violet-600/18" : "bg-cyan-500/14"
        }`}
        aria-hidden="true"
      />
      <div
        className={`fixed -bottom-48 -right-48 w-[600px] h-[600px] rounded-full blur-[150px] pointer-events-none z-0 ${
          isAdminMode ? "bg-indigo-600/14" : "bg-violet-600/12"
        }`}
        aria-hidden="true"
      />

      <div className="max-w-md w-full relative z-10">
        {onBack && (
          <a
            href="/login"
            onClick={(e) => {
              if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                e.preventDefault();
                onBack();
              }
            }}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-cyan-300 transition-colors mb-5"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Portal Selection</span>
          </a>
        )}

        {/* Header Branding */}
        <div className="text-center mb-7">
          <div
            className={`inline-flex items-center justify-center w-16 h-16 rounded-2xl shadow-2xl mb-4 ring-1 ring-white/20 ${
              isAdminMode
                ? "bg-gradient-to-tr from-violet-600 via-purple-600 to-indigo-500 shadow-violet-600/35"
                : "bg-gradient-to-tr from-cyan-600 via-blue-600 to-indigo-500 shadow-cyan-600/30"
            }`}
          >
            {isAdminMode ? (
              <ShieldCheck className="w-8 h-8 text-white" />
            ) : (
              <Stethoscope className="w-8 h-8 text-white" />
            )}
          </div>
          <h1 className="text-3xl font-extrabold bg-gradient-to-r from-white via-slate-100 to-cyan-200 bg-clip-text text-transparent tracking-tight">
            {headingTitle}
          </h1>
          <p className="text-sm text-slate-400 mt-1">{subtitle}</p>
          <div className="mt-2 inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-violet-950/60 text-cyan-300 border border-violet-500/30">
            {isAdminMode ? (
              <>
                <Lock className="w-3 h-3 text-violet-300" />
                <span>Explicit Clinical Permissions • Audited Access</span>
              </>
            ) : (
              <>
                <BadgeCheck className="w-3.5 h-3.5 text-cyan-400" />
                <span>Verified Medical Access • AI Drafts Only</span>
              </>
            )}
          </div>
        </div>

        {/* Main Glass Panel */}
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
          className={`glass-panel rounded-2xl p-6 sm:p-8 shadow-2xl relative overflow-hidden border border-t-white/20 ${
            isAdminMode
              ? "border-violet-500/25 shadow-[0_20px_60px_-15px_rgba(109,40,217,0.28)]"
              : "border-cyan-500/20 shadow-[0_20px_60px_-15px_rgba(6,182,212,0.2)]"
          }`}
        >
          <div
            className={`pointer-events-none absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent ${
              isAdminMode ? "via-violet-400/50" : "via-cyan-400/45"
            } to-transparent`}
            aria-hidden="true"
          />
          {error && (
            <div className="mb-4 p-3.5 rounded-xl bg-red-950/60 border border-red-500/50 text-red-200 text-xs flex items-start gap-2.5">
              <ShieldAlert className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {successMsg && (
            <div className="mb-4 p-3.5 rounded-xl bg-emerald-950/60 border border-emerald-500/40 text-emerald-200 text-xs flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <span>{successMsg}</span>
            </div>
          )}

          <AnimatePresence mode="wait">
            <motion.div
              key={panel}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18, ease: "easeOut" }}
            >
          {panel === "login" && (
            <>
              <h2 className="text-lg font-bold text-white mb-4">{formHeading}</h2>

              <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                    {isAdminMode ? "Administrator Email" : "Registered Email"}
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-500 absolute left-3.5 top-3.5" />
                    <input
                      type="text"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder={isAdminMode ? "Enter administrator email" : "doctor@hospital.org"}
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
                      type={showPassword ? "text" : "password"}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••••••"
                      className="w-full bg-[#060c1d]/90 border border-white/10 rounded-xl pl-10 pr-11 py-2.5 text-sm text-white focus:outline-none focus:border-cyan-500/60 focus:ring-2 focus:ring-violet-500/30 transition-all shadow-inner"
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

                <div className="flex items-center justify-between text-xs pt-0.5">
                  {!isAdminMode ? (
                    <label className="inline-flex items-center gap-2 text-slate-300 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={rememberMe}
                        onChange={(e) => setRememberMe(e.target.checked)}
                        className="rounded border-slate-600 bg-slate-900 text-cyan-500 focus:ring-cyan-500/30"
                      />
                      <span>Remember me</span>
                    </label>
                  ) : (
                    <span className="text-slate-500 flex items-center gap-1">
                      <KeyRound className="w-3.5 h-3.5" />
                      <span>Optional MFA/OTP ready</span>
                    </span>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setSuccessMsg(null);
                      setForgotEmail(email);
                      setResetIssued(false);
                      setPanel("forgot");
                    }}
                    className="text-cyan-400 hover:text-cyan-300 font-medium cursor-pointer"
                  >
                    Forgot password?
                  </button>
                </div>

                <button
                  type="submit"
                  disabled={isLoading}
                  className={`w-full mt-2 py-3 px-4 rounded-xl bg-gradient-to-r text-white font-bold text-sm shadow-xl flex items-center justify-center gap-2 transition-all disabled:opacity-50 cursor-pointer ${
                    isAdminMode
                      ? "from-violet-600 via-purple-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 shadow-violet-600/30"
                      : "from-cyan-600 via-blue-600 to-indigo-600 hover:from-cyan-500 hover:to-indigo-500 shadow-cyan-600/25"
                  }`}
                >
                  {isLoading ? (
                    <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  ) : (
                    <>
                      <span>{buttonLabel}</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </form>

              {isDoctorMode && (
                <div className="mt-4 pt-4 border-t border-white/[0.08] flex items-center justify-between text-xs">
                  <span className="text-slate-400">New clinician onboarding?</span>
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setSuccessMsg(null);
                      setPanel("register");
                    }}
                    className="inline-flex items-center gap-1 text-cyan-300 hover:text-cyan-200 font-semibold cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>Request Doctor Account</span>
                  </button>
                </div>
              )}

              {/* Quick Demo Logins (Synthetic Doctor Accounts Only; Admin credentials are never hardcoded) */}
              {!isAdminMode ? (
                <div className="mt-5 pt-4 border-t border-white/[0.08]">
                  <p className="text-xs font-semibold text-slate-400 mb-2.5">Quick Demo Accounts (Synthetic):</p>
                  <div className="space-y-1.5">
                    <button
                      type="button"
                      onClick={() => selectDemoUser("doctor@mediscribe.local")}
                      className={`w-full text-left px-3.5 py-2.5 rounded-xl text-xs flex items-center justify-between transition-all cursor-pointer ${
                        email === "doctor@mediscribe.local"
                          ? "bg-violet-950/60 border border-violet-500/60 text-cyan-200"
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
                          ? "bg-violet-950/60 border border-violet-500/60 text-cyan-200"
                          : "bg-[#060c1d]/60 hover:bg-[#080f24] border border-white/10 text-slate-300"
                      }`}
                    >
                      <span>Dr. James Smith, MD (Doctor B - Isolation Test)</span>
                      {email === "dr.smith@mediscribe.local" && <CheckCircle2 className="w-3.5 h-3.5 text-cyan-400" />}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="mt-5 pt-4 border-t border-white/[0.08] text-[11px] text-slate-400 flex items-start gap-2">
                  <Lock className="w-3.5 h-3.5 text-violet-300 shrink-0 mt-0.5" />
                  <span>
                    Administrator accounts are provisioned strictly server-side via{" "}
                    <code className="text-violet-300 font-mono">backend/scripts/provision_admin.py</code>.
                    Public admin registration is disabled.
                  </span>
                </div>
              )}
            </>
          )}

          {panel === "mfa" && (
            <form onSubmit={handleMfaSubmit} className="space-y-4">
              <div className="flex items-center gap-2 text-cyan-300">
                <KeyRound className="w-5 h-5" />
                <h2 className="text-lg font-bold text-white">MFA / OTP Verification</h2>
              </div>
              <p className="text-xs text-slate-400">
                Enter the 6-digit verification code for <span className="text-white font-medium">{email}</span>.
              </p>
              {devOtpHint && (
                <div className="p-2.5 rounded-xl bg-amber-950/50 border border-amber-500/40 text-amber-200 text-xs font-mono">
                  Dev OTP Hint: <span className="font-bold">{devOtpHint}</span>
                </div>
              )}
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                required
                value={mfaCode}
                onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, ""))}
                placeholder="123456"
                className="w-full tracking-[0.5em] text-center font-mono text-lg bg-[#060c1d]/90 border border-white/10 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-cyan-500"
              />
              <button
                type="submit"
                disabled={isLoading || mfaCode.length !== 6}
                className="w-full py-3 rounded-xl bg-gradient-to-r from-cyan-600 to-blue-600 text-white font-bold text-sm cursor-pointer disabled:opacity-50"
              >
                {isLoading ? "Verifying..." : "Verify & Continue"}
              </button>
              <button
                type="button"
                onClick={() => setPanel("login")}
                className="w-full text-xs text-slate-400 hover:text-white cursor-pointer"
              >
                Cancel and return to sign in
              </button>
            </form>
          )}

          {panel === "forgot" && (
            <div className="space-y-4">
              <h2 className="text-lg font-bold text-white">Reset Password</h2>
              {!resetIssued ? (
                <form onSubmit={handleForgotSubmit} className="space-y-3">
                  <input
                    type="email"
                    required
                    value={forgotEmail}
                    onChange={(e) => setForgotEmail(e.target.value)}
                    placeholder="Enter your registered email"
                    className="w-full bg-[#060c1d]/90 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-cyan-500"
                  />
                  <button
                    type="submit"
                    disabled={isLoading}
                    className="w-full py-2.5 rounded-xl bg-gradient-to-r from-cyan-600 to-blue-600 text-white font-semibold text-sm cursor-pointer disabled:opacity-50"
                  >
                    {isLoading ? "Sending..." : "Request Reset Token"}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleResetSubmit} className="space-y-3">
                  <input
                    type="text"
                    required
                    value={resetToken}
                    onChange={(e) => setResetToken(e.target.value)}
                    placeholder="Paste reset token"
                    className="w-full bg-[#060c1d]/90 border border-white/10 rounded-xl px-4 py-2.5 text-xs font-mono text-white focus:outline-none focus:border-cyan-500"
                  />
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="New password (min 8 chars)"
                    className="w-full bg-[#060c1d]/90 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-cyan-500"
                  />
                  <button
                    type="submit"
                    disabled={isLoading}
                    className="w-full py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 text-white font-semibold text-sm cursor-pointer disabled:opacity-50"
                  >
                    {isLoading ? "Updating..." : "Update Password"}
                  </button>
                </form>
              )}
              <button
                type="button"
                onClick={() => {
                  setPanel("login");
                  setError(null);
                }}
                className="w-full text-xs text-slate-400 hover:text-white cursor-pointer"
              >
                Back to sign in
              </button>
            </div>
          )}

          {panel === "register" && (
            <form onSubmit={handleRegisterDoctor} className="space-y-3.5">
              <h2 className="text-lg font-bold text-white">Doctor Onboarding Request</h2>
              <p className="text-xs text-slate-400">
                New clinician accounts require administrator verification and approval before login.
              </p>
              <input
                type="text"
                required
                value={regName}
                onChange={(e) => setRegName(e.target.value)}
                placeholder="Full Name (e.g. Dr. Priya Nair, MD)"
                className="w-full bg-[#060c1d]/90 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-cyan-500"
              />
              <input
                type="email"
                required
                value={regEmail}
                onChange={(e) => setRegEmail(e.target.value)}
                placeholder="Clinical Email"
                className="w-full bg-[#060c1d]/90 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-cyan-500"
              />
              <input
                type="text"
                required
                value={regLicense}
                onChange={(e) => setRegLicense(e.target.value)}
                placeholder="Medical License Number (e.g. MD-IND-98211)"
                className="w-full bg-[#060c1d]/90 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-cyan-500"
              />
              <input
                type="password"
                required
                minLength={8}
                value={regPassword}
                onChange={(e) => setRegPassword(e.target.value)}
                placeholder="Password (min 8 characters)"
                className="w-full bg-[#060c1d]/90 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white focus:outline-none focus:border-cyan-500"
              />
              <button
                type="submit"
                disabled={isLoading}
                className="w-full py-3 rounded-xl bg-gradient-to-r from-cyan-600 to-blue-600 text-white font-bold text-sm cursor-pointer disabled:opacity-50"
              >
                {isLoading ? "Submitting..." : "Submit Verification Request"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setPanel("login");
                  setError(null);
                }}
                className="w-full text-xs text-slate-400 hover:text-white cursor-pointer"
              >
                Back to sign in
              </button>
            </form>
          )}
            </motion.div>
          </AnimatePresence>
        </motion.div>

        {onOpenRoleSelect && (
          <div className="text-center mt-5">
            <a
              href="/login"
              onClick={(e) => {
                if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
                  e.preventDefault();
                  onOpenRoleSelect();
                }
              }}
              className="text-xs font-medium text-cyan-400/90 hover:text-cyan-300 transition-colors"
            >
              Choose a different portal (Doctor / Patient / Admin) →
            </a>
          </div>
        )}

        <p className="text-center text-xs text-slate-500 mt-5 font-mono">
          MediScribe AI • Role-Isolated Healthcare Platform
        </p>
      </div>
    </div>
  );
};
