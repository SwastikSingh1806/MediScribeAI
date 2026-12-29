import React, { useState, lazy, Suspense } from "react";
import { motion, useReducedMotion } from "framer-motion";
import {
  Stethoscope,
  UserRound,
  ShieldCheck,
  ArrowRight,
  Lock,
  Sparkles,
} from "lucide-react";
import { RoleWorkflowShowcase } from "../components/RoleWorkflowShowcase";

const PortalAmbientOrb = lazy(() => import("../components/canvas/PortalAmbientOrb"));

interface RoleSelectionPageProps {
  onNavigate: (path: string) => void;
}

interface PortalCardConfig {
  id: "doctor" | "patient" | "admin";
  title: string;
  description: string;
  buttonLabel: string;
  route: string;
  badge: string;
  icon: React.ComponentType<{ className?: string }>;
  accentBorder: string;
  iconBg: string;
  iconColor: string;
  badgeStyle: string;
  buttonStyle: string;
  glowColor: string;
  radialHover: string;
}

const PORTAL_CARDS: PortalCardConfig[] = [
  {
    id: "doctor",
    title: "Doctor Portal",
    description:
      "Manage consultations, generate AI clinical notes, review prescriptions, and access patient records.",
    buttonLabel: "Doctor Login",
    route: "/doctor/login",
    badge: "Clinical Workspace",
    icon: Stethoscope,
    accentBorder: "hover:border-cyan-400/50 focus-within:border-cyan-400/60",
    iconBg:
      "bg-gradient-to-br from-cyan-500/25 via-blue-600/25 to-indigo-600/20 border-cyan-400/35 shadow-[0_0_24px_rgba(6,182,212,0.22)]",
    iconColor: "text-cyan-300",
    badgeStyle: "bg-cyan-950/60 text-cyan-300 border-cyan-500/30",
    buttonStyle:
      "from-cyan-600 via-blue-600 to-indigo-600 hover:from-cyan-500 hover:via-blue-500 hover:to-indigo-500 shadow-cyan-600/25",
    glowColor: "bg-cyan-500/18",
    radialHover:
      "radial-gradient(420px circle at var(--mx, 50%) var(--my, 50%), rgba(6, 182, 212, 0.14), transparent 65%)",
  },
  {
    id: "patient",
    title: "Patient Portal",
    description:
      "Access medical records, prescriptions, consultation history, and appointments.",
    buttonLabel: "Patient Login",
    route: "/patient/login",
    badge: "Personal Health",
    icon: UserRound,
    accentBorder: "hover:border-emerald-400/50 focus-within:border-emerald-400/60",
    iconBg:
      "bg-gradient-to-br from-emerald-500/25 via-teal-600/25 to-cyan-600/20 border-emerald-400/35 shadow-[0_0_24px_rgba(16,185,129,0.22)]",
    iconColor: "text-emerald-300",
    badgeStyle: "bg-emerald-950/60 text-emerald-300 border-emerald-500/30",
    buttonStyle:
      "from-emerald-600 via-teal-600 to-cyan-600 hover:from-emerald-500 hover:via-teal-500 hover:to-cyan-500 shadow-emerald-600/25",
    glowColor: "bg-emerald-500/18",
    radialHover:
      "radial-gradient(420px circle at var(--mx, 50%) var(--my, 50%), rgba(16, 185, 129, 0.14), transparent 65%)",
  },
  {
    id: "admin",
    title: "Administrator Portal",
    description:
      "Manage doctors, patients, users, system settings, and platform analytics.",
    buttonLabel: "Administrator Login",
    route: "/admin/login",
    badge: "Platform Control",
    icon: ShieldCheck,
    accentBorder: "hover:border-violet-400/50 focus-within:border-violet-400/60",
    iconBg:
      "bg-gradient-to-br from-violet-500/25 via-purple-600/25 to-indigo-600/20 border-violet-400/35 shadow-[0_0_24px_rgba(139,92,246,0.24)]",
    iconColor: "text-violet-300",
    badgeStyle: "bg-violet-950/60 text-violet-300 border-violet-500/30",
    buttonStyle:
      "from-violet-600 via-purple-600 to-indigo-600 hover:from-violet-500 hover:via-purple-500 hover:to-indigo-500 shadow-violet-600/25",
    glowColor: "bg-violet-500/18",
    radialHover:
      "radial-gradient(420px circle at var(--mx, 50%) var(--my, 50%), rgba(139, 92, 246, 0.16), transparent 65%)",
  },
];

