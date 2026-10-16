import React, { useState, useEffect, useRef } from "react";
import {
  api,
  type Patient,
  type Encounter,
  type TranscriptData,
  type ClinicalNote,
  type Prescription
} from "../api/client";
import {
  saveChunkToIndexedDB,
  markChunkUploadedInDB,
  clearRecordingFromDB
} from "../utils/audioStorage";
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
  Clock
} from "lucide-react";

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

  // Clinical Notes & Prescriptions State
  const [clinicalNote, setClinicalNote] = useState<ClinicalNote | null>(null);
  const [prescription, setPrescription] = useState<Prescription | null>(null);
  const [activeHighlightSegmentId, setActiveHighlightSegmentId] = useState<string | null>(null);
  const [isApprovingNote, setIsApprovingNote] = useState(false);
  const [isApprovingRx, setIsApprovingRx] = useState(false);
  const [isExportingPDF, setIsExportingPDF] = useState(false);

  // Collapsible Note Sections
  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({
    chief_complaint: false,
    history_of_present_illness: false,
    allergies: false,
    examination_findings: false,
    assessment: false,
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

  // Accessibility Announcement
  const [ariaAnnouncement, setAriaAnnouncement] = useState<string>("");

  const announce = (msg: string) => {
    setAriaAnnouncement(msg);
  };

  // Check Secure Context
  const isSecure = typeof window !== "undefined" && (window.isSecureContext || window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1");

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

  const selectEncounter = async (enc: Encounter) => {
    setCurrentEncounter(enc);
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
        setAudioUrl(api.getAudioStreamUrl(enc.id));
      } else {
        setHasSavedAudio(false);
        setAudioUrl(null);
      }
    } catch {
      setHasSavedAudio(false);
      setAudioUrl(null);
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
  };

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

      const newRecId = `rec_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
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
    } catch (err) {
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

  // Keyboard Shortcuts: Space toggles pause/resume while recorder active
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) {
        return;
      }

      if (e.code === "Space" && isRecording) {
        e.preventDefault();
        togglePauseResume();
      }

      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        e.preventDefault();
        if (clinicalNote && clinicalNote.status !== "approved") {
          handleApproveNote();
        } else if (prescription && prescription.status !== "approved") {
          handleApprovePrescription();
        }
      }

      if (e.altKey && (e.key === "a" || e.key === "A")) {
        e.preventDefault();
        if (clinicalNote && clinicalNote.status !== "approved") {
          handleAcceptHighConfidence();
        }
      }

      if (e.key === "Escape") {
        setShowSummaryModal(false);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isRecording, isRecordingPaused, clinicalNote, prescription]);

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
    // Seek audio if segment has start timestamp
    const seg = transcript?.segments?.find((s) => String(s.id).trim() === segmentId);
    if (seg && audioElementRef.current && hasSavedAudio) {
      audioElementRef.current.currentTime = seg.start;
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
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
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
    <div className="space-y-6 max-w-7xl mx-auto w-full min-w-0">
      {/* Screen reader live announcements */}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {ariaAnnouncement}
      </div>

      {/* PATIENT CONTEXT STRIP & ENCOUNTER SWITCHER */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 shadow-lg flex flex-col xl:flex-row xl:items-center justify-between gap-4 min-w-0">
        <div className="min-w-0 flex-1">
          <h1 className="text-lg sm:text-xl font-bold text-white flex items-center gap-2">
            <span>Consultation Room</span>
            <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-sky-950 text-sky-400 border border-sky-800 font-mono shrink-0">
              Ambient Scribe
            </span>
          </h1>
          {selectedPatient && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-300 mt-2">
              <span className="font-semibold text-white whitespace-nowrap">
                {selectedPatient.first_name} {selectedPatient.last_name}
              </span>
              <span className="text-sky-400 font-mono whitespace-nowrap">MRN: {selectedPatient.mrn}</span>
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
          {/* Patient Selector */}
          <select
            id="patient-selector"
            aria-label="Select Patient"
            value={selectedPatientId}
            onChange={(e) => setSelectedPatientId(e.target.value)}
            className="bg-slate-950 border border-slate-800 text-xs text-slate-200 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-sky-500"
          >
            {patients.map((p) => (
              <option key={p.id} value={p.id}>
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
              className="bg-slate-950 border border-slate-800 text-xs text-slate-200 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-sky-500"
            >
              {encounters.map((enc) => (
                <option key={enc.id} value={enc.id}>
                  Encounter: {new Date(enc.encounter_date).toLocaleDateString()} ({enc.status})
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            onClick={handleCreateEncounter}
            disabled={isCreatingEncounter || !selectedPatientId}
            className="px-3 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-xs font-semibold shadow-md transition-all flex items-center gap-1.5 cursor-pointer"
          >
            {isCreatingEncounter ? (
              <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
            ) : (
              <span>+ New Consultation</span>
            )}
          </button>
        </div>
      </div>

      {/* ENCOUNTER STEP TRACKER: Consent -> Record/Upload -> Transcript -> Review Note -> Approve */}
      <nav aria-label="Consultation Progress Stages" className="bg-slate-900 border border-slate-800 rounded-2xl p-3.5 shadow-md min-w-0">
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
      <section aria-label="Audio Intake and Recording" className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-lg space-y-4 min-w-0">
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
                <p className="text-[11px] text-emerald-400 flex items-center gap-1 pt-1">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Recording saved safely in private server storage.
                </p>
              ) : null}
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
            <div className="flex items-center gap-3">
              <audio
                ref={audioElementRef}
                src={audioUrl}
                onTimeUpdate={(e) => setAudioCurrentTime((e.target as HTMLAudioElement).currentTime)}
                onLoadedMetadata={(e) => setAudioDuration((e.target as HTMLAudioElement).duration)}
                onEnded={() => setIsPlayingAudio(false)}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => {
                  if (!audioElementRef.current) return;
                  if (isPlayingAudio) {
                    audioElementRef.current.pause();
                    setIsPlayingAudio(false);
                  } else {
                    audioElementRef.current.play().then(() => setIsPlayingAudio(true)).catch(() => {});
                  }
                }}
                className="w-8 h-8 rounded-full bg-sky-600 hover:bg-sky-500 text-white flex items-center justify-center shrink-0 shadow-md cursor-pointer"
                aria-label={isPlayingAudio ? "Pause audio" : "Play audio"}
              >
                {isPlayingAudio ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
              </button>

              <div className="flex items-center gap-2 font-mono text-[11px] text-slate-400">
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
          className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-lg flex flex-col min-h-[560px] max-h-[700px] min-w-0"
        >
          <div className="flex items-center justify-between pb-3 border-b border-slate-800 shrink-0">
            <div className="flex items-center gap-2 min-w-0">
              <FileText className="w-4 h-4 text-sky-400 shrink-0" />
              <h2 className="text-sm font-semibold text-white truncate">Consultation Transcript</h2>
              {transcript?.version && (
                <span className="text-[10px] bg-slate-800 text-slate-300 px-2 py-0.5 rounded-full font-mono shrink-0">
                  Version {transcript.version}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <span className="text-[10px] font-mono text-slate-400">
                {transcriptSaveStatus === "saving" ? "Saving..." : hasUnsavedTranscriptEdits ? "Unsaved amendments" : "All amendments saved"}
              </span>
              {transcript && (
                <button
                  type="button"
                  onClick={() => {
                    if (isEditingTranscript) handleSaveTranscriptEdit();
                    else setIsEditingTranscript(true);
                  }}
                  className="text-xs text-sky-400 hover:text-sky-300 font-medium flex items-center gap-1 cursor-pointer"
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
                        <span>{seg.start}s - {seg.end}s</span>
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
          className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-lg flex flex-col min-h-[560px] max-h-[700px] min-w-0"
        >
          {/* Card Header Rebuilt as Two Rows */}
          <div className="space-y-3 pb-3 border-b border-slate-800 shrink-0">
            {/* ROW 1: Title (single line with tooltip) and Status Badge */}
            <div className="flex items-center justify-between gap-3 min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <Sparkles className="w-4 h-4 text-teal-400 shrink-0" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-white truncate" title="Structured Note (SOAP) & Prescriptions">
                  Structured Note (SOAP) & Prescriptions
                </h2>
              </div>
              {/* Status Badge derived strictly from real record */}
              {clinicalNote ? (
                <span
                  id="clinical-note-badge"
                  className={`text-[10px] px-2.5 py-0.5 rounded-full font-semibold shrink-0 ${
                    clinicalNote.status === "approved"
                      ? "bg-emerald-950 text-emerald-300 border border-emerald-800"
                      : "bg-amber-950 text-amber-300 border border-amber-800"
                  }`}
                >
                  {clinicalNote.status === "approved" ? "Approved" : "Draft"} • Version {clinicalNote.version}
                </span>
              ) : (
                <span
                  id="clinical-note-badge"
                  className="text-[10px] px-2.5 py-0.5 rounded-full bg-slate-800 text-slate-400 border border-slate-700 font-medium shrink-0"
                >
                  No note yet
                </span>
              )}
            </div>

            {/* ROW 2 (flex-wrap): Specialty select, Patient Summary, and Export PDF buttons */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/80">
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor="specialty-template-select" className="sr-only">Specialty Template</label>
                <select
                  id="specialty-template-select"
                  value={selectedTemplate}
                  onChange={(e) => setSelectedTemplate(e.target.value)}
                  className="bg-slate-950 border border-slate-700 text-slate-300 text-[11px] rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-sky-500"
                  title="Specialty Clinical Note Template"
                >
                  <option value="gen_med">General Medicine (SOAP)</option>
                  <option value="cardiology">Cardiology</option>
                  <option value="pediatrics">Pediatrics</option>
                  <option value="ent">ENT</option>
                </select>

                {clinicalNote && clinicalNote.status !== "approved" && (
                  <button
                    type="button"
                    onClick={handleAcceptHighConfidence}
                    disabled={isAcceptingHighConf}
                    title="One-click Accept All High-Confidence Items (Alt+A)"
                    className="px-2.5 py-1.5 rounded-lg bg-sky-950 hover:bg-sky-900 border border-sky-800 text-sky-300 text-[11px] font-medium flex items-center gap-1 transition-all cursor-pointer"
                  >
                    <CheckCheck className="w-3.5 h-3.5 text-sky-400" />
                    <span>Accept High-Conf (Alt+A)</span>
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  id="btn-patient-summary"
                  type="button"
                  onClick={() => openPatientSummaryModal("en")}
                  disabled={!canExportOrSummarize}
                  title={patientSummaryTooltip}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 shadow-md transition-all ${
                    canExportOrSummarize
                      ? "bg-teal-600 hover:bg-teal-500 text-white cursor-pointer"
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
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 shadow-md transition-all ${
                    canExportOrSummarize
                      ? "bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer"
                      : "bg-slate-800 text-slate-500 border border-slate-700/60 cursor-not-allowed opacity-60"
                  }`}
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{isExportingPDF ? "Exporting..." : "Export PDF"}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Note Sections: Internal Scrolling with Collapsible Accordions */}
          <div className="mt-4 flex-1 overflow-y-auto pr-1 space-y-3 min-w-0 text-xs">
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
                {/* 1. Chief Complaint Accordion */}
                <div className="rounded-xl bg-slate-950 border border-slate-800 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => toggleSection("chief_complaint")}
                    className="w-full p-3 flex items-center justify-between text-left hover:bg-slate-900/60 transition-colors"
                  >
                    <div className="flex items-center gap-2">
                      {collapsedSections.chief_complaint ? <ChevronRight className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
                      <span className="font-semibold text-slate-200">Chief complaint</span>
                      <span className="text-[10px] text-slate-500 font-mono">(1 item)</span>
                    </div>
                    <span className="text-[10px] px-2 py-0.5 rounded bg-sky-950 text-sky-400 border border-sky-800">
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

                {/* 2. History of Present Illness Accordion */}
                <div className="rounded-xl bg-slate-950 border border-slate-800 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => toggleSection("history_of_present_illness")}
                    className="w-full p-3 flex items-center justify-between text-left hover:bg-slate-900/60 transition-colors"
                  >
                    <div className="flex items-center gap-2">
                      {collapsedSections.history_of_present_illness ? <ChevronRight className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
                      <span className="font-semibold text-slate-200">History of present illness</span>
                      <span className="text-[10px] text-slate-500 font-mono">(1 narrative)</span>
                    </div>
                    <span className="text-[10px] px-2 py-0.5 rounded bg-sky-950 text-sky-400 border border-sky-800">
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

                {/* 3. Allergies Accordion (Rule 2 Safety Badge) */}
                <div className="rounded-xl bg-slate-950 border border-amber-900/70 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => toggleSection("allergies")}
                    className="w-full p-3 flex items-center justify-between text-left hover:bg-slate-900/60 transition-colors"
                  >
                    <div className="flex items-center gap-2 text-amber-300">
                      {collapsedSections.allergies ? <ChevronRight className="w-4 h-4 text-amber-400" /> : <ChevronDown className="w-4 h-4 text-amber-400" />}
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                      <span className="font-semibold">Documented allergies</span>
                    </div>
                    <span className="text-[10px] px-2 py-0.5 rounded bg-amber-950 text-amber-400 border border-amber-800 font-mono">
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
                    <div className="flex items-center gap-2">
                      {collapsedSections.examination_findings ? <ChevronRight className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
                      <span className="font-semibold text-slate-200">Physical examination findings</span>
                    </div>
                    <span className="text-[10px] px-2 py-0.5 rounded bg-teal-950 text-teal-400 border border-teal-800">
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
                    <div className="flex items-center gap-2">
                      {collapsedSections.assessment ? <ChevronRight className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
                      <span className="font-semibold text-slate-200">Clinical assessment & plan</span>
                    </div>
                    <span className="text-[10px] px-2 py-0.5 rounded bg-sky-950 text-sky-400 border border-sky-800">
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

                {/* 6. Prescriptions Review */}
                {prescription && (
                  <div className="rounded-xl bg-slate-950 border border-slate-800 overflow-hidden">
                    <button
                      type="button"
                      onClick={() => toggleSection("prescriptions")}
                      className="w-full p-3 flex items-center justify-between text-left hover:bg-slate-900/60 transition-colors"
                    >
                      <div className="flex items-center gap-2">
                        {collapsedSections.prescriptions ? <ChevronRight className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
                        <Pill className="w-4 h-4 text-sky-400" />
                        <span className="font-semibold text-slate-200">Prescription orders</span>
                        <span className="text-[10px] text-slate-500 font-mono">({prescription.items?.length || 0})</span>
                      </div>
                      <span className="text-[10px] uppercase font-mono px-2 py-0.5 rounded bg-slate-800 text-slate-400">
                        {prescription.status}
                      </span>
                    </button>

                    {!collapsedSections.prescriptions && (
                      <div className="px-3 pb-3 pt-1 border-t border-slate-800/60 space-y-2">
                        {prescription.items.map((item) => (
                          <div key={item.id} className="p-2.5 rounded-lg bg-slate-900 border border-slate-800 text-xs">
                            <div className="flex items-center justify-between">
                              <span className="font-semibold text-white">{item.medicine_name}</span>
                              <span className="text-slate-400 font-mono">{item.dose || "Dose Unspecified"} • {item.route || "Oral"}</span>
                            </div>
                            <div className="text-slate-400 mt-1">
                              Frequency: <span className="text-slate-200">{item.frequency || "Not stated"}</span> • Duration: <span className="text-slate-200">{item.duration || "Not stated"}</span>
                            </div>
                            {item.instructions && (
                              <p className="text-[11px] text-slate-500 mt-0.5">{item.instructions}</p>
                            )}
                            {renderCitationChips(item)}
                          </div>
                        ))}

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

                {/* Doctor Note Approval Button */}
                {clinicalNote.status !== "approved" && (
                  <div className="pt-2">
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
              </>
            )}
          </div>
        </section>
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
    </div>
  );
};
