import React from "react";
import { ShieldCheck } from "lucide-react";

interface GlassSkeletonGridProps {
  cards?: number;
  columns?: string;
  label?: string;
}

export const GlassSkeletonGrid: React.FC<GlassSkeletonGridProps> = ({
  cards = 4,
  columns = "grid-cols-1 sm:grid-cols-2 lg:grid-cols-4",
  label = "Loading data...",
}) => (
  <div role="status" aria-live="polite" className="space-y-3">
    <span className="sr-only">{label}</span>
    <div className={`grid ${columns} gap-4`}>
      {Array.from({ length: cards }).map((_, idx) => (
        <div
          key={idx}
          className="rounded-2xl p-4 bg-[#060c1d]/75 border border-white/[0.08] space-y-2.5 overflow-hidden"
        >
          <div className="h-3 w-24 rounded-full glass-shimmer" />
          <div className="h-7 w-16 rounded-lg glass-shimmer" />
          <div className="h-2.5 w-32 rounded-full glass-shimmer" />
        </div>
      ))}
    </div>
  </div>
);

interface PortalLoadingScreenProps {
  message?: string;
}

export const PortalLoadingScreen: React.FC<PortalLoadingScreenProps> = ({
  message = "Initializing MediScribe AI Console...",
}) => (
  <div
    role="status"
    aria-live="polite"
    className="min-h-screen bg-[#030712] flex items-center justify-center relative overflow-hidden p-4"
  >
    <div className="fixed inset-0 bg-tech-grid opacity-30 pointer-events-none" aria-hidden="true" />
    <div className="fixed -top-40 -left-40 w-[460px] h-[460px] rounded-full bg-violet-600/15 blur-[130px] pointer-events-none" aria-hidden="true" />
    <div className="fixed -bottom-40 -right-40 w-[460px] h-[460px] rounded-full bg-cyan-500/12 blur-[130px] pointer-events-none" aria-hidden="true" />
    <div className="glass-panel rounded-3xl px-8 py-7 border border-white/10 text-center space-y-4 relative z-10 max-w-xs w-full">
      <div className="relative w-14 h-14 mx-auto">
        <div className="absolute inset-0 rounded-2xl border-2 border-cyan-500/20 border-t-cyan-400 border-r-violet-400 animate-spin" />
        <div className="w-full h-full rounded-2xl bg-gradient-to-br from-cyan-500/15 via-blue-600/15 to-violet-600/15 flex items-center justify-center">
          <ShieldCheck className="w-6 h-6 text-cyan-300" />
        </div>
      </div>
      <div>
        <div className="text-sm font-bold text-gradient-medical">MediScribe AI</div>
        <p className="text-xs text-slate-400 mt-1">{message}</p>
      </div>
    </div>
  </div>
);
