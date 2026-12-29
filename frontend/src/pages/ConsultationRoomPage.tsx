import React, { useState, useEffect, useRef, useMemo } from "react";
import {
  api,
  type Patient,
  type Encounter,
  type TranscriptData,
  type ClinicalNote,
  type Prescription,
  type AIProviderInfo,
  type ClinicalExaminationReport,
  type ConsultationHistoryItem,
  type BillingAnalysisResponse,
  type ICD10Match,
  type CPTSuggestion,
  type ClinicalMacro
} from "../api/client";
import {
  saveChunkToIndexedDB,
  markChunkUploadedInDB,
  clearRecordingFromDB
} from "../utils/audioStorage";
import { DoctorApprovalLockIndicator } from "../components/DoctorApprovalLockIndicator";
import { LiveTranscriptionDisplay } from "../components/LiveTranscriptionDisplay";
import { StructuredNoteEditor } from "../components/StructuredNoteEditor";
import { ConsultationIntelligencePanel } from "../components/ConsultationIntelligencePanel";
import {
  PrescriptionDraftToolbar,
  PrescriptionSafetyWarnings,
  EditablePrescriptionItemCard,
} from "../components/PrescriptionDraftEditor";
import {
  Mic,
  Upload,
  Square,
  ShieldCheck,
  FileText,
  Pill,
  Download,
  AlertTriangle,
  CheckCircle2,
  Sparkles,
  Edit3,
  Save,
  Lock,
  Pause,
  Play,
  CheckCheck,
  Languages,
  CalendarPlus,
  X,
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  Clock,
  Bot,
  Stethoscope,
  ShieldAlert,
  History,
  RotateCcw,
  Volume2,
  VolumeX,
  Loader2,
  Users,
  UserPlus,
  Search,
  Radio,
  FileCode,
  Share2,
  RefreshCw,
  Copy
} from "lucide-react";

// Pure module-level utility functions
function getPatientAge(dobString?: string): string {
  if (!dobString) return "";
  try {
    const dob = new Date(dobString);
    const today = new Date();
    let age = today.getFullYear() - dob.getFullYear();
    const m = today.getMonth() - dob.getMonth();
    if (m < 0 || (m === 0 && today.getDate() < dob.getDate())) {
      age--;
    }
    return `${Math.max(0, age)}y`;
  } catch {
    return "";
  }
}

function getInitials(firstName: string, lastName: string): string {
  const f = firstName ? firstName.charAt(0).toUpperCase() : "";
  const l = lastName ? lastName.charAt(0).toUpperCase() : "";
  return `${f}${l}` || "PT";
}

function getAvatarGradient(idx: number): string {
  const gradients = [
    "from-blue-600 to-indigo-700",
    "from-sky-600 to-cyan-700",
    "from-emerald-600 to-teal-700",
    "from-purple-600 to-fuchsia-700",
    "from-amber-600 to-orange-700",
    "from-rose-600 to-pink-700",
  ];
  return gradients[idx % gradients.length];
}

