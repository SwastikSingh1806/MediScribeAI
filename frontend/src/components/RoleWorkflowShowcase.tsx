import React, { useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  Stethoscope,
  UserRound,
  ShieldCheck,
  Mic,
  FileText,
  Pill,
  FileSignature,
  Upload,
  Languages,
  Bell,
  MessageSquare,
  UserCheck,
  KeyRound,
  Activity,
  Database,
  Lock,
  ArrowRight,
  Sparkles,
} from "lucide-react";

type ShowcaseRole = "doctor" | "patient" | "admin";

interface StepSpec {
  title: string;
  desc: string;
  icon: React.ComponentType<{ className?: string }>;
}

const ROLE_WORKFLOWS: Record<
  ShowcaseRole,
  {
    label: string;
    tagline: string;
    accent: string;
    ring: string;
    dot: string;
    guardrail: string;
    steps: StepSpec[];
  }
> = {
  doctor: {
    label: "Doctor Workflow",
    tagline: "AI drafts the paperwork — the licensed physician stays in full clinical control.",
    accent: "text-cyan-300",
    ring: "border-cyan-400/40 bg-cyan-950/35",
    dot: "bg-cyan-400",
    guardrail: "Only assigned patients • Consent required before recording",
    steps: [
      { title: "Record with Consent", desc: "Live audio or upload + real-time captions", icon: Mic },
      { title: "Structured AI Notes", desc: "7 SOAP sections + missing-info review", icon: FileText },
      { title: "Rx & Safety Checks", desc: "Allergies, DDI alerts & dosage gaps", icon: Pill },
      { title: "Approve & Sign", desc: "Immutable version + HMAC signature", icon: FileSignature },
    ],
  },
  patient: {
    label: "Patient Workflow",
    tagline: "Understand your health clearly in English, Hindi, or Kannada — privately.",
    accent: "text-emerald-300",
    ring: "border-emerald-400/40 bg-emerald-950/35",
    dot: "bg-emerald-400",
    guardrail: "Self-only records • Explicit consent for family profiles",
    steps: [
      { title: "Upload Reports", desc: "PDF, JPG, PNG medical records stored safely", icon: Upload },
      { title: "Simple Explanations", desc: "Plain-language EN / HI / KN translator", icon: Languages },
      { title: "Track Reminders", desc: "Medicines, appointments & follow-ups", icon: Bell },
      { title: "Message Doctor", desc: "Private thread with assigned physician", icon: MessageSquare },
    ],
  },
  admin: {
    label: "Administrator Workflow",
    tagline: "Govern platform security, approvals, and reliability without exposing patient PHI.",
    accent: "text-violet-300",
    ring: "border-violet-400/40 bg-violet-950/35",
    dot: "bg-violet-400",
    guardrail: "No default clinical PHI access • Immutable audit trail",
    steps: [
      { title: "Verify Doctors", desc: "License check, approve or suspend accounts", icon: UserCheck },
      { title: "Manage Permissions", desc: "Granular revocable grants with TTL & reason", icon: KeyRound },
      { title: "Monitor AI & Health", desc: "Live DB telemetry, error rates & benchmarks", icon: Activity },
      { title: "Audit & Backups", desc: "17 RLS tables, CSV logs & SHA-256 snapshots", icon: Database },
    ],
  },
};

