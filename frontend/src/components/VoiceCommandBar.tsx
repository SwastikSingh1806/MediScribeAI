import React, { useState, useRef } from "react";
import { Mic, MicOff, Volume2, VolumeX, AlertTriangle, Check, X } from "lucide-react";
import { toastCallback } from "../api/client";
import {
  VOICE_LANGUAGES,
  parseVoiceCommand,
  speakVoiceResponse,
  type VoiceLangCode,
  type VoiceNavTarget,
  type ParsedVoiceCommand,
} from "../utils/voiceAssistant";

export type { VoiceNavTarget };

const showToast = (msg: string, type: "error" | "success" | "info" = "info") => {
  toastCallback?.(msg, type);
};

interface VoiceCommandBarProps {
  onNavigate?: (tab: VoiceNavTarget) => void;
  onSignOut?: () => void;
}

export const VoiceCommandBar: React.FC<VoiceCommandBarProps> = ({
  onNavigate,
  onSignOut,
}) => {
  const [isListening, setIsListening] = useState(false);
  const [language, setLanguage] = useState<VoiceLangCode>("auto");
  const [ttsEnabled, setTtsEnabled] = useState(true);
  const [lastTranscript, setLastTranscript] = useState<string>("");
  const [pendingConfirm, setPendingConfirm] = useState<ParsedVoiceCommand | null>(null);
  const recognitionRef = useRef<any>(null);

  const executeConfirmedAction = (cmd: ParsedVoiceCommand) => {
    setPendingConfirm(null);
    if (cmd.action === "sign_out") {
      speakVoiceResponse("Signing out now.", cmd.detectedLang, ttsEnabled);
      onSignOut?.();
      showToast("Voice command confirmed: signed out.", "info");
    } else if (cmd.action === "open_new_consultation") {
      speakVoiceResponse("Opening consultation workspace.", cmd.detectedLang, ttsEnabled);
      onNavigate?.("consultation");
      showToast("Voice command confirmed: opened Consultations.", "success");
    }
  };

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
    recognition.lang = language === "auto" ? "en-US" : language;
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;

    recognition.onstart = () => setIsListening(true);
    recognition.onerror = () => {
      setIsListening(false);
      showToast("Could not capture voice command. Please try again.", "error");
    };
    recognition.onend = () => setIsListening(false);

    recognition.onresult = (event: any) => {
      const spoken = String(event.results?.[0]?.[0]?.transcript || "").trim();
      setLastTranscript(spoken);
      const parsed = parseVoiceCommand(spoken, language);

      if (parsed.requiresConfirmation) {
        setPendingConfirm(parsed);
        speakVoiceResponse(parsed.spokenResponse, parsed.detectedLang, ttsEnabled);
        return;
      }

      if (parsed.kind === "navigate" && parsed.target && onNavigate) {
        onNavigate(parsed.target);
        speakVoiceResponse(parsed.spokenResponse, parsed.detectedLang, ttsEnabled);
        showToast(`Voice (${parsed.detectedLang}): opened ${parsed.label}`, "success");
      } else {
        speakVoiceResponse(parsed.spokenResponse, parsed.detectedLang, ttsEnabled);
        showToast(`Heard "${spoken}". Try: "open consultations", "open reports", or "open patients".`, "info");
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
    <div className="relative flex items-center gap-1.5 shrink-0">
      <select
        aria-label="Voice assistant language"
        value={language}
        onChange={(e) => setLanguage(e.target.value as VoiceLangCode)}
        className="hidden md:block bg-[#0a1538]/80 border border-white/10 rounded-xl px-2 py-1.5 text-[11px] font-semibold text-cyan-200 focus:outline-none cursor-pointer"
        title="Select voice recognition & speech language (English, Hindi, Kannada, or Auto)"
      >
        {VOICE_LANGUAGES.map((l) => (
          <option key={l.code} value={l.code} className="bg-slate-900 text-slate-100">
            {l.short}
          </option>
        ))}
      </select>

      <button
        type="button"
        onClick={() => setTtsEnabled((v) => !v)}
        aria-label={ttsEnabled ? "Mute voice responses" : "Enable voice responses"}
        title={ttsEnabled ? "TTS voice responses enabled" : "TTS voice responses muted"}
        className="hidden sm:flex p-1.5 rounded-xl bg-[#0a1538]/80 hover:bg-white/[0.08] border border-white/10 text-slate-300 cursor-pointer"
      >
        {ttsEnabled ? <Volume2 className="w-3.5 h-3.5 text-cyan-300" /> : <VolumeX className="w-3.5 h-3.5 text-slate-500" />}
      </button>

      <button
        type="button"
        onClick={handleToggleVoice}
        title={
          lastTranscript
            ? `Voice Assistant (${language}, last: "${lastTranscript}")`
            : "Multilingual Voice Assistant — English, Hindi & Kannada"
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

      {pendingConfirm && (
        <div
          role="alertdialog"
          aria-label="Confirm voice action"
          className="absolute right-0 top-full mt-2 w-72 p-3.5 rounded-2xl bg-[#080f24]/95 border border-amber-500/40 shadow-2xl z-50 space-y-2.5 text-xs"
        >
          <div className="flex items-start gap-2 text-amber-300 font-semibold">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>Confirm voice action: {pendingConfirm.label}?</span>
          </div>
          <p className="text-[11px] text-slate-400">{pendingConfirm.spokenResponse}</p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setPendingConfirm(null)}
              className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center gap-1 cursor-pointer"
            >
              <X className="w-3 h-3" /> Cancel
            </button>
            <button
              type="button"
              onClick={() => executeConfirmedAction(pendingConfirm)}
              className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-semibold flex items-center gap-1 cursor-pointer"
            >
              <Check className="w-3 h-3" /> Confirm
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