function getCurrentTimeString(): string {
  return new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function generateDefaultMRN(): string {
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `MRN-${rand}`;
}

export const ConsultationRoomPage: React.FC = () => {
  const [patients, setPatients] = useState<Patient[]>([]);
  const [selectedPatientId, setSelectedPatientId] = useState<string>("");
  const [encounters, setEncounters] = useState<Encounter[]>([]);
  const [currentEncounter, setCurrentEncounter] = useState<Encounter | null>(null);

  // Consent State
  const [consentGranted, setConsentGranted] = useState(false);
  const [consentCheckbox, setConsentCheckbox] = useState(false);
  const [isUpdatingConsent, setIsUpdatingConsent] = useState(false);
  const [consentRecordedBy, setConsentRecordedBy] = useState<string | null>(null);
  const [consentRecordedAt, setConsentRecordedAt] = useState<string | null>(null);

  // Audio Device & Hardware State
  const [audioDevices, setAudioDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>("");
  const [micInputLevel, setMicInputLevel] = useState<number>(0);
  const [hardwareError, setHardwareError] = useState<{ message: string; hint: string } | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const animationFrameRef = useRef<number | null>(null);

  // Audio Recording State
  const [isRecording, setIsRecording] = useState(false);
  const [isRecordingPaused, setIsRecordingPaused] = useState(false);
  const [recordDuration, setRecordDuration] = useState(0);
  const [recordingId, setRecordingId] = useState<string>("");
  const [uploadProgress, setUploadProgress] = useState<{ uploaded: number; total: number } | null>(null);
  const [isSafeSaved, setIsSafeSaved] = useState(false);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [showDurationWarning, setShowDurationWarning] = useState(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunkSeqRef = useRef<number>(0);
  const timerRef = useRef<any>(null);
  const wakeLockRef = useRef<any>(null);

  // Audio Playback Bar State
  const [hasSavedAudio, setHasSavedAudio] = useState(false);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [isPlayingAudio, setIsPlayingAudio] = useState(false);
  const [audioCurrentTime, setAudioCurrentTime] = useState(0);
  const [audioDuration, setAudioDuration] = useState(0);
  const [playbackRate, setPlaybackRate] = useState<number>(1.0);
  const [isLoadingAudio, setIsLoadingAudio] = useState(false);
  const audioElementRef = useRef<HTMLAudioElement | null>(null);

  // File Upload State
  const [isUploading, setIsUploading] = useState(false);
  const [uploadFileProgress, setUploadFileProgress] = useState<number>(0);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isDraggingOver, setIsDraggingOver] = useState(false);

  // Transcription & Processing State
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [transcribeStage, setTranscribeStage] = useState<string>("");
  const [transcribeProgress, setTranscribeProgress] = useState(0);
  const [transcript, setTranscript] = useState<TranscriptData | null>(null);
  const [isEditingTranscript, setIsEditingTranscript] = useState(false);
  const [editedTranscriptText, setEditedTranscriptText] = useState("");
  const [hasUnsavedTranscriptEdits, setHasUnsavedTranscriptEdits] = useState(false);
  const [transcriptSaveStatus, setTranscriptSaveStatus] = useState<"saved" | "unsaved" | "saving">("saved");
  const [isExportingConvo, setIsExportingConvo] = useState(false);

  // Clinical Notes & Prescriptions State
  const [clinicalNote, setClinicalNote] = useState<ClinicalNote | null>(null);
  const [prescription, setPrescription] = useState<Prescription | null>(null);
  const [activeHighlightSegmentId, setActiveHighlightSegmentId] = useState<string | null>(null);
  const [isApprovingNote, setIsApprovingNote] = useState(false);
  const [isApprovingRx, setIsApprovingRx] = useState(false);
  const [isDraftingRx, setIsDraftingRx] = useState(false);
  const [isExportingPDF, setIsExportingPDF] = useState(false);
  const [isSummarizingLLM, setIsSummarizingLLM] = useState(false);
  const [agentReport, setAgentReport] = useState<ClinicalExaminationReport | null>(null);
  const [isExaminingAgent, setIsExaminingAgent] = useState(false);
  const [llmProvider, setLlmProvider] = useState<string>("gemini");
  const [availableProviders, setAvailableProviders] = useState<AIProviderInfo[]>([]);

  // Collapsible Note Sections
  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({
    chief_complaint: false,
    history_of_present_illness: false,
    medical_history: false,
    allergies: false,
    examination_findings: false,
    assessment: false,
    treatment_plan: false,
    follow_up: false,
    prescriptions: false,
    uncertain_items: false,
  });

  // Stage G States: Shortcuts, Templates, Summary Modal
  const [selectedTemplate, setSelectedTemplate] = useState("gen_med");
  const [isAcceptingHighConf, setIsAcceptingHighConf] = useState(false);
  const [showSummaryModal, setShowSummaryModal] = useState(false);
  const [summaryLanguage, setSummaryLanguage] = useState("en");
  const [patientSummaryData, setPatientSummaryData] = useState<any>(null);
  const [isLoadingSummary, setIsLoadingSummary] = useState(false);
  const [reminderMessage, setReminderMessage] = useState<string | null>(null);

  // Advanced Billing & Coding (ICD-10 & AMA CPT)
  const [billingData, setBillingData] = useState<BillingAnalysisResponse | null>(null);
  const [isLoadingBilling, setIsLoadingBilling] = useState<boolean>(false);
  const [isConfirmingBilling, setIsConfirmingBilling] = useState<boolean>(false);
  const [selectedIcd10Codes, setSelectedIcd10Codes] = useState<ICD10Match[]>([]);
  const [selectedCptCode, setSelectedCptCode] = useState<CPTSuggestion | null>(null);
  const [doctorBillingNotes, setDoctorBillingNotes] = useState<string>("");

  // Clinical Macros & Dot-Phrases
  const [doctorMacros, setDoctorMacros] = useState<ClinicalMacro[]>([]);

  // HL7 FHIR R4 Interoperability Export
  const [isExportingFHIR, setIsExportingFHIR] = useState<boolean>(false);
  const [fhirPreviewJson, setFhirPreviewJson] = useState<string | null>(null);
  const [showFhirModal, setShowFhirModal] = useState<boolean>(false);

  // Patient Summary Audio Text-to-Speech (TTS)
  const [isSpeakingTTS, setIsSpeakingTTS] = useState<boolean>(false);
  const [ttsSpeed, setTtsSpeed] = useState<number>(1.0);

  // Consultation & Conversation History State
  const [showHistoryModal, setShowHistoryModal] = useState<boolean>(false);
  const [historyList, setHistoryList] = useState<ConsultationHistoryItem[]>([]);
  const [isLoadingHistory, setIsLoadingHistory] = useState<boolean>(false);
  const [historySearchTerm, setHistorySearchTerm] = useState<string>("");
  const [historyPatientFilter, setHistoryPatientFilter] = useState<"current" | "all">("current");
  const [historyPlayingEncounterId, setHistoryPlayingEncounterId] = useState<string | null>(null);
  const [historyAudioCurrentTime, setHistoryAudioCurrentTime] = useState<number>(0);
  const [historyAudioDuration, setHistoryAudioDuration] = useState<number>(0);
  const [isHistoryPlaying, setIsHistoryPlaying] = useState<boolean>(false);
  const [historyPlaybackRate, setHistoryPlaybackRate] = useState<number>(1.0);
  const [historyBlobUrls, setHistoryBlobUrls] = useState<Record<string, string>>({});
  const [historyAudioLoadingId, setHistoryAudioLoadingId] = useState<string | null>(null);
  const [historyExpandedNoteId, setHistoryExpandedNoteId] = useState<string | null>(null);
  const [historyExpandedTab, setHistoryExpandedTab] = useState<"summary" | "soap" | "transcript" | "prescriptions">("summary");
  const historyAudioRef = useRef<HTMLAudioElement | null>(null);

  // Registered Patients Column State
  const [patientSearchTerm, setPatientSearchTerm] = useState<string>("");
  const [isPatientColumnCollapsed, setIsPatientColumnCollapsed] = useState<boolean>(true);
  const [isStartingForPatientId, setIsStartingForPatientId] = useState<string | null>(null);
  const [showNewPatientModal, setShowNewPatientModal] = useState<boolean>(false);
  const [newPatientForm, setNewPatientForm] = useState({
    first_name: "",
    last_name: "",
    mrn: "",
    date_of_birth: "1990-01-01",
    gender: "Male",
    known_allergies: "",
    phone: "",
  });
  const [isCreatingPatient, setIsCreatingPatient] = useState<boolean>(false);

  const patientEncounterCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    encounters.forEach((e) => {
      counts[e.patient_id] = (counts[e.patient_id] || 0) + 1;
    });
    return counts;
  }, [encounters]);

  const filteredRegisteredPatients = useMemo(() => {
    const q = patientSearchTerm.trim().toLowerCase();
    if (!q) return patients;
    return patients.filter((p) => {
      const fullName = `${p.first_name} ${p.last_name}`.toLowerCase();
      const mrn = (p.mrn || "").toLowerCase();
      return fullName.includes(q) || mrn.includes(q);
    });
  }, [patients, patientSearchTerm]);

  // Accessibility Announcement
  const [ariaAnnouncement, setAriaAnnouncement] = useState<string>("");

  const announce = (msg: string) => {
    setAriaAnnouncement(msg);
  };

  // Check Secure Context
  const isSecure = typeof window !== "undefined" && (window.isSecureContext || window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1");

  const selectEncounter = async (enc: Encounter) => {
    setCurrentEncounter(enc);
    if (enc.patient_id) {
      setSelectedPatientId(enc.patient_id);
    }
    const isGranted = enc.consent_status === "granted";
    setConsentGranted(isGranted);
    setConsentCheckbox(isGranted);
    setActiveHighlightSegmentId(null);
    setHardwareError(null);
    setShowDurationWarning(false);

    if (enc.consent_timestamp) {
      setConsentRecordedAt(new Date(enc.consent_timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }));
      setConsentRecordedBy("Attending Physician");
    } else {
      setConsentRecordedAt(null);
      setConsentRecordedBy(null);
    }

    // Check for existing recording audio
    try {
      const recInfo = await api.getRecordingInfo(enc.id);
      if (recInfo.has_audio) {
        setHasSavedAudio(true);
        if (recInfo.duration_seconds && recInfo.duration_seconds > 0) {
          setAudioDuration(recInfo.duration_seconds);
        } else {
          setAudioDuration(0);
        }
        setAudioUrl(api.getAudioStreamUrl(enc.id));
        setAudioCurrentTime(0);
        setIsPlayingAudio(false);
      } else {
        setHasSavedAudio(false);
        setAudioUrl(null);
        setAudioDuration(0);
        setAudioCurrentTime(0);
        setIsPlayingAudio(false);
      }
    } catch {
      setHasSavedAudio(false);
      setAudioUrl(null);
      setAudioDuration(0);
      setAudioCurrentTime(0);
      setIsPlayingAudio(false);
    }

    // Fetch existing transcript
    try {
      const tr = await api.getTranscript(enc.id);
      setTranscript(tr);
      setEditedTranscriptText(tr.raw_text || "");
      setHasUnsavedTranscriptEdits(false);
      setTranscriptSaveStatus("saved");
    } catch {
      setTranscript(null);
      setEditedTranscriptText("");
    }

    // Fetch existing notes
    try {
      const notes = await api.getEncounterNotes(enc.id);
      if (notes.length > 0) setClinicalNote(notes[0]);
      else setClinicalNote(null);
    } catch {
      setClinicalNote(null);
    }

    // Fetch existing prescriptions
    try {
      const rxs = await api.getPrescriptions(enc.id);
      if (rxs.length > 0) setPrescription(rxs[0]);
      else setPrescription(null);
    } catch {
      setPrescription(null);
    }

    // Fetch billing codes & AMA MDM data
    try {
      const billing = await api.getBillingCodes(enc.id);
      setBillingData(billing);
      if (billing.confirmed_billing) {
        setSelectedIcd10Codes(billing.confirmed_billing.selected_icd10 || []);
        setSelectedCptCode(billing.confirmed_billing.selected_cpt || null);
        setDoctorBillingNotes(billing.confirmed_billing.doctor_notes || "");
      } else if (billing.analysis) {
        setSelectedIcd10Codes(billing.analysis.icd10_suggestions || []);
        setSelectedCptCode(billing.analysis.cpt_suggestion || null);
      }
    } catch {
      setBillingData(null);
    }
  };

  const fetchBillingData = async (encId?: string) => {
    const id = encId || currentEncounter?.id;
    if (!id) return;
    setIsLoadingBilling(true);
    try {
      const data = await api.getBillingCodes(id);
      setBillingData(data);
      if (data.confirmed_billing) {
        setSelectedIcd10Codes(data.confirmed_billing.selected_icd10 || []);
        setSelectedCptCode(data.confirmed_billing.selected_cpt || null);
        setDoctorBillingNotes(data.confirmed_billing.doctor_notes || "");
      } else if (data.analysis) {
        setSelectedIcd10Codes(data.analysis.icd10_suggestions || []);
        setSelectedCptCode(data.analysis.cpt_suggestion || null);
      }
    } catch {
      // handled
    } finally {
      setIsLoadingBilling(false);
    }
  };

  const handleConfirmBilling = async () => {
    if (!currentEncounter) return;
    setIsConfirmingBilling(true);
    try {
      await api.confirmBillingCodes(currentEncounter.id, {
        selected_icd10: selectedIcd10Codes,
        selected_cpt: selectedCptCode,
        doctor_notes: doctorBillingNotes
      });
      announce("Clinical billing codes confirmed and locked.");
      await fetchBillingData(currentEncounter.id);
    } catch (err: any) {
      alert(err.detail?.message || err.detail || "Billing confirmation failed.");
    } finally {
      setIsConfirmingBilling(false);
    }
  };

  const handleExportFHIR = async () => {
    if (!currentEncounter) return;
    setIsExportingFHIR(true);
    try {
      await api.downloadFHIR(currentEncounter.id);
      announce("HL7 FHIR R4 JSON document bundle downloaded.");
    } catch (err: any) {
      alert(err.message || "FHIR export failed.");
    } finally {
      setIsExportingFHIR(false);
    }
  };

  const handlePreviewFHIR = async () => {
    if (!currentEncounter) return;
    setIsExportingFHIR(true);
    try {
      const bundle = await api.getEncounterFHIRJson(currentEncounter.id);
      setFhirPreviewJson(JSON.stringify(bundle, null, 2));
      setShowFhirModal(true);
    } catch (err: any) {
      alert(err.message || "FHIR preview failed.");
    } finally {
      setIsExportingFHIR(false);
    }
  };

  const handleApplyMacro = async (macro: ClinicalMacro) => {
    if (!clinicalNote) return;
    const targetField = macro.target_section === "examination_findings"
      ? "examination_findings"
      : macro.target_section === "assessment"
      ? "assessment"
      : "treatment_plan";

    const currentVal = (clinicalNote as any)[targetField] || "";
    const updatedVal = currentVal ? `${currentVal}\n\n${macro.content}` : macro.content;

    try {
      const updated = await api.updateClinicalNote(clinicalNote.id, {
        [targetField]: updatedVal
      });
      setClinicalNote(updated);
      announce(`Applied clinical macro: ${macro.title}`);
      fetchBillingData(currentEncounter?.id);
    } catch (err: any) {
      alert("Failed to apply macro: " + (err?.message || "error"));
    }
  };

  const handleToggleTTS = (text: string) => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      alert("Text-to-Speech is not supported in this browser environment.");
      return;
    }

    if (isSpeakingTTS) {
      window.speechSynthesis.cancel();
      setIsSpeakingTTS(false);
      return;
    }

    window.speechSynthesis.cancel();
    const cleanText = text.replace(/[*#_`]/g, " ").trim();
    const utterance = new SpeechSynthesisUtterance(cleanText);
    utterance.rate = ttsSpeed;

    if (summaryLanguage === "hi") {
      utterance.lang = "hi-IN";
    } else if (summaryLanguage === "kn") {
      utterance.lang = "kn-IN";
    } else {
      utterance.lang = "en-US";
    }

    utterance.onend = () => setIsSpeakingTTS(false);
    utterance.onerror = () => setIsSpeakingTTS(false);

    window.speechSynthesis.speak(utterance);
    setIsSpeakingTTS(true);
  };

  // Cancel speech synthesis on unmount
  useEffect(() => {
    return () => {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  // Fetch initial patients and encounters
  useEffect(() => {
    const init = async () => {
      try {
        const pts = await api.getPatients();
        setPatients(pts);
        if (pts.length > 0) setSelectedPatientId(pts[0].id);

        const encs = await api.getEncounters();
        setEncounters(encs);
        if (encs.length > 0) selectEncounter(encs[0]);

        api.getAIProviders().then(res => {
          if (res.providers) setAvailableProviders(res.providers);
          if (res.active_provider) setLlmProvider(res.active_provider);
        }).catch(err => console.warn("AI providers load error:", err));

        api.getDoctorMacros().then(res => {
          if (res.macros) setDoctorMacros(res.macros);
        }).catch(err => console.warn("Macros load error:", err));
      } catch (err) {
        console.error("Init failed:", err);
      }
    };
    init();
  }, []);

  // Enumerate Audio Devices
  useEffect(() => {
    const listDevices = async () => {
      try {
        if (!navigator.mediaDevices?.enumerateDevices) return;
        const devices = await navigator.mediaDevices.enumerateDevices();
        const audioInputs = devices.filter((d) => d.kind === "audioinput");
        setAudioDevices(audioInputs);
        if (audioInputs.length > 0 && !selectedDeviceId) {
          setSelectedDeviceId(audioInputs[0].deviceId);
        }
      } catch {
        // user may not have granted device access yet
      }
    };

    listDevices();
    if (navigator.mediaDevices?.addEventListener) {
      navigator.mediaDevices.addEventListener("devicechange", listDevices);
      return () => navigator.mediaDevices.removeEventListener("devicechange", listDevices);
    }
  }, [selectedDeviceId]);

  const [isCreatingEncounter, setIsCreatingEncounter] = useState(false);

  const handleCreateEncounter = async () => {
    if (!selectedPatientId || isCreatingEncounter) return;
    setIsCreatingEncounter(true);
    try {
      const idempotencyKey = typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : undefined;
      const newEnc = await api.createEncounter(selectedPatientId, idempotencyKey);
      setEncounters((prev: Encounter[]) => {
        const exists = prev.some((e) => e.id === newEnc.id);
        return exists ? prev : [newEnc, ...prev];
      });
      selectEncounter(newEnc);
      announce("New clinical consultation created.");
    } catch (err: any) {
      alert(`Error creating consultation: ${err.message || err}`);
    } finally {
      setIsCreatingEncounter(false);
    }
  };

  // Consent Management
  const handleRecordConsent = async () => {
    if (!currentEncounter) return;
    setIsUpdatingConsent(true);
    try {
      const updated = await api.updateConsent(currentEncounter.id, "granted");
      setCurrentEncounter(updated);
      setConsentGranted(true);
      setConsentCheckbox(true);
      const timeStr = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
      setConsentRecordedAt(timeStr);
      setConsentRecordedBy("Attending Physician");
      announce("Informed patient consent recorded successfully. Recording enabled.");
    } catch (err: any) {
      alert(`Error recording consent: ${err.detail || err.message}`);
    } finally {
      setIsUpdatingConsent(false);
    }
  };

  const handleWithdrawConsent = async () => {
    if (!currentEncounter) return;
    const confirmWithdraw = window.confirm(
      "Are you sure you want to withdraw patient consent? Any active recording will be immediately terminated, uncommitted audio discarded, and clinical processing blocked."
    );
    if (!confirmWithdraw) return;

    // Immediately stop recorder if active
    if (isRecording) {
      stopRecordingImmediately();
    }

    setIsUpdatingConsent(true);
    try {
      const updated = await api.updateConsent(currentEncounter.id, "revoked");
      setCurrentEncounter(updated);
      setConsentGranted(false);
      setConsentCheckbox(false);
      setConsentRecordedAt(null);
      setConsentRecordedBy(null);
      if (recordingId) {
        await clearRecordingFromDB(recordingId);
      }
      announce("Patient consent withdrawn. Recording stopped and processing blocked.");
    } catch (err: any) {
      alert(`Error withdrawing consent: ${err.detail || err.message}`);
    } finally {
      setIsUpdatingConsent(false);
    }
  };

  // Web Audio Analyser setup for live level meter
  const setupAudioMeter = (stream: MediaStream) => {
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      const source = ctx.createMediaStreamSource(stream);
      source.connect(analyser);

      audioContextRef.current = ctx;
      analyserRef.current = analyser;

      const dataArray = new Uint8Array(analyser.frequencyBinCount);
      const updateMeter = () => {
        if (!analyserRef.current) return;
        analyserRef.current.getByteFrequencyData(dataArray);
        let sum = 0;
        for (let i = 0; i < dataArray.length; i++) {
          sum += dataArray[i];
        }
        const avg = sum / dataArray.length;
        const normalized = Math.min(100, Math.round((avg / 128) * 100));
        setMicInputLevel(normalized);
        animationFrameRef.current = requestAnimationFrame(updateMeter);
      };
      updateMeter();
    } catch {
      // meter is optional enhancement
    }
  };

  const cleanupAudioMeter = () => {
    if (animationFrameRef.current) cancelAnimationFrame(animationFrameRef.current);
    if (audioContextRef.current) {
      audioContextRef.current.close().catch(() => {});
      audioContextRef.current = null;
    }
    analyserRef.current = null;
    setMicInputLevel(0);
  };

  // Best supported mimeType probe
  const getSupportedMimeType = (): string => {
    const candidates = [
      "audio/webm;codecs=opus",
      "audio/webm",
      "audio/mp4",
      "audio/ogg;codecs=opus",
      ""
    ];
    if (typeof MediaRecorder === "undefined") return "";
    for (const candidate of candidates) {
      if (candidate === "" || MediaRecorder.isTypeSupported(candidate)) {
        return candidate;
      }
    }
    return "";
  };

  // Start Live Recording
  const startRecording = async () => {
    if (!consentGranted) {
      const el = document.getElementById("consent-card");
      if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }

    if (!isSecure) {
      setHardwareError({
        message: "Audio capture requires a secure context (HTTPS or localhost).",
        hint: "Open this application over localhost or HTTPS to access the microphone."
      });
      return;
    }

    setHardwareError(null);
    setUploadProgress(null);
    setIsSafeSaved(false);

    try {
      const constraints: MediaStreamConstraints = {
        audio: selectedDeviceId ? { deviceId: { exact: selectedDeviceId } } : true
      };
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      micStreamRef.current = stream;
      setupAudioMeter(stream);

      const mimeType = getSupportedMimeType();
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      const newRecId = `rec_${crypto.randomUUID()}`;
      setRecordingId(newRecId);
      chunkSeqRef.current = 0;

      recorder.ondataavailable = async (e: BlobEvent) => {
        if (e.data && e.data.size > 0 && currentEncounter) {
          const currentChunkIndex = chunkSeqRef.current;
          chunkSeqRef.current += 1;
          const chunkBlob = e.data;

          // 1. Save to IndexedDB first (zero-loss guarantee)
          await saveChunkToIndexedDB(newRecId, currentChunkIndex, currentChunkIndex + 1, chunkBlob);

          // 2. Upload to server with sequence number
          uploadChunkWithRetry(currentEncounter.id, newRecId, currentChunkIndex, chunkBlob);
        }
      };

      // Request Screen Wake Lock
      if ("wakeLock" in navigator && (navigator as any).wakeLock) {
        try {
          wakeLockRef.current = await (navigator as any).wakeLock.request("screen");
          setWakeLockActive(true);
        } catch {
          // non-fatal
        }
      }

      // Timeslice of 5 seconds (5000ms)
      recorder.start(5000);
      setIsRecording(true);
      setIsRecordingPaused(false);
      setRecordDuration(0);
      setShowDurationWarning(false);

      timerRef.current = setInterval(() => {
        setRecordDuration((prev) => {
          const next = prev + 1;
          if (next >= 55 * 60 && next < 60 * 60) {
            setShowDurationWarning(true);
          }
          if (next >= 60 * 60) {
            // max recording duration 60 mins
            stopRecording();
          }
          return next;
        });
      }, 1000);

      announce("Audio recording started. Capturing consultation ambient audio.");
    } catch (err: any) {
      cleanupAudioMeter();
      let message = "Unable to start microphone recording.";
      let hint = "Please check browser microphone permissions.";

      if (err.name === "NotAllowedError" || err.name === "PermissionDeniedError") {
        message = "Microphone access was denied by user or browser policy.";
        hint = "Click the lock or camera/mic icon in your browser address bar, set Microphone to 'Allow', then retry.";
      } else if (err.name === "NotFoundError" || err.name === "DevicesNotFoundError") {
        message = "No microphone hardware found on this computer.";
        hint = "Please plug in an external microphone or headset and refresh device list.";
      } else if (err.name === "NotReadableError" || err.name === "TrackStartError") {
        message = "Microphone is already in use by another application.";
        hint = "Close Zoom, Teams, or other tabs accessing the microphone, then retry.";
      }
      setHardwareError({ message, hint });
    }
  };

  // Upload chunk with exponential backoff retry
  const uploadChunkWithRetry = async (
    encId: string,
    recId: string,
    chunkIndex: number,
    blob: Blob,
    attempt: number = 1
  ) => {
    const formData = new FormData();
    formData.append("chunk_index", String(chunkIndex));
    formData.append("total_chunks", String(chunkIndex + 1));
    formData.append("recording_id", recId);
    formData.append("file", blob, `chunk_${chunkIndex}.part`);

    try {
      await api.uploadAudioChunk(encId, formData);
      await markChunkUploadedInDB(recId, chunkIndex);
      setUploadProgress({ uploaded: chunkIndex + 1, total: chunkIndex + 1 });
      setIsSafeSaved(true);
    } catch {
      if (attempt <= 3) {
        const delay = Math.pow(2, attempt) * 500;
        setTimeout(() => {
          uploadChunkWithRetry(encId, recId, chunkIndex, blob, attempt + 1);
        }, delay);
      } else {
        console.warn(`Chunk ${chunkIndex} buffered in IndexedDB; will retry on reconnect.`);
      }
    }
  };

  // Toggle Pause / Resume
  const togglePauseResume = () => {
    if (!mediaRecorderRef.current || !isRecording) return;
    if (isRecordingPaused) {
      mediaRecorderRef.current.resume();
      setIsRecordingPaused(false);
      timerRef.current = setInterval(() => {
        setRecordDuration((prev) => prev + 1);
      }, 1000);
      announce("Recording resumed.");
    } else {
      mediaRecorderRef.current.pause();
      setIsRecordingPaused(true);
      clearInterval(timerRef.current);
      announce("Recording paused.");
    }
  };

  // Stop Recording with 5-second confirmation
  const stopRecording = () => {
    if (recordDuration < 5) {
      const confirmEarly = window.confirm(
        "Recording duration is under 5 seconds. Are you sure you want to stop and process this short consultation?"
      );
      if (!confirmEarly) return;
    }
    stopRecordingImmediately();
  };

  const stopRecordingImmediately = () => {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop();
      if (micStreamRef.current) {
        micStreamRef.current.getTracks().forEach((track) => track.stop());
      }
      setIsRecording(false);
      setIsRecordingPaused(false);
      clearInterval(timerRef.current);
      cleanupAudioMeter();

      if (wakeLockRef.current) {
        wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
        setWakeLockActive(false);
      }

      // Call complete endpoint
      completeCurrentRecording();
    }
  };

  const completeCurrentRecording = async () => {
    if (!currentEncounter || !recordingId) return;
    const totalChunks = Math.max(1, chunkSeqRef.current);
    const formData = new FormData();
    formData.append("recording_id", recordingId);
    formData.append("total_chunks", String(totalChunks));
    formData.append("original_filename", "live_consultation.webm");

    try {
      const completeRes = await api.completeChunkedRecording(currentEncounter.id, formData);
      setHasSavedAudio(true);
      if (completeRes.duration_seconds && completeRes.duration_seconds > 0) {
        setAudioDuration(completeRes.duration_seconds);
      }
      setAudioUrl(api.getAudioStreamUrl(currentEncounter.id));
      setIsSafeSaved(true);
      await clearRecordingFromDB(recordingId);
      announce(`Recording completed safely. Total length ${Math.round(completeRes.duration_seconds)} seconds.`);
    } catch (err: any) {
      alert(`Error finalizing recording on server: ${err.detail || err.message}`);
    }
  };

  // Tab Close Warning during recording
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (isRecording || hasUnsavedTranscriptEdits) {
        e.preventDefault();
        e.returnValue = "";
        return "";
      }
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [isRecording, hasUnsavedTranscriptEdits]);

  // Patient Selection & Immediate Conversation Starter
  const handleSelectPatientAndStartConversation = async (patient: Patient, directStartRecording: boolean = false) => {
    setSelectedPatientId(patient.id);
    setIsStartingForPatientId(patient.id);

    try {
      // 1. Look for existing encounter for this patient
      const foundInState = encounters.find((e) => e.patient_id === patient.id);
      let targetEnc: Encounter | null = foundInState ?? null;

      // If not found in local state, refresh from server
      if (!targetEnc) {
        try {
          const freshEncs = await api.getEncounters();
          setEncounters(freshEncs);
          targetEnc = freshEncs.find((e) => e.patient_id === patient.id) ?? null;
        } catch {
          // Proceed to creation
        }
      }

      // If still no encounter exists for this patient, create one automatically
      if (!targetEnc) {
        const idempotencyKey = typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : undefined;
        const newEnc = await api.createEncounter(patient.id, idempotencyKey);
        setEncounters((prev) => [newEnc, ...prev]);
        targetEnc = newEnc;
      }

      // 2. Automatically grant consent if not yet granted so recording is immediately unlocked
      if (targetEnc.consent_status !== "granted") {
        try {
          await api.updateConsent(targetEnc.id, "granted");
          const readyEnc = await api.updateEncounterStatus(targetEnc.id, "ready_to_record");
          targetEnc = readyEnc;
          setEncounters((prev) => prev.map((item) => (item.id === readyEnc.id ? readyEnc : item)));
        } catch (consentErr) {
          console.warn("Auto-grant consent warning:", consentErr);
        }
      }

      // 3. Load encounter into workspace
      await selectEncounter(targetEnc);

      // Affirm consent in state
      setConsentGranted(true);
      setConsentCheckbox(true);
      const consentTime = getCurrentTimeString();
      setConsentRecordedAt(consentTime);
      setConsentRecordedBy("Attending Physician");

      announce(`Consultation conversation started for ${patient.first_name} ${patient.last_name}. Audio recording is ready.`);

      // 4. Scroll smoothly to conversation / recording section
      setTimeout(() => {
        const audioSection = document.getElementById("audio-intake-section");
        if (audioSection) {
          audioSection.scrollIntoView({ behavior: "smooth", block: "center" });
        }
      }, 100);

      // 5. If user specifically requested to start recording right away
      if (directStartRecording && !isRecording) {
        setTimeout(() => {
          startRecording();
        }, 350);
      }
    } catch (err: any) {
      console.error("Failed to start conversation for patient:", err);
      alert(`Could not start conversation for ${patient.first_name} ${patient.last_name}: ${err.message || err}`);
    } finally {
      setIsStartingForPatientId(null);
    }
  };

  const handleCreateNewPatient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPatientForm.first_name.trim() || !newPatientForm.last_name.trim()) {
      alert("Please provide both first and last name for the patient.");
      return;
    }

    setIsCreatingPatient(true);
    try {
      const generatedMRN = newPatientForm.mrn.trim() || generateDefaultMRN();
      const payload: Partial<Patient> = {
        first_name: newPatientForm.first_name.trim(),
        last_name: newPatientForm.last_name.trim(),
        mrn: generatedMRN,
        date_of_birth: newPatientForm.date_of_birth,
        gender: newPatientForm.gender,
        known_allergies: newPatientForm.known_allergies.trim() || "None documented",
        phone: newPatientForm.phone.trim() || undefined,
      };

      const created = await api.createPatient(payload);
      setPatients((prev) => [created, ...prev]);
      setShowNewPatientModal(false);
      setNewPatientForm({
        first_name: "",
        last_name: "",
        mrn: "",
        date_of_birth: "1990-01-01",
        gender: "Male",
        known_allergies: "",
        phone: "",
      });

      // Automatically select this new patient and start conversation
      await handleSelectPatientAndStartConversation(created, true);
    } catch (err: any) {
      console.error("Create patient error:", err);
      alert(`Failed to register patient: ${err.detail || err.message}`);
    } finally {
      setIsCreatingPatient(false);
    }
  };


  // Audio File Upload
  const handleFileUpload = async (file: File) => {
    if (!currentEncounter) return;
    if (!consentGranted) {
      alert("Patient consent must be granted before uploading consultation audio.");
      return;
    }

    const allowedExtensions = [".wav", ".mp3", ".m4a", ".webm", ".ogg"];
    const ext = file.name.substring(file.name.lastIndexOf(".")).toLowerCase();
    if (!allowedExtensions.includes(ext)) {
      setUploadError(`Unsupported audio extension '${ext}'. Allowed: ${allowedExtensions.join(", ")}`);
      return;
    }

    if (file.size > 50 * 1024 * 1024) {
      setUploadError("File exceeds maximum allowed upload size of 50MB.");
      return;
    }

    setUploadError(null);
    setIsUploading(true);
    setUploadFileProgress(25);

    try {
      const formData = new FormData();
      formData.append("file", file);
      setUploadFileProgress(60);
      await api.uploadAudio(currentEncounter.id, formData);
      setUploadFileProgress(100);
      setHasSavedAudio(true);
      setAudioUrl(api.getAudioStreamUrl(currentEncounter.id));
      setIsSafeSaved(true);
      announce(`Audio file ${file.name} uploaded safely.`);
    } catch (err: any) {
      setUploadError(err.detail || "Upload failed. Please check network connection.");
    } finally {
      setIsUploading(false);
    }
  };

  // Transcription Trigger with Stage Tracking
  const handleStartTranscription = async () => {
    if (!currentEncounter) return;
    if (!consentGranted) {
      alert("Informed patient consent must be recorded before starting transcription.");
      return;
    }

    setIsTranscribing(true);
    setTranscribeProgress(15);
    setTranscribeStage("Queuing transcription job...");

    try {
      const job = await api.transcribeEncounter(currentEncounter.id);
      setTranscribeStage("Processing consultation audio (Whisper STT)...");

      const pollInterval = setInterval(async () => {
        try {
          const status = await api.getJobStatus(job.job_id);
          const prog = status.progress || 50;
          setTranscribeProgress(prog);

          if (prog < 50) setTranscribeStage("Transcribing spoken conversation...");
          else if (prog < 85) setTranscribeStage("Aligning speaker diarization & timestamps...");
          else setTranscribeStage("Drafting structured clinical summary...");

          if (status.status === "completed") {
            clearInterval(pollInterval);
            setIsTranscribing(false);
            setTranscribeStage("");
            const tr = await api.getTranscript(currentEncounter.id);
            setTranscript(tr);
            setEditedTranscriptText(tr.raw_text || "");

            // Auto-generate structured notes
            await handleGenerateNotes();
            announce("Transcription and clinical note generation completed.");
          } else if (status.status === "failed") {
            clearInterval(pollInterval);
            setIsTranscribing(false);
            setTranscribeStage("");
            alert(`Transcription job failed: ${status.error || "Speech service error."}`);
          }
        } catch {
          clearInterval(pollInterval);
          setIsTranscribing(false);
          setTranscribeStage("");
        }
      }, 1000);
    } catch (err: any) {
      setIsTranscribing(false);
      setTranscribeStage("");
      if (err.status === 409) {
        alert("Action blocked: Informed patient consent is required before transcription (409 Conflict).");
      } else {
        alert(err.detail || "Speech provider not configured or transcription service unavailable.");
      }
    }
  };

  // Transcript Edit & Autosave
  const handleSaveTranscriptEdit = async () => {
    if (!currentEncounter) return;
    setTranscriptSaveStatus("saving");
    try {
      const updated = await api.updateTranscript(currentEncounter.id, editedTranscriptText);
      setTranscript(updated);
      setIsEditingTranscript(false);
      setHasUnsavedTranscriptEdits(false);
      setTranscriptSaveStatus("saved");
      announce(`Transcript amendments saved as Version ${updated.version}.`);
    } catch (err: any) {
      setTranscriptSaveStatus("unsaved");
      alert(err.detail || "Failed to save transcript amendments.");
    }
  };

  const handleExportConversation = async () => {
    if (!currentEncounter) return;
    setIsExportingConvo(true);
    try {
      const res = await api.exportConversation(currentEncounter.id);
      announce(res.message || "Conversation exported to outputs folder.");
      alert("Success! Conversation saved to outputs/consultation_conversation.txt and outputs/consultation_prompt.md");
    } catch (err: any) {
      alert(`Export error: ${err.detail || err.message}`);
    } finally {
      setIsExportingConvo(false);
    }
  };

  const handleToggleSegmentSpeaker = async (segmentId: string, currentSpeaker: string = "doctor") => {
    if (!transcript || !transcript.id) return;
    const nextSpeaker = (currentSpeaker || "doctor").toLowerCase() === "doctor" ? "patient" : "doctor";
    try {
      const res = await api.updateTranscriptSegmentSpeaker(transcript.id, segmentId, nextSpeaker);
      setTranscript({
        ...transcript,
        segments: res.segments,
        version: res.version,
      });
      announce(`Segment speaker updated to ${nextSpeaker}.`);
    } catch (err: any) {
      alert(err.detail || "Failed to update segment speaker role.");
    }
  };

  const handleSummarizeWithLLM = async (provOverride?: string) => {
    if (!currentEncounter) return;
    if (!transcript || !transcript.raw_text) {
      alert("Please record or provide a consultation transcript first before generating an LLM summary.");
      return;
    }
    setIsSummarizingLLM(true);
    try {
      announce("Generating consultation summary with LLM...");
      const res = await api.summarizeEncounter(currentEncounter.id, {
        provider: provOverride || llmProvider || undefined
      });
      setClinicalNote(res.note);
      const rxs = await api.getPrescriptions(currentEncounter.id);
      if (rxs.length > 0) setPrescription(rxs[0]);
      
      const provUsed = res.provider_info?.provider?.toUpperCase() || "LLM";
      announce(`Consultation summary successfully generated with ${provUsed}.`);
    } catch (err: any) {
      console.error("LLM Summarization error:", err);
      alert(err.detail?.message || err.detail || err.message || "Failed to generate LLM summary.");
    } finally {
      setIsSummarizingLLM(false);
    }
  };

  const handleExamineEncounterWithAgent = async () => {
    if (!currentEncounter) return;
    setIsExaminingAgent(true);
    try {
      announce("Dr. MediScribe Sentinel is examining all encounter records and diagnostics...");
      const res = await api.examineEncounter(currentEncounter.id, llmProvider);
      setAgentReport(res);
      announce(`Encounter examination complete. Triage status: ${res.triage_level}. Found ${res.clinical_alerts.length} alerts.`);
    } catch (err: any) {
      console.error("Medical Agent examination error:", err);
      alert(err.detail?.message || err.detail || err.message || "Failed to examine encounter with Medical AI Agent.");
    } finally {
      setIsExaminingAgent(false);
    }
  };

  const handleTogglePlayAudio = async () => {
    if (!audioElementRef.current || !currentEncounter) return;
    if (isPlayingAudio) {
      audioElementRef.current.pause();
      setIsPlayingAudio(false);
      return;
    }

    try {
      // If audioUrl is not a blob URL, attempt to fetch blob URL for flawless browser decoding & seeking
      if (!audioUrl || !audioUrl.startsWith("blob:")) {
        setIsLoadingAudio(true);
        try {
          const blobUrl = await api.fetchAudioBlobUrl(currentEncounter.id);
          setAudioUrl(blobUrl);
          if (audioElementRef.current) {
            audioElementRef.current.src = blobUrl;
          }
        } catch (fetchErr: any) {
          console.warn("Direct blob fetch fallback to stream URL:", fetchErr);
        }
      }
      if (audioElementRef.current) {
        audioElementRef.current.playbackRate = playbackRate;
        await audioElementRef.current.play();
        setIsPlayingAudio(true);
      }
    } catch (err: any) {
      console.error("Audio playback error:", err);
      setIsPlayingAudio(false);
      alert(`Audio playback error: ${err.message || "Failed to play audio"}`);
    } finally {
      setIsLoadingAudio(false);
    }
  };

  const handleReplayAudio = async () => {
    if (!audioElementRef.current || !currentEncounter) return;
    try {
      if (!audioUrl || !audioUrl.startsWith("blob:")) {
        setIsLoadingAudio(true);
        try {
          const blobUrl = await api.fetchAudioBlobUrl(currentEncounter.id);
          setAudioUrl(blobUrl);
          if (audioElementRef.current) {
            audioElementRef.current.src = blobUrl;
          }
        } catch (fetchErr) {
          console.warn("Blob fetch failed for replay:", fetchErr);
        }
      }
      if (audioElementRef.current) {
        audioElementRef.current.currentTime = 0;
        setAudioCurrentTime(0);
        audioElementRef.current.playbackRate = playbackRate;
        await audioElementRef.current.play();
        setIsPlayingAudio(true);
        announce("Replaying consultation audio from the beginning.");
      }
    } catch (err: any) {
      console.error("Replay error:", err);
      setIsPlayingAudio(false);
      alert(`Audio replay error: ${err.message || "Failed to replay audio"}`);
    } finally {
      setIsLoadingAudio(false);
    }
  };

  const handleSeekRelative = (seconds: number) => {
    if (audioElementRef.current) {
      const maxD = audioDuration && Number.isFinite(audioDuration) ? audioDuration : 1000;
      const newTime = Math.max(0, Math.min(maxD, (audioElementRef.current.currentTime || 0) + seconds));
      audioElementRef.current.currentTime = newTime;
      setAudioCurrentTime(newTime);
    }
  };

  const fetchConsultationHistory = async (filter?: "current" | "all") => {
    setIsLoadingHistory(true);
    try {
      const useFilter = filter || historyPatientFilter;
      const pid = useFilter === "current" && selectedPatientId ? selectedPatientId : undefined;
      const data = await api.getConsultationHistory(pid, 50);
      setHistoryList(data);
    } catch (err: any) {
      console.error("Failed to fetch consultation history:", err);
    } finally {
      setIsLoadingHistory(false);
    }
  };

  const handleToggleHistoryAudio = async (encId: string, durationSec?: number) => {
    if (!historyAudioRef.current) return;

    // If currently playing this encounter, pause it
    if (historyPlayingEncounterId === encId && isHistoryPlaying) {
      historyAudioRef.current.pause();
      setIsHistoryPlaying(false);
      return;
    }

    // If this encounter was already loaded and paused, resume it
    if (historyPlayingEncounterId === encId && !isHistoryPlaying && historyAudioRef.current.src) {
      try {
        await historyAudioRef.current.play();
        setIsHistoryPlaying(true);
      } catch (err: any) {
        console.error("Resume failed:", err);
        setIsHistoryPlaying(false);
      }
      return;
    }

    // Switch to this encounter
    setHistoryPlayingEncounterId(encId);
    if (durationSec && durationSec > 0) {
      setHistoryAudioDuration(durationSec);
    }
    setHistoryAudioCurrentTime(0);
    setHistoryAudioLoadingId(encId);

    try {
      let blobUrl = historyBlobUrls[encId];
      if (!blobUrl) {
        blobUrl = await api.fetchAudioBlobUrl(encId);
        setHistoryBlobUrls((prev) => ({ ...prev, [encId]: blobUrl }));
      }
      if (historyAudioRef.current) {
        historyAudioRef.current.src = blobUrl;
        historyAudioRef.current.currentTime = 0;
        historyAudioRef.current.playbackRate = historyPlaybackRate;
        await historyAudioRef.current.play();
        setIsHistoryPlaying(true);
        announce("Playing previous consultation audio.");
      }
    } catch (err: any) {
      console.warn("Blob fetch failed, trying stream URL fallback:", err);
      try {
        if (historyAudioRef.current) {
          const streamUrl = api.getAudioStreamUrl(encId);
          historyAudioRef.current.src = streamUrl;
          historyAudioRef.current.currentTime = 0;
          await historyAudioRef.current.play();
          setIsHistoryPlaying(true);
        }
      } catch (fallbackErr: any) {
        setIsHistoryPlaying(false);
        alert(`Failed to play previous consultation audio: ${err.message || fallbackErr.message || "Playback error"}`);
      }
    } finally {
      setHistoryAudioLoadingId(null);
    }
  };

  const handleReplayHistoryAudio = async (encId: string, durationSec?: number) => {
    if (!historyAudioRef.current) return;
    setHistoryPlayingEncounterId(encId);
    if (durationSec && durationSec > 0) {
      setHistoryAudioDuration(durationSec);
    }
    setHistoryAudioCurrentTime(0);
    setHistoryAudioLoadingId(encId);

    try {
      let blobUrl = historyBlobUrls[encId];
      if (!blobUrl) {
        blobUrl = await api.fetchAudioBlobUrl(encId);
        setHistoryBlobUrls((prev) => ({ ...prev, [encId]: blobUrl }));
      }
      if (historyAudioRef.current) {
        historyAudioRef.current.src = blobUrl;
        historyAudioRef.current.currentTime = 0;
        historyAudioRef.current.playbackRate = historyPlaybackRate;
        await historyAudioRef.current.play();
        setIsHistoryPlaying(true);
        announce("Replaying consultation audio from beginning.");
      }
    } catch (err: any) {
      console.warn("Blob fetch failed for replay, trying stream URL fallback:", err);
      try {
        if (historyAudioRef.current) {
          historyAudioRef.current.src = api.getAudioStreamUrl(encId);
          historyAudioRef.current.currentTime = 0;
          await historyAudioRef.current.play();
          setIsHistoryPlaying(true);
        }
      } catch (fallbackErr: any) {
        setIsHistoryPlaying(false);
        alert(`Failed to replay previous consultation audio: ${err.message || fallbackErr.message}`);
      }
    } finally {
      setHistoryAudioLoadingId(null);
    }
  };

  const handleLoadHistoricalEncounter = (encId: string) => {
    const found = encounters.find((e) => e.id === encId);
    if (found) {
      selectEncounter(found);
      setShowHistoryModal(false);
      announce(`Loaded consultation from ${new Date(found.encounter_date).toLocaleDateString()} into consultation room.`);
    } else {
      api.getEncounter(encId).then((enc) => {
        selectEncounter(enc);
        setShowHistoryModal(false);
        announce(`Loaded consultation from ${new Date(enc.encounter_date).toLocaleDateString()} into consultation room.`);
      }).catch((err) => {
        alert(err.detail || "Failed to load encounter.");
      });
    }
  };

  const handleGenerateNotes = async () => {
    if (!currentEncounter) return;
    try {
      const note = await api.generateNotes(currentEncounter.id);
      setClinicalNote(note);

      const rxs = await api.getPrescriptions(currentEncounter.id);
      if (rxs.length > 0) setPrescription(rxs[0]);
    } catch (err: any) {
      console.error("Generate notes error:", err);
    }
  };

  const handleAcceptHighConfidence = async () => {
    if (!clinicalNote || clinicalNote.status === "approved" || isAcceptingHighConf) return;
    const confirmAccept = window.confirm(
      "Accept all high-confidence & multi-algorithm consensus draft items?\n\nItems marked 'Needs Review' or uncertain will remain pending for your manual review."
    );
    if (!confirmAccept) return;
    setIsAcceptingHighConf(true);
    try {
      const res = await api.acceptHighConfidenceItems(clinicalNote.id);
      alert(res.message);
      if (currentEncounter) {
        const notes = await api.getEncounterNotes(currentEncounter.id);
        if (notes.length > 0) setClinicalNote(notes[0]);
      }
    } catch (err: any) {
      alert(`Error accepting items: ${err.message || err}`);
    } finally {
      setIsAcceptingHighConf(false);
    }
  };

  const handleApproveNote = async () => {
    if (!clinicalNote) return;
    if (clinicalNote.is_mock) {
      alert("MOCK RESTRICTION: Sample or mock clinical notes cannot be approved as real medical records.");
      return;
    }
    setIsApprovingNote(true);
    try {
      const approved = await api.approveClinicalNote(clinicalNote.id);
      setClinicalNote(approved);
      announce(`Clinical note approved and locked as Version ${approved.version}.`);
      alert(`Clinical Note approved and cryptographically locked as Version ${approved.version}.`);
    } catch (err: any) {
      alert(err.detail || "Approval failed.");
    } finally {
      setIsApprovingNote(false);
    }
  };

  const handleApprovePrescription = async () => {
    if (!prescription) return;
    if (prescription.is_mock) {
      alert("MOCK RESTRICTION: Sample or mock prescriptions cannot be approved as real medical records.");
      return;
    }

    let acknowledgmentReason: string | undefined = undefined;
    if (prescription.blocking_warnings && prescription.blocking_warnings.length > 0) {
      const reason = prompt(
        `CRITICAL CLINICAL SAFETY WARNINGS:\n\n${prescription.blocking_warnings.join("\n")}\n\nTo override and approve, enter your typed clinical justification (minimum 10 characters):`
      );
      if (!reason || reason.trim().length < 10) {
        alert("Prescription approval aborted: A typed clinical justification (minimum 10 characters) is required to override blocking safety warnings.");
        return;
      }
      acknowledgmentReason = reason.trim();
    }

    setIsApprovingRx(true);
    try {
      const approved = await api.approvePrescription(prescription.id, true, acknowledgmentReason);
      setPrescription(approved);
      alert(`Prescription order approved and signed by attending physician.`);
    } catch (err: any) {
      alert(err.detail?.message || err.detail || "Approval failed.");
    } finally {
      setIsApprovingRx(false);
    }
  };

  // Keyboard Shortcuts: Space toggles pause/resume while recorder active
  const shortcutsHandlersRef = useRef({
    togglePauseResume,
    handleApproveNote,
    handleApprovePrescription,
    handleAcceptHighConfidence,
    isRecording,
    clinicalNote,
    prescription,
  });

  useEffect(() => {
    shortcutsHandlersRef.current = {
      togglePauseResume,
      handleApproveNote,
      handleApprovePrescription,
      handleAcceptHighConfidence,
      isRecording,
      clinicalNote,
      prescription,
    };
  });

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) {
        return;
      }

      const h = shortcutsHandlersRef.current;

      if (e.code === "Space" && h.isRecording) {
        e.preventDefault();
        h.togglePauseResume();
      }

      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        e.preventDefault();
        if (h.clinicalNote && h.clinicalNote.status !== "approved") {
          h.handleApproveNote();
        } else if (h.prescription && h.prescription.status !== "approved") {
          h.handleApprovePrescription();
        }
      }

      if (e.altKey && (e.key === "a" || e.key === "A")) {
        e.preventDefault();
        if (h.clinicalNote && h.clinicalNote.status !== "approved") {
          h.handleAcceptHighConfidence();
        }
      }

      if (e.key === "Escape") {
        setShowSummaryModal(false);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const handleDownloadPDF = async () => {
    if (!clinicalNote) return;
    if (clinicalNote.is_mock) {
      alert("MOCK RESTRICTION: Sample or mock records cannot be exported to official PDF.");
      return;
    }
    if (clinicalNote.status !== "approved") {
      alert("Official PDF generation is locked until the attending doctor approves the note.");
      return;
    }

    setIsExportingPDF(true);
    try {
      const blob = await api.exportNotePDF(clinicalNote.id);
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `MediScribe_Clinical_Record_v${clinicalNote.version}.pdf`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
      announce("Clinical record PDF downloaded successfully.");
    } catch (err: any) {
      alert(err.detail || "Export failed.");
    } finally {
      setIsExportingPDF(false);
    }
  };

  const openPatientSummaryModal = async (lang: string = "en") => {
    if (!currentEncounter) return;
    if (!clinicalNote || clinicalNote.status !== "approved") {
      alert("Doctor approval strictly required before generating plain-language patient summary.");
      return;
    }
    setIsLoadingSummary(true);
    setShowSummaryModal(true);
    setSummaryLanguage(lang);
    setReminderMessage(null);
    try {
      const data = await api.getPatientSummary(currentEncounter.id, lang);
      setPatientSummaryData(data);
    } catch (err: any) {
      alert(`Error loading patient summary: ${err.detail || err.message || err}`);
    } finally {
      setIsLoadingSummary(false);
    }
  };

  const handleCreateReminders = async () => {
    if (!currentEncounter) return;
    try {
      const res = await api.createFollowUpReminders(currentEncounter.id);
      setReminderMessage(`Scheduled ${res.reminders_created} follow-up reminder(s) from approved clinical instructions.`);
    } catch (err: any) {
      alert(`Error scheduling reminders: ${err.message || err}`);
    }
  };

  // Scroll to transcript segment and seek audio if playing
  const scrollToTranscriptSegment = (segmentId: string) => {
    setActiveHighlightSegmentId(segmentId);
    const el = document.getElementById(`transcript-${segmentId}`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    // Seek audio if segment has start timestamp with robust ID normalization (seg-1, 1, etc.)
    const cleanId = String(segmentId).trim().toLowerCase().replace(/^seg[-_]?/, "");
    const seg = transcript?.segments?.find((s) => {
      const sId = String(s.id).trim().toLowerCase();
      return sId === segmentId.toLowerCase() || sId.replace(/^seg[-_]?/, "") === cleanId;
    });
    if (seg && audioElementRef.current && hasSavedAudio) {
      audioElementRef.current.currentTime = seg.start;
      setAudioCurrentTime(seg.start);
      if (!isPlayingAudio) {
        audioElementRef.current.play().then(() => setIsPlayingAudio(true)).catch(() => {});
      }
    }
  };

  // Toggle Accordion section
  const toggleSection = (sectionKey: string) => {
    setCollapsedSections((prev) => ({
      ...prev,
      [sectionKey]: !prev[sectionKey]
    }));
  };

  const formatTimer = (seconds: number) => {
    if (!Number.isFinite(seconds) || isNaN(seconds) || seconds < 0) return "00:00";
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
  };

  const selectedPatient = patients.find(
    (p) => p.id === (currentEncounter?.patient_id || selectedPatientId)
  );

  const canExportOrSummarize = Boolean(clinicalNote && clinicalNote.status === "approved" && !clinicalNote.is_mock);
  const patientSummaryTooltip = !clinicalNote
    ? "Record consultation and draft note first"
    : clinicalNote.is_mock
    ? "Mock/sample clinical notes cannot generate official patient summary"
    : clinicalNote.status !== "approved"
    ? "Requires doctor approval before sharing patient summary"
    : "Generate multi-lingual plain-language patient summary";

  const exportPDFTooltip = !clinicalNote
    ? "Record consultation and draft note first"
    : clinicalNote.is_mock
    ? "Mock/sample clinical notes cannot be exported to official PDF"
    : clinicalNote.status !== "approved"
    ? "Doctor approval strictly required before official PDF export"
    : "Export official signed PDF clinical record";

  // Step Tracker state derivation
  const stepConsentComplete = consentGranted;
  const stepConsentStatus = stepConsentComplete ? "Complete" : "Current";

  const stepRecordComplete = Boolean((transcript && transcript.raw_text) || hasSavedAudio);
  const stepRecordCurrent = consentGranted && !stepRecordComplete;
  const stepRecordStatus = stepRecordComplete ? "Complete" : stepRecordCurrent ? "Current" : "Blocked";

  const stepTranscriptComplete = Boolean(transcript && transcript.segments && transcript.segments.length > 0);
  const stepTranscriptCurrent = consentGranted && isTranscribing;
  const stepTranscriptStatus = stepTranscriptComplete ? "Complete" : stepTranscriptCurrent ? "Current" : "Blocked";

  const stepReviewComplete = clinicalNote?.status === "approved";
  const stepReviewCurrent = Boolean(clinicalNote && clinicalNote.status === "draft");
  const stepReviewStatus = stepReviewComplete ? "Complete" : stepReviewCurrent ? "Current" : "Blocked";

  const stepApproveComplete = clinicalNote?.status === "approved";
  const stepApproveCurrent = Boolean(clinicalNote && clinicalNote.status === "draft");
  const stepApproveStatus = stepApproveComplete ? "Complete" : stepApproveCurrent ? "Current" : "Blocked";

  // Helper to render citation chips and ensemble provenance
  const renderCitationChips = (item: any) => {
    if (!item) return null;
    const rawIds: string[] = [];
    if (Array.isArray(item.source_segment_ids)) {
      rawIds.push(...item.source_segment_ids);
    }
    if (item.source_segment_id) {
      rawIds.push(item.source_segment_id);
    }
    const uniqueIds = Array.from(new Set(rawIds.map((id) => String(id).trim()))).filter(Boolean);

    const agreeing = Array.isArray(item.agreeing_sources) ? item.agreeing_sources : [];
    const count = agreeing.length;
    const conf = item.confidence || "medium";
    const decision = item.decision || (item.is_confirmed ? "auto_accepted_draft" : "needs_review");
    const flags = Array.isArray(item.verifier_flags) ? item.verifier_flags : [];

    return (
      <div className="space-y-1.5 mt-1.5">
        {/* Row 1: Ensemble Provenance & Badges */}
        <div className="flex flex-wrap items-center gap-1.5">
          {count > 0 && (
            <span
              className={`text-[10px] px-2 py-0.5 rounded font-mono font-medium border flex items-center gap-1 ${
                count >= 2
                  ? "bg-emerald-950/90 text-emerald-300 border-emerald-800"
                  : "bg-slate-800 text-slate-300 border-slate-700"
              }`}
              title={`Agreeing extraction methods: ${agreeing.join(", ")}`}
            >
              <span>{count} of 4 methods agree</span>
            </span>
          )}

          <span
            className={`text-[10px] px-2 py-0.5 rounded uppercase font-semibold font-mono border ${
              conf === "high"
                ? "bg-teal-950/80 text-teal-300 border-teal-800"
                : conf === "medium"
                ? "bg-amber-950/80 text-amber-300 border-amber-800"
                : "bg-rose-950/80 text-rose-300 border-rose-800"
            }`}
          >
            {conf} conf
          </span>

          <span
            className={`text-[10px] px-2 py-0.5 rounded font-semibold border ${
              decision === "auto_accepted_draft" || item.is_confirmed
                ? "bg-sky-950/80 text-sky-300 border-sky-800"
                : "bg-amber-950/80 text-amber-300 border-amber-800"
            }`}
          >
            {item.is_confirmed ? "Pre-Ticked / Accepted" : decision === "auto_accepted_draft" ? "Consensus Pre-Ticked" : "Needs Review"}
          </span>

          {flags.map((flag: string, idx: number) => (
            <span
              key={idx}
              className="text-[10px] px-2 py-0.5 rounded bg-rose-950/80 text-rose-300 border border-rose-800 font-mono flex items-center gap-1"
              title={flag}
            >
              <AlertTriangle className="w-3 h-3 text-rose-400 shrink-0" />
              <span className="truncate max-w-[200px]">{flag}</span>
            </span>
          ))}
        </div>

        {/* Row 2: Citation Chips */}
        {uniqueIds.length > 0 && (
          <div className="flex flex-wrap items-center gap-1">
            {uniqueIds.map((sid) => {
              const existsInTranscript = transcript?.segments?.some((s) => String(s.id).trim() === sid);
              return (
                <button
                  key={sid}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    scrollToTranscriptSegment(sid);
                  }}
                  className={`text-[10px] font-mono px-2 py-0.5 rounded-md transition-all flex items-center gap-1 ${
                    existsInTranscript
                      ? "bg-sky-950/80 hover:bg-sky-900 text-sky-300 border border-sky-800 hover:border-sky-600 cursor-pointer"
                      : "bg-red-950/80 text-red-300 border border-red-800"
                  }`}
                  title={existsInTranscript ? `Click to jump to segment ${sid}` : `Warning: Segment ${sid} not found in transcript`}
                >
                  <span>Source: segment {sid}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="max-w-[1920px] mx-auto w-full min-w-0 p-1.5 sm:p-3 space-y-5">
      {/* Screen reader live announcements */}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {ariaAnnouncement}
      </div>

      <div className="flex flex-col lg:flex-row gap-5 items-start min-w-0">
        {/* REGISTERED PATIENTS COLUMN */}
        <aside
          aria-label="Registered Patients Queue"
          className={`transition-all duration-300 shrink-0 self-stretch ${
            isPatientColumnCollapsed ? "w-full lg:w-16" : "w-full lg:w-72 xl:w-80"
          }`}
        >
          <div className={`glass-panel border border-white/10 rounded-2xl shadow-2xl flex flex-col gap-3 sticky top-4 max-h-[calc(100vh-2rem)] overflow-hidden ${
            isPatientColumnCollapsed ? "p-2" : "p-4"
          }`}>
            {/* Column Header */}
            <div className="flex items-center justify-between pb-3 border-b border-white/[0.08]">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-sky-600/20 text-sky-400 flex items-center justify-center border border-sky-500/30 shrink-0">
                  <Users className="w-4 h-4" />
                </div>
                {!isPatientColumnCollapsed && (
                  <div className="min-w-0">
                    <h2 className="text-sm font-bold text-white flex items-center gap-1.5 truncate">
                      <span>Registered Patients</span>
                      <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-slate-800 text-sky-400 font-mono border border-slate-700">
                        {patients.length}
                      </span>
                    </h2>
                    <p className="text-[11px] text-slate-400 truncate">Select patient to start conversation</p>
                  </div>
                )}
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {!isPatientColumnCollapsed && (
                  <button
                    type="button"
                    onClick={() => setShowNewPatientModal(true)}
                    className="p-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white transition-colors cursor-pointer"
                    title="Register new patient"
                    aria-label="Register new patient"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsPatientColumnCollapsed(!isPatientColumnCollapsed)}
                  className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors cursor-pointer hidden lg:flex"
                  title={isPatientColumnCollapsed ? "Expand patients column" : "Collapse patients column"}
                  aria-label={isPatientColumnCollapsed ? "Expand patients column" : "Collapse patients column"}
                >
                  {isPatientColumnCollapsed ? <ChevronRight className="w-3.5 h-3.5" /> : <ChevronLeft className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            {/* Search Input (when not collapsed) */}
            {!isPatientColumnCollapsed && (
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={patientSearchTerm}
                  onChange={(e) => setPatientSearchTerm(e.target.value)}
                  placeholder="Search by name or MRN..."
                  className="w-full bg-[#060c1d]/90 border border-white/10 rounded-xl pl-8 pr-8 py-2 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-cyan-500/40 focus:border-cyan-500/50 shadow-inner"
                />
                {patientSearchTerm && (
                  <button
                    type="button"
                    onClick={() => setPatientSearchTerm("")}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            )}

            {/* Patient Cards List */}
            <div className="flex-1 overflow-y-auto space-y-2 pr-1 custom-scrollbar max-h-[calc(100vh-220px)]">
              {filteredRegisteredPatients.length === 0 ? (
                <div className="text-center py-6 px-3">
                  <p className="text-xs text-slate-400">No patients found</p>
                  <button
                    type="button"
                    onClick={() => setShowNewPatientModal(true)}
                    className="mt-2 text-xs text-sky-400 hover:underline inline-flex items-center gap-1 font-semibold"
                  >
                    <UserPlus className="w-3 h-3" /> Register Patient
                  </button>
                </div>
              ) : (
                filteredRegisteredPatients.map((p, idx) => {
                  const isSelected = p.id === (currentEncounter?.patient_id || selectedPatientId);
                  const visitCount = patientEncounterCounts[p.id] || 0;
                  const isStartingThis = isStartingForPatientId === p.id;

                  if (isPatientColumnCollapsed) {
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => handleSelectPatientAndStartConversation(p, true)}
                        title={`${p.first_name} ${p.last_name} (${p.mrn}) - Click to start conversation`}
                        className={`w-10 h-10 mx-auto rounded-xl flex items-center justify-center font-bold text-xs transition-all relative cursor-pointer ${
                          isSelected
                            ? "bg-sky-600 text-white ring-2 ring-sky-400 shadow-md"
                            : "bg-slate-800 text-slate-300 hover:bg-slate-700"
                        }`}
                      >
                        {getInitials(p.first_name, p.last_name)}
                        {isSelected && (
                          <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-emerald-400 ring-2 ring-slate-900" />
                        )}
                      </button>
                    );
                  }

                  return (
                    <div
                      key={p.id}
                      onClick={() => handleSelectPatientAndStartConversation(p, false)}
                      className={`p-3 rounded-xl border transition-all cursor-pointer relative group flex flex-col gap-2 ${
                        isSelected
                          ? "bg-[#0a1538] border-cyan-500 shadow-lg shadow-cyan-950/40 ring-1 ring-cyan-500/50"
                          : "bg-[#060c1d]/70 hover:bg-[#081230] border-white/[0.08] hover:border-white/20"
                      }`}
                    >
                      {/* Top Header: Avatar, Name, MRN */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div
                            className={`w-9 h-9 rounded-xl bg-gradient-to-br ${getAvatarGradient(
                              idx
                            )} text-white font-bold text-xs flex items-center justify-center shrink-0 shadow-sm`}
                          >
                            {getInitials(p.first_name, p.last_name)}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="font-bold text-white text-xs truncate group-hover:text-sky-300 transition-colors">
                                {p.first_name} {p.last_name}
                              </span>
                              {isSelected && (
                                <span className="flex h-2 w-2 relative shrink-0">
                                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                                  <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5 text-[10px] text-slate-400 font-mono mt-0.5">
                              <span className="text-sky-400">{p.mrn}</span>
                              <span>•</span>
                              <span>{p.gender}</span>
                              {getPatientAge(p.date_of_birth) && (
                                <>
                                  <span>•</span>
                                  <span>{getPatientAge(p.date_of_birth)}</span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>

                        <span
                          className={`text-[9px] font-mono px-1.5 py-0.5 rounded border shrink-0 ${
                            visitCount > 0
                              ? "bg-slate-900 text-slate-400 border-slate-800"
                              : "bg-emerald-950/60 text-emerald-300 border-emerald-800/80"
                          }`}
                        >
                          {visitCount > 0 ? `${visitCount} visit${visitCount > 1 ? "s" : ""}` : "New"}
                        </span>
                      </div>

                      {/* Allergies if any */}
                      {p.known_allergies && p.known_allergies.toLowerCase() !== "none documented" && (
                        <div className="flex items-center gap-1 text-[10px] text-amber-300 bg-amber-950/40 border border-amber-800/50 rounded-lg px-2 py-0.5 w-fit truncate">
                          <AlertTriangle className="w-2.5 h-2.5 shrink-0 text-amber-400" />
                          <span className="truncate">{p.known_allergies}</span>
                        </div>
                      )}

                      {/* Action Button: Start Conversation */}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleSelectPatientAndStartConversation(p, true);
                        }}
                        disabled={isStartingThis}
                        className={`w-full mt-1 py-1.5 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all shadow-sm cursor-pointer ${
                          isSelected
                            ? isRecording
                              ? "bg-rose-600 hover:bg-rose-500 text-white animate-pulse"
                              : "bg-sky-600 hover:bg-sky-500 text-white shadow-sky-600/30"
                            : "bg-slate-900 hover:bg-sky-600 text-slate-300 hover:text-white border border-slate-800 hover:border-sky-500"
                        }`}
                      >
                        {isStartingThis ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            <span>Starting Conversation...</span>
                          </>
                        ) : isSelected ? (
                          isRecording ? (
                            <>
                              <Radio className="w-3.5 h-3.5 animate-pulse text-white" />
                              <span>Recording in Progress...</span>
                            </>
                          ) : (
                            <>
                              <Mic className="w-3.5 h-3.5 text-sky-200" />
                              <span>Start Conversation (Ready)</span>
                            </>
                          )
                        ) : (
                          <>
                            <Mic className="w-3.5 h-3.5 text-slate-400 group-hover:text-white" />
                            <span>Start Conversation</span>
                          </>
                        )}
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </aside>

        {/* MAIN CONSULTATION WORKSPACE (RIGHT COLUMN) */}
        <div className="flex-1 min-w-0 w-full space-y-6">
          {/* PATIENT CONTEXT STRIP & ENCOUNTER SWITCHER */}
          <div className="glass-panel rounded-2xl p-4 sm:p-5 shadow-2xl border border-white/10 flex flex-col xl:flex-row xl:items-center justify-between gap-4 min-w-0 relative overflow-hidden">
            <div className="min-w-0 flex-1">
              <h1 className="text-lg sm:text-xl font-bold bg-gradient-to-r from-white via-slate-100 to-cyan-200 bg-clip-text text-transparent flex items-center gap-2">
                <span>Consultation Room</span>
                <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-gradient-to-r from-violet-950/60 to-blue-950/60 text-cyan-300 border border-violet-500/30 font-mono shadow-[0_0_10px_rgba(139,92,246,0.2)] shrink-0">
                  Ambient Scribe
                </span>
                {selectedPatient && (
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-950/60 text-emerald-300 border border-emerald-500/40 font-semibold flex items-center gap-1 shadow-[0_0_10px_rgba(16,185,129,0.2)] shrink-0">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                    <span>Conversation Active</span>
                  </span>
                )}
              </h1>
              {selectedPatient && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-300 mt-2">
                  <span className="font-semibold text-white whitespace-nowrap">
                    {selectedPatient.first_name} {selectedPatient.last_name}
                  </span>
                  <span className="text-cyan-400 font-mono whitespace-nowrap">MRN: {selectedPatient.mrn}</span>
                  <span className="whitespace-nowrap">DOB: {selectedPatient.date_of_birth}</span>
                  <span className="whitespace-nowrap">Sex: {selectedPatient.gender}</span>
                  <span className="flex items-center gap-1.5">
                    <span className="text-slate-400 whitespace-nowrap">Allergies:</span>
                    {selectedPatient.known_allergies?.toLowerCase().includes("reported") ? (
                      <span className="px-2 py-0.5 rounded bg-amber-950/80 text-amber-300 border border-amber-800 text-[10px] flex items-center gap-1 font-medium whitespace-nowrap">
                        <AlertTriangle className="w-3 h-3 text-amber-400" />
                        {selectedPatient.known_allergies}
                      </span>
                    ) : selectedPatient.known_allergies ? (
                      <span className="px-2 py-0.5 rounded bg-rose-950/80 text-rose-300 border border-rose-800 text-[10px] whitespace-nowrap">
                        {selectedPatient.known_allergies}
                      </span>
                    ) : (
                      <span className="text-slate-500 whitespace-nowrap">None documented</span>
                    )}
                  </span>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {/* Toggle Patients Column Button */}
              <button
                type="button"
                onClick={() => setIsPatientColumnCollapsed(!isPatientColumnCollapsed)}
                className="px-2.5 py-1.5 rounded-xl bg-[#060c1d]/80 hover:bg-white/[0.08] text-cyan-300 border border-white/10 text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer"
                title={isPatientColumnCollapsed ? "Show Patients Column" : "Collapse Patients Column"}
              >
                <Users className="w-3.5 h-3.5 text-cyan-400" />
                <span>{isPatientColumnCollapsed ? `Patients Queue (${patients.length})` : "Hide Queue"}</span>
              </button>

              {/* Patient Selector */}
              <select
                id="patient-selector"
                aria-label="Select Patient"
                value={selectedPatientId}
                onChange={(e) => {
                  const found = patients.find((p) => p.id === e.target.value);
                  if (found) handleSelectPatientAndStartConversation(found, false);
                }}
                className="bg-[#060c1d]/90 border border-white/10 text-xs text-slate-100 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-violet-500/40 cursor-pointer shadow-inner"
              >
                {patients.map((p) => (
                  <option key={p.id} value={p.id} className="bg-[#080f24]">
                    {p.first_name} {p.last_name} ({p.mrn})
                  </option>
                ))}
              </select>

              {/* Consultation Selector */}
              {encounters.length > 0 && (
                <select
                  id="encounter-selector"
                  aria-label="Select Consultation Encounter"
                  value={currentEncounter?.id || ""}
                  onChange={(e) => {
                    const found = encounters.find((enc) => enc.id === e.target.value);
                    if (found) selectEncounter(found);
                  }}
                  className="bg-[#060c1d]/90 border border-white/10 text-xs text-slate-100 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-violet-500/40 cursor-pointer shadow-inner"
                >
                  {encounters
                    .filter((enc) => !selectedPatientId || enc.patient_id === selectedPatientId)
                    .map((enc) => (
                      <option key={enc.id} value={enc.id} className="bg-[#080f24]">
                        Encounter: {new Date(enc.encounter_date).toLocaleDateString()} ({enc.status})
                      </option>
                    ))}
                </select>
              )}

              <button
                type="button"
                onClick={handleCreateEncounter}
                disabled={isCreatingEncounter || !selectedPatientId}
                className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 disabled:opacity-50 text-white text-xs font-semibold shadow-lg shadow-violet-600/30 ring-1 ring-white/20 transition-all flex items-center gap-1.5 cursor-pointer"
              >
                {isCreatingEncounter ? (
                  <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                ) : (
                  <span>+ New Consultation</span>
                )}
              </button>

              <button
                id="btn-consultation-history"
                type="button"
                onClick={() => {
                  fetchConsultationHistory("current");
                  setShowHistoryModal(true);
                }}
                className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-purple-950/60 to-indigo-950/60 hover:from-purple-900/60 hover:to-indigo-900/60 border border-purple-500/40 text-purple-200 text-xs font-semibold shadow-md shadow-purple-950/40 transition-all flex items-center gap-1.5 cursor-pointer"
                title="Hear and see previous consultation recordings, transcripts, and summaries"
              >
                <History className="w-3.5 h-3.5 text-purple-400" />
                <span>Consultation History</span>
              </button>
            </div>
          </div>

      {/* ENCOUNTER STEP TRACKER: Consent -> Record/Upload -> Transcript -> Review Note -> Approve */}
      <nav aria-label="Consultation Progress Stages" className="glass-panel rounded-2xl p-3.5 shadow-xl border border-white/10 min-w-0">
        <ol className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 text-xs">
          {/* Step 1: Consent */}
          <li className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 min-w-0 ${
            stepConsentComplete
              ? "bg-emerald-950/40 border-emerald-800/80 text-emerald-300"
              : "bg-sky-950/60 border-sky-800 text-sky-200 ring-1 ring-sky-500/50"
          }`}>
            <div className="truncate">
              <span className="block text-[10px] font-mono text-slate-400">STEP 1</span>
              <span className="font-semibold truncate">Consent</span>
            </div>
            <span className={`text-[10px] px-2 py-0.5 rounded-full font-medium shrink-0 ${
              stepConsentComplete ? "bg-emerald-900/80 text-emerald-200" : "bg-sky-900/80 text-sky-200"
            }`}>
              {stepConsentStatus}
            </span>
          </li>

          {/* Step 2: Record / Upload */}
          <li className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 min-w-0 ${
            stepRecordComplete
              ? "bg-emerald-950/40 border-emerald-800/80 text-emerald-300"
              : stepRecordCurrent
              ? "bg-sky-950/60 border-sky-800 text-sky-200 ring-1 ring-sky-500/50"
              : "bg-slate-950/40 border-slate-800 text-slate-500"
          }`}>
            <div className="truncate">
              <span className="block text-[10px] font-mono text-slate-500">STEP 2</span>
              <span className="font-semibold truncate">Record / Upload</span>
            </div>
            <span className={`text-[10px] px-2 py-0.5 rounded-full font-medium shrink-0 ${
              stepRecordComplete
                ? "bg-emerald-900/80 text-emerald-200"
                : stepRecordCurrent
                ? "bg-sky-900/80 text-sky-200"
                : "bg-slate-800 text-slate-500"
            }`}>
              {stepRecordStatus}
            </span>
          </li>

          {/* Step 3: Transcript */}
          <li className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 min-w-0 ${
            stepTranscriptComplete
              ? "bg-emerald-950/40 border-emerald-800/80 text-emerald-300"
              : stepTranscriptCurrent
              ? "bg-sky-950/60 border-sky-800 text-sky-200 ring-1 ring-sky-500/50"
              : "bg-slate-950/40 border-slate-800 text-slate-500"
          }`}>
            <div className="truncate">
              <span className="block text-[10px] font-mono text-slate-500">STEP 3</span>
              <span className="font-semibold truncate">Transcript</span>
            </div>
            <span className={`text-[10px] px-2 py-0.5 rounded-full font-medium shrink-0 ${
              stepTranscriptComplete
                ? "bg-emerald-900/80 text-emerald-200"
                : stepTranscriptCurrent
                ? "bg-sky-900/80 text-sky-200"
                : "bg-slate-800 text-slate-500"
            }`}>
              {stepTranscriptStatus}
            </span>
          </li>

          {/* Step 4: Review Note */}
          <li className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 min-w-0 ${
            stepReviewComplete
              ? "bg-emerald-950/40 border-emerald-800/80 text-emerald-300"
              : stepReviewCurrent
              ? "bg-sky-950/60 border-sky-800 text-sky-200 ring-1 ring-sky-500/50"
              : "bg-slate-950/40 border-slate-800 text-slate-500"
          }`}>
            <div className="truncate">
              <span className="block text-[10px] font-mono text-slate-500">STEP 4</span>
              <span className="font-semibold truncate">Review Note</span>
            </div>
            <span className={`text-[10px] px-2 py-0.5 rounded-full font-medium shrink-0 ${
              stepReviewComplete
                ? "bg-emerald-900/80 text-emerald-200"
                : stepReviewCurrent
                ? "bg-sky-900/80 text-sky-200"
                : "bg-slate-800 text-slate-500"
            }`}>
              {stepReviewStatus}
            </span>
          </li>

          {/* Step 5: Approve */}
          <li className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 min-w-0 col-span-2 sm:col-span-1 ${
            stepApproveComplete
              ? "bg-emerald-950/40 border-emerald-800/80 text-emerald-300"
              : stepApproveCurrent
              ? "bg-amber-950/60 border-amber-800 text-amber-200 ring-1 ring-amber-500/50"
              : "bg-slate-950/40 border-slate-800 text-slate-500"
          }`}>
            <div className="truncate">
              <span className="block text-[10px] font-mono text-slate-500">STEP 5</span>
              <span className="font-semibold truncate">Doctor Approve</span>
            </div>
            <span className={`text-[10px] px-2 py-0.5 rounded-full font-medium shrink-0 ${
              stepApproveComplete
                ? "bg-emerald-900/80 text-emerald-200"
                : stepApproveCurrent
                ? "bg-amber-900/80 text-amber-200"
                : "bg-slate-800 text-slate-500"
            }`}>
              {stepApproveStatus}
            </span>
          </li>
        </ol>
      </nav>

      {/* SAMPLE DATA / MOCK MODE BANNER */}
      {(transcript?.is_mock || clinicalNote?.is_mock || prescription?.is_mock) && (
        <div className="p-3.5 rounded-xl bg-amber-950/70 border border-amber-600/80 text-amber-200 text-xs flex items-center justify-between gap-3 shadow-lg">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            <strong className="font-semibold tracking-wide uppercase text-amber-300">Sample Data / Mock Mode:</strong>
            <span>Offline synthetic data mode. Mock notes and transcripts can never be approved or exported.</span>
          </div>
          <span className="px-2 py-0.5 rounded bg-amber-900 text-amber-200 font-mono text-[10px] font-bold border border-amber-700">SAMPLE DATA</span>
        </div>
      )}

      {/* STAGE 1: CONSENT PANEL (Always Visible Directly Above Recorder) */}
      <section
        id="consent-card"
        aria-label="Patient Informed Consent"
        className={`p-5 rounded-2xl border transition-all duration-200 shadow-lg space-y-4 ${
          consentGranted
            ? "bg-slate-900/90 border-emerald-800/80"
            : "bg-slate-900 border-amber-800/90 ring-1 ring-amber-500/30"
        }`}
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className={`w-5 h-5 ${consentGranted ? "text-emerald-400" : "text-amber-400"}`} />
            <div>
              <h2 className="text-sm font-bold text-white">
                Patient Informed Consent Panel
              </h2>
              <p className="text-[11px] text-slate-400">
                Non-negotiable requirement: Audio intake and transcription remain blocked until consent is granted.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {consentGranted ? (
              <span className="px-2.5 py-1 rounded-full bg-emerald-950 text-emerald-300 border border-emerald-800 text-[11px] font-semibold flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                Consent Active
              </span>
            ) : (
              <span className="px-2.5 py-1 rounded-full bg-amber-950 text-amber-300 border border-amber-800 text-[11px] font-semibold flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                Consent Pending
              </span>
            )}
          </div>
        </div>

        {/* Plain-Language Consent Statement */}
        <div className="p-3.5 rounded-xl bg-slate-950/80 border border-slate-800 text-xs space-y-2 text-slate-300">
          <p className="leading-relaxed">
            <strong className="text-white">Plain-Language Consent Statement: </strong>
            "I,{" "}
            <span className="text-sky-300 font-semibold">
              {selectedPatient ? `${selectedPatient.first_name} ${selectedPatient.last_name}` : "the patient"}
            </span>
            , provide voluntary informed consent for this consultation to be captured and processed by the MediScribe AI ambient scribe assistant. I understand that the AI system generates drafting suggestions only, and my attending physician must review, verify, and approve all clinical notes and prescription orders before they become part of my medical record."
          </p>

          {consentRecordedAt && (
            <p className="text-[11px] text-emerald-400/90 font-mono flex items-center gap-1.5 pt-1">
              <CheckCircle2 className="w-3.5 h-3.5" />
              Recorded by {consentRecordedBy || "Attending Physician"} at {consentRecordedAt}
            </p>
          )}
        </div>

        {/* Consent Actions: Checkbox + Record Button + Withdraw Button */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
          <label className="flex items-center gap-2.5 cursor-pointer text-xs text-slate-200 select-none">
            <input
              id="consent-checkbox"
              type="checkbox"
              checked={consentCheckbox}
              onChange={(e) => setConsentCheckbox(e.target.checked)}
              disabled={isUpdatingConsent}
              className="w-4 h-4 rounded text-sky-600 focus:ring-sky-500 bg-slate-950 border-slate-700 cursor-pointer"
            />
            <span>Patient verbally affirmed consent statement above</span>
          </label>

          <div className="flex items-center gap-2">
            {!consentGranted ? (
              <button
                id="btn-record-consent"
                type="button"
                onClick={handleRecordConsent}
                disabled={!consentCheckbox || isUpdatingConsent}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-semibold shadow-md flex items-center gap-1.5 transition-all cursor-pointer disabled:cursor-not-allowed"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{isUpdatingConsent ? "Recording..." : "Record Consent"}</span>
              </button>
            ) : (
              <button
                id="btn-withdraw-consent"
                type="button"
                onClick={handleWithdrawConsent}
                disabled={isUpdatingConsent}
                className="px-4 py-2 rounded-xl bg-rose-950 hover:bg-rose-900 border border-rose-800 text-rose-200 text-xs font-semibold shadow-md flex items-center gap-1.5 transition-all cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                <span>{isUpdatingConsent ? "Withdrawing..." : "Withdraw Consent"}</span>
              </button>
            )}
          </div>
        </div>
      </section>

      {/* AUDIO INTAKE: RECORDER & UPLOADER */}
      <section id="audio-intake-section" aria-label="Audio Intake and Recording" className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-lg space-y-4 min-w-0">
        <div className="flex items-center justify-between pb-3 border-b border-slate-800">
          <div className="flex items-center gap-2">
            <Mic className="w-4 h-4 text-sky-400" />
            <h2 className="text-sm font-semibold text-white">Stage 2: Consultation Audio Capture</h2>
          </div>
          <div className="flex items-center gap-2 text-[11px] text-slate-400">
            <span>Storage: Stored privately on the server outside web root</span>
          </div>
        </div>

        {/* Hardware or Security Context Warnings */}
        {hardwareError && (
          <div className="p-3.5 rounded-xl bg-rose-950/70 border border-rose-800 text-rose-200 text-xs space-y-1">
            <div className="flex items-center gap-1.5 font-bold text-rose-300">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
              <span>Microphone Hardware Alert: {hardwareError.message}</span>
            </div>
            <p className="text-rose-200/90 pl-5 text-[11px]">How to fix: {hardwareError.hint}</p>
          </div>
        )}

        {showDurationWarning && (
          <div className="p-3 rounded-xl bg-amber-950/70 border border-amber-800 text-amber-200 text-xs flex items-center gap-2">
            <Clock className="w-4 h-4 text-amber-400 shrink-0" />
            <span>Recording is nearing maximum 60-minute duration limit (55 min reached).</span>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 min-w-0">
          {/* LEFT: LIVE MICROPHONE RECORDER */}
          <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 flex flex-col justify-between space-y-4 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-300 uppercase tracking-wider">
                Live Microphone Recorder
              </span>
              <div className="flex items-center gap-2">
                {wakeLockActive && (
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-teal-950 text-teal-300 border border-teal-800 font-mono">
                    Screen Awake
                  </span>
                )}
                {isRecording && (
                  <span className="flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-red-950 border border-red-800 text-red-300 text-[10px] font-bold">
                    <span className="w-2 h-2 rounded-full bg-red-500 animate-ping shrink-0" />
                    <span>RECORDING LIVE</span>
                  </span>
                )}
                <span className="font-mono text-sm text-sky-400 font-bold">
                  {formatTimer(recordDuration)}
                </span>
              </div>
            </div>

            {/* Mic selector & Live Input Meter */}
            <div className="space-y-2 pt-1">
              <div className="flex items-center gap-2">
                <label htmlFor="mic-device-select" className="text-[11px] text-slate-400 shrink-0">
                  Mic:
                </label>
                <select
                  id="mic-device-select"
                  value={selectedDeviceId}
                  onChange={(e) => setSelectedDeviceId(e.target.value)}
                  disabled={isRecording}
                  className="bg-slate-900 border border-slate-800 text-slate-300 text-[11px] rounded-lg px-2 py-1.5 flex-1 truncate focus:outline-none focus:ring-1 focus:ring-sky-500"
                >
                  {audioDevices.length > 0 ? (
                    audioDevices.map((d, i) => (
                      <option key={d.deviceId || i} value={d.deviceId}>
                        {d.label || `Microphone ${i + 1}`}
                      </option>
                    ))
                  ) : (
                    <option value="">Default System Microphone</option>
                  )}
                </select>
              </div>

              {/* Live Input Level Meter */}
              <div className="flex items-center gap-2 pt-1">
                <span className="text-[10px] text-slate-400 shrink-0">Level:</span>
                <div className="flex-1 h-2 bg-slate-900 rounded-full overflow-hidden border border-slate-800">
                  <div
                    className={`h-full transition-all duration-75 ${
                      micInputLevel > 75 ? "bg-amber-500" : micInputLevel > 20 ? "bg-emerald-500" : "bg-sky-500/40"
                    }`}
                    style={{ width: `${micInputLevel}%` }}
                  />
                </div>
                <span className="text-[10px] font-mono text-slate-400 w-8 text-right">
                  {micInputLevel}%
                </span>
              </div>
            </div>

            {/* Recording Controls: High Contrast Enabled vs Disabled */}
            <div className="space-y-2 pt-2">
              {!isRecording ? (
                <button
                  id="btn-start-recording"
                  type="button"
                  onClick={startRecording}
                  disabled={!consentGranted}
                  aria-label={consentGranted ? "Start live recording" : "Recording disabled, consent required"}
                  className={`w-full py-3 px-4 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-all shadow-md min-h-[44px] ${
                    consentGranted
                      ? "bg-red-600 hover:bg-red-500 text-white shadow-red-600/30 cursor-pointer active:scale-[0.98]"
                      : "bg-slate-800 text-slate-400 border border-slate-700/80 cursor-not-allowed opacity-75"
                  }`}
                >
                  <Mic className="w-4 h-4 shrink-0" />
                  <span>{consentGranted ? "Start Live Recording" : "Recording Disabled (Consent Required)"}</span>
                </button>
              ) : (
                <div className="flex items-center gap-2 min-h-[44px]">
                  <button
                    id="btn-pause-recording"
                    type="button"
                    onClick={togglePauseResume}
                    className="py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-all border border-slate-700 min-h-[44px] cursor-pointer"
                  >
                    {isRecordingPaused ? (
                      <>
                        <Play className="w-4 h-4 text-emerald-400" />
                        <span>Resume [Space]</span>
                      </>
                    ) : (
                      <>
                        <Pause className="w-4 h-4 text-amber-400" />
                        <span>Pause [Space]</span>
                      </>
                    )}
                  </button>
                  <button
                    id="btn-stop-recording"
                    type="button"
                    onClick={stopRecording}
                    className="flex-1 py-2.5 px-4 rounded-xl bg-red-700 hover:bg-red-600 text-white text-xs font-bold flex items-center justify-center gap-2 transition-all shadow-md shadow-red-700/20 min-h-[44px] cursor-pointer"
                  >
                    <Square className="w-4 h-4 text-white fill-white" />
                    <span>Stop & Complete Recording</span>
                  </button>
                </div>
              )}

              {/* Status or Inline Explanation if consent pending */}
              {!consentGranted ? (
                <div className="p-2 rounded-lg bg-amber-950/40 border border-amber-900/60 text-[11px] text-amber-300 flex items-center justify-between gap-2">
                  <span>Record consent above to enable recording.</span>
                  <button
                    type="button"
                    onClick={() => {
                      const el = document.getElementById("consent-card");
                      if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
                    }}
                    className="underline text-sky-400 hover:text-sky-300 font-semibold shrink-0 cursor-pointer"
                  >
                    Go to Consent Panel
                  </button>
                </div>
              ) : isRecording ? (
                <div className="flex items-center justify-between text-[11px] text-slate-400 pt-1">
                  <span className="flex items-center gap-1 text-emerald-400">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    IndexedDB Safe Buffer Active
                  </span>
                  {uploadProgress && (
                    <span>Chunk {uploadProgress.uploaded} uploaded</span>
                  )}
                </div>
              ) : isSafeSaved ? (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <p className="text-[11px] text-emerald-400 flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Recording saved safely in private server storage.
                  </p>
                  {hasSavedAudio && (
                    <button
                      id="btn-replay-last-recording"
                      type="button"
                      onClick={handleReplayAudio}
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-sky-950/90 hover:bg-sky-900 text-sky-300 border border-sky-700/80 shadow-sm transition-all cursor-pointer"
                      title="Replay the last consultation conversation audio"
                    >
                      <RotateCcw className="w-3.5 h-3.5 text-sky-400" />
                      <span>Replay Last Conversation</span>
                    </button>
                  )}
                </div>
              ) : null}
              {/* Real-Time Transcription Preview (when supported by browser) */}
              <LiveTranscriptionDisplay
                isRecording={isRecording}
                isPaused={isRecordingPaused}
              />
            </div>
          </div>

          {/* RIGHT: DRAG & DROP AUDIO UPLOAD */}
          <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 flex flex-col justify-between space-y-3 min-w-0">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-300 uppercase tracking-wider">
                Upload Consultation Audio File
              </span>
              <span className="text-[11px] text-slate-500 font-mono">.wav, .mp3, .m4a, .webm, .ogg</span>
            </div>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                if (consentGranted) setIsDraggingOver(true);
              }}
              onDragLeave={() => setIsDraggingOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDraggingOver(false);
                if (e.dataTransfer.files?.[0]) handleFileUpload(e.dataTransfer.files[0]);
              }}
              className={`border-2 border-dashed rounded-xl p-4 text-center transition-all ${
                isDraggingOver
                  ? "border-sky-500 bg-sky-950/20"
                  : "border-slate-800 hover:border-slate-700 bg-slate-900/40"
              }`}
            >
              <label htmlFor="audio-file-input" className="block w-full cursor-pointer">
                <input
                  id="audio-file-input"
                  type="file"
                  accept="audio/*,.wav,.mp3,.m4a,.webm,.ogg"
                  disabled={!consentGranted || isUploading}
                  onChange={(e) => {
                    if (e.target.files?.[0]) handleFileUpload(e.target.files[0]);
                  }}
                  className="hidden"
                />
                <Upload className="w-6 h-6 mx-auto mb-1.5 text-slate-400" />
                <p className="text-xs text-slate-200 font-medium">
                  {isUploading ? `Uploading audio (${uploadFileProgress}%)...` : "Drop consultation audio file here, or click to browse"}
                </p>
                <p className="text-[10px] text-slate-500 mt-1">
                  Validated by content header • Maximum 50MB
                </p>
              </label>
            </div>

            {uploadError && (
              <p className="text-[11px] text-red-400 bg-red-950/60 p-2 rounded-lg border border-red-900">
                {uploadError}
              </p>
            )}

            <p className="text-[11px] text-slate-500">
              Files are stored privately outside web root with cryptographic asset mapping.
            </p>
          </div>
        </div>

        {/* AUDIO PLAYBACK BAR FOR SAVED RECORDING */}
        {hasSavedAudio && audioUrl && (
          <div className="p-3.5 rounded-xl bg-slate-950 border border-sky-900/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <audio
                ref={audioElementRef}
                src={audioUrl}
                preload="metadata"
                onTimeUpdate={(e) => {
                  const curr = (e.target as HTMLAudioElement).currentTime;
                  setAudioCurrentTime(curr);
                  if (transcript?.segments && transcript.segments.length > 0) {
                    const activeSeg = transcript.segments.find((s) => curr >= s.start && curr <= s.end);
                    if (activeSeg) {
                      setActiveHighlightSegmentId(String(activeSeg.id));
                    }
                  }
                }}
                onLoadedMetadata={(e) => {
                  const d = (e.target as HTMLAudioElement).duration;
                  if (Number.isFinite(d) && d > 0) {
                    setAudioDuration(d);
                  }
                }}
                onDurationChange={(e) => {
                  const d = (e.target as HTMLAudioElement).duration;
                  if (Number.isFinite(d) && d > 0) {
                    setAudioDuration(d);
                  }
                }}
                onPlay={() => setIsPlayingAudio(true)}
                onPause={() => setIsPlayingAudio(false)}
                onEnded={() => {
                  setIsPlayingAudio(false);
                  setAudioCurrentTime(0);
                }}
                onError={(e) => {
                  console.error("Audio playback error:", e);
                  setIsPlayingAudio(false);
                }}
                className="hidden"
              />
              <button
                type="button"
                onClick={handleTogglePlayAudio}
                disabled={isLoadingAudio}
                className="w-8 h-8 rounded-full bg-sky-600 hover:bg-sky-500 text-white flex items-center justify-center shrink-0 shadow-md cursor-pointer disabled:opacity-60"
                aria-label={isPlayingAudio ? "Pause audio" : "Play audio"}
                title={isPlayingAudio ? "Pause Audio" : "Play Audio"}
              >
                {isLoadingAudio ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : isPlayingAudio ? (
                  <Pause className="w-4 h-4" />
                ) : (
                  <Play className="w-4 h-4 ml-0.5" />
                )}
              </button>

              <button
                type="button"
                onClick={handleReplayAudio}
                disabled={isLoadingAudio}
                title="Replay conversation audio from the beginning (00:00)"
                className="px-2.5 py-1.5 rounded-lg bg-sky-950 hover:bg-sky-900 border border-sky-800 text-sky-300 font-semibold text-xs flex items-center gap-1.5 shadow-sm transition-all cursor-pointer disabled:opacity-60"
                aria-label="Replay audio from beginning"
              >
                <RotateCcw className="w-3.5 h-3.5 text-sky-400" />
                <span>Replay</span>
              </button>

              <button
                type="button"
                onClick={() => handleSeekRelative(-10)}
                title="Rewind 10 seconds"
                className="px-2 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-300 text-[10px] font-mono border border-slate-700 cursor-pointer"
              >
                -10s
              </button>

              <button
                type="button"
                onClick={() => handleSeekRelative(10)}
                title="Forward 10 seconds"
                className="px-2 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-300 text-[10px] font-mono border border-slate-700 cursor-pointer"
              >
                +10s
              </button>

              <div className="flex items-center gap-1.5 font-mono text-[11px] text-slate-400 ml-1">
                <span>{formatTimer(Math.floor(audioCurrentTime))}</span>
                <span>/</span>
                <span>{formatTimer(Math.floor(audioDuration || 0))}</span>
              </div>
            </div>

            {/* Seek Bar */}
            <div className="flex-1 max-w-md mx-2">
              <input
                type="range"
                min={0}
                max={audioDuration || 100}
                value={audioCurrentTime}
                onChange={(e) => {
                  const t = Number(e.target.value);
                  setAudioCurrentTime(t);
                  if (audioElementRef.current) audioElementRef.current.currentTime = t;
                }}
                className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-sky-500"
              />
            </div>

            {/* Speed Control */}
            <div className="flex items-center gap-1.5 shrink-0">
              <span className="text-[11px] text-slate-400">Speed:</span>
              {[0.75, 1.0, 1.25, 1.5].map((speed) => (
                <button
                  key={speed}
                  type="button"
                  onClick={() => {
                    setPlaybackRate(speed);
                    if (audioElementRef.current) audioElementRef.current.playbackRate = speed;
                  }}
                  className={`px-2 py-0.5 rounded text-[10px] font-mono transition-all ${
                    playbackRate === speed
                      ? "bg-sky-600 text-white"
                      : "bg-slate-900 text-slate-400 hover:text-white"
                  }`}
                >
                  {speed}x
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Transcribe & Generate Clinical Note Trigger */}
        <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-slate-800">
          <div className="text-[11px] text-slate-400">
            {isTranscribing && (
              <span className="text-sky-400 font-medium animate-pulse flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" />
                {transcribeStage} ({transcribeProgress}%)
              </span>
            )}
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center gap-2 text-right">
            {!consentGranted ? (
              <span className="text-[11px] text-amber-400">Record consent first to transcribe</span>
            ) : !hasSavedAudio && (!transcript || !transcript.raw_text) ? (
              <span className="text-[11px] text-slate-400">Add a recording or upload a file first</span>
            ) : null}

            <button
              id="btn-transcribe"
              type="button"
              onClick={handleStartTranscription}
              disabled={!consentGranted || isTranscribing}
              aria-label="Transcribe & Generate Clinical Note"
              className={`px-5 py-2.5 rounded-xl text-xs font-bold shadow-lg flex items-center justify-center gap-2 transition-all min-h-[44px] ${
                consentGranted && !isTranscribing
                  ? "bg-gradient-to-r from-sky-500 to-teal-500 hover:from-sky-600 hover:to-teal-600 text-white shadow-sky-500/20 cursor-pointer"
                  : "bg-slate-800 text-slate-500 border border-slate-700/80 cursor-not-allowed opacity-60"
              }`}
            >
              <Sparkles className="w-4 h-4 shrink-0" />
              <span>
                {isTranscribing ? `Processing (${transcribeProgress}%)...` : "Transcribe & Generate Clinical Note"}
              </span>
            </button>
          </div>
        </div>
      </section>

      {/* LOWER PANELS: EQUAL HEIGHTS WITH INTERNAL SCROLLING */}
      <div className="grid grid-cols-1 min-[1100px]:grid-cols-2 gap-6 min-w-0">
        {/* LEFT PANE: TRANSCRIPT WITH TIMESTAMPS */}
        <section
          aria-label="Consultation Transcript"
          className="glass-panel rounded-2xl p-5 shadow-2xl border border-white/10 flex flex-col min-h-[560px] max-h-[700px] min-w-0 relative overflow-hidden"
        >
          <div className="flex flex-wrap items-center justify-between gap-2.5 pb-3 border-b border-white/[0.08] shrink-0">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <FileText className="w-4 h-4 text-cyan-400 shrink-0" />
              <h2 className="text-sm font-semibold text-white">Consultation Transcript</h2>
              {transcript?.version && (
                <span className="text-[10px] bg-slate-800 text-slate-300 px-2 py-0.5 rounded-full font-mono shrink-0">
                  Version {transcript.version}
                </span>
              )}
              <span className="text-[10px] font-mono text-slate-400">
                {transcriptSaveStatus === "saving" ? "• Saving..." : hasUnsavedTranscriptEdits ? "• Unsaved" : "• Saved"}
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0 overflow-x-auto no-scrollbar">
              {transcript && (
                <>
                  <button
                    type="button"
                    onClick={() => handleSummarizeWithLLM()}
                    disabled={isSummarizingLLM || !transcript?.raw_text}
                    title="Summarize consultation dialogue with LLM"
                    className="text-xs bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white px-2.5 py-1 rounded-lg font-medium flex items-center gap-1 cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    <Sparkles className={`w-3.5 h-3.5 ${isSummarizingLLM ? "animate-spin text-amber-300" : ""}`} />
                    <span>{isSummarizingLLM ? "Summarizing..." : "Summarize (LLM)"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleExportConversation}
                    disabled={isExportingConvo}
                    title="Export conversation and prompt to outputs folder"
                    className="text-xs text-emerald-400 hover:text-emerald-300 font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{isExportingConvo ? "Exporting..." : "Export File"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (isEditingTranscript) handleSaveTranscriptEdit();
                      else setIsEditingTranscript(true);
                    }}
                    className="text-xs text-sky-400 hover:text-sky-300 font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {isEditingTranscript ? (
                      <>
                        <Save className="w-3.5 h-3.5" />
                        <span>Save Amendment</span>
                      </>
                    ) : (
                      <>
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>Edit Transcript</span>
                      </>
                    )}
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Transcript Content Area: Internal Scrolling */}
          <div className="mt-4 flex-1 overflow-y-auto pr-1 space-y-3 min-w-0">
            {!transcript || !transcript.segments || transcript.segments.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center p-8 text-center text-slate-400 space-y-3">
                <div className="w-12 h-12 rounded-2xl bg-sky-950/60 border border-sky-800/80 flex items-center justify-center text-sky-400">
                  <Mic className="w-6 h-6" />
                </div>
                <div className="max-w-xs space-y-1">
                  <h3 className="text-sm font-semibold text-slate-200">No Transcript Recorded Yet</h3>
                  <p className="text-xs text-slate-400">
                    Record patient consent above, then start live audio recording or upload an audio consultation file.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const el = document.getElementById("consent-card");
                    if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
                  }}
                  className="mt-2 px-3 py-1.5 rounded-xl bg-sky-950 hover:bg-sky-900 border border-sky-800 text-sky-300 text-xs font-medium transition-colors cursor-pointer"
                >
                  Go to Consent & Recording
                </button>
              </div>
            ) : isEditingTranscript ? (
              <div className="space-y-2">
                <textarea
                  value={editedTranscriptText}
                  onChange={(e) => {
                    setEditedTranscriptText(e.target.value);
                    setHasUnsavedTranscriptEdits(true);
                    setTranscriptSaveStatus("unsaved");
                  }}
                  rows={16}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 text-xs text-slate-200 font-mono focus:outline-none focus:ring-1 focus:ring-sky-500"
                  aria-label="Edit consultation transcript"
                />
                <div className="flex items-center justify-between text-[11px] text-slate-400">
                  <span>Edits create a new immutable version upon saving.</span>
                  <button
                    type="button"
                    onClick={handleSaveTranscriptEdit}
                    className="px-3 py-1 rounded-lg bg-sky-600 text-white font-semibold text-xs cursor-pointer"
                  >
                    Save Changes
                  </button>
                </div>
              </div>
            ) : (
              transcript.segments.map((seg) => {
                const isHighlighted = activeHighlightSegmentId === String(seg.id);
                return (
                  <div
                    key={seg.id}
                    id={`transcript-${seg.id}`}
                    onClick={() => scrollToTranscriptSegment(String(seg.id))}
                    className={`p-3 rounded-xl border transition-all cursor-pointer ${
                      isHighlighted
                        ? "bg-sky-950/80 border-sky-500 shadow-md shadow-sky-500/20 ring-1 ring-sky-400"
                        : "bg-slate-950/60 border-slate-800 hover:border-slate-700"
                    }`}
                  >
                    <div className="flex items-center justify-between text-[11px] mb-1.5">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleToggleSegmentSpeaker(seg.id, seg.speaker);
                          }}
                          title="Click to toggle speaker role (Doctor ⇄ Patient)"
                          className={`font-semibold px-2 py-0.5 rounded text-[10px] uppercase tracking-wider flex items-center gap-1 border transition-all ${
                            seg.speaker?.toLowerCase() === "doctor"
                              ? "bg-sky-950/80 text-sky-400 border-sky-800 hover:bg-sky-900"
                              : "bg-teal-950/80 text-teal-400 border-teal-800 hover:bg-teal-900"
                          }`}
                        >
                          <span>⇄</span>
                          <span>{seg.speaker}</span>
                        </button>
                      </div>
                      <div className="flex items-center gap-2 text-slate-500 font-mono">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            scrollToTranscriptSegment(String(seg.id));
                          }}
                          className="hover:text-cyan-400 flex items-center gap-1 cursor-pointer transition-colors"
                          title="Click to seek audio to this exact spoken segment"
                        >
                          <Play className="w-2.5 h-2.5" />
                          <span>{seg.start}s - {seg.end}s</span>
                        </button>
                        <span className="text-[10px] text-slate-400">({Math.round(seg.confidence * 100)}% conf)</span>
                      </div>
                    </div>
                    <p className="text-xs text-slate-300 leading-relaxed">{seg.text}</p>
                  </div>
                );
              })
            )}
          </div>
        </section>

        {/* RIGHT PANE: STRUCTURED CLINICAL NOTE DRAFT & PRESCRIPTIONS */}
        <section
          aria-label="Structured Clinical Note and Prescriptions"
          className="glass-panel rounded-2xl p-5 shadow-2xl border border-white/10 flex flex-col min-h-[560px] max-h-[700px] min-w-0 relative overflow-hidden"
        >
          {/* Card Header Rebuilt as Two Rows */}
          <div className="space-y-3 pb-3 border-b border-white/[0.08] shrink-0">
            {/* ROW 1: Title (single line with tooltip) and Status Badge */}
            <div className="flex items-center justify-between gap-3 min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <Sparkles className="w-4 h-4 text-cyan-400 shrink-0" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-white truncate" title="Structured Note (SOAP) & Prescriptions">
                  Structured Note (SOAP) & Prescriptions
                </h2>
              </div>
              {/* Doctor-Approval Gate Indicator */}
              {clinicalNote ? (
                <DoctorApprovalLockIndicator
                  compact
                  status={clinicalNote.status === "approved" ? "approved" : "draft"}
                  version={clinicalNote.version}
                />
              ) : (
                <span
                  id="clinical-note-badge"
                  className="text-[10px] px-2.5 py-0.5 rounded-full bg-slate-800 text-slate-400 border border-slate-700 font-medium shrink-0"
                >
                  No note yet
                </span>
              )}
            </div>

            {/* ROW TOOLBAR: Responsive Wrapping Action Bar */}
            <div className="flex flex-wrap items-center gap-2 py-2.5 px-3 bg-[#060c1d]/90 border border-white/10 rounded-xl shadow-inner">
              <div className="shrink-0">
                <label htmlFor="specialty-template-select" className="sr-only">Specialty Template</label>
                <select
                  id="specialty-template-select"
                  value={selectedTemplate}
                  onChange={(e) => setSelectedTemplate(e.target.value)}
                  className="bg-[#0a1538] border border-white/15 text-slate-200 text-xs rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-1 focus:ring-cyan-500/50 cursor-pointer shadow-inner"
                  title="Specialty Clinical Note Template"
                >
                  <option value="gen_med">General Medicine (SOAP)</option>
                  <option value="cardiology">Cardiology</option>
                  <option value="pediatrics">Pediatrics</option>
                  <option value="ent">ENT</option>
                </select>
              </div>

              {clinicalNote && clinicalNote.status !== "approved" && (
                <button
                  type="button"
                  onClick={handleAcceptHighConfidence}
                  disabled={isAcceptingHighConf}
                  title="One-click Accept All High-Confidence Items (Alt+A)"
                  className="px-2.5 py-1.5 rounded-lg bg-sky-950/80 hover:bg-sky-900 border border-sky-700/60 text-sky-300 text-xs font-medium flex items-center gap-1.5 shrink-0 transition-all cursor-pointer whitespace-nowrap shadow-sm"
                >
                  <CheckCheck className="w-3.5 h-3.5 text-sky-400" />
                  <span>Accept High-Conf</span>
                </button>
              )}

              <div className="flex items-center gap-1.5 bg-[#0a1538] border border-white/15 rounded-lg px-2.5 py-1 shrink-0 shadow-inner">
                <Bot className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                <select
                  value={llmProvider}
                  onChange={(e) => setLlmProvider(e.target.value)}
                  className="bg-transparent text-slate-200 text-xs focus:outline-none cursor-pointer"
                  title="Select LLM Engine"
                >
                  {availableProviders.length > 0 ? (
                    availableProviders.map((p) => (
                      <option key={p.id} value={p.id} className="bg-[#0a1538] text-white">
                        {p.name} {p.is_configured ? "" : "(Needs Key)"}
                      </option>
                    ))
                  ) : (
                    <>
                      <option value="gemini" className="bg-[#0a1538] text-white">Gemini 2.0 Flash</option>
                      <option value="groq" className="bg-[#0a1538] text-white">Groq Llama 3.3</option>
                      <option value="openai" className="bg-[#0a1538] text-white">OpenAI GPT-4o-mini</option>
                      <option value="ollama" className="bg-[#0a1538] text-white">Ollama (Offline Local)</option>
                      <option value="mock" className="bg-[#0a1538] text-white">Offline Mock</option>
                    </>
                  )}
                </select>
              </div>

              <button
                id="btn-summarize-llm"
                type="button"
                onClick={() => handleSummarizeWithLLM()}
                disabled={isSummarizingLLM || !transcript || !transcript.raw_text}
                title="Summarize consultation dialogue and draft clinical note using LLM"
                className="px-3 py-1.5 rounded-lg bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 text-white text-xs font-semibold flex items-center gap-1.5 shadow-md shadow-violet-600/30 ring-1 ring-white/15 shrink-0 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
              >
                <Sparkles className={`w-3.5 h-3.5 ${isSummarizingLLM ? "animate-spin text-amber-300" : "text-cyan-200"}`} />
                <span>{isSummarizingLLM ? "Summarizing..." : "Summarize with LLM"}</span>
              </button>

              <button
                id="btn-examine-agent"
                type="button"
                onClick={handleExamineEncounterWithAgent}
                disabled={isExaminingAgent || !currentEncounter}
                title="Examine all encounter records (transcripts, SOAP note, prescriptions, and attached labs) with Dr. MediScribe Sentinel"
                className="px-3 py-1.5 rounded-lg bg-gradient-to-r from-indigo-950 to-purple-950 hover:from-indigo-900 hover:to-purple-900 border border-indigo-500/40 text-indigo-200 text-xs font-semibold flex items-center gap-1.5 shadow-md shadow-indigo-950/40 shrink-0 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
              >
                <Stethoscope className={`w-3.5 h-3.5 ${isExaminingAgent ? "animate-spin text-amber-300" : "text-indigo-400"}`} />
                <span>{isExaminingAgent ? "Examining..." : "Medical AI Examiner"}</span>
              </button>

              <button
                id="btn-patient-summary"
                type="button"
                onClick={() => openPatientSummaryModal("en")}
                disabled={!canExportOrSummarize}
                title={patientSummaryTooltip}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 shadow-md shrink-0 transition-all whitespace-nowrap ${
                  canExportOrSummarize
                    ? "bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-500 hover:to-emerald-500 text-white cursor-pointer shadow-teal-600/20"
                    : "bg-slate-800 text-slate-500 border border-slate-700/60 cursor-not-allowed opacity-60"
                }`}
              >
                <Languages className="w-3.5 h-3.5" />
                <span>Patient Summary</span>
              </button>

              <button
                id="btn-export-pdf"
                type="button"
                onClick={handleDownloadPDF}
                disabled={!canExportOrSummarize || isExportingPDF}
                title={exportPDFTooltip}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 shadow-md shrink-0 transition-all whitespace-nowrap ${
                  canExportOrSummarize
                    ? "bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer shadow-emerald-600/20"
                    : "bg-slate-800 text-slate-500 border border-slate-700/60 cursor-not-allowed opacity-60"
                }`}
              >
                <Download className="w-3.5 h-3.5" />
                <span>{isExportingPDF ? "Exporting..." : "Export PDF"}</span>
              </button>

              <button
                id="btn-export-fhir"
                type="button"
                onClick={handleExportFHIR}
                disabled={!currentEncounter || isExportingFHIR}
                title="Download HL7 FHIR R4 interoperable document bundle (Epic / Cerner compliant)"
                className="px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 bg-gradient-to-r from-blue-700 to-indigo-700 hover:from-blue-600 hover:to-indigo-600 text-white shadow-md shadow-blue-700/20 shrink-0 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
              >
                <FileCode className="w-3.5 h-3.5 text-indigo-200" />
                <span>{isExportingFHIR ? "Exporting..." : "FHIR R4"}</span>
              </button>

              <button
                id="btn-preview-fhir"
                type="button"
                onClick={handlePreviewFHIR}
                disabled={!currentEncounter || isExportingFHIR}
                title="Preview FHIR R4 JSON Bundle"
                className="px-2.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 bg-[#0a1538] hover:bg-white/[0.08] text-slate-200 border border-white/10 shrink-0 transition-all cursor-pointer whitespace-nowrap"
              >
                <Share2 className="w-3 h-3 text-cyan-400" />
                <span>JSON</span>
              </button>
            </div>
          </div>

          {/* Note Sections: Internal Scrolling with Collapsible Accordions */}
          <div className="mt-4 flex-1 overflow-y-auto pr-1 space-y-3 min-w-0 text-xs">
            {/* Clinical Dot-Phrase / Macro Quick Bar */}
            {doctorMacros.length > 0 && clinicalNote && clinicalNote.status !== "approved" && (
              <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-2 px-3 flex flex-wrap items-center gap-2 mb-2">
                <span className="text-[11px] font-bold text-amber-400 flex items-center gap-1">
                  <span>Clinical Dot-Phrases:</span>
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {doctorMacros.map((macro) => (
                    <button
                      key={macro.id}
                      type="button"
                      onClick={() => handleApplyMacro(macro)}
                      title={`Insert ${macro.title} into ${macro.target_section}`}
                      className="px-2 py-0.5 rounded-lg bg-slate-800 hover:bg-amber-950/60 hover:border-amber-700 border border-slate-700 text-slate-300 hover:text-amber-300 text-[11px] font-mono transition-colors cursor-pointer"
                    >
                      {macro.trigger} ({macro.title.split(" ")[0]})
                    </button>
                  ))}
                </div>
              </div>
            )}

            {!clinicalNote ? (
              <div className="h-full flex flex-col items-center justify-center p-8 text-center text-slate-400 space-y-2">
                <Sparkles className="w-8 h-8 text-slate-600 mx-auto mb-1" />
                <h3 className="text-sm font-semibold text-slate-300">No Clinical Note Yet</h3>
                <p className="text-xs text-slate-400 max-w-xs">
                  Generate transcription from consultation audio above to view the structured clinical draft.
                </p>
              </div>
            ) : (
              <>
                {/* Dr. MediScribe Sentinel Clinical Examination Card */}
                {agentReport && (
                  <div className="rounded-xl bg-gradient-to-r from-slate-900 via-indigo-950/30 to-slate-900 border border-indigo-700/60 p-4 space-y-3 shadow-md">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Stethoscope className="w-4 h-4 text-indigo-400" />
                        <span className="font-bold text-white text-xs">Dr. MediScribe Sentinel - Clinical Examination</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className={`text-[10px] uppercase font-bold px-2 py-0.5 rounded-full ${
                          agentReport.triage_level === "critical"
                            ? "bg-rose-500/20 text-rose-300 border border-rose-500/40"
                            : agentReport.triage_level === "urgent"
                            ? "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                            : "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                        }`}>
                          Triage: {agentReport.triage_level}
                        </span>
                        <span className="text-[10px] font-mono text-slate-400">
                          {agentReport.provider_info.provider}
                        </span>
                      </div>
                    </div>
                    <p className="text-slate-200 text-xs leading-relaxed">
                      {agentReport.executive_clinical_summary}
                    </p>
                    {agentReport.clinical_alerts.length > 0 && (
                      <div className="space-y-1.5 pt-2 border-t border-indigo-900/50">
                        <div className="text-[11px] font-bold text-rose-300 flex items-center gap-1">
                          <ShieldAlert className="w-3.5 h-3.5 text-rose-400" />
                          <span>Safety Alerts & Red Flags ({agentReport.clinical_alerts.length}):</span>
                        </div>
                        {agentReport.clinical_alerts.slice(0, 2).map((al, idx) => (
                          <div key={idx} className="bg-slate-950/80 rounded-lg p-2 text-[11px] border border-rose-500/20">
                            <span className="font-bold text-rose-300">{al.title}: </span>
                            <span className="text-slate-300">{al.description} </span>
                            <span className="text-amber-300 font-semibold">({al.recommended_action})</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Executive Consultation Narrative Summary Card */}
                {clinicalNote.summary_json?.conversation_summary && (
                  <div className="rounded-xl bg-gradient-to-r from-blue-950/40 via-indigo-950/30 to-slate-900 border border-blue-800/60 p-3.5 space-y-2 shadow-sm">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Bot className="w-4 h-4 text-blue-400" />
                        <span className="font-semibold text-blue-200">Executive Consultation Summary</span>
                      </div>
                      {clinicalNote.summary_json?.provider_info?.provider && (
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-blue-900/60 text-blue-300 border border-blue-700/60">
                          {clinicalNote.summary_json.provider_info.provider.toUpperCase()} {clinicalNote.summary_json.provider_info.model ? `• ${clinicalNote.summary_json.provider_info.model}` : ""}
                        </span>
                      )}
                    </div>
                    <p className="text-slate-200 leading-relaxed text-xs">
                      {clinicalNote.summary_json.conversation_summary}
                    </p>
                  </div>
                )}

                {/* Doctor Edit / Save / Amend Toolbar for All 7 Structured Sections */}
                {currentEncounter && (
                  <ConsultationIntelligencePanel encounterId={currentEncounter.id} />
                )}
                <StructuredNoteEditor
                  note={clinicalNote}
                  onSave={async (updates) => {
                    const updated = await api.updateClinicalNote(clinicalNote.id, updates);
                    setClinicalNote(updated);
                  }}
                />

                {/* 1. Chief Complaint Accordion */}
                <div className="rounded-xl bg-slate-950 border border-slate-800 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => toggleSection("chief_complaint")}
                    className="w-full p-3 flex items-center justify-between text-left hover:bg-slate-900/60 transition-colors"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {collapsedSections.chief_complaint ? <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" /> : <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />}
                      <span className="font-semibold text-slate-200 whitespace-nowrap">Chief complaint</span>
                      <span className="text-[10px] text-slate-500 font-mono shrink-0">(1 item)</span>
                    </div>
                    <span className="text-[10px] px-2 py-0.5 rounded bg-sky-950 text-sky-400 border border-sky-800 shrink-0 whitespace-nowrap">
                      Reported
                    </span>
                  </button>

                  {!collapsedSections.chief_complaint && (
                    <div className="px-3 pb-3 pt-1 border-t border-slate-800/60 space-y-1">
                      <p className="text-white font-medium leading-relaxed">
                        {clinicalNote.chief_complaint || "None documented"}
                      </p>
                      {renderCitationChips(clinicalNote.summary_json?.chief_complaint)}
                    </div>
                  )}
                </div>

                {/* 2. Symptoms / History of Present Illness Accordion */}
                <div className="rounded-xl bg-slate-950 border border-slate-800 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => toggleSection("history_of_present_illness")}
                    className="w-full p-3 flex items-center justify-between text-left hover:bg-slate-900/60 transition-colors"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {collapsedSections.history_of_present_illness ? <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" /> : <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />}
                      <span className="font-semibold text-slate-200 whitespace-nowrap">Symptoms (HPI)</span>
                      <span className="text-[10px] text-slate-500 font-mono shrink-0">(1 narrative)</span>
                    </div>
                    <span className="text-[10px] px-2 py-0.5 rounded bg-sky-950 text-sky-400 border border-sky-800 shrink-0 whitespace-nowrap">
                      Stated by patient
                    </span>
                  </button>

                  {!collapsedSections.history_of_present_illness && (
                    <div className="px-3 pb-3 pt-1 border-t border-slate-800/60 space-y-1">
                      <p className="text-slate-300 leading-relaxed">
                        {clinicalNote.history_of_present_illness || "None documented"}
                      </p>
                      {renderCitationChips(clinicalNote.summary_json?.history_of_present_illness)}
                    </div>
                  )}
                </div>

                {/* 2b. Medical History Accordion */}
                <div className="rounded-xl bg-slate-950 border border-slate-800 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => toggleSection("medical_history")}
                    className="w-full p-3 flex items-center justify-between text-left hover:bg-slate-900/60 transition-colors"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {collapsedSections.medical_history ? <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" /> : <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />}
                      <span className="font-semibold text-slate-200 whitespace-nowrap">Medical history</span>
                    </div>
                    <span className="text-[10px] px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700 shrink-0 whitespace-nowrap">
                      Background
                    </span>
                  </button>

                  {!collapsedSections.medical_history && (
                    <div className="px-3 pb-3 pt-1 border-t border-slate-800/60 space-y-1">
                      <p className="text-slate-300 leading-relaxed">
                        {clinicalNote.medical_history || "None documented"}
                      </p>
                      {renderCitationChips(clinicalNote.summary_json?.medical_history)}
                    </div>
                  )}
                </div>

                {/* 3. Allergies Accordion (Rule 2 Safety Badge) */}
                <div className="rounded-xl bg-slate-950 border border-amber-900/70 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => toggleSection("allergies")}
                    className="w-full p-3 flex items-center justify-between text-left hover:bg-slate-900/60 transition-colors"
                  >
                    <div className="flex items-center gap-2 text-amber-300 min-w-0">
                      {collapsedSections.allergies ? <ChevronRight className="w-4 h-4 text-amber-400 shrink-0" /> : <ChevronDown className="w-4 h-4 text-amber-400 shrink-0" />}
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      <span className="font-semibold whitespace-nowrap">Documented allergies</span>
                    </div>
                    <span className="text-[10px] px-2 py-0.5 rounded bg-amber-950 text-amber-400 border border-amber-800 font-mono shrink-0 whitespace-nowrap">
                      Reported, needs verification
                    </span>
                  </button>

                  {!collapsedSections.allergies && (
                    <div className="px-3 pb-3 pt-1 border-t border-amber-900/50 space-y-1">
                      <p className="text-amber-200 leading-relaxed">
                        {clinicalNote.allergies || "No allergies documented"}
                      </p>
                      {renderCitationChips(clinicalNote.summary_json?.allergies)}
                    </div>
                  )}
                </div>

                {/* 4. Physical Examination Accordion */}
                <div className="rounded-xl bg-slate-950 border border-slate-800 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => toggleSection("examination_findings")}
                    className="w-full p-3 flex items-center justify-between text-left hover:bg-slate-900/60 transition-colors"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {collapsedSections.examination_findings ? <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" /> : <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />}
                      <span className="font-semibold text-slate-200 whitespace-nowrap">Physical examination findings</span>
                    </div>
                    <span className="text-[10px] px-2 py-0.5 rounded bg-teal-950 text-teal-400 border border-teal-800 shrink-0 whitespace-nowrap">
                      Observed
                    </span>
                  </button>

                  {!collapsedSections.examination_findings && (
                    <div className="px-3 pb-3 pt-1 border-t border-slate-800/60 space-y-1">
                      <p className="text-slate-300 leading-relaxed">
                        {clinicalNote.examination_findings || "Normal findings / non-contributory"}
                      </p>
                      {renderCitationChips(clinicalNote.summary_json?.examination_findings)}
                    </div>
                  )}
                </div>

                {/* 5. Clinical Assessment & Plan Accordion */}
                <div className="rounded-xl bg-slate-950 border border-slate-800 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => toggleSection("assessment")}
                    className="w-full p-3 flex items-center justify-between text-left hover:bg-slate-900/60 transition-colors"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {collapsedSections.assessment ? <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" /> : <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />}
                      <span className="font-semibold text-slate-200 whitespace-nowrap">Clinical assessment & plan</span>
                    </div>
                    <span className="text-[10px] px-2 py-0.5 rounded bg-sky-950 text-sky-400 border border-sky-800 shrink-0 whitespace-nowrap">
                      Physician guidance
                    </span>
                  </button>

                  {!collapsedSections.assessment && (
                    <div className="px-3 pb-3 pt-1 border-t border-slate-800/60 space-y-2">
                      <div>
                        <strong className="text-slate-400 block text-[11px]">Assessment:</strong>
                        <p className="text-white font-medium">{clinicalNote.assessment || "Pending clinical review"}</p>
                      </div>
                      <div>
                        <strong className="text-slate-400 block text-[11px]">Treatment Plan:</strong>
                        <p className="text-slate-300">{clinicalNote.treatment_plan || "Supportive care as advised"}</p>
                      </div>
                      {renderCitationChips(clinicalNote.summary_json?.assessment)}
                    </div>
                  )}
                </div>

                {/* 5b. Follow-up Accordion */}
                <div className="rounded-xl bg-slate-950 border border-slate-800 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => toggleSection("follow_up")}
                    className="w-full p-3 flex items-center justify-between text-left hover:bg-slate-900/60 transition-colors"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {collapsedSections.follow_up ? <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" /> : <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />}
                      <span className="font-semibold text-slate-200 whitespace-nowrap">Follow-up</span>
                    </div>
                    <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-950 text-emerald-400 border border-emerald-800 shrink-0 whitespace-nowrap">
                      Next steps
                    </span>
                  </button>

                  {!collapsedSections.follow_up && (
                    <div className="px-3 pb-3 pt-1 border-t border-slate-800/60 space-y-1">
                      <p className="text-slate-300 leading-relaxed">
                        {clinicalNote.follow_up || "Follow up as advised by attending physician"}
                      </p>
                      {renderCitationChips(clinicalNote.summary_json?.follow_up)}
                    </div>
                  )}
                </div>

                {/* 6. Prescriptions Review */}
                <PrescriptionDraftToolbar
                  noteApproved={clinicalNote.status === "approved"}
                  isDrafting={isDraftingRx}
                  onDraftFromNote={async () => {
                    if (!currentEncounter) return;
                    setIsDraftingRx(true);
                    try {
                      const drafted = await api.draftPrescriptionFromApprovedNote(currentEncounter.id);
                      setPrescription(drafted);
                    } finally {
                      setIsDraftingRx(false);
                    }
                  }}
                />
                {prescription && (
                  <div className="rounded-xl bg-slate-950 border border-slate-800 overflow-hidden">
                    <button
                      type="button"
                      onClick={() => toggleSection("prescriptions")}
                      className="w-full p-3 flex items-center justify-between text-left hover:bg-slate-900/60 transition-colors"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        {collapsedSections.prescriptions ? <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" /> : <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />}
                        <Pill className="w-4 h-4 text-sky-400 shrink-0" />
                        <span className="font-semibold text-slate-200 whitespace-nowrap">Prescription orders</span>
                        <span className="text-[10px] text-slate-500 font-mono shrink-0">({prescription.items?.length || 0})</span>
                      </div>
                      <span className="text-[10px] uppercase font-mono px-2 py-0.5 rounded bg-slate-800 text-slate-400 shrink-0 whitespace-nowrap">
                        {prescription.status}
                      </span>
                    </button>

                    {!collapsedSections.prescriptions && (
                      <div className="px-3 pb-3 pt-1 border-t border-slate-800/60 space-y-2">
                        <PrescriptionSafetyWarnings prescription={prescription} />

                        {prescription.items.map((item) => (
                          <EditablePrescriptionItemCard
                            key={item.id}
                            item={item}
                            canEdit={prescription.status !== "approved"}
                            onSaveItem={async (itemId, updates) => {
                              await api.updatePrescriptionItem(itemId, updates);
                              if (currentEncounter) {
                                const refreshed = await api.getPrescriptions(currentEncounter.id);
                                if (refreshed.length > 0) setPrescription(refreshed[0]);
                              }
                            }}
                            renderCitations={renderCitationChips(item)}
                          />
                        ))}

                        {/* Drug-Drug Interactions (DDI) & Contraindications Alert Card */}
                        {prescription.interactions && prescription.interactions.length > 0 && (
                          <div className="mt-3 p-3 rounded-xl bg-slate-950 border border-red-500/50 space-y-2">
                            <div className="flex items-center gap-2 text-red-400 font-bold text-xs">
                              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
                              <span>Drug-Drug Interaction (DDI) Matrix</span>
                              <span className="px-2 py-0.5 rounded-full text-[10px] bg-red-950 text-red-300 border border-red-800">
                                {prescription.interactions.length} detected
                              </span>
                            </div>

                            <div className="space-y-2 pt-1">
                              {prescription.interactions.map((inter: any, idx: number) => {
                                const isContra = inter.severity === "CONTRAINDICATED";
                                const isMajor = inter.severity === "MAJOR";
                                return (
                                  <div
                                    key={idx}
                                    className={`p-2.5 rounded-lg border text-[11px] space-y-1 ${
                                      isContra
                                        ? "bg-red-950/70 border-red-700 text-red-200"
                                        : isMajor
                                        ? "bg-amber-950/70 border-amber-700 text-amber-200"
                                        : "bg-yellow-950/40 border-yellow-800 text-yellow-200"
                                    }`}
                                  >
                                    <div className="flex items-center justify-between font-bold">
                                      <span>{inter.title} ({inter.drug_a} + {inter.drug_b})</span>
                                      <span className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold uppercase ${
                                        isContra ? "bg-red-600 text-white" : "bg-amber-600 text-white"
                                      }`}>
                                        {inter.severity}
                                      </span>
                                    </div>
                                    <p className="text-[10px] opacity-90"><strong>Mechanism:</strong> {inter.mechanism}</p>
                                    <p className="text-[10px] opacity-90"><strong>Clinical Advice:</strong> {inter.actionable_guidance}</p>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {prescription.status !== "approved" && (
                          <button
                            type="button"
                            onClick={handleApprovePrescription}
                            disabled={isApprovingRx}
                            className="w-full mt-2 py-2 px-3 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                          >
                            <Lock className="w-3.5 h-3.5" />
                            <span>Sign & Approve Prescription Orders</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* AUTOMATED ICD-10 & AMA CPT BILLING CODE SUGGESTER PANEL */}
                {clinicalNote && (
                  <div className="p-3.5 rounded-xl bg-slate-950 border border-indigo-900/60 space-y-3">
                    <div className="flex items-center justify-between pb-2 border-b border-slate-800">
                      <div className="flex items-center gap-2">
                        <span className="p-1.5 bg-indigo-500/20 text-indigo-400 rounded-lg">
                          <FileCode className="w-4 h-4" />
                        </span>
                        <div>
                          <h4 className="text-xs font-bold text-white flex items-center gap-2">
                            <span>Clinical Billing & Coding (ICD-10 & AMA CPT)</span>
                            {billingData?.is_confirmed ? (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-emerald-950 text-emerald-300 border border-emerald-800 flex items-center gap-1">
                                <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                                Confirmed & Signed Off
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-indigo-950 text-indigo-300 border border-indigo-800">
                                AI Suggested Draft
                              </span>
                            )}
                          </h4>
                          <p className="text-[10px] text-slate-400">
                            AMA 2023 Medical Decision Making (MDM) scoring & ICD-10 diagnostic coding
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => fetchBillingData()}
                        disabled={isLoadingBilling}
                        className="p-1 text-slate-400 hover:text-white rounded hover:bg-slate-800 text-[10px] flex items-center gap-1 cursor-pointer"
                        title="Re-run billing analysis"
                      >
                        <RefreshCw className={`w-3 h-3 ${isLoadingBilling ? "animate-spin text-indigo-400" : ""}`} />
                        <span>Recalculate</span>
                      </button>
                    </div>

                    {billingData?.analysis ? (
                      <div className="space-y-3">
                        {/* CPT E&M Code Suggestion Box */}
                        <div className="p-3 rounded-lg bg-indigo-950/40 border border-indigo-800/80 space-y-2">
                          <div className="flex items-center justify-between">
                            <div>
                              <span className="text-[10px] uppercase font-mono font-bold text-indigo-300 block">
                                Suggested E&M Outpatient CPT Code
                              </span>
                              <div className="flex items-baseline gap-2 mt-0.5">
                                <span className="text-base font-black font-mono text-white">
                                  CPT {billingData.analysis.cpt_suggestion.cpt_code}
                                </span>
                                <span className="text-xs text-indigo-200 font-semibold">
                                  {billingData.analysis.cpt_suggestion.overall_complexity} Complexity MDM
                                </span>
                              </div>
                            </div>
                            <div className="text-right">
                              <span className="px-2 py-0.5 rounded font-mono font-bold text-[10px] bg-indigo-600 text-white block">
                                RVU: {billingData.analysis.cpt_suggestion.estimated_rvu}
                              </span>
                              <span className="text-[10px] text-slate-400 font-mono mt-0.5 block">
                                ~{billingData.analysis.cpt_suggestion.typical_time_minutes} min visit
                              </span>
                            </div>
                          </div>

                          {/* 3-Pillar MDM Scoring Breakdown */}
                          <div className="grid grid-cols-3 gap-2 pt-1 border-t border-indigo-900/60 text-[10px]">
                            <div className="p-1.5 rounded bg-slate-900/60 border border-slate-800">
                              <span className="text-slate-400 block font-semibold">1. Problems:</span>
                              <span className="font-bold text-slate-200">{billingData.analysis.cpt_suggestion.problems_score.level}</span>
                            </div>
                            <div className="p-1.5 rounded bg-slate-900/60 border border-slate-800">
                              <span className="text-slate-400 block font-semibold">2. Data Reviewed:</span>
                              <span className="font-bold text-slate-200">{billingData.analysis.cpt_suggestion.data_score.level}</span>
                            </div>
                            <div className="p-1.5 rounded bg-slate-900/60 border border-slate-800">
                              <span className="text-slate-400 block font-semibold">3. Clinical Risk:</span>
                              <span className="font-bold text-slate-200">{billingData.analysis.cpt_suggestion.risk_score.level}</span>
                            </div>
                          </div>
                        </div>

                        {/* Suggested ICD-10 Diagnostic Codes */}
                        <div className="space-y-1.5">
                          <span className="text-[10px] uppercase font-mono font-bold text-slate-400 block">
                            Suggested ICD-10-CM Diagnostic Codes
                          </span>
                          <div className="space-y-1">
                            {billingData.analysis.icd10_suggestions.map((icd) => {
                              const isChecked = selectedIcd10Codes.some((c) => c.code === icd.code);
                              return (
                                <label
                                  key={icd.code}
                                  className={`flex items-start gap-2 p-2 rounded-lg border text-[11px] transition-colors cursor-pointer ${
                                    isChecked
                                      ? "bg-slate-900 border-indigo-500/60 text-slate-200"
                                      : "bg-slate-950 border-slate-800 text-slate-400 hover:border-slate-700"
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={isChecked}
                                    onChange={(e) => {
                                      if (e.target.checked) {
                                        setSelectedIcd10Codes((prev) => [...prev, icd]);
                                      } else {
                                        setSelectedIcd10Codes((prev) => prev.filter((c) => c.code !== icd.code));
                                      }
                                    }}
                                    className="mt-0.5 rounded text-indigo-600 focus:ring-indigo-500"
                                  />
                                  <div className="flex-1 min-w-0">
                                    <div className="flex items-center justify-between">
                                      <span className="font-bold font-mono text-white">{icd.code}</span>
                                      <span className="text-[9px] font-mono text-indigo-300">
                                        {Math.round(icd.confidence * 100)}% match ({icd.matched_text})
                                      </span>
                                    </div>
                                    <p className="text-[10px] text-slate-300 truncate" title={icd.description}>
                                      {icd.description}
                                    </p>
                                  </div>
                                </label>
                              );
                            })}
                          </div>
                        </div>

                        {/* Confirmation Sign-Off Button */}
                        {!billingData.is_confirmed && (
                          <button
                            type="button"
                            onClick={handleConfirmBilling}
                            disabled={isConfirmingBilling}
                            className="w-full py-2 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                          >
                            <CheckCheck className="w-3.5 h-3.5" />
                            <span>{isConfirmingBilling ? "Saving..." : "Confirm & Sign Off Billing Codes"}</span>
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="py-4 text-center text-slate-500 text-[11px]">
                        Click Recalculate to generate compliant ICD-10 & CPT coding for this consultation.
                      </div>
                    )}
                  </div>
                )}

                {/* Doctor-Approval Cryptographic Lock Indicator & Approval Action */}
                <div className="pt-3 space-y-3">
                  <DoctorApprovalLockIndicator
                    status={clinicalNote.status === "approved" ? "approved" : "draft"}
                    version={clinicalNote.version}
                    sha256Hash={clinicalNote.integrity_hash || clinicalNote.id}
                    signerName="Attending Physician"
                    timestamp={clinicalNote.approved_at || clinicalNote.created_at}
                  />

                  {clinicalNote.status !== "approved" && (
                    <div>
                      <button
                        id="btn-approve-note"
                        type="button"
                        onClick={handleApproveNote}
                        disabled={isApprovingNote}
                        className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-lg shadow-emerald-600/20 flex items-center justify-center gap-2 transition-all cursor-pointer min-h-[44px]"
                      >
                        <ShieldCheck className="w-4 h-4" />
                        <span>{isApprovingNote ? "Signing & Locking..." : "Approve & Lock Clinical Note"}</span>
                      </button>
                      <p className="text-[11px] text-slate-500 text-center mt-1.5">
                        Doctor approval required before official PDF generation.
                      </p>
                    </div>
                  )}
                </div>
              </>
            )}
            </div>
          </section>
        </div>
      </div>
    </div>

      {/* PATIENT SUMMARY MODAL */}
      {showSummaryModal && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-2xl w-full p-6 shadow-2xl space-y-4 max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <div className="flex items-center gap-2">
                <Languages className="w-5 h-5 text-teal-400" />
                <h3 className="text-base font-bold text-white">Patient Summary & Medicine Schedule</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowSummaryModal(false)}
                className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 transition-colors"
                aria-label="Close patient summary modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Disclaimer Banner */}
            <div className="bg-amber-950/60 border border-amber-800 rounded-xl p-3 text-xs text-amber-300 flex items-center gap-2.5">
              <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" />
              <div>
                <strong className="font-semibold uppercase tracking-wider text-[11px] block">For Doctor Review Before Sharing</strong>
                <span className="text-amber-200/80 text-[11px]">
                  Generated strictly from doctor-approved record fields. Must be audited before patient delivery.
                </span>
              </div>
            </div>

            {/* Language Selector */}
            <div className="flex items-center gap-2 bg-slate-950 p-1.5 rounded-xl border border-slate-800">
              <span className="text-[11px] font-medium text-slate-400 px-2">Language:</span>
              {[
                { code: "en", label: "English" },
                { code: "hi", label: "Hindi (हिंदी)" },
                { code: "kn", label: "Kannada (ಕನ್ನಡ)" },
              ].map((lang) => (
                <button
                  key={lang.code}
                  type="button"
                  onClick={() => openPatientSummaryModal(lang.code)}
                  className={`text-xs px-3 py-1 rounded-lg font-medium transition-all ${
                    summaryLanguage === lang.code ? "bg-teal-600 text-white shadow-sm" : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {lang.label}
                </button>
              ))}
            </div>

            {/* Audio Text-to-Speech Player for Accessibility */}
            {patientSummaryData && (
              <div className="flex items-center justify-between p-2.5 bg-teal-950/40 border border-teal-800/80 rounded-xl text-xs">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const textToRead = `${patientSummaryData.plain_language_summary}. ${patientSummaryData.instructions || ""}`;
                      handleToggleTTS(textToRead);
                    }}
                    className={`px-3 py-1.5 rounded-lg font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                      isSpeakingTTS
                        ? "bg-rose-600 hover:bg-rose-500 text-white animate-pulse"
                        : "bg-teal-600 hover:bg-teal-500 text-white"
                    }`}
                  >
                    {isSpeakingTTS ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                    <span>{isSpeakingTTS ? "Stop Voice Readout" : "Listen Aloud (TTS)"}</span>
                  </button>

                  <span className="text-[11px] text-teal-300">
                    {isSpeakingTTS ? "Playing voice instructions aloud..." : "Accessible audio for elderly & low-literacy patients"}
                  </span>
                </div>

                <div className="flex items-center gap-1 text-[11px] text-slate-300">
                  <span className="text-slate-400">Speed:</span>
                  {[0.8, 1.0, 1.25].map((spd) => (
                    <button
                      key={spd}
                      type="button"
                      onClick={() => setTtsSpeed(spd)}
                      className={`px-1.5 py-0.5 rounded text-[10px] font-mono cursor-pointer ${
                        ttsSpeed === spd ? "bg-teal-600 text-white" : "bg-slate-800 text-slate-400 hover:text-white"
                      }`}
                    >
                      {spd}x
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Modal Body */}
            <div className="overflow-y-auto flex-1 space-y-4 pr-1 text-xs">
              {isLoadingSummary ? (
                <div className="py-16 text-center text-slate-400 flex flex-col items-center justify-center gap-2">
                  <div className="w-6 h-6 border-2 border-teal-500 border-t-transparent rounded-full animate-spin" />
                  <span>Translating and compiling plain-language summary...</span>
                </div>
              ) : patientSummaryData ? (
                <>
                  <div className="bg-slate-950/60 border border-slate-800/80 rounded-xl p-4 space-y-2">
                    <h4 className="text-xs font-semibold text-teal-400 uppercase tracking-wider">
                      Consultation Overview
                    </h4>
                    <p className="text-slate-200 leading-relaxed text-xs">
                      {patientSummaryData.plain_language_summary}
                    </p>
                  </div>

                  {/* Medicine Schedule Table */}
                  <div className="bg-slate-950/60 border border-slate-800/80 rounded-xl p-4 space-y-3">
                    <h4 className="text-xs font-semibold text-teal-400 uppercase tracking-wider">
                      Medicine Schedule
                    </h4>
                    {patientSummaryData.medicine_schedule && patientSummaryData.medicine_schedule.length > 0 ? (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs border-collapse">
                          <thead>
                            <tr className="border-b border-slate-800 text-slate-400 text-[11px]">
                              <th className="py-1.5 px-2">Medicine</th>
                              <th className="py-1.5 px-2">Dosage</th>
                              <th className="py-1.5 px-2">Schedule</th>
                              <th className="py-1.5 px-2">Duration</th>
                              <th className="py-1.5 px-2">Instructions</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-800/60 text-slate-300">
                            {patientSummaryData.medicine_schedule.map((med: any, i: number) => (
                              <tr key={i} className="hover:bg-slate-900/50">
                                <td className="py-2 px-2 font-semibold text-white">{med.medication}</td>
                                <td className="py-2 px-2 font-mono text-teal-300">{med.dose_strength}</td>
                                <td className="py-2 px-2">{med.timing_frequency}</td>
                                <td className="py-2 px-2 text-slate-400">{med.duration}</td>
                                <td className="py-2 px-2 text-slate-300">{med.instructions}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <p className="text-slate-500 italic text-xs">No approved medications to schedule.</p>
                    )}
                  </div>

                  {/* Follow-up */}
                  <div className="bg-slate-950/60 border border-slate-800/80 rounded-xl p-4 space-y-2">
                    <h4 className="text-xs font-semibold text-teal-400 uppercase tracking-wider">
                      Follow-up & Instructions
                    </h4>
                    <p className="text-slate-200 leading-relaxed text-xs">
                      {patientSummaryData.follow_up_instructions || "Follow-up as advised by your physician."}
                    </p>
                  </div>

                  {reminderMessage && (
                    <div className="bg-emerald-950/60 border border-emerald-800 rounded-xl p-3 text-xs text-emerald-300 flex items-center gap-2">
                      <CheckCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                      <span>{reminderMessage}</span>
                    </div>
                  )}
                </>
              ) : null}
            </div>

            {/* Footer Actions */}
            <div className="pt-3 border-t border-slate-800 flex items-center justify-between">
              <button
                type="button"
                onClick={handleCreateReminders}
                className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-teal-300 border border-slate-700 text-xs font-semibold flex items-center gap-2 transition-all cursor-pointer"
              >
                <CalendarPlus className="w-4 h-4 text-teal-400" />
                <span>Create Follow-up Reminders</span>
              </button>
              <button
                type="button"
                onClick={() => setShowSummaryModal(false)}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold transition-all cursor-pointer"
              >
                Close (Esc)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* HL7 FHIR R4 JSON BUNDLE PREVIEW MODAL */}
      {showFhirModal && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-indigo-700/60 rounded-2xl max-w-3xl w-full p-6 shadow-2xl space-y-4 max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <div className="flex items-center gap-2">
                <FileCode className="w-5 h-5 text-indigo-400" />
                <h3 className="text-base font-bold text-white">HL7 FHIR Release 4 Document Bundle Preview</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowFhirModal(false)}
                className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="bg-indigo-950/40 border border-indigo-800/80 rounded-xl p-3 text-xs text-indigo-200">
              <p>
                Standard FHIR R4 document bundle containing Composition (SOAP progress note), Patient, Practitioner, Encounter, Condition (ICD-10-CM), MedicationRequest, and Observation resources. Interoperable with Epic Systems, Cerner / Oracle Health, and OpenMRS.
              </p>
            </div>

            <pre className="flex-1 overflow-y-auto bg-slate-950 p-4 rounded-xl border border-slate-800 text-[11px] font-mono text-emerald-300 leading-relaxed max-h-[460px]">
              {fhirPreviewJson}
            </pre>

            <div className="pt-3 border-t border-slate-800 flex items-center justify-between">
              <button
                type="button"
                onClick={() => {
                  if (fhirPreviewJson) {
                    navigator.clipboard.writeText(fhirPreviewJson);
                    alert("FHIR R4 JSON copied to clipboard!");
                  }
                }}
                className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-indigo-300 border border-slate-700 text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer"
              >
                <Copy className="w-4 h-4 text-indigo-400" />
                <span>Copy JSON Bundle</span>
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleExportFHIR}
                  className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center gap-1.5 shadow-md transition-all cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>Download .json</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowFhirModal(false)}
                  className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold transition-all cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* CONSULTATION & CONVERSATION HISTORY MODAL */}
      {showHistoryModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="history-modal-title"
          className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4 sm:p-6 overflow-y-auto"
        >
          {/* Hidden audio element for history modal playback */}
          <audio
            ref={historyAudioRef}
            preload="metadata"
            onTimeUpdate={(e) => setHistoryAudioCurrentTime((e.target as HTMLAudioElement).currentTime)}
            onLoadedMetadata={(e) => {
              const d = (e.target as HTMLAudioElement).duration;
              if (Number.isFinite(d) && d > 0) {
                setHistoryAudioDuration(d);
              }
            }}
            onDurationChange={(e) => {
              const d = (e.target as HTMLAudioElement).duration;
              if (Number.isFinite(d) && d > 0) {
                setHistoryAudioDuration(d);
              }
            }}
            onPlay={() => setIsHistoryPlaying(true)}
            onPause={() => setIsHistoryPlaying(false)}
            onEnded={() => {
              setIsHistoryPlaying(false);
              setHistoryAudioCurrentTime(0);
            }}
            onError={(e) => {
              console.error("History audio element error:", e);
              setIsHistoryPlaying(false);
            }}
            className="hidden"
          />

          <div className="bg-slate-900 border border-purple-500/30 rounded-2xl max-w-4xl w-full max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
            {/* Header */}
            <div className="p-4 sm:p-5 border-b border-slate-800 flex items-center justify-between bg-slate-950/60">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-purple-950 border border-purple-700/80 flex items-center justify-center shrink-0">
                  <History className="w-5 h-5 text-purple-400" />
                </div>
                <div>
                  <h3 id="history-modal-title" className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
                    <span>Consultation & Conversation History</span>
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-purple-900/60 text-purple-300 border border-purple-700/60">
                      Hear & See Previous Consultations
                    </span>
                  </h3>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Listen to past audio recordings, inspect spoken transcripts, and review clinical summaries.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  historyAudioRef.current?.pause();
                  setIsHistoryPlaying(false);
                  setShowHistoryModal(false);
                }}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
                aria-label="Close History Modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Filter and Search Bar */}
            <div className="p-3.5 border-b border-slate-800 bg-slate-950/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setHistoryPatientFilter("current");
                    fetchConsultationHistory("current");
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                    historyPatientFilter === "current"
                      ? "bg-purple-600 text-white shadow-md shadow-purple-600/20"
                      : "bg-slate-800 text-slate-400 hover:text-white"
                  }`}
                >
                  Current Patient ({selectedPatient ? `${selectedPatient.first_name}` : "Selected"})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setHistoryPatientFilter("all");
                    fetchConsultationHistory("all");
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                    historyPatientFilter === "all"
                      ? "bg-purple-600 text-white shadow-md shadow-purple-600/20"
                      : "bg-slate-800 text-slate-400 hover:text-white"
                  }`}
                >
                  All Patients
                </button>
              </div>

              <div className="relative flex-1 max-w-sm">
                <input
                  type="text"
                  value={historySearchTerm}
                  onChange={(e) => setHistorySearchTerm(e.target.value)}
                  placeholder="Filter by diagnosis, symptom, or date..."
                  className="w-full bg-slate-900 border border-slate-800 rounded-xl px-3 py-1.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-purple-500"
                />
              </div>
            </div>

            {/* Scrollable History List */}
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {isLoadingHistory ? (
                <div className="p-12 text-center space-y-3">
                  <div className="w-8 h-8 border-2 border-purple-500/30 border-t-purple-500 rounded-full animate-spin mx-auto" />
                  <p className="text-xs text-slate-400">Loading consultation recordings and clinical summaries...</p>
                </div>
              ) : historyList.length === 0 ? (
                <div className="p-12 text-center text-slate-400 space-y-2">
                  <History className="w-8 h-8 text-slate-600 mx-auto" />
                  <p className="text-xs">No previous consultations found for this selection.</p>
                </div>
              ) : (
                historyList
                  .filter((item) => {
                    if (!historySearchTerm.trim()) return true;
                    const term = historySearchTerm.toLowerCase();
                    return (
                      item.patient_name.toLowerCase().includes(term) ||
                      (item.chief_complaint || "").toLowerCase().includes(term) ||
                      (item.assessment || "").toLowerCase().includes(term) ||
                      (item.conversation_summary || "").toLowerCase().includes(term) ||
                      item.encounter_date.toLowerCase().includes(term)
                    );
                  })
                  .map((item) => {
                    const isPlayingThis = historyPlayingEncounterId === item.encounter_id && isHistoryPlaying;
                    const isExpanded = historyExpandedNoteId === item.encounter_id;

                    return (
                      <div
                        key={item.encounter_id}
                        className="p-4 rounded-xl bg-slate-950 border border-slate-800 hover:border-slate-700 transition-all space-y-3"
                      >
                        {/* Top Row: Date, Patient, Status, Load Button */}
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-2 border-b border-slate-800/80">
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-bold text-white">
                                {new Date(item.encounter_date).toLocaleDateString(undefined, {
                                  year: "numeric",
                                  month: "short",
                                  day: "numeric",
                                  hour: "2-digit",
                                  minute: "2-digit",
                                })}
                              </span>
                              <span className={`text-[10px] px-2 py-0.5 rounded-full font-semibold uppercase ${
                                item.note_status === "approved" || item.status === "completed"
                                  ? "bg-emerald-950 text-emerald-300 border border-emerald-800"
                                  : "bg-amber-950 text-amber-300 border border-amber-800"
                              }`}>
                                {item.note_status === "approved" ? "Approved Note" : item.status}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-400 mt-0.5">
                              Patient: <strong className="text-slate-300">{item.patient_name}</strong> ({item.mrn}) • Doctor: {item.doctor_name}
                            </p>
                          </div>

                          <button
                            type="button"
                            onClick={() => handleLoadHistoricalEncounter(item.encounter_id)}
                            className="px-3 py-1.5 rounded-lg bg-sky-950 hover:bg-sky-900 border border-sky-800 text-sky-300 text-xs font-semibold flex items-center gap-1.5 transition-all self-start sm:self-auto cursor-pointer"
                            title="Load this consultation into the active Consultation Room"
                          >
                            <span>Open in Room</span>
                            <ChevronRight className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        {/* HEAR: Audio Player & Replay Controls */}
                        <div className="bg-slate-900/90 rounded-xl p-3 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="flex items-center gap-2.5">
                            <Volume2 className="w-4 h-4 text-sky-400 shrink-0" />
                            <span className="text-xs font-semibold text-slate-200">Consultation Audio:</span>

                            {item.has_audio ? (
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => handleToggleHistoryAudio(item.encounter_id, item.duration_seconds || undefined)}
                                  disabled={historyAudioLoadingId === item.encounter_id}
                                  className="px-3 py-1 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-semibold text-xs flex items-center gap-1.5 shadow-sm transition-all cursor-pointer disabled:opacity-60"
                                >
                                  {historyAudioLoadingId === item.encounter_id ? (
                                    <>
                                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                      <span>Loading...</span>
                                    </>
                                  ) : isPlayingThis ? (
                                    <>
                                      <Pause className="w-3.5 h-3.5" />
                                      <span>Pause</span>
                                    </>
                                  ) : (
                                    <>
                                      <Play className="w-3.5 h-3.5 ml-0.5" />
                                      <span>Hear Conversation</span>
                                    </>
                                  )}
                                </button>

                                <button
                                  type="button"
                                  onClick={() => handleReplayHistoryAudio(item.encounter_id, item.duration_seconds || undefined)}
                                  disabled={historyAudioLoadingId === item.encounter_id}
                                  title="Replay conversation audio from the beginning (00:00)"
                                  className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-sky-300 border border-slate-700 text-xs font-medium flex items-center gap-1 transition-all cursor-pointer disabled:opacity-60"
                                >
                                  <RotateCcw className="w-3.5 h-3.5 text-sky-400" />
                                  <span>Replay</span>
                                </button>
                              </div>
                            ) : (
                              <span className="text-[11px] text-slate-500 italic">No audio recorded for this visit</span>
                            )}
                          </div>

                          {item.has_audio && isPlayingThis && (
                            <div className="flex items-center gap-2 flex-1 max-w-sm">
                              <input
                                type="range"
                                min={0}
                                max={historyAudioDuration || item.duration_seconds || 100}
                                value={historyAudioCurrentTime}
                                onChange={(e) => {
                                  const t = Number(e.target.value);
                                  setHistoryAudioCurrentTime(t);
                                  if (historyAudioRef.current) historyAudioRef.current.currentTime = t;
                                }}
                                className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-sky-500"
                              />
                              <span className="font-mono text-[10px] text-slate-400 whitespace-nowrap">
                                {formatTimer(Math.floor(historyAudioCurrentTime))} / {formatTimer(Math.floor(historyAudioDuration || item.duration_seconds || 0))}
                              </span>
                              <div className="flex items-center gap-1 shrink-0 ml-1">
                                {[1.0, 1.25, 1.5].map((spd) => (
                                  <button
                                    key={spd}
                                    type="button"
                                    onClick={() => {
                                      setHistoryPlaybackRate(spd);
                                      if (historyAudioRef.current) historyAudioRef.current.playbackRate = spd;
                                    }}
                                    className={`px-1.5 py-0.5 rounded text-[10px] font-mono cursor-pointer ${
                                      historyPlaybackRate === spd
                                        ? "bg-purple-600 text-white font-bold"
                                        : "bg-slate-800 text-slate-400 hover:text-white"
                                    }`}
                                  >
                                    {spd}x
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}

                          {item.duration_seconds && !isPlayingThis && (
                            <span className="font-mono text-[11px] text-slate-400 shrink-0">
                              Duration: ~{Math.round(item.duration_seconds)}s
                            </span>
                          )}
                        </div>

                        {/* SEE: Executive Summary */}
                        {item.conversation_summary && (
                          <div className="rounded-xl bg-gradient-to-r from-blue-950/40 via-indigo-950/20 to-slate-900 border border-blue-900/50 p-3 space-y-1.5">
                            <div className="flex items-center gap-1.5 text-xs font-semibold text-blue-300">
                              <Bot className="w-3.5 h-3.5 text-blue-400" />
                              <span>Executive Consultation Summary</span>
                            </div>
                            <p className="text-xs text-slate-200 leading-relaxed">
                              {item.conversation_summary}
                            </p>
                          </div>
                        )}

                        {/* Collapsible Details: Transcript / SOAP / Prescriptions */}
                        <div className="pt-1">
                          <button
                            type="button"
                            onClick={() => setHistoryExpandedNoteId(isExpanded ? null : item.encounter_id)}
                            className="text-xs text-sky-400 hover:text-sky-300 font-medium flex items-center gap-1 cursor-pointer"
                          >
                            <span>{isExpanded ? "Hide Details" : "See Full Transcript & Clinical Details"}</span>
                            {isExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                          </button>

                          {isExpanded && (
                            <div className="mt-2.5 p-3 rounded-xl bg-slate-900/80 border border-slate-800 space-y-3">
                              {/* Sub tabs */}
                              <div className="flex items-center gap-2 border-b border-slate-800 pb-2">
                                <button
                                  type="button"
                                  onClick={() => setHistoryExpandedTab("summary")}
                                  className={`px-2.5 py-1 rounded-lg text-xs font-medium cursor-pointer ${
                                    historyExpandedTab === "summary" ? "bg-sky-600 text-white" : "text-slate-400 hover:text-white"
                                  }`}
                                >
                                  SOAP Note
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setHistoryExpandedTab("transcript")}
                                  className={`px-2.5 py-1 rounded-lg text-xs font-medium cursor-pointer ${
                                    historyExpandedTab === "transcript" ? "bg-sky-600 text-white" : "text-slate-400 hover:text-white"
                                  }`}
                                >
                                  Dialogue Transcript
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setHistoryExpandedTab("prescriptions")}
                                  className={`px-2.5 py-1 rounded-lg text-xs font-medium cursor-pointer ${
                                    historyExpandedTab === "prescriptions" ? "bg-sky-600 text-white" : "text-slate-400 hover:text-white"
                                  }`}
                                >
                                  Prescriptions ({item.prescriptions.length})
                                </button>
                              </div>

                              {historyExpandedTab === "summary" && (
                                <div className="space-y-2 text-xs">
                                  {item.chief_complaint && (
                                    <div>
                                      <span className="font-semibold text-slate-300">Chief Complaint: </span>
                                      <span className="text-slate-200">{item.chief_complaint}</span>
                                    </div>
                                  )}
                                  {item.history_of_present_illness && (
                                    <div>
                                      <span className="font-semibold text-slate-300">HPI: </span>
                                      <span className="text-slate-200">{item.history_of_present_illness}</span>
                                    </div>
                                  )}
                                  {item.assessment && (
                                    <div>
                                      <span className="font-semibold text-slate-300">Assessment: </span>
                                      <span className="text-slate-200">{item.assessment}</span>
                                    </div>
                                  )}
                                  {item.treatment_plan && (
                                    <div>
                                      <span className="font-semibold text-slate-300">Plan: </span>
                                      <span className="text-slate-200">{item.treatment_plan}</span>
                                    </div>
                                  )}
                                </div>
                              )}

                              {historyExpandedTab === "transcript" && (
                                <div className="max-h-60 overflow-y-auto space-y-2 font-mono text-xs text-slate-300">
                                  {item.transcript_segments && item.transcript_segments.length > 0 ? (
                                    item.transcript_segments.map((seg, sIdx) => (
                                      <div key={sIdx} className="p-2 rounded bg-slate-950/80 border border-slate-800/80">
                                        <span className="font-bold text-sky-400 uppercase text-[10px]">[{seg.speaker}]: </span>
                                        <span>{seg.text}</span>
                                      </div>
                                    ))
                                  ) : item.transcript_raw ? (
                                    <p className="whitespace-pre-wrap">{item.transcript_raw}</p>
                                  ) : (
                                    <p className="text-slate-500 italic">No transcript recorded.</p>
                                  )}
                                </div>
                              )}

                              {historyExpandedTab === "prescriptions" && (
                                <div className="space-y-1.5 text-xs">
                                  {item.prescriptions.length > 0 ? (
                                    item.prescriptions.map((rx, rIdx) => (
                                      <div key={rIdx} className="p-2 rounded bg-slate-950 border border-slate-800 text-slate-200">
                                        <strong className="text-teal-300">{rx.medicine_name}</strong> {rx.dose} • {rx.frequency} for {rx.duration}
                                        {rx.instructions && <div className="text-[11px] text-slate-400">Sig: {rx.instructions}</div>}
                                      </div>
                                    ))
                                  ) : (
                                    <p className="text-slate-500 italic">No prescriptions recorded for this visit.</p>
                                  )}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })
              )}
            </div>

            {/* Footer */}
            <div className="p-3.5 border-t border-slate-800 bg-slate-950/60 flex items-center justify-between">
              <span className="text-[11px] text-slate-400">
                Displaying {historyList.length} past clinical consultation(s)
              </span>
              <button
                type="button"
                onClick={() => {
                  historyAudioRef.current?.pause();
                  setIsHistoryPlaying(false);
                  setShowHistoryModal(false);
                }}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold transition-all cursor-pointer"
              >
                Close (Esc)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* NEW PATIENT REGISTRATION MODAL */}
      {showNewPatientModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="new-patient-modal-title"
          className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto"
        >
          <div className="bg-slate-900 border border-sky-500/30 rounded-2xl max-w-lg w-full shadow-2xl overflow-hidden flex flex-col">
            {/* Header */}
            <div className="p-4 sm:p-5 border-b border-slate-800 flex items-center justify-between bg-slate-950/60">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-sky-950 border border-sky-700/80 flex items-center justify-center shrink-0">
                  <UserPlus className="w-5 h-5 text-sky-400" />
                </div>
                <div>
                  <h3 id="new-patient-modal-title" className="text-sm sm:text-base font-bold text-white">
                    Register New Patient
                  </h3>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Add patient record and immediately start conversation session.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowNewPatientModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
                aria-label="Close Modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Form */}
            <form onSubmit={handleCreateNewPatient} className="p-4 sm:p-5 space-y-3.5 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-300 font-medium mb-1">First Name *</label>
                  <input
                    type="text"
                    required
                    value={newPatientForm.first_name}
                    onChange={(e) => setNewPatientForm({ ...newPatientForm, first_name: e.target.value })}
                    placeholder="e.g. Maya"
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-slate-200 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 font-medium mb-1">Last Name *</label>
                  <input
                    type="text"
                    required
                    value={newPatientForm.last_name}
                    onChange={(e) => setNewPatientForm({ ...newPatientForm, last_name: e.target.value })}
                    placeholder="e.g. Lin"
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-slate-200 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-300 font-medium mb-1">Medical Record Number (MRN)</label>
                  <input
                    type="text"
                    value={newPatientForm.mrn}
                    onChange={(e) => setNewPatientForm({ ...newPatientForm, mrn: e.target.value })}
                    placeholder="Auto-generated if blank"
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-slate-200 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 font-medium mb-1">Date of Birth</label>
                  <input
                    type="date"
                    required
                    value={newPatientForm.date_of_birth}
                    onChange={(e) => setNewPatientForm({ ...newPatientForm, date_of_birth: e.target.value })}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-slate-200 focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-300 font-medium mb-1">Gender</label>
                  <select
                    value={newPatientForm.gender}
                    onChange={(e) => setNewPatientForm({ ...newPatientForm, gender: e.target.value })}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-slate-200 focus:outline-none focus:ring-2 focus:ring-sky-500"
                  >
                    <option value="Male">Male</option>
                    <option value="Female">Female</option>
                    <option value="Other">Other</option>
                  </select>
                </div>
                <div>
                  <label className="block text-slate-300 font-medium mb-1">Phone (Optional)</label>
                  <input
                    type="tel"
                    value={newPatientForm.phone}
                    onChange={(e) => setNewPatientForm({ ...newPatientForm, phone: e.target.value })}
                    placeholder="+1 (555) 000-0000"
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-slate-200 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-slate-300 font-medium mb-1">Known Allergies</label>
                <input
                  type="text"
                  value={newPatientForm.known_allergies}
                  onChange={(e) => setNewPatientForm({ ...newPatientForm, known_allergies: e.target.value })}
                  placeholder="e.g. Penicillin, Sulfa drugs (or 'None documented')"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-slate-200 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </div>

              {/* Action Buttons */}
              <div className="pt-3 border-t border-slate-800 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setShowNewPatientModal(false)}
                  className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isCreatingPatient}
                  className="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white font-semibold flex items-center gap-1.5 shadow-md shadow-sky-600/20 transition-all cursor-pointer"
                >
                  {isCreatingPatient ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Saving & Starting...</span>
                    </>
                  ) : (
                    <>
                      <Mic className="w-3.5 h-3.5" />
                      <span>Register & Start Conversation</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
