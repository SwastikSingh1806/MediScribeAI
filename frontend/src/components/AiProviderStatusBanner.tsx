import React from "react";
import { Mic, Bot, FileScan, CheckCircle2, AlertTriangle, XCircle } from "lucide-react";

interface AiProviderStatusBannerProps {
  status: any;
}

const badgeStyle = (s: string) => {
  if (s === "ready") {
    return {
      cls: "bg-emerald-950/60 border-emerald-500/35 text-emerald-300",
      label: "Live",
      icon: CheckCircle2,
    };
  }
  if (s === "partial" || s === "fallback_only") {
    return {
      cls: "bg-amber-950/50 border-amber-500/35 text-amber-300",
      label: s === "partial" ? "Partial" : "Fallback",
      icon: AlertTriangle,
    };
  }
  return {
    cls: "bg-rose-950/50 border-rose-500/35 text-rose-300",
    label: "Not Configured",
    icon: XCircle,
  };
};

export const AiProviderStatusBanner: React.FC<AiProviderStatusBannerProps> = ({ status }) => {
  if (!status) return null;

  const cards = [
    { key: "transcription", title: "Speech-to-Text (Whisper)", icon: Mic, data: status.transcription },
    { key: "llm", title: "Clinical LLM", icon: Bot, data: status.llm },
    { key: "ocr", title: "OCR & PDF Extraction", icon: FileScan, data: status.ocr },
  ];

  return (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
      {cards.map((c) => {
        const Icon = c.icon;
        const b = badgeStyle(c.data?.status || "unconfigured");
        const BadgeIcon = b.icon;
        return (
          <div key={c.key} className="p-3.5 rounded-xl bg-[#060c1d]/80 border border-white/10 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-white flex items-center gap-1.5">
                <Icon className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                <span>{c.title}</span>
              </span>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono border inline-flex items-center gap-1 shrink-0 ${b.cls}`}>
                <BadgeIcon className="w-3 h-3" />
                {b.label}
              </span>
            </div>
            <p className="text-[11px] text-slate-400 leading-relaxed">{c.data?.message}</p>
          </div>
        );
      })}
    </div>
  );
};
