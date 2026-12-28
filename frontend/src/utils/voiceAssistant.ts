export type VoiceLangCode = "auto" | "en-US" | "hi-IN" | "kn-IN";
export type ResolvedVoiceLang = "en-US" | "hi-IN" | "kn-IN";

export type VoiceNavTarget =
  | "dashboard"
  | "consultation"
  | "medical_agent"
  | "patients"
  | "ocr"
  | "analytics"
  | "patient_portal"
  | "settings";

export type VoiceImportantAction = "sign_out" | "open_new_consultation";

export interface ParsedVoiceCommand {
  kind: "navigate" | "action" | "unknown";
  target?: VoiceNavTarget;
  action?: VoiceImportantAction;
  label: string;
  detectedLang: ResolvedVoiceLang;
  requiresConfirmation: boolean;
  spokenResponse: string;
}

export const VOICE_LANGUAGES: Array<{ code: VoiceLangCode; short: string; label: string }> = [
  { code: "auto", short: "Auto", label: "Auto-detect (EN / HI / KN)" },
  { code: "en-US", short: "EN", label: "English" },
  { code: "hi-IN", short: "HI", label: "हिन्दी (Hindi)" },
  { code: "kn-IN", short: "KN", label: "ಕನ್ನಡ (Kannada)" },
];

export function detectSpokenLanguage(text: string): ResolvedVoiceLang {
  if (/[\u0900-\u097F]/.test(text)) return "hi-IN";
  if (/[\u0C80-\u0CFF]/.test(text)) return "kn-IN";
  return "en-US";
}

const NAV_COMMANDS: Array<{
  tab: VoiceNavTarget;
  label: string;
  keywords: string[];
  spoken: Record<ResolvedVoiceLang, string>;
}> = [
  {
    tab: "dashboard",
    label: "Dashboard",
    keywords: ["dashboard", "home", "overview", "डैशबोर्ड", "होम", "ಡ್ಯಾಶ್‌ಬೋರ್ಡ್", "ಮುಖಪುಟ"],
    spoken: {
      "en-US": "Opening Dashboard.",
      "hi-IN": "डैशबोर्ड खोला जा रहा है।",
      "kn-IN": "ಡ್ಯಾಶ್‌ಬೋರ್ಡ್ ತೆರೆಯಲಾಗುತ್ತಿದೆ.",
    },
  },
  {
    tab: "consultation",
    label: "Consultations",
    keywords: ["consultation", "consult", "record", "scribe", "note", "परामर्श", "नोट", "ಸಮಾಲೋಚನೆ", "ನೋಟ್"],
    spoken: {
      "en-US": "Opening Consultations.",
      "hi-IN": "परामर्श खोला जा रहा है।",
      "kn-IN": "ಸಮಾಲೋಚನೆ ತೆರೆಯಲಾಗುತ್ತಿದೆ.",
    },
  },
  {
    tab: "medical_agent",
    label: "Medical AI Agent",
    keywords: ["agent", "examiner", "sentinel", "chatbot", "assistant", "सहायक", "चैटबॉट", "ಸಹಾಯಕ", "ಚಾಟ್‌ಬಾಟ್"],
    spoken: {
      "en-US": "Opening Medical AI Assistant.",
      "hi-IN": "मेडिकल एआई सहायक खोला जा रहा है।",
      "kn-IN": "ಮೆಡಿಕಲ್ ಎಐ ಸಹಾಯಕ ತೆರೆಯಲಾಗುತ್ತಿದೆ.",
    },
  },
  {
    tab: "patient_portal",
    label: "Patient Portal",
    keywords: ["patient portal", "मरीज पोर्टल", "ರೋಗಿ ಪೋರ್ಟಲ್"],
    spoken: {
      "en-US": "Opening Patient Portal.",
      "hi-IN": "मरीज पोर्टल खोला जा रहा है।",
      "kn-IN": "ರೋಗಿ ಪೋರ್ಟಲ್ ತೆರೆಯಲಾಗುತ್ತಿದೆ.",
    },
  },
  {
    tab: "patients",
    label: "Patients",
    keywords: ["patient", "patients", "timeline", "history", "मरीज", "इतिहास", "ರೋಗಿ", "ರೋಗಿಗಳು", "ಇತಿಹಾಸ"],
    spoken: {
      "en-US": "Opening Patients and Timeline.",
      "hi-IN": "मरीज और इतिहास खोला जा रहा है।",
      "kn-IN": "ರೋಗಿಗಳು ಮತ್ತು ಇತಿಹಾಸ ತೆರೆಯಲಾಗುತ್ತಿದೆ.",
    },
  },
  {
    tab: "ocr",
    label: "Documents (DIP & OCR)",
    keywords: ["ocr", "document", "scan", "lab", "report", "रिपोर्ट", "दस्तावेज़", "ವರದಿ", "ದಾಖಲೆ"],
    spoken: {
      "en-US": "Opening Medical Reports and OCR.",
      "hi-IN": "मेडिकल रिपोर्ट और ओसीआर खोला जा रहा है।",
      "kn-IN": "ಮೆಡಿಕಲ್ ವರದಿ ಮತ್ತು ಓಸಿಆರ್ ತೆರೆಯಲಾಗುತ್ತಿದೆ.",
    },
  },
  {
    tab: "analytics",
    label: "Analytics (ML)",
    keywords: ["analytic", "metrics", "chart", "ml", "विश्लेषण", "विशेषण", "ವಿಶ್ಲೇಷಣೆ"],
    spoken: {
      "en-US": "Opening Analytics.",
      "hi-IN": "विश्लेषण खोला जा रहा है।",
      "kn-IN": "ವಿಶ್ಲೇಷಣೆ ತೆರೆಯಲಾಗುತ್ತಿದೆ.",
    },
  },
  {
    tab: "settings",
    label: "Settings",
    keywords: ["setting", "profile", "preference", "सेटिंग", "प्रोफ़ाइल", "ಸೆಟ್ಟಿಂಗ್", "ಪ್ರೊಫೈಲ್"],
    spoken: {
      "en-US": "Opening Settings.",
      "hi-IN": "सेटिंग्स खोली जा रही हैं।",
      "kn-IN": "ಸೆಟ್ಟಿಂಗ್ಸ್ ತೆರೆಯಲಾಗುತ್ತಿದೆ.",
    },
  },
];

