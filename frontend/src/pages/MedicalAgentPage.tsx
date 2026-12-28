import React, { useState, useEffect } from "react";
import {
  api,
  type Patient,
  type ClinicalExaminationReport,
  type AIProviderInfo,
  type MedicalAgentQueryResponse,
  type MedicalAgentSource,
  type TriageSeverity
} from "../api/client";
import {
  Stethoscope,
  ShieldAlert,
  AlertTriangle,
  CheckCircle2,
  FileText,
  Activity,
  Bot,
  Sparkles,
  Send,
  HelpCircle,
  FileSearch,
  Users,
  Search,
  Quote,
  Pill,
  ChevronRight
} from "lucide-react";

const SAMPLE_RECORDS = {
  lab_panel: `METROPOLITAN CLINICAL LABORATORY REPORT
PATIENT: Robert Davis, 58M | MRN: 4892019
Serum Creatinine: 2.4 mg/dL (Ref: 0.6 - 1.2 mg/dL) [HIGH - ABNORMAL]
Blood Urea Nitrogen (BUN): 32 mg/dL (Ref: 7.0 - 20.0 mg/dL) [HIGH]
eGFR: 28 mL/min/1.73m2 (Ref: > 60 mL/min) [CRITICAL REDUCTION]
Serum Potassium (K+): 5.8 mEq/L (Ref: 3.5 - 5.0 mEq/L) [HIGH - CRITICAL RISK]
Fasting Blood Glucose: 195 mg/dL (Ref: 70 - 99 mg/dL) [HIGH]
HbA1c: 8.4 % (Ref: 4.0 - 5.6 %) [ELEVATED]
Total Cholesterol: 242 mg/dL (Ref: 125 - 200 mg/dL) [HIGH]

CURRENT MEDICATIONS LIST:
1. Metformin 1000mg PO BID (Type 2 Diabetes Mellitus)
2. Lisinopril 20mg PO Daily (Essential Hypertension)
3. Atorvastatin 20mg PO QHS (Hyperlipidemia)`,

  imaging_cxr: `DEPARTMENT OF RADIOLOGY & DIAGNOSTIC IMAGING
EXAM: CHEST RADIOGRAPH (PA AND LATERAL)
PATIENT: Elena Rostova, 44F | INDICATION: 4 days of high fever (102.5F), productive mucopurulent cough, and right-sided pleuritic chest pain.

FINDINGS:
Cardiac silhouette and cardiothoracic ratio are within normal limits.
There is a dense, patchy airspace consolidation with prominent air bronchograms in the right lower lobe.
No evidence of pneumothorax. Blunting of the right costophrenic angle suggesting a small reactive parapneumonic pleural effusion.
Left lung field remains clear without focal infiltrate.

IMPRESSION:
1. Acute right lower lobe consolidation consistent with bacterial community-acquired pneumonia.
2. Small right-sided parapneumonic pleural effusion.`,

  discharge_summary: `HOSPITAL INPATIENT DISCHARGE SUMMARY
PATIENT: Marcus Vance, 67M | ADMISSION: 2026-10-18 | DISCHARGE: 2026-10-23
PRINCIPAL DIAGNOSIS: Acute Decompensated Heart Failure (HFrEF, EF 30%).
SECONDARY DIAGNOSES: Non-ischemic dilated cardiomyopathy, Stage 3a Chronic Kidney Disease, Type 2 Diabetes.

HOSPITAL COURSE:
Patient presented with 10 lb weight gain, bilateral 3+ pitting pedal edema, and orthopnea.
Successfully diuresed with IV Furosemide with resolution of pulmonary congestion.
Discharge Creatinine: 1.6 mg/dL (baseline 1.4 mg/dL). Discharge Potassium: 4.6 mEq/L.

DISCHARGE MEDICATIONS:
- Sacubitril/Valsartan (Entresto) 24/26mg PO BID
- Carvedilol 12.5mg PO BID
- Furosemide 40mg PO Daily
- Empagliflozin 10mg PO Daily
ALLERGIES: Sulfa Drugs (severe maculopapular rash).
FOLLOW-UP: Cardiology in 7 days; BMP check in 5 days.`
};

