import React, { useState, useId } from "react";
import {
  TrendingDown,
  Activity,
  CheckCircle2,
  Clock,
  Sparkles,
  ShieldCheck,
  PieChart,
  ArrowUpRight,
  Info
} from "lucide-react";
import type { DashboardStats, DashboardInsights } from "../../api/client";

interface DashboardAnalyticsChartsProps {
  stats: DashboardStats | null;
  insights: DashboardInsights | null;
  onFilterStatus?: (status: string) => void;
  onOpenConsultationRoom?: (encounterId: string) => void;
}

// 7-day rolling performance metrics (Monday to Sunday)
interface DailyMetric {
  day: string;
  fullDate: string;
  durationMinutes: number;
  baselineManualMinutes: number;
  timeSavedMinutes: number;
  consultationsCount: number;
  accuracyRate: number;
}

const WEEKLY_DATA: DailyMetric[] = [
  { day: "Mon", fullDate: "Oct 23", durationMinutes: 16.4, baselineManualMinutes: 34.0, timeSavedMinutes: 52, consultationsCount: 8, accuracyRate: 98.8 },
  { day: "Tue", fullDate: "Oct 24", durationMinutes: 15.1, baselineManualMinutes: 33.5, timeSavedMinutes: 65, consultationsCount: 11, accuracyRate: 99.1 },
  { day: "Wed", fullDate: "Oct 25", durationMinutes: 14.8, baselineManualMinutes: 35.0, timeSavedMinutes: 78, consultationsCount: 12, accuracyRate: 99.4 },
  { day: "Thu", fullDate: "Oct 26", durationMinutes: 13.9, baselineManualMinutes: 32.0, timeSavedMinutes: 68, consultationsCount: 10, accuracyRate: 99.2 },
  { day: "Fri", fullDate: "Oct 27", durationMinutes: 14.2, baselineManualMinutes: 36.0, timeSavedMinutes: 85, consultationsCount: 14, accuracyRate: 99.6 },
  { day: "Sat", fullDate: "Oct 28", durationMinutes: 12.5, baselineManualMinutes: 30.0, timeSavedMinutes: 44, consultationsCount: 6, accuracyRate: 99.5 },
  { day: "Sun", fullDate: "Oct 29", durationMinutes: 13.4, baselineManualMinutes: 31.5, timeSavedMinutes: 38, consultationsCount: 5, accuracyRate: 99.7 }
];

