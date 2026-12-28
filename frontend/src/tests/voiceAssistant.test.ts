import { describe, it, expect } from "vitest";
import { detectSpokenLanguage, parseVoiceCommand } from "../utils/voiceAssistant";

describe("Multilingual Voice Assistant Parser & Language Detection", () => {
  it("detects Hindi, Kannada, and English scripts accurately", () => {
    expect(detectSpokenLanguage("परामर्श खोलें")).toBe("hi-IN");
    expect(detectSpokenLanguage("ಸಮಾಲೋಚನೆ ತೆರೆಯಿರಿ")).toBe("kn-IN");
    expect(detectSpokenLanguage("open consultations")).toBe("en-US");
  });

  it("parses English, Hindi, and Kannada navigation commands", () => {
    const en = parseVoiceCommand("open consultations", "auto");
    expect(en.kind).toBe("navigate");
    expect(en.target).toBe("consultation");
    expect(en.requiresConfirmation).toBe(false);

    const hi = parseVoiceCommand("रिपोर्ट खोलें", "auto");
    expect(hi.kind).toBe("navigate");
    expect(hi.target).toBe("ocr");
    expect(hi.detectedLang).toBe("hi-IN");

    const kn = parseVoiceCommand("ರೋಗಿಗಳು ತೆರೆಯಿರಿ", "auto");
    expect(kn.kind).toBe("navigate");
    expect(kn.target).toBe("patients");
    expect(kn.detectedLang).toBe("kn-IN");
  });

  it("requires confirmation before executing important actions", () => {
    const logoutEn = parseVoiceCommand("sign out please", "auto");
    expect(logoutEn.kind).toBe("action");
    expect(logoutEn.action).toBe("sign_out");
    expect(logoutEn.requiresConfirmation).toBe(true);

    const logoutHi = parseVoiceCommand("लॉग आउट करें", "auto");
    expect(logoutHi.action).toBe("sign_out");
    expect(logoutHi.requiresConfirmation).toBe(true);
    expect(logoutHi.detectedLang).toBe("hi-IN");

    const newConsultKn = parseVoiceCommand("ಹೊಸ ಸಮಾಲೋಚನೆ", "auto");
    expect(newConsultKn.action).toBe("open_new_consultation");
    expect(newConsultKn.requiresConfirmation).toBe(true);
    expect(newConsultKn.detectedLang).toBe("kn-IN");
  });

  it("respects explicit language override and handles unknown speech gracefully", () => {
    const unk = parseVoiceCommand("play jazz music", "hi-IN");
    expect(unk.kind).toBe("unknown");
    expect(unk.detectedLang).toBe("hi-IN");
    expect(unk.spokenResponse).toContain("आदेश समझ नहीं आया");
  });
});
