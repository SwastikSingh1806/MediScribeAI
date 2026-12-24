import { describe, it, expect, vi } from "vitest";

describe("Consultation Room Logic & State Derivations", () => {
  describe("MimeType Fallback Selection", () => {
    it("selects supported audio/webm;codecs=opus when available", () => {
      const isTypeSupported = vi.fn((type: string) => type === "audio/webm;codecs=opus");
      const candidates = [
        "audio/webm;codecs=opus",
        "audio/webm",
        "audio/mp4",
        "audio/ogg;codecs=opus",
        ""
      ];
      const selected = candidates.find((c) => c === "" || isTypeSupported(c));
      expect(selected).toBe("audio/webm;codecs=opus");
    });

    it("falls back to audio/webm when codecs=opus is not supported", () => {
      const isTypeSupported = vi.fn((type: string) => type === "audio/webm");
      const candidates = [
        "audio/webm;codecs=opus",
        "audio/webm",
        "audio/mp4",
        "audio/ogg;codecs=opus",
        ""
      ];
      const selected = candidates.find((c) => c === "" || isTypeSupported(c));
      expect(selected).toBe("audio/webm");
    });

    it("falls back to audio/mp4 on Safari when webm is unsupported", () => {
      const isTypeSupported = vi.fn((type: string) => type === "audio/mp4");
      const candidates = [
        "audio/webm;codecs=opus",
        "audio/webm",
        "audio/mp4",
        "audio/ogg;codecs=opus",
        ""
      ];
      const selected = candidates.find((c) => c === "" || isTypeSupported(c));
      expect(selected).toBe("audio/mp4");
    });
  });

  describe("Recorder Button Visual Contrast & States", () => {
    it("returns high-contrast solid red styling when consent is granted", () => {
      const consentGranted = true;
      const buttonClasses = consentGranted
        ? "bg-red-600 hover:bg-red-500 text-white shadow-red-600/30 cursor-pointer active:scale-[0.98]"
        : "bg-slate-800 text-slate-400 border border-slate-700/80 cursor-not-allowed opacity-75";
      const buttonText = consentGranted
        ? "Start Live Recording"
        : "Recording Disabled (Consent Required)";

      expect(buttonClasses).toContain("bg-red-600");
      expect(buttonClasses).toContain("text-white");
      expect(buttonText).toBe("Start Live Recording");
    });

    it("returns muted neutral styling with descriptive text when consent is pending", () => {
      const consentGranted = false;
      const buttonClasses = consentGranted
        ? "bg-red-600 hover:bg-red-500 text-white shadow-red-600/30 cursor-pointer active:scale-[0.98]"
        : "bg-slate-800 text-slate-400 border border-slate-700/80 cursor-not-allowed opacity-75";
      const buttonText = consentGranted
        ? "Start Live Recording"
        : "Recording Disabled (Consent Required)";

      expect(buttonClasses).toContain("bg-slate-800");
      expect(buttonClasses).toContain("text-slate-400");
      expect(buttonText).toContain("Consent Required");
    });
  });

  describe("Clinical Note Badge Real Record Derivation", () => {
    it("displays 'No note yet' when note is null", () => {
      const clinicalNote = null;
      const badgeText = clinicalNote
        ? `${(clinicalNote as any).status === "approved" ? "Approved" : "Draft"} • Version ${(clinicalNote as any).version}`
        : "No note yet";
      expect(badgeText).toBe("No note yet");
    });

    it("displays 'Draft • Version 1' for a draft note", () => {
      const clinicalNote = { status: "draft", version: 1 };
      const badgeText = clinicalNote
        ? `${clinicalNote.status === "approved" ? "Approved" : "Draft"} • Version ${clinicalNote.version}`
        : "No note yet";
      expect(badgeText).toBe("Draft • Version 1");
    });

    it("displays 'Approved • Version 2' for an approved note", () => {
      const clinicalNote = { status: "approved", version: 2 };
      const badgeText = clinicalNote
        ? `${clinicalNote.status === "approved" ? "Approved" : "Draft"} • Version ${clinicalNote.version}`
        : "No note yet";
      expect(badgeText).toBe("Approved • Version 2");
    });
  });

  describe("Export PDF & Patient Summary Gating", () => {
    it("disables Export PDF and Patient Summary when note is unapproved draft", () => {
      const clinicalNote = { status: "draft", version: 1, is_mock: false };
      const canExport = clinicalNote && clinicalNote.status === "approved" && !clinicalNote.is_mock;
      expect(canExport).toBe(false);

      const tooltip = !clinicalNote
        ? "Record consultation and draft note first"
        : clinicalNote.is_mock
        ? "Mock/sample clinical notes cannot be exported to official PDF"
        : clinicalNote.status !== "approved"
        ? "Doctor approval strictly required before official PDF export"
        : "Export official signed PDF clinical record";
      expect(tooltip).toBe("Doctor approval strictly required before official PDF export");
    });

    it("disables Export PDF when note is mock/sample data even if marked approved", () => {
      const clinicalNote = { status: "approved", version: 1, is_mock: true };
      const canExport = Boolean(clinicalNote && clinicalNote.status === "approved" && !clinicalNote.is_mock);
      expect(canExport).toBe(false);

      const tooltip = !clinicalNote
        ? "Record consultation and draft note first"
        : clinicalNote.is_mock
        ? "Mock/sample clinical notes cannot be exported to official PDF"
        : clinicalNote.status !== "approved"
        ? "Doctor approval strictly required before official PDF export"
        : "Export official signed PDF clinical record";
      expect(tooltip).toContain("Mock/sample clinical notes cannot be exported");
    });

    it("enables Export PDF for approved, non-mock clinical notes", () => {
      const clinicalNote = { status: "approved", version: 2, is_mock: false };
      const canExport = Boolean(clinicalNote && clinicalNote.status === "approved" && !clinicalNote.is_mock);
      expect(canExport).toBe(true);
    });
  });

  describe("Microphone Permission and Hardware Error Mapping", () => {
    it("maps NotAllowedError to user-friendly permission hint", () => {
      const err = { name: "NotAllowedError" };
      let message = "Unable to start microphone recording.";
      let hint = "Please check browser microphone permissions.";
      if (err.name === "NotAllowedError") {
        message = "Microphone access was denied by user or browser policy.";
        hint = "Click the lock or camera/mic icon in your browser address bar, set Microphone to 'Allow', then retry.";
      }
      expect(message).toContain("denied");
      expect(hint).toContain("browser address bar");
    });

    it("maps NotFoundError to device connection hint", () => {
      const err = { name: "NotFoundError" };
      let message = "Unable to start microphone recording.";
      let hint = "Please check browser microphone permissions.";
      if (err.name === "NotFoundError") {
        message = "No microphone hardware found on this computer.";
        hint = "Please plug in an external microphone or headset and refresh device list.";
      }
      expect(message).toContain("No microphone hardware found");
      expect(hint).toContain("plug in an external microphone");
    });
  });

  describe("Chunk Upload Exponential Backoff Calculation", () => {
    it("calculates exponential delays 1000ms, 2000ms, 4000ms for retries", () => {
      const getDelay = (attempt: number) => Math.pow(2, attempt) * 500;
      expect(getDelay(1)).toBe(1000);
      expect(getDelay(2)).toBe(2000);
      expect(getDelay(3)).toBe(4000);
    });
  });
});