export const MedicalAgentPage: React.FC = () => {
  const [patients, setPatients] = useState<Patient[]>([]);
  const [selectedPatientId, setSelectedPatientId] = useState<string>("");
  const [availableProviders, setAvailableProviders] = useState<AIProviderInfo[]>([]);
  const [selectedProvider, setSelectedProvider] = useState<string>("gemini");

  const [activeMode, setActiveMode] = useState<"dossier" | "record" | "copilot">("dossier");
  const [recordText, setRecordText] = useState<string>(SAMPLE_RECORDS.lab_panel);
  const [recordTitle, setRecordTitle] = useState<string>("Comprehensive Metabolic & Renal Panel");

  const [isExamining, setIsExamining] = useState<boolean>(false);
  const [report, setReport] = useState<ClinicalExaminationReport | null>(null);

  // Co-Pilot Chat
  const [chatQuestion, setChatQuestion] = useState<string>("");
  const [chatLanguage, setChatLanguage] = useState<string>("en");
  const [isChatLoading, setIsChatLoading] = useState<boolean>(false);
  const [isStreaming, setIsStreaming] = useState<boolean>(false);
  const [chatMessages, setChatMessages] = useState<Array<{ sender: "user" | "agent"; text: string; citations?: string[]; sources?: MedicalAgentSource[]; reasoning?: string }>>([
    {
      sender: "agent",
      text: "Hello, I am Dr. MediScribe Sentinel. I answer questions grounded in authorized uploaded reports, explain medical terms in simple language, summarize consultation history, and respond in English, Hindi, Kannada, Tamil, Telugu, Marathi, Bengali, Spanish, French, or Arabic.",
    }
  ]);

  useEffect(() => {
    const initData = async () => {
      try {
        const [pts, caps] = await Promise.all([
          api.getPatients(),
          api.getAgentCapabilities(),
        ]);
        setPatients(pts);
        if (pts.length > 0) setSelectedPatientId(pts[0].id);
        if (caps.providers && caps.providers.length > 0) {
          setAvailableProviders(caps.providers);
          const active = caps.providers.find((p) => p.is_active);
          if (active) setSelectedProvider(active.id);
        }
      } catch {
        // Handled silently
      }
    };
    initData();
  }, []);

  const handleExamineRecord = async () => {
    if (!recordText.trim()) return;
    setIsExamining(true);
    try {
      const selectedPatient = patients.find((p) => p.id === selectedPatientId);
      const res = await api.examineRecord({
        text: recordText,
        title: recordTitle,
        patient_context: selectedPatient ? `${selectedPatient.first_name} ${selectedPatient.last_name}, DOB: ${selectedPatient.date_of_birth}` : undefined,
        patient_allergies: selectedPatient?.known_allergies,
        provider: selectedProvider,
      });
      setReport(res);
    } catch {
      // Handled
    } finally {
      setIsExamining(false);
    }
  };

  const handleExaminePatientDossier = async () => {
    if (!selectedPatientId) return;
    setIsExamining(true);
    try {
      const res = await api.examinePatient(selectedPatientId, selectedProvider);
      setReport(res);
    } catch {
      // Handled
    } finally {
      setIsExamining(false);
    }
  };

  const handleSendChat = async (questionText?: string) => {
    const q = questionText || chatQuestion;
    if (!q.trim() || isChatLoading || isStreaming) return;

    const userMsg = q.trim();
    setChatMessages((prev) => [...prev, { sender: "user", text: userMsg }]);
    setChatQuestion("");
    setIsChatLoading(true);

    try {
      const contextText = report
        ? `EXAMINED REPORT SUMMARY:\n${report.executive_clinical_summary}\n\nTRIAGE: ${report.triage_level}\n\nFINDINGS:\n${report.abnormal_findings.map((a) => `${a.test_or_parameter}: ${a.observed_value} (${a.clinical_significance})`).join("\n")}`
        : recordText;

      const res: MedicalAgentQueryResponse = await api.queryMedicalAgent({
        question: userMsg,
        patient_id: selectedPatientId || undefined,
        custom_record_context: contextText,
        language: chatLanguage,
        provider: selectedProvider,
      });

      const fullText = res.answer || "Clinical examination analysis complete.";
      const words = fullText.split(" ");

      // Initial empty message for streaming
      setChatMessages((prev) => [
        ...prev,
        {
          sender: "agent",
          text: "",
          citations: res.citations,
          sources: res.sources,
          reasoning: res.clinical_reasoning,
        }
      ]);
      setIsChatLoading(false);
      setIsStreaming(true);

      let currentWordIdx = 0;
      const streamTimer = setInterval(() => {
        currentWordIdx += 2;
        if (currentWordIdx >= words.length) {
          clearInterval(streamTimer);
          setIsStreaming(false);
          setChatMessages((prev) => {
            const next = [...prev];
            if (next.length > 0) {
              next[next.length - 1] = {
                ...next[next.length - 1],
                text: fullText
              };
            }
            return next;
          });
        } else {
          const partial = words.slice(0, currentWordIdx).join(" ");
          setChatMessages((prev) => {
            const next = [...prev];
            if (next.length > 0) {
              next[next.length - 1] = {
                ...next[next.length - 1],
                text: partial
              };
            }
            return next;
          });
        }
      }, 20);
    } catch {
      setIsChatLoading(false);
      setIsStreaming(false);
      setChatMessages((prev) => [
        ...prev,
        {
          sender: "agent",
          text: "I encountered an error communicating with the clinical reasoning engine. Please ensure your backend is accessible.",
        }
      ]);
    }
  };

  const getTriageBadge = (severity: TriageSeverity) => {
    switch (severity) {
      case "critical":
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider bg-rose-500/20 text-rose-400 border border-rose-500/40 animate-pulse">
            <ShieldAlert className="w-3.5 h-3.5 text-rose-400" />
            CRITICAL EMERGENCY
          </span>
        );
      case "urgent":
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider bg-amber-500/20 text-amber-400 border border-amber-500/40">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
            URGENT EVALUATION
          </span>
        );
      case "abnormal":
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider bg-sky-500/20 text-sky-400 border border-sky-500/40">
            <Activity className="w-3.5 h-3.5 text-sky-400" />
            ABNORMAL - CLINICAL ATTENTION
          </span>
        );
      case "borderline":
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider bg-purple-500/20 text-purple-400 border border-purple-500/40">
            <AlertTriangle className="w-3.5 h-3.5 text-purple-400" />
            BORDERLINE MONITORING
          </span>
        );
      case "normal":
      default:
        return (
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider bg-emerald-500/20 text-emerald-400 border border-emerald-500/40">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
            NORMAL / STABLE
          </span>
        );
    }
  };

  return (
    <div className="space-y-6 pb-12">
      {/* Top Banner / Hero Card with 3D Glass Elevation */}
      <div className="glass-panel relative overflow-hidden rounded-2xl border border-white/10 p-6 shadow-2xl">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-4">
            <div className="w-14 h-14 rounded-2xl bg-gradient-to-tr from-violet-600 via-indigo-600 to-cyan-400 flex items-center justify-center shadow-lg shadow-violet-500/30 ring-1 ring-white/20 flex-shrink-0">
              <Stethoscope className="w-7 h-7 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-2xl font-bold bg-gradient-to-r from-white via-slate-100 to-cyan-200 bg-clip-text text-transparent tracking-tight">
                  Dr. MediScribe Sentinel
                </h1>
                <span className="px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-violet-950/60 text-cyan-300 border border-violet-500/30 shadow-[0_0_10px_rgba(139,92,246,0.2)]">
                  Clinical AI Examiner
                </span>
              </div>
              <p className="text-xs text-slate-300 mt-1 max-w-2xl leading-relaxed">
                Specialized Medical AI Agent for deep examination of all clinical records: Laboratory Panels, Diagnostic Radiology, Consultation Transcripts, Hospital Discharge Summaries, and Multi-Document Patient Dossiers.
              </p>
            </div>
          </div>

          {/* Engine Selector Dropdown */}
          <div className="flex items-center gap-2 bg-[#060c1d]/90 border border-white/10 rounded-xl px-3 py-2 shadow-inner">
            <Bot className="w-4 h-4 text-cyan-400 flex-shrink-0" />
            <div className="text-left">
              <div className="text-[10px] text-slate-400 font-medium">AI Clinical Engine:</div>
              <select
                value={selectedProvider}
                onChange={(e) => setSelectedProvider(e.target.value)}
                className="bg-transparent text-xs text-white font-medium focus:outline-none cursor-pointer"
              >
                {availableProviders.map((prov) => (
                  <option key={prov.id} value={prov.id} className="bg-[#080f24] text-white">
                    {prov.name} {prov.is_active ? "(Active)" : prov.is_configured ? "(Configured)" : ""}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Mode Navigation Tabs */}
        <div className="flex items-center gap-2 mt-6 pt-4 border-t border-white/[0.08] overflow-x-auto no-scrollbar">
          <button
            onClick={() => setActiveMode("dossier")}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
              activeMode === "dossier"
                ? "bg-gradient-to-r from-violet-600 to-blue-600 text-white shadow-lg shadow-violet-600/30 ring-1 ring-white/20"
                : "bg-white/[0.05] text-slate-300 hover:text-white hover:bg-white/[0.08]"
            }`}
          >
            <Users className="w-3.5 h-3.5 text-cyan-300" />
            <span>Patient Dossier Examination</span>
          </button>
          <button
            onClick={() => setActiveMode("record")}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
              activeMode === "record"
                ? "bg-gradient-to-r from-violet-600 to-blue-600 text-white shadow-lg shadow-violet-600/30 ring-1 ring-white/20"
                : "bg-white/[0.05] text-slate-300 hover:text-white hover:bg-white/[0.08]"
            }`}
          >
            <FileSearch className="w-3.5 h-3.5 text-cyan-300" />
            <span>Single Record / Document Inspector</span>
          </button>
          <button
            onClick={() => setActiveMode("copilot")}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
              activeMode === "copilot"
                ? "bg-gradient-to-r from-violet-600 to-blue-600 text-white shadow-lg shadow-violet-600/30 ring-1 ring-white/20"
                : "bg-white/[0.05] text-slate-300 hover:text-white hover:bg-white/[0.08]"
            }`}
          >
            <Bot className="w-3.5 h-3.5 text-cyan-300" />
            <span>Clinical Co-Pilot QA</span>
          </button>
        </div>
      </div>

      {/* Main Mode View */}
      {activeMode === "dossier" && (
        <div className="glass-panel border border-white/10 rounded-2xl p-5 space-y-4 shadow-xl">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                <Users className="w-4 h-4 text-blue-400" />
                <span>Examine Patient Longitudinal Chart Dossier</span>
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Audits all historical encounters, transcripts, clinical notes, and attached lab/imaging reports.
              </p>
            </div>

            <div className="flex items-center gap-3">
              <select
                value={selectedPatientId}
                onChange={(e) => setSelectedPatientId(e.target.value)}
                className="bg-slate-800 border border-slate-700 text-xs text-white rounded-xl px-3 py-2 focus:outline-none focus:border-blue-500"
              >
                {patients.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.first_name} {p.last_name} (MRN: {p.mrn || p.id.slice(0, 8)})
                  </option>
                ))}
              </select>

              <button
                onClick={handleExaminePatientDossier}
                disabled={isExamining || !selectedPatientId}
                className="flex items-center gap-2 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium shadow-md shadow-blue-600/20 disabled:opacity-50 transition-all cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{isExamining ? "Auditing Chart..." : "Examine Full Patient Chart"}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {activeMode === "record" && (
        <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                <FileText className="w-4 h-4 text-sky-400" />
                <span>Single Medical Record Inspector</span>
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Paste or inspect any medical document, laboratory report, radiology note, or discharge summary.
              </p>
            </div>

            {/* Quick Sample Presets */}
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[10px] text-slate-400 font-medium mr-1">Quick Load:</span>
              <button
                onClick={() => {
                  setRecordText(SAMPLE_RECORDS.lab_panel);
                  setRecordTitle("Metabolic & Renal Lab Panel");
                }}
                className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-300 transition-colors"
              >
                Lab Panel
              </button>
              <button
                onClick={() => {
                  setRecordText(SAMPLE_RECORDS.imaging_cxr);
                  setRecordTitle("Chest X-Ray Pneumonia Report");
                }}
                className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-300 transition-colors"
              >
                Chest X-Ray
              </button>
              <button
                onClick={() => {
                  setRecordText(SAMPLE_RECORDS.discharge_summary);
                  setRecordTitle("Heart Failure Discharge Summary");
                }}
                className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-300 transition-colors"
              >
                Discharge Note
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <input
              type="text"
              value={recordTitle}
              onChange={(e) => setRecordTitle(e.target.value)}
              placeholder="Record Title (e.g. CBC with Differential)"
              className="md:col-span-2 bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-blue-500"
            />
            <button
              onClick={handleExamineRecord}
              disabled={isExamining || !recordText.trim()}
              className="flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium shadow-md shadow-blue-600/20 disabled:opacity-50 transition-all cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{isExamining ? "Examining Record..." : "Examine Record with AI"}</span>
            </button>
          </div>

          <textarea
            value={recordText}
            onChange={(e) => setRecordText(e.target.value)}
            rows={7}
            placeholder="Paste raw medical record text here (labs, imaging, notes)..."
            className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 text-xs text-slate-200 font-mono focus:outline-none focus:border-blue-500 leading-relaxed resize-y"
          />
        </div>
      )}

      {/* Loading State Indicator */}
      {isExamining && (
        <div className="bg-slate-900 border border-blue-500/30 rounded-2xl p-8 text-center space-y-3">
          <div className="w-10 h-10 border-2 border-blue-500/30 border-t-blue-500 rounded-full animate-spin mx-auto" />
          <h3 className="text-sm font-semibold text-white">Dr. MediScribe Sentinel is Examining the Medical Records...</h3>
          <p className="text-xs text-slate-400 max-w-md mx-auto">
            Extracting biomarkers, testing physiological reference ranges, checking for drug-drug & renal contraindications, and formulating differential diagnoses.
          </p>
        </div>
      )}

      {/* Examination Report Display */}
      {report && !isExamining && (
        <div className="space-y-6">
          {/* Executive Overview & Triage Bar */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-800">
              <div>
                <div className="text-[10px] text-slate-400 uppercase tracking-wider font-semibold">
                  Clinical Examination Report
                </div>
                <h2 className="text-lg font-bold text-white mt-0.5">{report.record_title}</h2>
                {report.patient_identifier && (
                  <p className="text-xs text-slate-400 mt-0.5">Patient: {report.patient_identifier}</p>
                )}
              </div>
              <div className="flex items-center gap-3">
                {getTriageBadge(report.triage_level)}
                <span className="text-[11px] text-slate-400 font-mono">
                  Engine: <span className="text-slate-300 font-semibold">{report.provider_info.provider}</span> ({report.provider_info.model})
                </span>
              </div>
            </div>

            {/* Executive Summary */}
            <div className="bg-slate-950/60 rounded-xl p-4 border border-slate-800/80">
              <div className="text-xs font-semibold text-blue-400 flex items-center gap-1.5 mb-1.5">
                <Stethoscope className="w-3.5 h-3.5" />
                <span>Executive Clinical Assessment</span>
              </div>
              <p className="text-xs text-slate-200 leading-relaxed">
                {report.executive_clinical_summary}
              </p>
            </div>
          </div>

          {/* Clinical Alerts / Red Flags */}
          {report.clinical_alerts.length > 0 && (
            <div className="bg-slate-900 border border-rose-500/30 rounded-2xl p-5 space-y-3">
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-rose-400" />
                <h3 className="text-sm font-bold text-white">
                  Clinical Red Flags & Safety Alerts ({report.clinical_alerts.length})
                </h3>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {report.clinical_alerts.map((alert, idx) => (
                  <div
                    key={idx}
                    className="bg-slate-950 border border-rose-500/20 rounded-xl p-3.5 space-y-2 hover:border-rose-500/40 transition-colors"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <h4 className="text-xs font-bold text-rose-300 leading-snug">{alert.title}</h4>
                      <span className="text-[10px] uppercase font-bold px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/30">
                        {alert.severity}
                      </span>
                    </div>
                    <p className="text-xs text-slate-300 leading-relaxed">{alert.description}</p>
                    <div className="bg-slate-900/80 rounded-lg p-2 text-[11px] space-y-1">
                      <div className="text-amber-400 font-semibold flex items-center gap-1">
                        <ChevronRight className="w-3 h-3" />
                        <span>Action: {alert.recommended_action}</span>
                      </div>
                      <div className="text-slate-400 italic">
                        Evidence: "{alert.evidence_quote}"
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Abnormal Findings Grid */}
          {report.abnormal_findings.length > 0 && (
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Activity className="w-4 h-4 text-sky-400" />
                  <h3 className="text-sm font-bold text-white">
                    Abnormal Findings & Biomarkers ({report.abnormal_findings.length})
                  </h3>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-400 font-semibold">
                      <th className="py-2 px-3">Test / Observation</th>
                      <th className="py-2 px-3">Observed Value</th>
                      <th className="py-2 px-3">Reference Range</th>
                      <th className="py-2 px-3">Severity</th>
                      <th className="py-2 px-3">Pathophysiological Significance</th>
                      <th className="py-2 px-3">Source Citation</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {report.abnormal_findings.map((item, idx) => (
                      <tr key={idx} className="hover:bg-slate-800/30 transition-colors">
                        <td className="py-2.5 px-3 font-medium text-white">{item.test_or_parameter}</td>
                        <td className="py-2.5 px-3 font-semibold text-rose-300">{item.observed_value}</td>
                        <td className="py-2.5 px-3 text-slate-400 font-mono text-[11px]">{item.reference_range || "N/A"}</td>
                        <td className="py-2.5 px-3">
                          <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                            item.severity === "critical"
                              ? "bg-rose-500/20 text-rose-400 border border-rose-500/30"
                              : item.severity === "urgent"
                              ? "bg-amber-500/20 text-amber-400 border border-amber-500/30"
                              : "bg-sky-500/20 text-sky-400 border border-sky-500/30"
                          }`}>
                            {item.severity}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-slate-300 max-w-xs">{item.clinical_significance}</td>
                        <td className="py-2.5 px-3 text-slate-400 italic text-[11px] max-w-xs">"{item.source_quote}"</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Differential Diagnoses Matrix */}
          {report.differential_diagnoses.length > 0 && (
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3">
              <div className="flex items-center gap-2">
                <Search className="w-4 h-4 text-purple-400" />
                <h3 className="text-sm font-bold text-white">
                  Differential Diagnoses Matrix ({report.differential_diagnoses.length})
                </h3>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {report.differential_diagnoses.map((diff, idx) => (
                  <div key={idx} className="bg-slate-950 border border-slate-800 rounded-xl p-3.5 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <h4 className="text-xs font-bold text-white">{diff.condition_name}</h4>
                      {diff.icd10_code && (
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-800 text-purple-300">
                          {diff.icd10_code}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      Likelihood: <span className="font-semibold text-slate-200">{diff.likelihood}</span>
                    </div>
                    {diff.supporting_evidence.length > 0 && (
                      <div className="text-[11px] text-slate-300">
                        <span className="text-emerald-400 font-medium">Supporting: </span>
                        {diff.supporting_evidence.join(", ")}
                      </div>
                    )}
                    {diff.recommended_confirmatory_workup.length > 0 && (
                      <div className="text-[11px] text-slate-400 pt-1 border-t border-slate-800">
                        <span className="text-sky-400 font-medium">Workup: </span>
                        {diff.recommended_confirmatory_workup.join(", ")}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Recommended Action Plan */}
          {report.recommended_actions.length > 0 && (
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                <h3 className="text-sm font-bold text-white">
                  Recommended Action Plan ({report.recommended_actions.length})
                </h3>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {report.recommended_actions.map((act, idx) => (
                  <div key={idx} className="bg-slate-950 border border-slate-800 rounded-xl p-3 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-blue-400">
                        {act.category}
                      </span>
                      <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                        act.urgency === "immediate"
                          ? "bg-rose-500/20 text-rose-300"
                          : act.urgency === "urgent"
                          ? "bg-amber-500/20 text-amber-300"
                          : "bg-slate-800 text-slate-400"
                      }`}>
                        {act.urgency}
                      </span>
                    </div>
                    <p className="text-xs text-white font-medium">{act.action}</p>
                    <p className="text-[11px] text-slate-400">{act.rationale}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Evidence Grounding Quotes */}
          {report.evidence_grounding.length > 0 && (
            <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-4">
              <div className="text-xs font-semibold text-slate-400 flex items-center gap-1.5 mb-2">
                <Quote className="w-3.5 h-3.5 text-slate-500" />
                <span>Verified Evidence Citations (Zero Hallucination Grounding)</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {report.evidence_grounding.map((quote, idx) => (
                  <div
                    key={idx}
                    className="text-[11px] text-slate-300 bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1 font-mono"
                  >
                    "{quote}"
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Interactive Clinical Co-Pilot Chat View */}
      {activeMode === "copilot" && (
        <div className="glass-panel border border-white/10 rounded-2xl flex flex-col h-[650px] overflow-hidden shadow-2xl relative">
          {/* Header */}
          <div className="p-4 border-b border-white/[0.08] flex items-center justify-between bg-[#060c1d]/70 backdrop-blur-md">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-violet-600 to-blue-600 border border-violet-400/30 flex items-center justify-center shadow-md shadow-violet-600/30">
                <Bot className="w-4 h-4 text-cyan-300" />
              </div>
              <div>
                <h3 className="text-xs font-bold text-white flex items-center gap-2">
                  <span>Dr. MediScribe Sentinel Co-Pilot</span>
                  <span className="text-[10px] px-2 py-0.2 rounded-full bg-cyan-950/60 text-cyan-300 border border-cyan-500/30 font-mono">
                    Diagnostic AI
                  </span>
                </h3>
                <p className="text-[10px] text-slate-400">Streaming conversational clinical examiner • Verifiable evidence-grounded queries</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Assistant response language"
                value={chatLanguage}
                onChange={(e) => setChatLanguage(e.target.value)}
                className="bg-[#060c1d] border border-cyan-500/30 rounded-lg px-2 py-1 text-[11px] font-semibold text-cyan-200 focus:outline-none cursor-pointer"
              >
                <option value="en">English</option>
                <option value="hi">Hindi (हिन्दी)</option>
                <option value="kn">Kannada (ಕನ್ನಡ)</option>
                <option value="ta">Tamil (தமிழ்)</option>
                <option value="te">Telugu (తెలుగు)</option>
                <option value="mr">Marathi (मराठी)</option>
                <option value="bn">Bengali (বাংলা)</option>
                <option value="es">Spanish (Español)</option>
                <option value="fr">French (Français)</option>
                <option value="ar">Arabic (العربية)</option>
              </select>
              {isStreaming && (
                <span className="text-[10px] text-cyan-400 font-mono flex items-center gap-1 bg-cyan-950/60 border border-cyan-500/30 px-2 py-0.5 rounded-full animate-pulse">
                  <span className="w-1.5 h-1.5 rounded-full bg-cyan-400" />
                  Streaming Response...
                </span>
              )}
              <span className="text-[10px] text-emerald-400 font-semibold flex items-center gap-1 bg-emerald-950/60 border border-emerald-500/30 px-2 py-0.5 rounded-full">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                Active Co-Pilot
              </span>
            </div>
          </div>

          {/* Messages Container */}
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {chatMessages.map((msg, idx) => (
              <div
                key={idx}
                className={`flex gap-3 max-w-3xl ${msg.sender === "user" ? "ml-auto flex-row-reverse" : ""}`}
              >
                <div className={`w-8 h-8 rounded-xl flex items-center justify-center flex-shrink-0 shadow-sm ${
                  msg.sender === "user" ? "bg-gradient-to-br from-blue-600 to-indigo-600 text-white" : "bg-[#080f28] text-cyan-400 border border-white/10"
                }`}>
                  {msg.sender === "user" ? <Users className="w-4 h-4" /> : <Bot className="w-4 h-4" />}
                </div>
                <div className={`rounded-2xl p-4 text-xs leading-relaxed space-y-2.5 ${
                  msg.sender === "user"
                    ? "bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-lg shadow-blue-600/20"
                    : "glass-card-3d border border-white/10 text-slate-200"
                }`}>
                  {msg.sender === "agent" && (
                    <div className="flex items-center justify-between gap-2 border-b border-white/[0.08] pb-2 flex-wrap">
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-violet-950/80 text-violet-300 border border-violet-500/40 shadow-sm flex items-center gap-1">
                        <Sparkles className="w-3 h-3 text-cyan-400" />
                        <span>AI Suggestion • Doctor Verification Required</span>
                      </span>
                      <span className="text-[10px] font-mono text-cyan-400">
                        {selectedProvider.toUpperCase()}
                      </span>
                    </div>
                  )}

                  <div className="text-slate-200 leading-relaxed whitespace-pre-line">
                    {msg.text}
                    {isStreaming && idx === chatMessages.length - 1 && (
                      <span className="inline-block w-1.5 h-3.5 bg-cyan-400 ml-1 animate-pulse align-middle" />
                    )}
                  </div>

                  {msg.reasoning && (
                    <div className="p-2.5 rounded-xl bg-black/40 border border-white/[0.07] space-y-1">
                      <span className="text-[10px] font-mono font-bold text-violet-300 uppercase tracking-wider block">
                        Diagnostic Reasoning Chain:
                      </span>
                      <p className="text-[11px] text-slate-400 leading-relaxed font-mono">
                        {msg.reasoning}
                      </p>
                    </div>
                  )}

                  {msg.sources && msg.sources.length > 0 && (
                    <div className="pt-2 border-t border-white/[0.08] space-y-1.5">
                      <div className="text-[10px] font-bold text-emerald-400 uppercase tracking-wider flex items-center gap-1">
                        <FileText className="w-3 h-3" />
                        <span>Patient Record Sources ({msg.sources.length})</span>
                      </div>
                      <div className="space-y-1">
                        {msg.sources.map((src, sIdx) => (
                          <div key={`${src.id}-${sIdx}`} className="text-[10px] bg-emerald-950/25 border border-emerald-500/20 p-2 rounded-lg space-y-0.5">
                            <div className="flex items-center justify-between gap-2 font-mono">
                              <span className="text-emerald-300 font-semibold">{src.title}</span>
                              <span className="text-slate-500">{src.source_type}{src.date ? ` • ${src.date}` : ""}</span>
                            </div>
                            <div className="text-slate-400 italic truncate">{src.excerpt}</div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {msg.citations && msg.citations.length > 0 && (
                    <div className="pt-2 border-t border-white/[0.08] space-y-1">
                      <div className="text-[10px] font-bold text-cyan-400 uppercase tracking-wider flex items-center gap-1">
                        <Quote className="w-3 h-3" />
                        <span>Evidence Grounding Quotes</span>
                      </div>
                      <div className="space-y-1">
                        {msg.citations.map((c, cIdx) => (
                          <div key={cIdx} className="text-[10px] text-slate-400 italic bg-white/[0.03] p-1.5 rounded-lg border border-white/[0.04]">
                            "{c}"
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ))}
            {isChatLoading && (
              <div className="flex gap-3 max-w-2xl">
                <div className="w-8 h-8 rounded-xl bg-[#080f28] text-cyan-400 border border-white/10 flex items-center justify-center flex-shrink-0">
                  <Bot className="w-4 h-4 animate-spin" />
                </div>
                <div className="rounded-2xl p-3.5 glass-card-3d border border-white/10 text-xs text-slate-400 flex items-center gap-2">
                  <div className="w-2 h-2 rounded-full bg-cyan-400 animate-bounce" />
                  <div className="w-2 h-2 rounded-full bg-violet-400 animate-bounce [animation-delay:0.2s]" />
                  <div className="w-2 h-2 rounded-full bg-blue-400 animate-bounce [animation-delay:0.4s]" />
                  <span className="text-[11px] text-cyan-300 ml-1">Reasoning with clinical evidence...</span>
                </div>
              </div>
            )}
          </div>

          {/* Suggested Quick Prompt Pills */}
          <div className="p-3 border-t border-white/[0.08] bg-[#060c1d]/90 flex items-center gap-2 overflow-x-auto no-scrollbar">
            <span className="text-[10px] text-slate-400 font-semibold uppercase tracking-wider whitespace-nowrap">Suggested Queries:</span>
            <button
              onClick={() => handleSendChat("Summarize this patient's consultation history and active medications.")}
              className="px-3 py-1.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-[11px] text-slate-300 whitespace-nowrap transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <FileSearch className="w-3.5 h-3.5 text-emerald-400" />
              <span>Summarize History</span>
            </button>
            <button
              onClick={() => handleSendChat("Explain HbA1c, creatinine, and leukocytosis in simple language.")}
              className="px-3 py-1.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-[11px] text-slate-300 whitespace-nowrap transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <HelpCircle className="w-3.5 h-3.5 text-amber-400" />
              <span>Explain Terms</span>
            </button>
            <button
              onClick={() => handleSendChat("What abnormal values appear in the uploaded medical reports?")}
              className="px-3 py-1.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-[11px] text-slate-300 whitespace-nowrap transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <Activity className="w-3.5 h-3.5 text-cyan-400" />
              <span>Uploaded Reports</span>
            </button>
            <button
              onClick={() => handleSendChat("Are there any contraindications between the current medications and kidney function?")}
              className="px-3 py-1.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-[11px] text-slate-300 whitespace-nowrap transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <Pill className="w-3.5 h-3.5 text-cyan-400" />
              <span>Check Drug-Renal Safety</span>
            </button>
            <button
              onClick={() => handleSendChat("What are the top 3 differential diagnoses to rule out?")}
              className="px-3 py-1.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-[11px] text-slate-300 whitespace-nowrap transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <HelpCircle className="w-3.5 h-3.5 text-violet-400" />
              <span>Top Differentials</span>
            </button>
            <button
              onClick={() => handleSendChat("What follow-up laboratory workup should be ordered?")}
              className="px-3 py-1.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-[11px] text-slate-300 whitespace-nowrap transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <Activity className="w-3.5 h-3.5 text-emerald-400" />
              <span>Follow-up Workup</span>
            </button>
          </div>

          {/* Input Bar */}
          <div className="p-3.5 border-t border-white/[0.08] bg-[#060c1d]/95 flex items-center gap-2.5">
            <input
              type="text"
              value={chatQuestion}
              onChange={(e) => setChatQuestion(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleSendChat()}
              placeholder="Ask Dr. MediScribe Sentinel a medical or diagnostic question..."
              className="flex-1 bg-black/40 border border-white/10 rounded-xl px-4 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500/50 focus:ring-2 focus:ring-violet-500/30 transition-all shadow-inner"
            />
            <button
              onClick={() => handleSendChat()}
              disabled={isChatLoading || isStreaming || !chatQuestion.trim()}
              className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 shadow-lg shadow-violet-600/30 transition-all cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Send</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