export const RoleSelectionPage: React.FC<RoleSelectionPageProps> = ({ onNavigate }) => {
  const [hoveredCard, setHoveredCard] = useState<string | null>(null);
  const prefersReducedMotion = useReducedMotion();

  const handleCardMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    e.currentTarget.style.setProperty("--mx", `${x}px`);
    e.currentTarget.style.setProperty("--my", `${y}px`);
  };

  const handleLinkClick = (e: React.MouseEvent<HTMLAnchorElement>, route: string) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
      return;
    }
    e.preventDefault();
    onNavigate(route);
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center px-4 py-12 sm:px-6 lg:px-8 bg-[#030712] relative overflow-hidden text-slate-100 font-sans selection:bg-violet-600/30 selection:text-cyan-200">
      {/* Ambient Lighting & Medical Matrix Backdrop */}
      <div
        className="fixed inset-0 bg-tech-grid opacity-30 pointer-events-none z-0"
        aria-hidden="true"
      />
      <div
        className="fixed -top-52 -left-48 w-[640px] h-[640px] rounded-full bg-cyan-500/12 blur-[150px] pointer-events-none z-0 animate-pulse-subtle"
        aria-hidden="true"
      />
      <div
        className="fixed top-1/3 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[560px] h-[560px] rounded-full bg-emerald-500/8 blur-[160px] pointer-events-none z-0"
        aria-hidden="true"
      />
      <div
        className="fixed -bottom-52 -right-48 w-[640px] h-[640px] rounded-full bg-violet-600/14 blur-[150px] pointer-events-none z-0 animate-pulse-subtle"
        aria-hidden="true"
      />
      {!prefersReducedMotion && (
        <Suspense fallback={null}>
          <PortalAmbientOrb />
        </Suspense>
      )}

      <div className="w-full max-w-6xl relative z-10">
        {/* Brand Header */}
        <motion.div
          initial={{ opacity: 0, y: -14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
          className="text-center mb-10 sm:mb-14"
        >
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-gradient-to-tr from-violet-600 via-blue-600 to-cyan-400 shadow-2xl shadow-violet-600/30 mb-5 ring-1 ring-white/25">
            <Stethoscope className="w-8 h-8 text-white" aria-hidden="true" />
          </div>

          <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight bg-gradient-to-r from-white via-slate-100 to-cyan-200 bg-clip-text text-transparent">
            MediScribe AI
          </h1>

          <p className="text-sm sm:text-base text-slate-400 mt-2.5 max-w-2xl mx-auto">
            Select your portal to securely sign in to the clinical ambient documentation &amp;
            healthcare platform.
          </p>

          <div className="mt-4 inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-semibold bg-white/[0.04] backdrop-blur-md border border-white/10 text-slate-300 shadow-lg">
            <Sparkles className="w-3.5 h-3.5 text-cyan-400" aria-hidden="true" />
            <span>AI Drafts Only</span>
            <span className="text-slate-600" aria-hidden="true">•</span>
            <Lock className="w-3 h-3 text-emerald-400" aria-hidden="true" />
            <span>Role-Isolated Access</span>
          </div>
        </motion.div>

        {/* Three Premium Glassmorphism Portal Cards */}
        <div
          className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 lg:gap-7 items-stretch"
          role="list"
          aria-label="Login portals"
        >
          {PORTAL_CARDS.map((card, index) => {
            const Icon = card.icon;
            const isHovered = hoveredCard === card.id;

            return (
              <motion.div
                key={card.id}
                role="listitem"
                initial={{ opacity: 0, y: 24 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{
                  duration: 0.45,
                  delay: 0.08 + index * 0.08,
                  ease: [0.16, 1, 0.3, 1],
                }}
                whileHover={{ y: -6 }}
                onMouseEnter={() => setHoveredCard(card.id)}
                onMouseLeave={() => setHoveredCard(null)}
                onMouseMove={handleCardMouseMove}
                className={`group relative flex flex-col rounded-3xl p-7 sm:p-8 overflow-hidden glass-panel border border-white/10 border-t-white/20 shadow-[0_20px_60px_-15px_rgba(0,0,0,0.75)] transition-all duration-300 ${card.accentBorder}`}
              >
                {/* Cursor-reactive radial spotlight */}
                <div
                  className="pointer-events-none absolute inset-0 transition-opacity duration-300"
                  style={{
                    background: card.radialHover,
                    opacity: isHovered ? 1 : 0,
                  }}
                  aria-hidden="true"
                />

                {/* Top ambient corner bloom */}
                <div
                  className={`pointer-events-none absolute -top-20 -right-20 w-44 h-44 rounded-full blur-[65px] transition-opacity duration-500 ${card.glowColor} ${
                    isHovered ? "opacity-90" : "opacity-40"
                  }`}
                  aria-hidden="true"
                />

                {/* Specular hairline highlight */}
                <div
                  className="pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-white/30 to-transparent"
                  aria-hidden="true"
                />

                {/* Icon + Badge row */}
                <div className="relative z-10 flex items-center justify-between gap-3 mb-7">
                  <div
                    className={`w-14 h-14 rounded-2xl border flex items-center justify-center transition-transform duration-300 group-hover:scale-105 ${card.iconBg}`}
                  >
                    <Icon className={`w-7 h-7 ${card.iconColor}`} aria-hidden="true" />
                  </div>
                  <span
                    className={`text-[10px] font-mono font-semibold uppercase tracking-widest px-2.5 py-1 rounded-full border ${card.badgeStyle}`}
                  >
                    {card.badge}
                  </span>
                </div>

                {/* Title & Description */}
                <div className="relative z-10 flex-1 space-y-3 mb-8">
                  <h2 className="text-2xl font-bold text-white tracking-tight">
                    {card.title}
                  </h2>
                  <p className="text-sm leading-relaxed text-slate-300/90">
                    {card.description}
                  </p>
                </div>

                {/* Action Button */}
                <a
                  href={card.route}
                  onClick={(e) => handleLinkClick(e, card.route)}
                  className={`relative z-10 w-full py-3.5 px-5 rounded-xl bg-gradient-to-r text-white font-semibold text-sm flex items-center justify-center gap-2 shadow-xl ring-1 ring-white/15 transition-all duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:ring-offset-2 focus-visible:ring-offset-[#030712] ${card.buttonStyle}`}
                >
                  <span>{card.buttonLabel}</span>
                  <ArrowRight
                    className="w-4 h-4 transition-transform duration-200 group-hover:translate-x-1"
                    aria-hidden="true"
                  />
                </a>
              </motion.div>
            );
          })}
        </div>

        {/* Interactive Animated 3-Role Architecture & Workflow Guide */}
        <RoleWorkflowShowcase />

        {/* Footer Security & Prototype Notice */}
        <motion.p
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.5, delay: 0.35 }}
          className="text-center text-xs text-slate-500 mt-10 font-mono"
        >
          Encrypted Session • Audit-Logged Access • Synthetic Demonstration Data
        </motion.p>
      </div>
    </div>
  );
};
