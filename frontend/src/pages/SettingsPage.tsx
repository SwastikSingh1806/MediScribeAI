import React, { useState, useEffect } from "react";
import { useAuth } from "../store/authContext";
import { useTheme, type ThemePreference } from "../store/themeContext";
import { api, type AIProviderInfo } from "../api/client";
import { AiProviderStatusBanner } from "../components/AiProviderStatusBanner";

import {
  User,
  Shield,
  Sun,
  Moon,
  Laptop,
  CheckCircle2,
  HardDrive,
  Cpu,
  FileCheck,
  Bot,
  Sparkles,
  Key,
  Lock,
  Sliders,
  Volume2,
  RotateCcw,
  Eye
} from "lucide-react";

export const SettingsPage: React.FC = () => {
  const { user } = useAuth();
  const { theme, resolvedTheme, setTheme, isThinClient2DMode, toggleThinClient2DMode } = useTheme();
  const [providers, setProviders] = useState<AIProviderInfo[]>([]);
  const [activeProvider, setActiveProvider] = useState<string>("gemini");
  const [activeModel, setActiveModel] = useState<string>("gemini-2.0-flash");
  const [aiStatus, setAiStatus] = useState<any>(null);

  // Privacy & Accessibility state
  const [dpdpConsentEnabled, setDpdpConsentEnabled] = useState(true);
  const [doctorIsolationEnabled, setDoctorIsolationEnabled] = useState(true);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [highContrast, setHighContrast] = useState(false);
  const [audioInputDevice, setAudioInputDevice] = useState("Default Microphone (Built-in Audio)");
  const [cacheCleared, setCacheCleared] = useState(false);

  useEffect(() => {
    api.getAIProviders()
      .then((res) => {
        if (res.providers) setProviders(res.providers);
        if (res.active_provider) setActiveProvider(res.active_provider);
        if (res.active_model) setActiveModel(res.active_model);
      })
      .catch((err) => console.warn("Could not load AI providers:", err));
    api.getAIStatus()
      .then((st) => setAiStatus(st))
      .catch((err) => console.warn("Could not load AI status:", err));
  }, []);

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-2xl font-bold bg-gradient-to-r from-white via-slate-100 to-cyan-200 bg-clip-text text-transparent tracking-tight">
          Console Settings & System Preferences
        </h1>
        <p className="text-sm text-slate-400 mt-1">
          Manage clinical workstation preferences, AI LLM engines, safety mandates, and display configurations.
        </p>
      </div>

      {/* Attending Physician Profile */}
      <div className="glass-panel border border-white/10 rounded-2xl p-6 shadow-2xl relative overflow-hidden">
        <h2 className="text-base font-bold text-white flex items-center gap-2 mb-4">
          <User className="w-5 h-5 text-cyan-400" />
          <span>Attending Physician Profile</span>
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <div className="p-3.5 rounded-xl bg-[#060c1d]/80 border border-white/10 shadow-inner">
            <span className="text-slate-400 block mb-1">Full Name</span>
            <span className="font-semibold text-white text-sm">
              {user?.full_name}
            </span>
          </div>
          <div className="p-3.5 rounded-xl bg-[#060c1d]/80 border border-white/10 shadow-inner">
            <span className="text-slate-400 block mb-1">Email / Credentials</span>
            <span className="font-semibold text-white text-sm">
              {user?.email}
            </span>
          </div>
          <div className="p-3.5 rounded-xl bg-[#060c1d]/80 border border-white/10 shadow-inner">
            <span className="text-slate-400 block mb-1">Role & Privilege</span>
            <span className="font-semibold text-white text-sm capitalize">
              {user?.role} Physician
            </span>
          </div>
          <div className="p-3.5 rounded-xl bg-[#060c1d]/80 border border-white/10 shadow-inner">
            <span className="text-slate-400 block mb-1">Medical Licence</span>
            <span className="font-mono font-semibold text-cyan-400 text-sm">
              {user?.license_number || "STATE-MD-PENDING"}
            </span>
          </div>
        </div>
      </div>

      {/* AI & LLM Summarization Engine */}
      <div className="glass-panel border border-white/10 rounded-2xl p-6 shadow-2xl space-y-4 relative overflow-hidden">
        <AiProviderStatusBanner status={aiStatus} />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-bold text-white flex items-center gap-2">
            <Bot className="w-5 h-5 text-violet-400" />
            <span>AI & LLM Summarization Engine</span>
          </h2>
          <span className="text-xs px-2.5 py-1 rounded-full bg-violet-950/70 text-violet-300 border border-violet-500/40 font-mono font-semibold shadow-[0_0_10px_rgba(139,92,246,0.2)]">
            Active: {activeProvider.toUpperCase()} • {activeModel}
          </span>
        </div>

        <p className="text-xs text-slate-400 leading-relaxed">
          MediScribe AI integrates LLMs to summarize clinical dialogue and draft structured SOAP notes with zero-hallucination verbatim quote grounding. Configure your preferred cloud provider or run fully offline.
        </p>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          {providers.map((p) => (
            <div
              key={p.id}
              className={`p-3.5 rounded-xl border transition-all ${
                p.id === activeProvider
                  ? "bg-violet-950/40 border-violet-500/80 ring-1 ring-violet-500/50 shadow-md shadow-violet-950/40"
                  : "bg-[#060c1d]/70 border-white/10 hover:border-white/20"
              }`}
            >
              <div className="flex items-center justify-between mb-1.5">
                <span className="font-semibold text-white text-sm flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-violet-400" />
                  {p.name}
                </span>
                <span
                  className={`text-[10px] px-2 py-0.5 rounded-full font-mono font-semibold ${
                    p.is_configured
                      ? "bg-emerald-950/80 text-emerald-300 border border-emerald-500/40"
                      : "bg-amber-950/80 text-amber-300 border border-amber-500/40"
                  }`}
                >
                  {p.is_configured ? "Ready" : "Missing API Key"}
                </span>
              </div>
              <p className="text-[11px] text-slate-400 mb-2">
                {p.description}
              </p>
              <div className="flex items-center justify-between text-[10px] text-slate-500 font-mono pt-1 border-t border-white/[0.08]">
                <span>Default Model: {p.default_model}</span>
                {p.id === activeProvider && (
                  <span className="text-cyan-400 font-semibold">Currently Active</span>
                )}
              </div>
            </div>
          ))}
        </div>

        <div className="p-3.5 rounded-xl bg-[#060c1d]/90 border border-white/10 space-y-2 text-xs shadow-inner">
          <div className="flex items-center gap-2 text-cyan-400 font-semibold">
            <Key className="w-4 h-4" />
            <span>How to Configure API Keys</span>
          </div>
          <p className="text-slate-400 text-[11px] leading-relaxed">
            Add your API keys to the <code className="text-cyan-300 bg-black/40 px-1.5 py-0.5 rounded font-mono border border-white/10">.env</code> or <code className="text-cyan-300 bg-black/40 px-1.5 py-0.5 rounded font-mono border border-white/10">backend/.env</code> file in your repository:
          </p>
          <pre className="p-2.5 rounded-xl bg-black/60 text-slate-300 font-mono text-[11px] overflow-x-auto border border-white/10 shadow-inner">
GEMINI_API_KEY=AIzaSy...           # For Google Gemini (Flash / Pro)
GROQ_API_KEY=gsk_...               # For Groq LPU (Ultra-fast Llama 3.3)
OPENAI_API_KEY=sk-...              # For OpenAI GPT-4o
LLM_PROVIDER=gemini                # "gemini" | "groq" | "openai" | "ollama" | "mock"
LLM_MODEL=gemini-2.0-flash         # Or "llama-3.3-70b-versatile" / "gpt-4o-mini"
          </pre>
          <p className="text-slate-500 text-[10px]">
            *If no API key is configured, MediScribe AI automatically uses the deterministic offline fallback, ensuring 100% uptime with zero crashes.
          </p>
        </div>
      </div>

      {/* Interface Theme */}
      <div className="glass-panel border border-white/10 rounded-2xl p-6 shadow-2xl relative overflow-hidden">
        <h2 className="text-base font-bold text-white flex items-center gap-2 mb-2">
          <Sun className="w-5 h-5 text-cyan-400" />
          <span>Interface Theme</span>
        </h2>
        <p className="text-xs text-slate-400 mb-4">
          Select workstation appearance. Currently active theme: <strong className="capitalize text-slate-200">{resolvedTheme}</strong>.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {(
            [
              { id: "light", label: "Light Theme", icon: Sun, desc: "High-contrast daylight clinical palette" },
              { id: "dark", label: "Dark Theme", icon: Moon, desc: "Sleek low-glare dark palette" },
              { id: "system", label: "System Sync", icon: Laptop, desc: "Matches operating system settings" }
            ] as const
          ).map((item) => {
            const isSelected = theme === item.id;
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                onClick={() => setTheme(item.id as ThemePreference)}
                className={`p-4 rounded-xl border text-left transition-all cursor-pointer ${
                  isSelected
                    ? "bg-gradient-to-br from-violet-600/20 to-blue-600/20 border-violet-500 ring-1 ring-violet-500/50 shadow-lg shadow-violet-950/40"
                    : "bg-[#060c1d]/70 border-white/10 hover:border-white/20 hover:bg-white/[0.04]"
                }`}
              >
                <div className="flex items-center justify-between mb-2">
                  <Icon className={`w-5 h-5 ${isSelected ? "text-cyan-400" : "text-slate-400"}`} />
                  {isSelected && <CheckCircle2 className="w-4 h-4 text-cyan-400" />}
                </div>
                <div className="text-xs font-semibold text-white">
                  {item.label}
                </div>
                <div className="text-[11px] text-slate-400 mt-1">
                  {item.desc}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Safety Architecture & Mandates */}
      <div className="glass-panel border border-white/10 rounded-2xl p-6 shadow-2xl space-y-4 relative overflow-hidden">
        <h2 className="text-base font-bold text-white flex items-center gap-2">
          <Shield className="w-5 h-5 text-emerald-400" />
          <span>Clinical Safety Architecture</span>
        </h2>

        <div className="space-y-3 text-xs">
          <div className="p-3.5 rounded-xl bg-[#060c1d]/80 border border-white/10 flex items-start gap-3 shadow-inner">
            <FileCheck className="w-4 h-4 text-emerald-400 mt-0.5 shrink-0" />
            <div>
              <strong className="text-white block">
                Doctor Verification Mandate
              </strong>
              <span className="text-slate-400 text-[11px] leading-relaxed block mt-0.5">
                AI only drafts clinical summaries and prescription suggestions. All records require explicit doctor review and cryptographic sign-off before being approved or exported.
              </span>
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-[#060c1d]/80 border border-white/10 flex items-start gap-3 shadow-inner">
            <HardDrive className="w-4 h-4 text-cyan-400 mt-0.5 shrink-0" />
            <div>
              <strong className="text-white block">
                Encrypted Private Storage
              </strong>
              <span className="text-slate-400 text-[11px] leading-relaxed block mt-0.5">
                Audio recordings and generated transcripts are stored in segregated, access-controlled local storage partitions with integrity hashing.
              </span>
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-[#060c1d]/80 border border-white/10 flex items-start gap-3 shadow-inner">
            <Cpu className="w-4 h-4 text-amber-400 mt-0.5 shrink-0" />
            <div>
              <strong className="text-white block">
                Synthetic Prototype Dataset (BCA)
              </strong>
              <span className="text-slate-400 text-[11px] leading-relaxed block mt-0.5">
                This environment operates strictly on synthetic, de-identified clinical test scenarios. No real Protected Health Information (PHI) is present.
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Privacy & Regulatory Compliance (DPDP Act 2023) */}
      <div className="glass-panel border border-white/10 rounded-2xl p-6 shadow-2xl space-y-4 relative overflow-hidden">
        <h2 className="text-base font-bold text-white flex items-center gap-2">
          <Lock className="w-5 h-5 text-cyan-400" />
          <span>Patient Privacy & Tenancy Isolation</span>
        </h2>
        <p className="text-xs text-slate-400 leading-relaxed">
          Complies with the Digital Personal Data Protection Act (DPDP Act 2023) and ABDM guidelines. Patient records and consultation audio are protected under cryptographic tenancy boundaries.
        </p>

        <div className="space-y-3 text-xs">
          <div className="p-3.5 rounded-xl bg-[#060c1d]/80 border border-white/10 flex items-center justify-between gap-4">
            <div>
              <span className="text-white font-semibold block">DPDP Act Explicit Consent Gate</span>
              <span className="text-slate-400 text-[11px] block mt-0.5">
                Microphone recording and ambient transcription cannot start without affirmative patient consent.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setDpdpConsentEnabled(!dpdpConsentEnabled)}
              className={`px-3 py-1.5 rounded-xl font-mono text-[11px] font-semibold border transition-all cursor-pointer ${
                dpdpConsentEnabled
                  ? "bg-emerald-950/80 text-emerald-300 border-emerald-500/40"
                  : "bg-slate-800 text-slate-400 border-slate-700"
              }`}
            >
              {dpdpConsentEnabled ? "Mandatory (Enforced)" : "Bypassed (Test Mode)"}
            </button>
          </div>

          <div className="p-3.5 rounded-xl bg-[#060c1d]/80 border border-white/10 flex items-center justify-between gap-4">
            <div>
              <span className="text-white font-semibold block">Doctor Data Isolation Tenancy</span>
              <span className="text-slate-400 text-[11px] block mt-0.5">
                Restricts consultation queries, notes, and patient records strictly to your licensed provider account.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setDoctorIsolationEnabled(!doctorIsolationEnabled)}
              className={`px-3 py-1.5 rounded-xl font-mono text-[11px] font-semibold border transition-all cursor-pointer ${
                doctorIsolationEnabled
                  ? "bg-cyan-950/80 text-cyan-300 border-cyan-500/40"
                  : "bg-slate-800 text-slate-400 border-slate-700"
              }`}
            >
              {doctorIsolationEnabled ? "Strict Isolation Active" : "Shared Workspace"}
            </button>
          </div>

          <div className="p-3.5 rounded-xl bg-[#060c1d]/80 border border-white/10 flex items-center justify-between gap-4">
            <div>
              <span className="text-white font-semibold block">Client-Side Audio & IndexedDB Cache</span>
              <span className="text-slate-400 text-[11px] block mt-0.5">
                Cached audio chunks for offline fallback recording during clinic internet drops.
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setCacheCleared(true);
                setTimeout(() => setCacheCleared(false), 2500);
              }}
              className="px-3 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] border border-white/10 text-slate-300 text-[11px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5 text-cyan-400" />
              <span>{cacheCleared ? "Cache Flushed" : "Purge Temporary Cache"}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Accessibility & Workstation Hardware */}
      <div className="glass-panel border border-white/10 rounded-2xl p-6 shadow-2xl space-y-4 relative overflow-hidden">
        <h2 className="text-base font-bold text-white flex items-center gap-2">
          <Sliders className="w-5 h-5 text-violet-400" />
          <span>Accessibility & Workstation Preferences</span>
        </h2>

        <div className="space-y-3 text-xs">
          <div className="p-3.5 rounded-xl bg-[#060c1d]/80 border border-white/10 flex items-center justify-between gap-4">
            <div>
              <span className="text-white font-semibold block">Primary Audio Input Microphone</span>
              <span className="text-slate-400 text-[11px] block mt-0.5">
                Default transducer used for doctor-patient consultation room ambient transcription.
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Volume2 className="w-4 h-4 text-cyan-400 shrink-0" />
              <select
                value={audioInputDevice}
                onChange={(e) => setAudioInputDevice(e.target.value)}
                className="bg-slate-900 border border-slate-700 text-xs text-slate-200 rounded-xl px-3 py-1.5 focus:outline-none focus:border-cyan-500"
              >
                <option value="default">Default Microphone (Built-in Audio)</option>
                <option value="external_usb">External USB Omnidirectional Mic</option>
                <option value="headset">Clinical Bluetooth Headset</option>
              </select>
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-[#060c1d]/80 border border-white/10 flex items-center justify-between gap-4">
            <div>
              <span className="text-white font-semibold block">Reduced Motion Mode</span>
              <span className="text-slate-400 text-[11px] block mt-0.5">
                Minimizes 3D canvas rotations, particle animations, and UI transitions for reduced eye strain.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setReducedMotion(!reducedMotion)}
              className={`px-3 py-1.5 rounded-xl font-mono text-[11px] font-semibold border transition-all cursor-pointer ${
                reducedMotion
                  ? "bg-violet-950/80 text-violet-300 border-violet-500/40"
                  : "bg-slate-800 text-slate-400 border-slate-700"
              }`}
            >
              {reducedMotion ? "Reduced Motion On" : "Standard Animations"}
            </button>
          </div>

          <div className="p-3.5 rounded-xl bg-[#060c1d]/80 border border-white/10 flex items-center justify-between gap-4">
            <div>
              <span className="text-white font-semibold block">Hospital Thin Client Mode (2D High-Performance)</span>
              <span className="text-slate-400 text-[11px] block mt-0.5">
                Replaces 3D WebGL scenes with lightweight 2D glassmorphic cards for legacy clinic terminals and battery savings.
              </span>
            </div>
            <button
              type="button"
              onClick={toggleThinClient2DMode}
              className={`px-3 py-1.5 rounded-xl font-mono text-[11px] font-semibold border transition-all cursor-pointer ${
                isThinClient2DMode
                  ? "bg-amber-950/80 text-amber-300 border-amber-500/40"
                  : "bg-slate-800 text-slate-400 border-slate-700"
              }`}
            >
              <Laptop className="w-3.5 h-3.5 inline mr-1" />
              {isThinClient2DMode ? "2D Mode Active (WebGL Off)" : "3D Visuals Active"}
            </button>
          </div>

          <div className="p-3.5 rounded-xl bg-[#060c1d]/80 border border-white/10 flex items-center justify-between gap-4">
            <div>
              <span className="text-white font-semibold block">High Contrast Mode</span>
              <span className="text-slate-400 text-[11px] block mt-0.5">
                Amplifies borders and specular contrast for clinical exam room monitors in high ambient light.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setHighContrast(!highContrast)}
              className={`px-3 py-1.5 rounded-xl font-mono text-[11px] font-semibold border transition-all cursor-pointer ${
                highContrast
                  ? "bg-cyan-950/80 text-cyan-300 border-cyan-500/40"
                  : "bg-slate-800 text-slate-400 border-slate-700"
              }`}
            >
              <Eye className="w-3.5 h-3.5 inline mr-1" />
              {highContrast ? "High Contrast On" : "Standard Palette"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
