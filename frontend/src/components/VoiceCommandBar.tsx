import React, { useState, useRef } from "react";
import { Mic, MicOff } from "lucide-react";
import { toastCallback } from "../api/client";

const showToast = (msg: string, type: "error" | "success" | "info" = "info") => {
  toastCallback?.(msg, type);
};

export type VoiceNavTarget =
  | "dashboard"
  | "consultation"
  | "medical_agent"
  | "patients"
  | "ocr"
  | "analytics"
  | "patient_portal"
  | "settings";

interface VoiceCommandBarProps {
  onNavigate?: (tab: VoiceNavTarget) => void;
}

const COMMAND_MAP: Array<{ keywords: string[]; tab: VoiceNavTarget; label: string }> = [
  { keywords: ["dashboard", "home", "overview"], tab: "dashboard", label: "Dashboard" },
  { keywords: ["consultation", "consult", "record", "scribe", "note"], tab: "consultation", label: "Consultations" },
  { keywords: ["agent", "examiner", "sentinel"], tab: "medical_agent", label: "Medical AI Agent" },
  { keywords: ["patient portal"], tab: "patient_portal", label: "Patient Portal" },
  { keywords: ["patient", "patients", "timeline", "history"], tab: "patients", label: "Patients" },
  { keywords: ["ocr", "document", "scan", "lab", "report"], tab: "ocr", label: "Documents (DIP & OCR)" },
  { keywords: ["analytic", "metrics", "chart", "ml"], tab: "analytics", label: "Analytics (ML)" },
  { keywords: ["setting", "profile", "preference"], tab: "settings", label: "Settings" },
];

export const VoiceCommandBar: React.FC<VoiceCommandBarProps> = ({ onNavigate }) => {
  const [isListening, setIsListening] = useState(false);
  const [lastTranscript, setLastTranscript] = useState<string>("");
  const recognitionRef = useRef<any>(null);

  const handleToggleVoice = () => {
    const SpeechRec =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    if (!SpeechRec) {
      showToast("Voice commands require a browser with Web Speech API support (Edge/Chrome).", "info");
      return;
    }

    if (isListening && recognitionRef.current) {
      recognitionRef.current.stop();
      setIsListening(false);
      return;
    }

    const recognition = new SpeechRec();
    recognition.lang = "en-US";
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;

    recognition.onstart = () => setIsListening(true);
    recognition.onerror = () => {
      setIsListening(false);
      showToast("Could not capture voice command. Please try again.", "error");
    };
    recognition.onend = () => setIsListening(false);

    recognition.onresult = (event: any) => {
      const spoken = String(event.results?.[0]?.[0]?.transcript || "").toLowerCase().trim();
      setLastTranscript(spoken);
      const match = COMMAND_MAP.find((entry) =>
        entry.keywords.some((kw) => spoken.includes(kw))
      );
      if (match && onNavigate) {
        onNavigate(match.tab);
        showToast(`Voice command: opened ${match.label}`, "success");
      } else {
        showToast(`Heard "${spoken}". Try: "open consultations", "open patients", or "open analytics".`, "info");
      }
    };

    recognitionRef.current = recognition;
    try {
      recognition.start();
    } catch {
      setIsListening(false);
    }
  };

  return (
    <button
      type="button"
      onClick={handleToggleVoice}
      title={
        lastTranscript
          ? `Voice Control (last heard: "${lastTranscript}") — say e.g. "open consultations"`
          : 'Voice-controlled dashboard — say "open consultations", "open patients", "open analytics"'
      }
      aria-label={isListening ? "Stop voice command listener" : "Start voice command listener"}
      className={`px-2.5 py-1.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer shrink-0 ${
        isListening
          ? "bg-rose-600/90 border-rose-400 text-white shadow-[0_0_16px_rgba(244,63,94,0.45)] animate-pulse"
          : "bg-[#0a1538]/80 hover:bg-white/[0.08] border-white/10 text-cyan-300"
      }`}
    >
      {isListening ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
      <span className="hidden sm:inline">{isListening ? "Listening..." : "Voice"}</span>
    </button>
  );
};