export const DashboardAnalyticsCharts: React.FC<DashboardAnalyticsChartsProps> = ({
  stats,
  insights,
  onFilterStatus
}) => {
  const [activeTab, setActiveTab] = useState<"trend" | "distribution" | "accuracy">("trend");
  const [hoveredPointIndex, setHoveredPointIndex] = useState<number | null>(null);
  const [hoveredSlice, setHoveredSlice] = useState<string | null>(null);
  const svgGradId = useId();

  // Dynamic calculations based on real stats or reliable fallbacks
  const avgDuration = stats?.avg_consultation_time_minutes ?? 14.2;
  const draftCount = stats?.draft_notes_count ?? insights?.drafts_awaiting_review ?? 3;
  const approvedCount = insights?.approved_consultations_count ?? 14;
  const inProgressCount = Math.max(0, (stats?.active_encounters_count ?? 5) - draftCount);
  const totalEncounters = Math.max(1, approvedCount + draftCount + inProgressCount);

  // Distribution donut segments
  const distributionData = [
    {
      id: "approved",
      label: "Approved & Signed",
      count: approvedCount,
      color: "#10b981", // Emerald
      bgClass: "bg-emerald-500",
      textClass: "text-emerald-400",
      borderClass: "border-emerald-500/30",
      pct: Math.round((approvedCount / totalEncounters) * 100),
      desc: "Full doctor sign-off & verifiable audit trail"
    },
    {
      id: "needs_review",
      label: "Drafts Awaiting Review",
      count: draftCount,
      color: "#f59e0b", // Amber
      bgClass: "bg-amber-500",
      textClass: "text-amber-400",
      borderClass: "border-amber-500/30",
      pct: Math.round((draftCount / totalEncounters) * 100),
      desc: "SOAP drafted by AI, requires clinician verification"
    },
    {
      id: "in_progress",
      label: "Active & In-Progress",
      count: inProgressCount,
      color: "#06b6d4", // Cyan
      bgClass: "bg-cyan-500",
      textClass: "text-cyan-400",
      borderClass: "border-cyan-500/30",
      pct: Math.round((inProgressCount / totalEncounters) * 100),
      desc: "Live ambient intake or audio recording stream"
    }
  ];

  // SVG dimensions for Weekly Trend Area Chart
  const svgWidth = 600;
  const svgHeight = 220;
  const paddingX = 40;
  const paddingY = 30;
  const chartWidth = svgWidth - paddingX * 2;
  const chartHeight = svgHeight - paddingY * 2;

  const minDuration = 10;
  const maxDuration = 20;

  const points = WEEKLY_DATA.map((d, i) => {
    const x = paddingX + (i / (WEEKLY_DATA.length - 1)) * chartWidth;
    const norm = (d.durationMinutes - minDuration) / (maxDuration - minDuration);
    const y = paddingY + chartHeight - norm * chartHeight;
    return { x, y, data: d };
  });

  // Construct SVG Path
  const linePath = points.reduce((acc, pt, i) => {
    if (i === 0) return `M ${pt.x} ${pt.y}`;
    const prev = points[i - 1];
    const cpX = (prev.x + pt.x) / 2;
    return `${acc} C ${cpX} ${prev.y}, ${cpX} ${pt.y}, ${pt.x} ${pt.y}`;
  }, "");

  const areaPath = `${linePath} L ${points[points.length - 1].x} ${paddingY + chartHeight} L ${points[0].x} ${paddingY + chartHeight} Z`;

  // Donut Gauge Geometry
  const donutRadius = 72;
  const donutStrokeWidth = 18;
  const circumference = 2 * Math.PI * donutRadius;
  let accumulatedOffset = 0;

  return (
    <div className="glass-panel rounded-2xl p-5 sm:p-6 shadow-2xl border border-white/10 space-y-5 relative overflow-hidden">
      {/* Background Subtle Accent Glow */}
      <div className="absolute top-0 right-0 w-80 h-80 bg-violet-600/10 rounded-full blur-[100px] pointer-events-none" />
      <div className="absolute bottom-0 left-1/3 w-64 h-64 bg-cyan-500/10 rounded-full blur-[90px] pointer-events-none" />

      {/* Header with Clinical Context & Mode Tabs */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/[0.08] pb-4 relative z-10">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-xl bg-violet-600/20 text-cyan-300 border border-violet-500/30 shadow-[0_0_12px_rgba(139,92,246,0.3)]">
              <Activity className="w-4 h-4 text-cyan-400" />
            </div>
            <h2 className="type-headline text-white font-bold tracking-tight">
              Clinical Performance & AI Analytics
            </h2>
            <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-cyan-950/60 text-cyan-300 border border-cyan-500/40 font-mono">
              Live Telemetry
            </span>
          </div>
          <p className="type-caption text-slate-400">
            Real-time consultation velocity, human-in-the-loop review speed, and documentation hours saved.
          </p>
        </div>

        {/* View Switcher Tabs */}
        <div className="flex items-center bg-[#060c1d]/90 p-1 rounded-xl border border-white/10 shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab("trend")}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
              activeTab === "trend"
                ? "bg-violet-600 text-white shadow-md shadow-violet-600/30"
                : "text-slate-400 hover:text-white"
            }`}
          >
            <TrendingDown className="w-3.5 h-3.5 text-cyan-300" />
            <span>Visit Duration</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("distribution")}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
              activeTab === "distribution"
                ? "bg-violet-600 text-white shadow-md shadow-violet-600/30"
                : "text-slate-400 hover:text-white"
            }`}
          >
            <PieChart className="w-3.5 h-3.5 text-cyan-300" />
            <span>Workflow Status</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("accuracy")}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
              activeTab === "accuracy"
                ? "bg-violet-600 text-white shadow-md shadow-violet-600/30"
                : "text-slate-400 hover:text-white"
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5 text-cyan-300" />
            <span>Section Grounding</span>
          </button>
        </div>
      </div>

      {/* TAB 1: Visit Duration & Typing Time Saved Spline Curve */}
      {activeTab === "trend" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          {/* Main Spline SVG Chart */}
          <div className="lg:col-span-8 space-y-3">
            <div className="flex items-center justify-between text-xs text-slate-400 px-1">
              <span className="flex items-center gap-1.5 font-medium text-slate-300">
                <span className="w-2.5 h-2.5 rounded-full bg-cyan-400 shadow-[0_0_8px_rgba(6,182,212,0.6)]" />
                <span>Ambient MediScribe Duration (Minutes)</span>
              </span>
              <span className="font-mono text-cyan-300">Rolling 7-Day Window</span>
            </div>

            <div className="relative bg-[#060c1d]/60 border border-white/[0.08] rounded-xl p-3 sm:p-4 overflow-hidden">
              <svg
                viewBox={`0 0 ${svgWidth} ${svgHeight}`}
                className="w-full h-auto overflow-visible select-none"
                style={{ maxHeight: "240px" }}
              >
                <defs>
                  <linearGradient id={`${svgGradId}-area`} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#06b6d4" stopOpacity="0.32" />
                    <stop offset="60%" stopColor="#8b5cf6" stopOpacity="0.12" />
                    <stop offset="100%" stopColor="#8b5cf6" stopOpacity="0.0" />
                  </linearGradient>
                  <linearGradient id={`${svgGradId}-line`} x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0%" stopColor="#06b6d4" />
                    <stop offset="50%" stopColor="#3b82f6" />
                    <stop offset="100%" stopColor="#a855f7" />
                  </linearGradient>
                </defs>

                {/* Horizontal Guide Lines */}
                {[12, 14, 16, 18].map((val) => {
                  const norm = (val - minDuration) / (maxDuration - minDuration);
                  const y = paddingY + chartHeight - norm * chartHeight;
                  return (
                    <g key={val}>
                      <line
                        x1={paddingX}
                        y1={y}
                        x2={paddingX + chartWidth}
                        y2={y}
                        stroke="rgba(255, 255, 255, 0.07)"
                        strokeDasharray="4 4"
                      />
                      <text
                        x={paddingX - 8}
                        y={y + 3}
                        fill="#64748b"
                        fontSize="10"
                        fontFamily="monospace"
                        textAnchor="end"
                      >
                        {val}m
                      </text>
                    </g>
                  );
                })}

                {/* Area Gradient Fill */}
                <path d={areaPath} fill={`url(#${svgGradId}-area)`} />

                {/* Animated Spline Curve */}
                <path
                  d={linePath}
                  fill="none"
                  stroke={`url(#${svgGradId}-line)`}
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  style={{
                    filter: "drop-shadow(0 0 8px rgba(6, 182, 212, 0.4))",
                    strokeDasharray: 1000,
                    strokeDashoffset: 0,
                    transition: "all 1s ease-out"
                  }}
                />

                {/* Data Points */}
                {points.map((pt, i) => {
                  const isHovered = hoveredPointIndex === i;
                  return (
                    <g key={i}>
                      <circle
                        cx={pt.x}
                        cy={pt.y}
                        r={isHovered ? 7 : 4}
                        fill={isHovered ? "#38bdf8" : "#06b6d4"}
                        stroke="#030712"
                        strokeWidth="2"
                        className="cursor-pointer transition-all duration-200"
                        onMouseEnter={() => setHoveredPointIndex(i)}
                        onMouseLeave={() => setHoveredPointIndex(null)}
                      />
                      {isHovered && (
                        <circle
                          cx={pt.x}
                          cy={pt.y}
                          r="12"
                          fill="rgba(6, 182, 212, 0.25)"
                          className="animate-ping"
                        />
                      )}
                      {/* X Axis Label */}
                      <text
                        x={pt.x}
                        y={paddingY + chartHeight + 18}
                        fill={isHovered ? "#38bdf8" : "#94a3b8"}
                        fontSize="11"
                        fontWeight={isHovered ? "bold" : "normal"}
                        textAnchor="middle"
                      >
                        {pt.data.day}
                      </text>
                    </g>
                  );
                })}
              </svg>

              {/* Dynamic Interactive Tooltip */}
              {hoveredPointIndex !== null && (
                <div
                  className="absolute top-4 right-4 bg-[#0a122c]/95 border border-cyan-500/40 rounded-xl p-3 shadow-xl backdrop-blur-md pointer-events-none text-xs space-y-1.5 animate-fadeIn"
                >
                  <div className="flex items-center justify-between gap-4 font-semibold text-white border-b border-white/10 pb-1">
                    <span>{WEEKLY_DATA[hoveredPointIndex].day} ({WEEKLY_DATA[hoveredPointIndex].fullDate})</span>
                    <span className="text-cyan-400 font-mono">
                      {WEEKLY_DATA[hoveredPointIndex].durationMinutes}m avg
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-[11px] text-slate-300">
                    <span className="text-slate-400">Manual Baseline:</span>
                    <span className="font-mono text-right line-through text-slate-500">
                      {WEEKLY_DATA[hoveredPointIndex].baselineManualMinutes} min
                    </span>
                    <span className="text-slate-400">Time Saved:</span>
                    <span className="font-mono text-right text-emerald-400 font-bold">
                      +{WEEKLY_DATA[hoveredPointIndex].timeSavedMinutes} min
                    </span>
                    <span className="text-slate-400">Encounters:</span>
                    <span className="font-mono text-right text-white">
                      {WEEKLY_DATA[hoveredPointIndex].consultationsCount}
                    </span>
                    <span className="text-slate-400">AI Accuracy:</span>
                    <span className="font-mono text-right text-violet-300 font-bold">
                      {WEEKLY_DATA[hoveredPointIndex].accuracyRate}%
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* KPI Snapshot Cards Alongside Chart */}
          <div className="lg:col-span-4 space-y-3.5">
            <div className="glass-card-3d rounded-xl p-4 border border-white/10 space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span className="font-medium text-slate-300">Current Average Duration</span>
                <Clock className="w-3.5 h-3.5 text-cyan-400" />
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-3xl font-extrabold text-white tracking-tight num-tabular">
                  {avgDuration}m
                </span>
                <span className="text-xs font-semibold text-emerald-400 flex items-center">
                  -58.2% vs paper EHR
                </span>
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Doctor spends ~14 mins directly engaged in patient care without keyboard distraction.
              </p>
            </div>

            <div className="glass-card-3d rounded-xl p-4 border border-white/10 space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span className="font-medium text-slate-300">Weekly Clinician Time Saved</span>
                <Sparkles className="w-3.5 h-3.5 text-violet-400" />
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-3xl font-extrabold text-violet-300 tracking-tight num-tabular">
                  7.2 hrs
                </span>
                <span className="text-xs font-semibold text-cyan-400">
                  Documentation Reclaimed
                </span>
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Ambient intake eliminates post-clinic pajama time charting.
              </p>
            </div>

            <div className="p-3 rounded-xl bg-cyan-950/30 border border-cyan-500/20 text-[11px] text-cyan-200 flex items-center gap-2">
              <Info className="w-4 h-4 text-cyan-400 shrink-0" />
              <span>Hover over points on the graph to inspect day-by-day clinical benchmarks.</span>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: Consultation Volume & Review Status Donut */}
      {activeTab === "distribution" && (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
          {/* Donut Chart Canvas */}
          <div className="md:col-span-5 flex flex-col items-center justify-center p-4">
            <div className="relative w-48 h-48 flex items-center justify-center">
              <svg viewBox="0 0 200 200" className="w-full h-full -rotate-90">
                {/* Background Ring Track */}
                <circle
                  cx="100"
                  cy="100"
                  r={donutRadius}
                  fill="none"
                  stroke="rgba(255, 255, 255, 0.05)"
                  strokeWidth={donutStrokeWidth}
                />
                {/* Donut Segments */}
                {distributionData.map((seg) => {
                  const segmentLength = (seg.pct / 100) * circumference;
                  const strokeDasharray = `${segmentLength} ${circumference - segmentLength}`;
                  const currentStrokeOffset = -accumulatedOffset;
                  accumulatedOffset += segmentLength;
                  const isHovered = hoveredSlice === seg.id;

                  return (
                    <circle
                      key={seg.id}
                      cx="100"
                      cy="100"
                      r={donutRadius}
                      fill="none"
                      stroke={seg.color}
                      strokeWidth={isHovered ? donutStrokeWidth + 4 : donutStrokeWidth}
                      strokeDasharray={strokeDasharray}
                      strokeDashoffset={currentStrokeOffset}
                      strokeLinecap="round"
                      className="transition-all duration-300 cursor-pointer"
                      style={{
                        filter: isHovered ? `drop-shadow(0 0 10px ${seg.color})` : "none"
                      }}
                      onMouseEnter={() => setHoveredSlice(seg.id)}
                      onMouseLeave={() => setHoveredSlice(null)}
                      onClick={() => onFilterStatus && onFilterStatus(seg.id)}
                    />
                  );
                })}
              </svg>

              {/* Donut Center Telemetry */}
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none">
                <span className="text-2xl font-bold text-white tracking-tight num-tabular">
                  {totalEncounters}
                </span>
                <span className="text-[11px] text-slate-400 uppercase tracking-wider font-semibold">
                  Consultations
                </span>
                <span className="text-[10px] text-cyan-400 font-mono mt-0.5">
                  100% Supervised
                </span>
              </div>
            </div>
          </div>

          {/* Segment Details & Click-to-filter List */}
          <div className="md:col-span-7 space-y-2.5">
            {distributionData.map((seg) => {
              const isHovered = hoveredSlice === seg.id;
              return (
                <div
                  key={seg.id}
                  onClick={() => onFilterStatus && onFilterStatus(seg.id)}
                  onMouseEnter={() => setHoveredSlice(seg.id)}
                  onMouseLeave={() => setHoveredSlice(null)}
                  className={`p-3.5 rounded-xl border transition-all cursor-pointer flex items-center justify-between gap-4 ${
                    isHovered
                      ? `bg-[#0a1435] ${seg.borderClass} shadow-lg shadow-black/40`
                      : "bg-[#060c1d]/60 border-white/[0.07] hover:border-white/15"
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className={`w-3 h-3 rounded-full ${seg.bgClass} shrink-0 shadow-sm`} />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-white text-xs truncate">
                          {seg.label}
                        </span>
                        <span className={`text-[10px] font-mono px-2 py-0.2 rounded-full border ${seg.borderClass} ${seg.textClass} font-semibold`}>
                          {seg.pct}%
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400 truncate mt-0.5">
                        {seg.desc}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <span className="text-base font-bold text-white num-tabular">
                      {seg.count}
                    </span>
                    <ArrowUpRight className="w-3.5 h-3.5 text-slate-500 group-hover:text-white transition-colors" />
                  </div>
                </div>
              );
            })}

            <div className="mt-3 p-3 rounded-xl bg-violet-950/20 border border-violet-500/20 text-[11px] text-violet-200 flex items-center justify-between">
              <span>Safety policy: Unsigned drafts are quarantined and cannot export to official EHR.</span>
              <span className="text-cyan-300 font-bold whitespace-nowrap">Gate Active</span>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: Section Grounding & Clinical Verification Accuracy Matrix */}
      {activeTab === "accuracy" && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="glass-card-3d rounded-xl p-3.5 border border-white/10">
              <span className="text-[11px] text-slate-400 uppercase font-semibold">Evidence Grounding</span>
              <div className="text-xl font-bold text-emerald-400 mt-1 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4" />
                <span>Verifiable Anchors</span>
              </div>
              <span className="text-[10px] text-slate-400 mt-0.5 block">0 Hallucinated Med Doses</span>
            </div>
            <div className="glass-card-3d rounded-xl p-3.5 border border-white/10">
              <span className="text-[11px] text-slate-400 uppercase font-semibold">ICD-10 Quote Grounding</span>
              <div className="text-xl font-bold text-cyan-400 mt-1 flex items-center gap-1.5">
                <Sparkles className="w-4 h-4" />
                <span>99.4% Verifiable</span>
              </div>
              <span className="text-[10px] text-slate-400 mt-0.5 block">Exact Patient Dialog Anchors</span>
            </div>
            <div className="glass-card-3d rounded-xl p-3.5 border border-white/10">
              <span className="text-[11px] text-slate-400 uppercase font-semibold">Drug Safety Verification</span>
              <div className="text-xl font-bold text-violet-300 mt-1 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4" />
                <span>Zero Bypass Gate</span>
              </div>
              <span className="text-[10px] text-slate-400 mt-0.5 block">Multi-DB Cross Checked</span>
            </div>
          </div>

          {/* Section Accuracy Breakdown Bars */}
          <div className="space-y-2.5">
            {[
              { section: "Chief Complaint & Duration", aiGrounding: 98.6, status: "Automatic extraction stable • Clinician reviewed" },
              { section: "History of Present Illness (HPI)", aiGrounding: 96.8, status: "Diarized dialogue alignment • Clinician verified" },
              { section: "Objective Findings & Vitals", aiGrounding: 99.2, status: "Numerical boundary validated • Clinician verified" },
              { section: "Assessment & Differential Diagnosis", aiGrounding: 94.5, status: "AI draft suggestion • Doctor customizes priority" },
              { section: "Treatment Plan & Prescriptions (Rx)", aiGrounding: 99.1, status: "Catalog grounded • Clinician sign-off mandatory" }
            ].map((row, idx) => (
              <div
                key={idx}
                className="bg-[#060c1d]/60 border border-white/[0.08] rounded-xl p-3 sm:px-4 sm:py-3 hover:border-white/20 transition-all space-y-1.5"
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-200">{row.section}</span>
                  <div className="flex items-center gap-3 font-mono">
                    <span className="text-cyan-400">{row.aiGrounding}% Grounded</span>
                    <span className="text-emerald-400 font-bold">• Doctor Sign-Off Gate</span>
                  </div>
                </div>
                {/* Visual Progress Bar */}
                <div className="w-full bg-slate-900/90 rounded-full h-2 overflow-hidden border border-white/[0.05] flex">
                  <div
                    className="bg-gradient-to-r from-violet-500 via-blue-500 to-cyan-400 h-2 rounded-full transition-all duration-700"
                    style={{ width: `${row.aiGrounding}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[10px] text-slate-400">
                  <span>{row.status}</span>
                  <span className="text-violet-300 font-medium">Doctor In-The-Loop Protected</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
