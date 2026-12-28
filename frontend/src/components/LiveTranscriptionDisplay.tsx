import React, { useEffect, useRef, useState } from "react";
import { Radio, AlertCircle } from "lucide-react";

interface LiveTranscriptionDisplayProps {
  isRecording: boolean;
  isPaused: boolean;
  onFinalText?: (text: string) => void;
}

type SpeechRecognitionCtor = new () => {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: any) => void) | null;
  onerror: ((event: any) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as Record<string, SpeechRecognitionCtor | undefined>;
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export const LiveTranscriptionDisplay: React.FC<LiveTranscriptionDisplayProps> = ({
  isRecording,
  isPaused,
  onFinalText,
}) => {
  const [supported] = useState<boolean>(() => Boolean(getSpeechRecognitionCtor()));
  const [finalLines, setFinalLines] = useState<string[]>([]);
  const [interimText, setInterimText] = useState<string>("");
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const recognitionRef = useRef<InstanceType<SpeechRecognitionCtor> | null>(null);
  const activeRef = useRef<boolean>(false);

  useEffect(() => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor || !isRecording || isPaused) {
      activeRef.current = false;
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // ignore if already stopped
        }
        recognitionRef.current = null;
      }
      return;
    }

    const recognition = new Ctor();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = "en-US";
    activeRef.current = true;
    recognitionRef.current = recognition;

    recognition.onresult = (event: any) => {
      let interim = "";
      const newFinals: string[] = [];
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const chunk = String(event.results[i][0]?.transcript || "").trim();
        if (!chunk) continue;
        if (event.results[i].isFinal) {
          newFinals.push(chunk);
        } else {
          interim += (interim ? " " : "") + chunk;
        }
      }
      if (newFinals.length > 0) {
        setFinalLines((prev) => [...prev.slice(-11), ...newFinals]);
        onFinalText?.(newFinals.join(" "));
      }
      setInterimText(interim);
      setStatusNote(null);
    };

    recognition.onerror = (event: any) => {
      const code = event?.error || "unavailable";
      if (code !== "aborted" && code !== "no-speech") {
        setStatusNote(`Live caption notice: ${code}. Audio recording continues normally.`);
      }
    };

    recognition.onend = () => {
      setInterimText("");
      if (activeRef.current) {
        try {
          recognition.start();
        } catch {
          // browser may block immediate restart
        }
      }
    };

    try {
      recognition.start();
    } catch {
      queueMicrotask(() => {
        setStatusNote("Live captions could not start. Full transcription runs after recording stops.");
      });
    }

    return () => {
      activeRef.current = false;
      try {
        recognition.stop();
      } catch {
        // ignore cleanup error
      }
      recognitionRef.current = null;
    };
  }, [isRecording, isPaused, onFinalText]);

  if (!isRecording) return null;

  return (
    <div
      id="live-transcription-preview"
      className="mt-2 rounded-xl bg-slate-950/90 border border-cyan-800/50 p-3 space-y-1.5 text-xs"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-cyan-300 font-semibold">
          <Radio className={`w-3.5 h-3.5 ${isPaused ? "text-amber-400" : "text-cyan-400 animate-pulse"}`} />
          <span>{isPaused ? "Real-Time Captions Paused" : "Real-Time Transcription Preview"}</span>
        </div>
        <span className="text-[10px] font-mono text-slate-400">
          {supported ? "Web Speech Live Preview" : "Fallback Mode"}
        </span>
      </div>

      {!supported ? (
        <p className="text-[11px] text-slate-400 flex items-center gap-1.5">
          <AlertCircle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          <span>Real-time browser captions are not supported here. Full server speech-to-text runs once you stop recording.</span>
        </p>
      ) : (
        <div className="max-h-28 overflow-y-auto space-y-1 text-[11px] leading-relaxed pr-1">
          {finalLines.length === 0 && !interimText && (
            <p className="text-slate-500 italic">Listening for doctor-patient speech...</p>
          )}
          {finalLines.map((line, idx) => (
            <p key={idx} className="text-slate-200">{line}</p>
          ))}
          {interimText && (
            <p className="text-cyan-300/80 italic">{interimText}</p>
          )}
          {statusNote && (
            <p className="text-amber-300 text-[10px]">{statusNote}</p>
          )}
        </div>
      )}
    </div>
  );
};
