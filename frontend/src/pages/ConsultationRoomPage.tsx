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
  X
} from "lucide-react";

export const ConsultationRoomPage: React.FC = () => {
  const [patients, setPatients] = useState<Patient[]>([]);
  const [selectedPatientId, setSelectedPatientId] = useState<string>("");
  const [encounters, setEncounters] = useState<Encounter[]>([]);
  const [currentEncounter, setCurrentEncounter] = useState<Encounter | null>(null);

  // Consent State
  const [consentGranted, setConsentGranted] = useState(false);
  const [isUpdatingConsent, setIsUpdatingConsent] = useState(false);

  // Audio Recording State
  const [isRecording, setIsRecording] = useState(false);
  const [isRecordingPaused, setIsRecordingPaused] = useState(false);
  const [recordDuration, setRecordDuration] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<any>(null);

  // File Upload State
  const [isUploading, setIsUploading] = useState(false);

  // Transcription & Processing State
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [transcribeProgress, setTranscribeProgress] = useState(0);
  const [transcript, setTranscript] = useState<TranscriptData | null>(null);
  const [isEditingTranscript, setIsEditingTranscript] = useState(false);
  const [editedTranscriptText, setEditedTranscriptText] = useState("");

  // Clinical Notes & Prescriptions State
  const [clinicalNote, setClinicalNote] = useState<ClinicalNote | null>(null);
  const [prescription, setPrescription] = useState<Prescription | null>(null);
  const [activeHighlightSegmentId, setActiveHighlightSegmentId] = useState<string | null>(null);
  const [isApprovingNote, setIsApprovingNote] = useState(false);
  const [isApprovingRx, setIsApprovingRx] = useState(false);
  const [isExportingPDF, setIsExportingPDF] = useState(false);

  // Stage G States: Shortcuts, Templates, Summary Modal
  const [selectedTemplate, setSelectedTemplate] = useState("gen_med");
  const [isAcceptingHighConf, setIsAcceptingHighConf] = useState(false);
  const [showSummaryModal, setShowSummaryModal] = useState(false);
  const [summaryLanguage, setSummaryLanguage] = useState("en");
  const [patientSummaryData, setPatientSummaryData] = useState<any>(null);
  const [isLoadingSummary, setIsLoadingSummary] = useState(false);
  const [reminderMessage, setReminderMessage] = useState<string | null>(null);

  // Fetch initial patients and active encounters
  useEffect(() => {
    const init = async () => {
      try {
        const pts = await api.getPatients();
        setPatients(pts);
        if (pts.length > 0) {
          setSelectedPatientId(pts[0].id);
        }

        const encs = await api.getEncounters();
        setEncounters(encs);
        if (encs.length > 0) {
          selectEncounter(encs[0]);
        }
      } catch {
        // handled by toast
      }
    };
    init();
  }, []);

  const selectEncounter = async (enc: Encounter) => {
    setCurrentEncounter(enc);
    setConsentGranted(enc.consent_status === "granted");
    setActiveHighlightSegmentId(null);

    // Fetch existing transcript
    try {
      const tr = await api.getTranscript(enc.id);
      setTranscript(tr);
      setEditedTranscriptText(tr.raw_text);
    } catch {
      setTranscript(null);
    }

    // Fetch existing notes
    try {
      const notes = await api.getEncounterNotes(enc.id);
      if (notes.length > 0) {
        setClinicalNote(notes[0]);
      } else {
        setClinicalNote(null);
      }
    } catch {
      setClinicalNote(null);
    }

    // Fetch existing prescriptions
    try {
      const rxs = await api.getPrescriptions(enc.id);
      if (rxs.length > 0) {
        setPrescription(rxs[0]);
      } else {
        setPrescription(null);
      }
    } catch {
      setPrescription(null);
    }
  };

  const handleCreateEncounter = async () => {
    if (!selectedPatientId) return;
    try {
      const newEnc = await api.createEncounter(selectedPatientId);
      setEncounters((prev: Encounter[]) => [newEnc, ...prev]);
      selectEncounter(newEnc);
    } catch {
      // handled
    }
  };

  const toggleConsent = async () => {
    if (!currentEncounter) return;
    setIsUpdatingConsent(true);
    const newStatus = consentGranted ? "revoked" : "granted";
    try {
      const updated = await api.updateConsent(currentEncounter.id, newStatus);
      setCurrentEncounter(updated);
      setConsentGranted(updated.consent_status === "granted");
    } finally {
      setIsUpdatingConsent(false);
    }
  };

  // Audio Recording Handlers
  const startRecording = async () => {
    if (!consentGranted) {
      alert("Informed patient consent must be granted before recording.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream, { mimeType: "audio/webm" });
      mediaRecorderRef.current = recorder;
      audioChunksRef.current = [];

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };

      recorder.onstop = async () => {
        const audioBlob = new Blob(audioChunksRef.current, { type: "audio/webm" });
        await uploadRecordedAudio(audioBlob);
      };

      recorder.start(1000); // 1-second slices
      setIsRecording(true);
      setRecordDuration(0);

      timerRef.current = setInterval(() => {
        setRecordDuration((prev) => prev + 1);
      }, 1000);
    } catch (err) {
      alert("Microphone permission denied or not available. Use file upload instead.");
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop();
      mediaRecorderRef.current.stream.getTracks().forEach((track) => track.stop());
      setIsRecording(false);
      setIsRecordingPaused(false);
      clearInterval(timerRef.current);
    }
  };

  const togglePauseResume = () => {
    if (!mediaRecorderRef.current || !isRecording) return;
    if (isRecordingPaused) {
      mediaRecorderRef.current.resume();
      setIsRecordingPaused(false);
      timerRef.current = setInterval(() => {
        setRecordDuration((prev) => prev + 1);
      }, 1000);
    } else {
      mediaRecorderRef.current.pause();
      setIsRecordingPaused(true);
      clearInterval(timerRef.current);
    }
  };

  const handleAcceptHighConfidence = async () => {
    if (!clinicalNote || clinicalNote.status === "approved" || isAcceptingHighConf) return;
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

  const openPatientSummaryModal = async (lang: string = "en") => {
    if (!currentEncounter) return;
    setIsLoadingSummary(true);
    setShowSummaryModal(true);
    setSummaryLanguage(lang);
    setReminderMessage(null);
    try {
      const data = await api.getPatientSummary(currentEncounter.id, lang);
      setPatientSummaryData(data);
    } catch (err: any) {
      alert(`Error loading patient summary: ${err.message || err}`);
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

  // Stage G: Doctor Keyboard Shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;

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
  }, [clinicalNote, prescription, isRecording]);

  const uploadRecordedAudio = async (blob: Blob) => {
    if (!currentEncounter) return;
    setIsUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", blob, "live_consultation.webm");
      await api.uploadAudio(currentEncounter.id, formData);
    } finally {
      setIsUploading(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !currentEncounter) return;
    if (!consentGranted) {
      alert("Patient consent is required before uploading consultation audio.");
      return;
    }

    setIsUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      await api.uploadAudio(currentEncounter.id, formData);
      alert(`Audio '${file.name}' uploaded securely to private storage.`);
    } finally {
      setIsUploading(false);
    }
  };

  // Transcription Trigger
  const handleStartTranscription = async () => {
    if (!currentEncounter) return;
    setIsTranscribing(true);
    setTranscribeProgress(10);

    try {
      const job = await api.transcribeEncounter(currentEncounter.id);
      const pollInterval = setInterval(async () => {
        try {
          const status = await api.getJobStatus(job.job_id);
          setTranscribeProgress(status.progress || 50);

          if (status.status === "completed") {
            clearInterval(pollInterval);
            setIsTranscribing(false);
            const tr = await api.getTranscript(currentEncounter.id);
            setTranscript(tr);
            setEditedTranscriptText(tr.raw_text);

            // Automatically generate structured note draft
            await handleGenerateNotes();
          } else if (status.status === "failed") {
            clearInterval(pollInterval);
            setIsTranscribing(false);
            alert("Transcription failed: " + status.error);
          }
        } catch {
          clearInterval(pollInterval);
          setIsTranscribing(false);
        }
      }, 1000);
    } catch {
      setIsTranscribing(false);
    }
  };

  const handleSaveTranscriptEdit = async () => {
    if (!currentEncounter) return;
    try {
      const updated = await api.updateTranscript(currentEncounter.id, editedTranscriptText);
      setTranscript(updated);
      setIsEditingTranscript(false);
      alert(`Transcript saved as Version ${updated.version}`);
    } catch {
      // handled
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
    } catch {
      // handled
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
      alert(`Clinical Note approved and cryptographically locked as v${approved.version}.`);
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
    } catch (err: any) {
      alert(err.detail || "Export failed.");
    } finally {
      setIsExportingPDF(false);
    }
  };

  const formatTimer = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
  };

  const selectedPatient = patients.find(
    (p) => p.id === (currentEncounter?.patient_id || selectedPatientId)
  );

  return (
    <div className="space-y-6">
      {/* Top Header & Patient Switcher */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white flex items-center gap-2">
            <span>Clinical Consultation Room</span>
            <span className="text-xs px-2.5 py-0.5 rounded-full bg-sky-950 text-sky-400 border border-sky-800 font-mono">
              Live Ambient Scribe
            </span>
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            Real-time multi-modal transcription, SOAP extraction, and doctor-approved prescriptions.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Patient Selector */}
          <select
            value={selectedPatientId}
            onChange={(e) => setSelectedPatientId(e.target.value)}
            className="bg-slate-950 border border-slate-800 text-xs text-slate-200 rounded-xl px-3 py-2 focus:outline-none focus:border-sky-500"
          >
            {patients.map((p) => (
              <option key={p.id} value={p.id}>
                {p.first_name} {p.last_name} ({p.mrn})
              </option>
            ))}
          </select>

          {/* Consultation Encounter Selector */}
          {encounters.length > 0 && (
            <select
              value={currentEncounter?.id || ""}
              onChange={(e) => {
                const found = encounters.find((enc) => enc.id === e.target.value);
                if (found) selectEncounter(found);
              }}
              className="bg-slate-950 border border-slate-800 text-xs text-slate-200 rounded-xl px-3 py-2 focus:outline-none focus:border-sky-500"
            >
              {encounters.map((enc) => (
                <option key={enc.id} value={enc.id}>
                  Encounter: {new Date(enc.encounter_date).toLocaleDateString()} ({enc.status})
                </option>
              ))}
            </select>
          )}

          <button
            onClick={handleCreateEncounter}
            className="px-3.5 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold shadow-md transition-colors"
          >
            + New Consultation
          </button>
        </div>
      </div>

      {/* Patient Header Banner & Allergy Alert */}
      {selectedPatient && (
        <div className="p-4 rounded-xl bg-slate-950/80 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-4">
            <div>
              <span className="text-slate-400">Patient: </span>
              <span className="font-semibold text-white">
                {selectedPatient.first_name} {selectedPatient.last_name}
              </span>
              <span className="text-sky-400 font-mono ml-2">({selectedPatient.mrn})</span>
            </div>
            <div>
              <span className="text-slate-400">DOB: </span>
              <span className="text-slate-200">{selectedPatient.date_of_birth}</span>
            </div>
          </div>

          {/* Prominent Allergy Status Badge */}
          <div className="flex items-center gap-1.5">
            <span className="text-slate-400">Allergies:</span>
            {selectedPatient.known_allergies?.toLowerCase().includes("reported") ? (
              <span className="px-2.5 py-1 rounded-md bg-amber-950/80 text-amber-300 border border-amber-800 text-[11px] flex items-center gap-1">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                {selectedPatient.known_allergies}
              </span>
            ) : selectedPatient.known_allergies ? (
              <span className="px-2.5 py-1 rounded-md bg-rose-950/60 text-rose-300 border border-rose-800 text-[11px]">
                {selectedPatient.known_allergies}
              </span>
            ) : (
              <span className="text-slate-500">None documented</span>
            )}
          </div>
        </div>
      )}

      {/* STAGE A: SAMPLE DATA / MOCK MODE BANNER */}
      {(transcript?.is_mock || clinicalNote?.is_mock || prescription?.is_mock) && (
        <div className="p-3.5 rounded-xl bg-amber-950/70 border border-amber-600/80 text-amber-200 text-xs flex items-center justify-between gap-3 shadow-lg">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            <span className="font-semibold tracking-wide uppercase text-amber-300">Sample Data / Mock Mode:</span>
            <span>Generated offline with synthetic sample data. Mock records cannot be approved or exported as official medical records.</span>
          </div>
          <span className="px-2 py-0.5 rounded bg-amber-900 text-amber-200 font-mono text-[10px] font-bold border border-amber-700">SAMPLE DATA</span>
        </div>
      )}

      {/* STAGE A: RECORD INTEGRITY & TAMPER WARNING BANNER */}
      {(clinicalNote?.is_tampered || prescription?.is_tampered) && (
        <div className="p-3.5 rounded-xl bg-rose-950/80 border border-rose-500 text-rose-200 text-xs flex items-center gap-2.5 shadow-xl animate-pulse">
          <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0" />
          <div>
            <strong className="text-rose-100 font-bold uppercase tracking-wider block">Security Alert: Record Tampering Detected!</strong>
            <span>The cryptographic SHA-256 integrity hash does not match the approved clinical content in database storage.</span>
          </div>
        </div>
      )}

      {/* STAGE 2: CONSENT GATE & RECORDING CONTROLS */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-lg space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-800/80">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-sky-400" />
            <h2 className="text-sm font-semibold text-white">Stage 2: Consent Gate & Audio Intake</h2>
          </div>

          {/* Consent Toggle Button */}
          <button
            onClick={toggleConsent}
            disabled={isUpdatingConsent}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-2 transition-all ${
              consentGranted
                ? "bg-emerald-950 text-emerald-300 border border-emerald-800 hover:bg-emerald-900"
                : "bg-amber-950 text-amber-300 border border-amber-800 hover:bg-amber-900"
            }`}
          >
            {consentGranted ? (
              <>
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                <span>Patient Consent Granted (Click to Revoke)</span>
              </>
            ) : (
              <>
                <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                <span>Consent Pending (Click to Grant Consent)</span>
              </>
            )}
          </button>
        </div>

        {/* Recording & Upload Actions */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Live Microphone Recorder */}
          <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-300 uppercase tracking-wider">
                Microphone Ambient Capture
              </span>
              <span className="font-mono text-sm text-sky-400 font-bold">
                {formatTimer(recordDuration)}
              </span>
            </div>

            <div className="flex items-center gap-2 my-4">
              {!isRecording ? (
                <button
                  onClick={startRecording}
                  disabled={!consentGranted}
                  className="flex-1 py-2.5 px-4 rounded-xl bg-red-600 hover:bg-red-500 disabled:opacity-40 text-white text-xs font-semibold flex items-center justify-center gap-2 transition-all shadow-md shadow-red-600/20"
                >
                  <Mic className="w-4 h-4" />
                  <span>Start Live Recording</span>
                </button>
              ) : (
                <>
                  <button
                    onClick={togglePauseResume}
                    className="py-2.5 px-3.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-all border border-slate-700"
                  >
                    {isRecordingPaused ? (
                      <>
                        <Play className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Resume</span>
                      </>
                    ) : (
                      <>
                        <Pause className="w-3.5 h-3.5 text-amber-400" />
                        <span>Pause</span>
                      </>
                    )}
                  </button>
                  <button
                    onClick={stopRecording}
                    className="flex-1 py-2.5 px-4 rounded-xl bg-red-700 hover:bg-red-600 text-white text-xs font-semibold flex items-center justify-center gap-2 transition-all"
                  >
                    <Square className="w-4 h-4 text-white fill-white" />
                    <span>Stop & Process</span>
                  </button>
                </>
              )}
            </div>

            {!consentGranted && (
              <p className="text-[11px] text-amber-400 flex items-center gap-1">
                <AlertTriangle className="w-3.5 h-3.5" />
                Recording disabled until informed consent is granted.
              </p>
            )}
          </div>

          {/* Audio File Upload Alternative */}
          <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-300 uppercase tracking-wider">
                Upload Consultation Audio File
              </span>
              <span className="text-[11px] text-slate-500">.wav, .mp3, .m4a, .webm</span>
            </div>

            <div className="my-3">
              <label className="block w-full cursor-pointer">
                <input
                  type="file"
                  accept="audio/*"
                  disabled={!consentGranted || isUploading}
                  onChange={handleFileUpload}
                  className="hidden"
                />
                <div className="border border-dashed border-slate-700 hover:border-sky-500 rounded-xl p-3 text-center text-xs text-slate-400 hover:text-white transition-colors">
                  <Upload className="w-5 h-5 mx-auto mb-1 text-slate-500" />
                  {isUploading ? "Uploading to private vault..." : "Choose or drop clinical audio file"}
                </div>
              </label>
            </div>

            <p className="text-[11px] text-slate-500">
              Files stored in private local folder outside web root with encrypted key mapping.
            </p>
          </div>
        </div>

        {/* Process Button */}
        <div className="pt-2 flex items-center justify-end gap-3">
          <button
            onClick={handleStartTranscription}
            disabled={!consentGranted || isTranscribing}
            className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-sky-500 to-teal-500 hover:from-sky-600 hover:to-teal-600 disabled:opacity-40 text-white text-xs font-bold shadow-lg shadow-sky-500/20 flex items-center gap-2 transition-all"
          >
            <Sparkles className="w-4 h-4" />
            <span>{isTranscribing ? `Transcribing (${transcribeProgress}%)...` : "Transcribe & Generate Clinical Note"}</span>
          </button>
        </div>
      </div>

      {/* STAGE 3 & 4: SIDE-BY-SIDE TRANSCRIPT & STRUCTURED CLINICAL NOTE */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* LEFT PANE: TRANSCRIPT WITH TIMESTAMPS */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-lg flex flex-col">
          <div className="flex items-center justify-between pb-3 border-b border-slate-800">
            <div className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-sky-400" />
              <h3 className="text-sm font-semibold text-white">Consultation Transcript</h3>
              {transcript?.version && (
                <span className="text-[10px] bg-slate-800 text-slate-300 px-2 py-0.5 rounded-full font-mono">
                  v{transcript.version}
                </span>
              )}
            </div>

            {transcript && (
              <button
                onClick={() => {
                  if (isEditingTranscript) handleSaveTranscriptEdit();
                  else setIsEditingTranscript(true);
                }}
                className="text-xs text-sky-400 hover:text-sky-300 font-medium flex items-center gap-1"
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

          <div className="mt-4 flex-1 overflow-y-auto max-h-[600px] space-y-3">
            {!transcript || transcript.segments.length === 0 ? (
              <div className="py-20 text-center text-slate-500 text-xs">
                No transcript recorded yet. Grant consent and click 'Transcribe & Generate Clinical Note' to begin.
              </div>
            ) : isEditingTranscript ? (
              <textarea
                value={editedTranscriptText}
                onChange={(e) => setEditedTranscriptText(e.target.value)}
                rows={16}
                className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 text-xs text-slate-200 font-mono focus:outline-none focus:border-sky-500"
              />
            ) : (
              transcript.segments.map((seg) => {
                const isHighlighted = activeHighlightSegmentId === seg.id;
                return (
                  <div
                    key={seg.id}
                    id={`transcript-${seg.id}`}
                    className={`p-3 rounded-xl border transition-all ${
                      isHighlighted
                        ? "bg-sky-950/80 border-sky-500 shadow-md shadow-sky-500/20"
                        : "bg-slate-950/60 border-slate-800 hover:border-slate-700"
                    }`}
                  >
                    <div className="flex items-center justify-between text-[11px] mb-1.5">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleToggleSegmentSpeaker(seg.id, seg.speaker)}
                          title="Click to toggle speaker role (Doctor ⇄ Patient)"
                          className={`font-semibold px-2 py-0.5 rounded text-[10px] uppercase tracking-wider flex items-center gap-1 border transition-all ${
                            seg.speaker.toLowerCase() === "doctor"
                              ? "bg-sky-950/80 text-sky-400 border-sky-800 hover:bg-sky-900"
                              : "bg-teal-950/80 text-teal-400 border-teal-800 hover:bg-teal-900"
                          }`}
                        >
                          <span>⇄</span>
                          <span>{seg.speaker}</span>
                        </button>

                        {seg.warning && (
                          <span className="text-[10px] text-amber-300 bg-amber-950/60 px-1.5 py-0.5 rounded border border-amber-900/60 flex items-center gap-1">
                            <AlertTriangle className="w-3 h-3 text-amber-400" />
                            <span>{seg.warning}</span>
                          </span>
                        )}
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
        </div>

        {/* RIGHT PANE: STRUCTURED CLINICAL NOTE DRAFT & PRESCRIPTIONS */}
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-lg flex flex-col space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-800">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-teal-400" />
              <h3 className="text-sm font-semibold text-white">Structured Note (SOAP) & Prescriptions</h3>
              {clinicalNote && (
                <span
                  className={`text-[10px] px-2 py-0.5 rounded-full font-mono uppercase ${
                    clinicalNote.status === "approved"
                      ? "bg-emerald-950 text-emerald-400 border border-emerald-800"
                      : "bg-amber-950 text-amber-400 border border-amber-800"
                  }`}
                >
                  {clinicalNote.status} • v{clinicalNote.version}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <select
                value={selectedTemplate}
                onChange={(e) => setSelectedTemplate(e.target.value)}
                className="bg-slate-950 border border-slate-700 text-slate-300 text-[11px] rounded-lg px-2 py-1 focus:outline-none focus:border-sky-500"
                title="Specialty Clinical Note Template"
              >
                <option value="gen_med">General Medicine</option>
                <option value="cardiology">Cardiology</option>
                <option value="pediatrics">Pediatrics</option>
                <option value="ent">ENT</option>
              </select>

              {clinicalNote && clinicalNote.status !== "approved" && (
                <button
                  onClick={handleAcceptHighConfidence}
                  disabled={isAcceptingHighConf}
                  title="One-click Accept All High-Confidence Items (Alt+A)"
                  className="px-2.5 py-1 rounded-lg bg-sky-950 hover:bg-sky-900 border border-sky-800 text-sky-300 text-[11px] font-medium flex items-center gap-1 transition-all"
                >
                  <CheckCheck className="w-3.5 h-3.5 text-sky-400" />
                  <span>Accept High-Conf (Alt+A)</span>
                </button>
              )}

              {/* Patient Summary & Export PDF Buttons */}
              {clinicalNote?.status === "approved" && (
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => openPatientSummaryModal("en")}
                    className="px-3 py-1.5 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold flex items-center gap-1.5 shadow-md transition-colors"
                  >
                    <Languages className="w-3.5 h-3.5" />
                    <span>Patient Summary</span>
                  </button>
                  <button
                    onClick={handleDownloadPDF}
                    disabled={isExportingPDF}
                    className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1.5 shadow-md transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export PDF</span>
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="overflow-y-auto max-h-[600px] space-y-4 text-xs pr-1">
            {!clinicalNote ? (
              <div className="py-20 text-center text-slate-500 text-xs">
                Clinical note draft will appear here after transcription.
              </div>
            ) : (
              <>
                {/* Chief Complaint */}
                <div
                  onClick={() => setActiveHighlightSegmentId("seg-2")}
                  className="p-3 rounded-xl bg-slate-950 border border-slate-800 cursor-pointer hover:border-sky-500/50 transition-colors"
                >
                  <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider mb-1 flex items-center justify-between">
                    <span>Chief Complaint</span>
                    <span className="text-[10px] text-sky-400 font-mono">Cite: [seg-1, seg-2]</span>
                  </div>
                  <p className="text-white font-medium">{clinicalNote.chief_complaint}</p>
                </div>

                {/* HPI (Negation Preserved) */}
                <div
                  onClick={() => setActiveHighlightSegmentId("seg-4")}
                  className="p-3 rounded-xl bg-slate-950 border border-slate-800 cursor-pointer hover:border-sky-500/50 transition-colors"
                >
                  <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider mb-1 flex items-center justify-between">
                    <span>History of Present Illness (HPI)</span>
                    <span className="text-[10px] text-sky-400 font-mono">Cite: [seg-2, seg-4]</span>
                  </div>
                  <p className="text-slate-200 leading-relaxed">{clinicalNote.history_of_present_illness}</p>
                </div>

                {/* Allergies (Rule 2 Safety Badge) */}
                <div
                  onClick={() => setActiveHighlightSegmentId("seg-6")}
                  className="p-3 rounded-xl bg-slate-950 border border-amber-900/60 cursor-pointer hover:border-amber-500/80 transition-colors"
                >
                  <div className="text-[11px] font-semibold text-amber-400 uppercase tracking-wider mb-1 flex items-center justify-between">
                    <span className="flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      Documented Allergies
                    </span>
                    <span className="text-[10px] text-amber-400 font-mono">Reported, Needs Verification</span>
                  </div>
                  <p className="text-amber-200/90 leading-relaxed">{clinicalNote.allergies}</p>
                </div>

                {/* Examination Findings */}
                <div
                  onClick={() => setActiveHighlightSegmentId("seg-8")}
                  className="p-3 rounded-xl bg-slate-950 border border-slate-800 cursor-pointer hover:border-sky-500/50 transition-colors"
                >
                  <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider mb-1 flex items-center justify-between">
                    <span>Physical Examination</span>
                    <span className="text-[10px] text-sky-400 font-mono">Cite: [seg-8]</span>
                  </div>
                  <p className="text-slate-200 leading-relaxed">{clinicalNote.examination_findings}</p>
                </div>

                {/* Assessment & Treatment Plan */}
                <div
                  onClick={() => setActiveHighlightSegmentId("seg-9")}
                  className="p-3 rounded-xl bg-slate-950 border border-slate-800 cursor-pointer hover:border-sky-500/50 transition-colors"
                >
                  <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider mb-1 flex items-center justify-between">
                    <span>Clinical Assessment & Plan</span>
                    <span className="text-[10px] text-sky-400 font-mono">Cite: [seg-9]</span>
                  </div>
                  <p className="text-white font-medium">{clinicalNote.assessment}</p>
                  <p className="text-slate-300 mt-1">{clinicalNote.treatment_plan}</p>
                </div>

                {/* STAGE 4: PRESCRIPTION ITEMS REVIEW */}
                {prescription && (
                  <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
                    <div className="flex items-center justify-between pb-2 border-b border-slate-800">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                        <Pill className="w-4 h-4 text-sky-400" />
                        <span>Prescription Orders ({prescription.items.length})</span>
                      </div>
                      <span className="text-[10px] uppercase font-mono px-2 py-0.5 rounded bg-slate-800 text-slate-400">
                        {prescription.status}
                      </span>
                    </div>

                    {/* Stage B: Clinical Safety Warnings */}
                    {prescription.blocking_warnings && prescription.blocking_warnings.length > 0 && (
                      <div className="p-2.5 rounded-lg bg-red-950/60 border border-red-800 text-[11px] text-red-200 space-y-1">
                        <div className="flex items-center gap-1 font-bold text-red-400">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          <span>BLOCKING CLINICAL SAFETY WARNINGS:</span>
                        </div>
                        {prescription.blocking_warnings.map((bw, idx) => (
                          <p key={idx} className="leading-snug">• {bw}</p>
                        ))}
                      </div>
                    )}

                    {prescription.non_blocking_warnings && prescription.non_blocking_warnings.length > 0 && (
                      <div className="p-2.5 rounded-lg bg-amber-950/40 border border-amber-800/80 text-[11px] text-amber-200 space-y-1">
                        <div className="flex items-center gap-1 font-semibold text-amber-400">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          <span>Clinical Advisories:</span>
                        </div>
                        {prescription.non_blocking_warnings.map((nbw, idx) => (
                          <p key={idx} className="leading-snug">• {nbw}</p>
                        ))}
                      </div>
                    )}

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

                        {/* Look-alike / Ambiguous Warning */}
                        {item.is_ambiguous && (
                          <div className="mt-1.5 p-1.5 rounded bg-red-900/50 border border-red-700/60 text-[11px] text-red-200">
                            <span className="font-bold text-red-400">⚠️ Possible Look-Alike / Misheard Drug: </span>
                            Candidates: {item.candidate_medicines?.join(", ")}. Doctor confirmation required.
                          </div>
                        )}

                        {/* Patient Suggested Warning */}
                        {item.status === "patient_suggested" && (
                          <div className="mt-1.5 p-1.5 rounded bg-amber-900/40 border border-amber-700/60 text-[11px] text-amber-200">
                            <span className="font-bold text-amber-400">⚠️ Patient-Suggested Order: </span>
                            Requested by patient; requires explicit attending doctor validation.
                          </div>
                        )}
                      </div>
                    ))}

                    {/* Prescription Doctor Approval Button */}
                    {prescription.status !== "approved" && (
                      <button
                        onClick={handleApprovePrescription}
                        disabled={isApprovingRx}
                        className="w-full mt-2 py-2 px-3 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <Lock className="w-3.5 h-3.5" />
                        <span>Sign & Approve Prescription Orders</span>
                      </button>
                    )}
                  </div>
                )}

                {/* STAGE A: UNCERTAIN & UNVERIFIED ITEMS REVIEW */}
                {clinicalNote.summary_json?.uncertain_items && clinicalNote.summary_json.uncertain_items.length > 0 && (
                  <div className="p-3.5 rounded-xl bg-amber-950/40 border border-amber-800/80 space-y-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-300">
                      <AlertTriangle className="w-4 h-4 text-amber-400" />
                      <span>Uncertain & Unverified Items ({clinicalNote.summary_json.uncertain_items.length})</span>
                    </div>
                    <div className="space-y-1.5">
                      {clinicalNote.summary_json.uncertain_items.map((uItem: any, idx: number) => (
                        <div key={idx} className="p-2 rounded bg-amber-950/60 border border-amber-900/60 text-[11px] text-amber-200">
                          <p className="font-medium">{uItem.value}</p>
                          {uItem.rejection_reason && (
                            <p className="text-[10px] text-amber-400 mt-0.5">Demotion Reason: {uItem.rejection_reason}</p>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Clinical Note Doctor Approval Button */}
                {clinicalNote.status !== "approved" && (
                  <div className="pt-2">
                    <button
                      onClick={handleApproveNote}
                      disabled={isApprovingNote}
                      className="w-full py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-lg shadow-emerald-600/20 flex items-center justify-center gap-2 transition-all"
                    >
                      <ShieldCheck className="w-4 h-4" />
                      <span>Approve & Cryptographically Lock Clinical Note</span>
                    </button>
                    <p className="text-[11px] text-slate-500 text-center mt-1.5">
                      Doctor approval required before official PDF generation.
                    </p>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>
      {/* STAGE G: PATIENT SUMMARY & MEDICINE SCHEDULE MODAL */}
      {showSummaryModal && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-2xl w-full p-6 shadow-2xl space-y-4 max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <div className="flex items-center gap-2">
                <Languages className="w-5 h-5 text-teal-400" />
                <h3 className="text-base font-bold text-white">Patient Summary & Medicine Schedule</h3>
              </div>
              <button
                onClick={() => setShowSummaryModal(false)}
                className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* MANDATORY REVIEW DISCLAIMER BANNER */}
            <div className="bg-amber-950/60 border border-amber-800 rounded-xl p-3 text-xs text-amber-300 flex items-center gap-2.5">
              <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0" />
              <div>
                <p className="font-semibold uppercase tracking-wider text-[11px]">For Doctor Review Before Sharing</p>
                <p className="text-amber-200/80 text-[11px] mt-0.5">
                  Generated solely from doctor-approved record fields. Must be clinically audited before sharing with patient.
                </p>
              </div>
            </div>

            {/* LANGUAGE SELECTOR TABS */}
            <div className="flex items-center gap-2 bg-slate-950 p-1.5 rounded-xl border border-slate-800">
              <span className="text-[11px] font-medium text-slate-400 px-2">Language:</span>
              {[
                { code: "en", label: "English" },
                { code: "hi", label: "Hindi (हिंदी)" },
                { code: "kn", label: "Kannada (ಕನ್ನಡ)" },
              ].map((lang) => (
                <button
                  key={lang.code}
                  onClick={() => openPatientSummaryModal(lang.code)}
                  className={`text-xs px-3 py-1 rounded-lg font-medium transition-all ${
                    summaryLanguage === lang.code
                      ? "bg-teal-600 text-white shadow-sm"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {lang.label}
                </button>
              ))}
            </div>

            {/* MODAL BODY */}
            <div className="overflow-y-auto flex-1 space-y-4 pr-1 text-xs">
              {isLoadingSummary ? (
                <div className="py-16 text-center text-slate-400 flex flex-col items-center justify-center gap-2">
                  <div className="w-6 h-6 border-2 border-teal-500 border-t-transparent rounded-full animate-spin" />
                  <span>Translating and compiling plain-language schedule...</span>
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

                  {/* MEDICINE SCHEDULE TABLE */}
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

                  {/* FOLLOW-UP INSTRUCTIONS */}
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

            {/* FOOTER ACTIONS */}
            <div className="pt-3 border-t border-slate-800 flex items-center justify-between">
              <button
                onClick={handleCreateReminders}
                className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-teal-300 border border-slate-700 text-xs font-semibold flex items-center gap-2 transition-all"
              >
                <CalendarPlus className="w-4 h-4 text-teal-400" />
                <span>Create Follow-up Reminders</span>
              </button>
              <button
                onClick={() => setShowSummaryModal(false)}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold transition-all"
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