const IMPORTANT_ACTIONS: Array<{
  action: VoiceImportantAction;
  label: string;
  keywords: string[];
  confirmSpoken: Record<ResolvedVoiceLang, string>;
}> = [
  {
    action: "sign_out",
    label: "Sign Out",
    keywords: ["sign out", "logout", "log out", "लॉग आउट", "साइन आउट", "ಲಾಗ್ ಔಟ್", "ಸೈನ್ ಔಟ್"],
    confirmSpoken: {
      "en-US": "Please confirm if you want to sign out of MediScribe AI.",
      "hi-IN": "कृपया पुष्टि करें कि क्या आप लॉग आउट करना चाहते हैं।",
      "kn-IN": "ನೀವು ಲಾಗ್ ಔಟ್ ಮಾಡಲು ಬಯಸುತ್ತೀರಾ ಎಂಬುದನ್ನು ದಯವಿಟ್ಟು ದೃಢೀಕರಿಸಿ.",
    },
  },
  {
    action: "open_new_consultation",
    label: "Start New Consultation",
    keywords: ["new consultation", "start recording", "नया परामर्श", "रिकॉर्डिंग शुरू", "ಹೊಸ ಸಮಾಲೋಚನೆ", "ರೆಕಾರ್ಡಿಂಗ್ ಪ್ರಾರಂಭ"],
    confirmSpoken: {
      "en-US": "Please confirm before opening a new consultation workspace.",
      "hi-IN": "नया परामर्श खोलने से पहले कृपया पुष्टि करें।",
      "kn-IN": "ಹೊಸ ಸಮಾಲೋಚನೆಯನ್ನು ತೆರೆಯುವ ಮೊದಲು ದಯವಿಟ್ಟು ದೃಢೀಕರಿಸಿ.",
    },
  },
];

const UNKNOWN_SPOKEN: Record<ResolvedVoiceLang, string> = {
  "en-US": "Command not recognized. Try saying open consultations, open reports, or open patients.",
  "hi-IN": "आदेश समझ नहीं आया। परामर्श खोलें, रिपोर्ट खोलें या मरीज खोलें कहें।",
  "kn-IN": "ಆದೇಶ ತಿಳಿಯಲಿಲ್ಲ. ಸಮಾಲೋಚನೆ ತೆರೆಯಿರಿ, ವರದಿ ತೆರೆಯಿರಿ ಅಥವಾ ರೋಗಿಗಳು ತೆರೆಯಿರಿ ಎಂದು ಹೇಳಿ.",
};

export function parseVoiceCommand(rawText: string, selectedLang: VoiceLangCode = "auto"): ParsedVoiceCommand {
  const cleaned = rawText.trim();
  const lower = cleaned.toLowerCase();
  const detectedLang: ResolvedVoiceLang =
    selectedLang === "auto" ? detectSpokenLanguage(cleaned) : selectedLang;

  // Check important actions requiring confirmation first
  for (const act of IMPORTANT_ACTIONS) {
    if (act.keywords.some((kw) => lower.includes(kw.toLowerCase()))) {
      return {
        kind: "action",
        action: act.action,
        label: act.label,
        detectedLang,
        requiresConfirmation: true,
        spokenResponse: act.confirmSpoken[detectedLang],
      };
    }
  }

  for (const nav of NAV_COMMANDS) {
    if (nav.keywords.some((kw) => lower.includes(kw.toLowerCase()))) {
      return {
        kind: "navigate",
        target: nav.tab,
        label: nav.label,
        detectedLang,
        requiresConfirmation: false,
        spokenResponse: nav.spoken[detectedLang],
      };
    }
  }

  return {
    kind: "unknown",
    label: "Unknown",
    detectedLang,
    requiresConfirmation: false,
    spokenResponse: UNKNOWN_SPOKEN[detectedLang],
  };
}

export function speakVoiceResponse(text: string, lang: ResolvedVoiceLang, enabled = true): void {
  if (!enabled || typeof window === "undefined" || !("speechSynthesis" in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = lang;
    utterance.rate = 1.0;
    const voices = window.speechSynthesis.getVoices?.() || [];
    const matched = voices.find((v) => v.lang.toLowerCase().startsWith(lang.slice(0, 2).toLowerCase()));
    if (matched) utterance.voice = matched;
    window.speechSynthesis.speak(utterance);
  } catch {
    // Graceful no-op when browser TTS is unavailable
  }
}