export const RoleWorkflowShowcase: React.FC = () => {
  const [active, setActive] = useState<ShowcaseRole>("doctor");
  const prefersReducedMotion = useReducedMotion();
  const cfg = ROLE_WORKFLOWS[active];

  return (
    <motion.section
      initial={prefersReducedMotion ? false : { opacity: 0, y: 18 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, delay: 0.25, ease: [0.16, 1, 0.3, 1] }}
      aria-label="How each role works inside MediScribe AI"
      className="mt-10 w-full max-w-5xl rounded-3xl glass-panel border border-white/10 p-5 sm:p-7 space-y-6"
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/[0.08] pb-4">
        <div>
          <div className="inline-flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-widest text-cyan-300">
            <Sparkles className="w-3 h-3" />
            <span>Interactive Platform Map</span>
          </div>
          <h2 className="text-lg sm:text-xl font-bold text-white mt-0.5">
            How Doctor, Patient &amp; Admin Portals Connect
          </h2>
        </div>

        {/* Role Selector Tabs */}
        <div className="flex flex-wrap gap-1.5 bg-[#050a18]/80 p-1 rounded-2xl border border-white/10">
          {([
            { id: "doctor", label: "Doctor", icon: Stethoscope, activeCls: "bg-cyan-600/90 text-white" },
            { id: "patient", label: "Patient", icon: UserRound, activeCls: "bg-emerald-600/90 text-white" },
            { id: "admin", label: "Admin", icon: ShieldCheck, activeCls: "bg-violet-600/90 text-white" },
          ] as const).map((item) => {
            const Icon = item.icon;
            const isSel = active === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActive(item.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-all ${
                  isSel ? `${item.activeCls} shadow-lg` : "text-slate-400 hover:text-white"
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Animated SVG Ecosystem Diagram */}
      <div className="relative rounded-2xl bg-[#04091a]/90 border border-white/[0.07] p-4 overflow-hidden">
        <svg viewBox="0 0 800 185" className="w-full h-auto max-h-48" role="img" aria-label="Secure architecture connecting Doctor, Patient, and Admin portals to MediScribe AI Core">
          <defs>
            <linearGradient id="line-doc" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#06b6d4" stopOpacity="0.9" />
              <stop offset="100%" stopColor="#6366f1" stopOpacity="0.5" />
            </linearGradient>
            <linearGradient id="line-pat" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#10b981" stopOpacity="0.9" />
              <stop offset="100%" stopColor="#6366f1" stopOpacity="0.5" />
            </linearGradient>
            <linearGradient id="line-adm" x1="1" y1="0" x2="0" y2="0">
              <stop offset="0%" stopColor="#8b5cf6" stopOpacity="0.9" />
              <stop offset="100%" stopColor="#6366f1" stopOpacity="0.5" />
            </linearGradient>
            <radialGradient id="core-glow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.35" />
              <stop offset="100%" stopColor="#38bdf8" stopOpacity="0" />
            </radialGradient>
          </defs>

          {/* Connecting Paths */}
          <path d="M 180 52 C 260 52, 275 92, 330 92" stroke="url(#line-doc)" strokeWidth={active === "doctor" ? "3" : "1.5"} fill="none" strokeDasharray={active === "doctor" ? "none" : "5 5"} />
          <path d="M 180 136 C 260 136, 275 92, 330 92" stroke="url(#line-pat)" strokeWidth={active === "patient" ? "3" : "1.5"} fill="none" strokeDasharray={active === "patient" ? "none" : "5 5"} />
          <path d="M 620 92 L 470 92" stroke="url(#line-adm)" strokeWidth={active === "admin" ? "3" : "1.5"} fill="none" strokeDasharray={active === "admin" ? "none" : "5 5"} />

          {/* Animated Signal Dots */}
          {!prefersReducedMotion && (
            <>
              <circle r="4" fill="#22d3ee">
                <animateMotion dur="2.6s" repeatCount="indefinite" path="M 180 52 C 260 52, 275 92, 330 92" />
              </circle>
              <circle r="4" fill="#34d399">
                <animateMotion dur="3.1s" repeatCount="indefinite" path="M 180 136 C 260 136, 275 92, 330 92" />
              </circle>
              <circle r="4" fill="#a78bfa">
                <animateMotion dur="2.8s" repeatCount="indefinite" path="M 620 92 L 470 92" />
              </circle>
            </>
          )}

          {/* Central Secure Core */}
          <circle cx="400" cy="92" r="78" fill="url(#core-glow)" />
          <rect x="330" y="54" width="140" height="76" rx="18" fill="#0b1533" stroke="#6366f1" strokeOpacity="0.65" strokeWidth="1.5" />
          <text x="400" y="84" textAnchor="middle" fill="#e0f2fe" fontSize="13" fontWeight="700">MediScribe AI Core</text>
          <text x="400" y="102" textAnchor="middle" fill="#94a3b8" fontSize="9.5">JWT • RBAC • 17 RLS Tables</text>
          <text x="400" y="116" textAnchor="middle" fill="#67e8f9" fontSize="9">Consent + Audit Trigger</text>

          {/* Doctor Node */}
          <g onClick={() => setActive("doctor")} style={{ cursor: "pointer" }}>
            <rect x="28" y="24" width="152" height="56" rx="14" fill={active === "doctor" ? "#083344" : "#071226"} stroke="#06b6d4" strokeOpacity={active === "doctor" ? "0.95" : "0.4"} strokeWidth="1.5" />
            <text x="104" y="49" textAnchor="middle" fill="#67e8f9" fontSize="12.5" fontWeight="700">Doctor Portal</text>
            <text x="104" y="66" textAnchor="middle" fill="#94a3b8" fontSize="9.5">Scribe • Notes • Rx • Timeline</text>
          </g>

          {/* Patient Node */}
          <g onClick={() => setActive("patient")} style={{ cursor: "pointer" }}>
            <rect x="28" y="108" width="152" height="56" rx="14" fill={active === "patient" ? "#052e2b" : "#071226"} stroke="#10b981" strokeOpacity={active === "patient" ? "0.95" : "0.4"} strokeWidth="1.5" />
            <text x="104" y="133" textAnchor="middle" fill="#6ee7b7" fontSize="12.5" fontWeight="700">Patient Portal</text>
            <text x="104" y="150" textAnchor="middle" fill="#94a3b8" fontSize="9.5">Reports • EN/HI/KN • Reminders</text>
          </g>

          {/* Admin Node */}
          <g onClick={() => setActive("admin")} style={{ cursor: "pointer" }}>
            <rect x="620" y="64" width="152" height="56" rx="14" fill={active === "admin" ? "#2e1065" : "#071226"} stroke="#8b5cf6" strokeOpacity={active === "admin" ? "0.95" : "0.4"} strokeWidth="1.5" />
            <text x="696" y="89" textAnchor="middle" fill="#c4b5fd" fontSize="12.5" fontWeight="700">Admin Portal</text>
            <text x="696" y="106" textAnchor="middle" fill="#94a3b8" fontSize="9.5">Approvals • Analytics • Audit</text>
          </g>
        </svg>
      </div>

      {/* Selected Role Step-by-Step Animated Flow */}
      <AnimatePresence mode="wait">
        <motion.div
          key={active}
          initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={prefersReducedMotion ? undefined : { opacity: 0, y: -6 }}
          transition={{ duration: 0.2 }}
          className="space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className={`text-sm font-bold flex items-center gap-2 ${cfg.accent}`}>
                <span className={`w-2 h-2 rounded-full ${cfg.dot}`} />
                <span>{cfg.label}</span>
              </h3>
              <p className="text-xs text-slate-300 mt-0.5">{cfg.tagline}</p>
            </div>
            <span className="inline-flex items-center gap-1.5 text-[10px] font-mono px-2.5 py-1 rounded-full bg-white/[0.04] border border-white/10 text-slate-300">
              <Lock className="w-3 h-3 text-cyan-300" />
              {cfg.guardrail}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {cfg.steps.map((step, idx) => {
              const Icon = step.icon;
              return (
                <div
                  key={step.title}
                  className={`relative rounded-2xl border p-4 space-y-2 ${cfg.ring}`}
                >
                  <div className="flex items-center justify-between">
                    <span className={`w-8 h-8 rounded-xl bg-black/30 border border-white/10 flex items-center justify-center ${cfg.accent}`}>
                      <Icon className="w-4 h-4" />
                    </span>
                    <span className="text-[10px] font-mono text-slate-400">0{idx + 1}</span>
                  </div>
                  <div className="text-xs font-bold text-white">{step.title}</div>
                  <p className="text-[11px] text-slate-300 leading-relaxed">{step.desc}</p>
                  {idx < cfg.steps.length - 1 && (
                    <ArrowRight className="hidden lg:block w-3.5 h-3.5 text-slate-500 absolute -right-2.5 top-1/2 -translate-y-1/2 z-10" />
                  )}
                </div>
              );
            })}
          </div>
        </motion.div>
      </AnimatePresence>
    </motion.section>
  );
};
