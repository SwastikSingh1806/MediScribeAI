import React, { useState, useEffect, useCallback, useRef } from "react";
import {
  api,
  type Patient,
  type DocumentOCRResult,
  type ClinicalExaminationReport,
  type ClinicalDocumentItem,
  type AIProviderInfo,
  type PatientLabTrendsResponse
} from "../api/client";
import {
  FileScan,
  Upload,
  CheckCircle2,
  Sparkles,
  ShieldCheck,
  AlertTriangle,
  AlertOctagon,
  Activity,
  TrendingUp,
  TrendingDown,
  RefreshCw,
  FileText,
  Stethoscope,
  Copy,
  Filter,
  Clock,
  ArrowUpRight,
  History,
  Eye,
  EyeOff,
  ChevronLeft,
  Search,
  Maximize2,
  Minimize2
} from "lucide-react";

interface DocumentOCRPageProps {
  onNavigateToAgent?: () => void;
}

export const DocumentOCRPage: React.FC<DocumentOCRPageProps> = ({ onNavigateToAgent }) => {
  const [patients, setPatients] = useState<Patient[]>([]);
  const [selectedPatientId, setSelectedPatientId] = useState("");
  
  // Navigation / Page Modes: "history" | "view" | "upload" | "trends"
  const [activeMode, setActiveMode] = useState<"history" | "view" | "upload" | "trends">("view");

  // Longitudinal Lab Trends State
  const [labTrends, setLabTrends] = useState<PatientLabTrendsResponse | null>(null);
  const [isLoadingTrends, setIsLoadingTrends] = useState(false);
  const [selectedTrendTest, setSelectedTrendTest] = useState<string>("");

  // History & Documents
  const [documents, setDocuments] = useState<ClinicalDocumentItem[]>([]);
  const [historyScope, setHistoryScope] = useState<"current" | "all">("current");
  const [historySearch, setHistorySearch] = useState("");
  const [historySeverityFilter, setHistorySeverityFilter] = useState<string>("all");
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);

  // Active Document State
  const [activeDoc, setActiveDoc] = useState<ClinicalDocumentItem | null>(null);
  const [ocrResult, setOcrResult] = useState<DocumentOCRResult | null>(null);
  const [medicalSummary, setMedicalSummary] = useState<ClinicalExaminationReport | null>(null);
  
  // UI States
  const [isUploading, setIsUploading] = useState(false);
  const [isSummarizing, setIsSummarizing] = useState(false);
  const [activeStepTab, setActiveStepTab] = useState<"original" | "grayscale" | "denoised" | "clahe" | "thresholded">("thresholded");
  const [showScanSection, setShowScanSection] = useState(true);
  const [isScanExpanded, setIsScanExpanded] = useState(false);
  const [showRawTextEditor, setShowRawTextEditor] = useState(false);
  const [verifiedText, setVerifiedText] = useState("");
  const [isVerified, setIsVerified] = useState(false);
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [failedImageKey, setFailedImageKey] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Helper to safely resolve image URLs (supporting relative backend paths, proxies, and base64)
  const resolveImageUrl = (url?: string) => {
    if (!url) return "";
    if (url.startsWith("data:") || url.startsWith("blob:") || url.startsWith("http://") || url.startsWith("https://")) {
      return url;
    }
    const host = typeof window !== "undefined" && window.location && window.location.hostname ? window.location.hostname : "localhost";
    return `http://${host}:8000${url.startsWith("/") ? "" : "/"}${url}`;
  };

  // Filter for exact numbers in the summary
  const [filterOutOfRangeOnly, setFilterOutOfRangeOnly] = useState(false);
  const [searchBiomarker, setSearchBiomarker] = useState("");

  // AI Provider settings
  const [providers, setProviders] = useState<AIProviderInfo[]>([]);
  const [selectedProvider, setSelectedProvider] = useState<string>("");

  useEffect(() => {
    const fetchInitialData = async () => {
      try {
        const pts = await api.getPatients();
        setPatients(pts);
        if (pts.length > 0) setSelectedPatientId(pts[0].id);

        const provResp = await api.getAIProviders();
        setProviders(provResp.providers);
        setSelectedProvider(provResp.active_provider || "gemini");
      } catch {
        // handled
      }
    };
    fetchInitialData();
  }, []);

  // Instantly open a document for view and summary
  const openDocumentInstantly = useCallback(async (doc: ClinicalDocumentItem) => {
    setActiveDoc(doc);
    setActiveMode("view");
    setVerifiedText(doc.extracted_text || "");
    setIsVerified(doc.status === "verified");

    // If summary is already cached on the document item, display it instantly (0 ms latency)
    if (doc.summary_json) {
      setMedicalSummary(doc.summary_json);
    } else {
      // Fetch details or generate summary
      setIsSummarizing(true);
      try {
        const detail = await api.getDocumentDetails(doc.id);
        setActiveDoc(detail);
        if (detail.summary_json) {
          setMedicalSummary(detail.summary_json);
        } else {
          const sum = await api.summarizeDocument(doc.id, selectedProvider);
          setMedicalSummary(sum);
        }
      } catch {
        // handled
      } finally {
        setIsSummarizing(false);
      }
    }
  }, [selectedProvider]);

  // Fetch documents for history
  const fetchDocuments = useCallback(async (patientId?: string) => {
    setIsLoadingHistory(true);
    try {
      const pid = historyScope === "current" ? patientId : undefined;
      const docs = await api.getDocuments(pid);
      setDocuments(docs);

      // If active doc is not set, set active doc to the most recent one
      if (!activeDoc && docs.length > 0) {
        openDocumentInstantly(docs[0]);
      }
    } catch {
      // handled
    } finally {
      setIsLoadingHistory(false);
    }
  }, [historyScope, activeDoc, openDocumentInstantly]);

  const fetchTrends = useCallback(async (pid: string) => {
    if (!pid) return;
    setIsLoadingTrends(true);
    try {
      const data = await api.getPatientLabTrends(pid);
      setLabTrends(data);
      if (data.trends && data.trends.length > 0) {
        setSelectedTrendTest((prev) => prev || data.trends[0].test_name);
      }
    } catch {
      // handled
    } finally {
      setIsLoadingTrends(false);
    }
  }, []);

  useEffect(() => {
    let isSubscribed = true;
    if (selectedPatientId) {
      const loadPatientData = async () => {
        try {
          const pid = historyScope === "current" ? selectedPatientId : undefined;
          const [docs, trendsData] = await Promise.all([
            api.getDocuments(pid).catch(() => []),
            api.getPatientLabTrends(selectedPatientId).catch(() => null)
          ]);
          if (!isSubscribed) return;
          setDocuments(docs);
          if (!activeDoc && docs.length > 0) {
            openDocumentInstantly(docs[0]);
          }
          if (trendsData) {
            setLabTrends(trendsData);
            if (trendsData.trends && trendsData.trends.length > 0) {
              setSelectedTrendTest((prev) => prev || trendsData.trends[0].test_name);
            }
          }
        } finally {
          if (isSubscribed) {
            setIsLoadingHistory(false);
            setIsLoadingTrends(false);
          }
        }
      };
      loadPatientData();
    }
    return () => {
      isSubscribed = false;
    };
  }, [selectedPatientId, historyScope, activeDoc, openDocumentInstantly]);

  const processUploadedFile = async (file: File) => {
    if (!file) return;

    // Allowed extensions check
    const validExtensions = [".pdf", ".jpg", ".jpeg", ".png", ".webp", ".tiff", ".bmp"];
    const ext = "." + file.name.split(".").pop()?.toLowerCase();
    if (!validExtensions.includes(ext)) {
      alert(`Unsupported document format '${ext}'. Please upload a PDF, PNG, JPG, JPEG, WEBP, or TIFF file.`);
      return;
    }

    const pid = selectedPatientId || (patients.length > 0 ? patients[0].id : "");
    if (!pid) {
      alert("Please select a target patient before uploading a document.");
      return;
    }

    setIsUploading(true);
    setFailedImageKey(null);
    setOcrResult(null);
    setMedicalSummary(null);
    setIsVerified(false);

    try {
      const formData = new FormData();
      formData.append("patient_id", pid);
      formData.append("file", file);

      const uploaded = await api.uploadDocument(formData);

      // 1. Run OpenCV DIP + OCR
      const ocr = await api.extractDocumentText(uploaded.id);
      setOcrResult(ocr);
      setVerifiedText(ocr.extracted_text);

      // 2. Fetch full document details (with signed_url)
      const detail = await api.getDocumentDetails(uploaded.id);
      // Preserve dip_steps from OCR if detail response didn't include them
      if (!detail.dip_steps && ocr.dip_steps) {
        detail.dip_steps = ocr.dip_steps;
      }
      setActiveDoc(detail);
      setActiveMode("view");

      // 3. Summarize with Medical AI Agent (Root cause & exact numbers)
      setIsSummarizing(true);
      const summary = await api.summarizeDocument(uploaded.id, selectedProvider);
      setMedicalSummary(summary);

      // 4. Refresh documents history
      await fetchDocuments(pid);
    } catch (err: any) {
      console.error("Document upload failed", err);
      alert(err?.message || "Failed to upload and process document. Please try again.");
    } finally {
      setIsUploading(false);
      setIsSummarizing(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  };

  const handleDocumentUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      processUploadedFile(file);
    }
  };

  const handleReSummarize = async () => {
    if (!activeDoc) return;
    setIsSummarizing(true);
    try {
      const summary = await api.summarizeDocument(activeDoc.id, selectedProvider);
      setMedicalSummary(summary);
      // update active doc summary
      setActiveDoc({ ...activeDoc, summary_json: summary });
      // refresh history
      fetchDocuments(selectedPatientId);
    } catch {
      // handled
    } finally {
      setIsSummarizing(false);
    }
  };

  const handleVerify = async () => {
    if (!activeDoc) return;
    try {
      await api.verifyDocumentText(activeDoc.id, verifiedText);
      setIsVerified(true);
      await handleReSummarize();
      alert("Document text verified and attached to patient chart with updated clinical summary.");
    } catch {
      // handled
    }
  };

  const handleCopySummary = () => {
    if (!medicalSummary) return;
    const summaryText = `CLINICAL MEDICAL SUMMARY & ROOT CAUSE ANALYSIS\n` +
      `Record: ${medicalSummary.record_title}\n` +
      `Triage Level: ${medicalSummary.triage_level.toUpperCase()}\n` +
      `PRIMARY ROOT CAUSE: ${medicalSummary.primary_root_cause || "Not specified"}\n\n` +
      `PATHOPHYSIOLOGICAL MECHANISM:\n${medicalSummary.root_cause_analysis || ""}\n\n` +
      `EXECUTIVE CLINICAL SUMMARY:\n${medicalSummary.executive_clinical_summary}\n\n` +
      `EXACT NUMERICAL METRICS:\n` +
      (medicalSummary.exact_metrics || [])
        .map(m => `• ${m.parameter_name}: ${m.exact_value} [Ref: ${m.reference_range || "N/A"}] - Flag: ${m.flag} (${m.deviation_description || ""})`)
        .join("\n");

    navigator.clipboard.writeText(summaryText);
    setCopiedSummary(true);
    setTimeout(() => setCopiedSummary(false), 2000);
  };

  // Filter exact metrics in view
  const filteredMetrics = (medicalSummary?.exact_metrics || []).filter(metric => {
    if (filterOutOfRangeOnly && !metric.is_out_of_range) return false;
    if (searchBiomarker.trim()) {
      const q = searchBiomarker.toLowerCase();
      return (
        metric.parameter_name.toLowerCase().includes(q) ||
        metric.exact_value.toLowerCase().includes(q) ||
        (metric.clinical_interpretation || "").toLowerCase().includes(q)
      );
    }
    return true;
  });

  // Filter documents in history
  const filteredHistoryDocs = documents.filter(doc => {
    if (historySeverityFilter !== "all") {
      const sev = (doc.triage_level || "").toLowerCase();
      if (sev !== historySeverityFilter) return false;
    }
    if (historySearch.trim()) {
      const q = historySearch.toLowerCase();
      const filenameMatch = doc.filename.toLowerCase().includes(q);
      const rootCauseMatch = (doc.primary_root_cause || "").toLowerCase().includes(q);
      const patientMatch = (doc.patient_name || "").toLowerCase().includes(q) || (doc.patient_mrn || "").toLowerCase().includes(q);
      return filenameMatch || rootCauseMatch || patientMatch;
    }
    return true;
  });

  const selectedPatient = patients.find(p => p.id === selectedPatientId);

  return (
    <div className="space-y-6">
      {/* Hidden File Input for System File Browser */}
      <input
        type="file"
        ref={fileInputRef}
        accept="application/pdf,image/png,image/jpeg,image/jpg,image/webp,image/tiff,image/bmp"
        disabled={isUploading}
        onChange={handleDocumentUpload}
        className="hidden"
      />

      {/* Top Header */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-xl">
        <div>
          <div className="flex items-center gap-2.5">
            <span className="p-2 bg-sky-500/10 border border-sky-500/20 text-sky-400 rounded-xl">
              <FileScan className="w-5 h-5" />
            </span>
            <div>
              <h1 className="text-xl font-bold text-white flex items-center gap-2">
                <span>Clinical Document Scribe & Report History</span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-sky-950 text-sky-300 border border-sky-800">
                  DIP • OCR • MEDICAL AI
                </span>
              </h1>
              <p className="text-xs text-slate-400 mt-0.5">
                OpenCV document enhancement, OCR transcription, previous report history, and automated medical root cause summarization.
              </p>
            </div>
          </div>
        </div>

        {/* Controls: Target Patient, AI Engine & Quick Import Button */}
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 bg-slate-950 border border-slate-800 rounded-xl px-3 py-1.5">
            <span className="text-[11px] text-slate-400 font-medium">Patient:</span>
            <select
              value={selectedPatientId}
              onChange={(e) => setSelectedPatientId(e.target.value)}
              className="bg-transparent text-xs font-semibold text-slate-100 focus:outline-none cursor-pointer"
            >
              {patients.map((p) => (
                <option key={p.id} value={p.id} className="bg-slate-900 text-slate-200">
                  {p.first_name} {p.last_name} ({p.mrn})
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2 bg-slate-950 border border-slate-800 rounded-xl px-3 py-1.5">
            <Sparkles className="w-3.5 h-3.5 text-teal-400" />
            <span className="text-[11px] text-slate-400 font-medium">AI Engine:</span>
            <select
              value={selectedProvider}
              onChange={(e) => {
                setSelectedProvider(e.target.value);
                if (activeDoc) handleReSummarize();
              }}
              className="bg-transparent text-xs font-semibold text-slate-100 focus:outline-none cursor-pointer"
            >
              {providers.map((p) => (
                <option key={p.id} value={p.id} className="bg-slate-900 text-slate-200">
                  {p.name} {p.is_active ? "(Active)" : ""}
                </option>
              ))}
            </select>
          </div>

          {/* Quick Import Document from System Button in Top Header */}
          <button
            onClick={() => fileInputRef.current?.click()}
            disabled={isUploading}
            className="flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-lg shadow-emerald-600/20 transition-all cursor-pointer"
            title="Import a clinical document or lab scan from your computer"
          >
            <Upload className="w-4 h-4" />
            <span>{isUploading ? "Importing..." : "Import Document"}</span>
          </button>
        </div>
      </div>

      {/* Primary Section Switcher Navigation */}
      <div className="flex items-center justify-between bg-slate-900/90 border border-slate-800 rounded-2xl p-2 px-3 shadow-md">
        <div className="flex items-center gap-2">
          {/* History Section Tab */}
          <button
            onClick={() => {
              setActiveMode("history");
              fetchDocuments(selectedPatientId);
            }}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              activeMode === "history"
                ? "bg-purple-600 text-white shadow-lg shadow-purple-600/20"
                : "text-slate-400 hover:text-white hover:bg-slate-800/60"
            }`}
          >
            <History className="w-4 h-4 text-purple-300" />
            <span>Previous Reports History</span>
            <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono ${
              activeMode === "history" ? "bg-white/20 text-white" : "bg-slate-800 text-purple-300"
            }`}>
              {documents.length}
            </span>
          </button>

          {/* Active Report View Tab (When a document is selected) */}
          <button
            onClick={() => setActiveMode("view")}
            disabled={!activeDoc}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              activeMode === "view"
                ? "bg-sky-600 text-white shadow-lg shadow-sky-600/20"
                : !activeDoc
                ? "text-slate-600 cursor-not-allowed"
                : "text-slate-400 hover:text-white hover:bg-slate-800/60"
            }`}
          >
            <Stethoscope className="w-4 h-4" />
            <span>Active Report & Summary</span>
            {activeDoc && (
              <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-sky-950 text-sky-300 border border-sky-800 font-mono truncate max-w-[120px]">
                {activeDoc.filename}
              </span>
            )}
          </button>

          {/* Upload New Document Tab */}
          <button
            onClick={() => setActiveMode("upload")}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              activeMode === "upload"
                ? "bg-emerald-600 text-white shadow-lg shadow-emerald-600/20"
                : "text-slate-400 hover:text-white hover:bg-slate-800/60"
            }`}
          >
            <Upload className="w-4 h-4" />
            <span>Upload New Scan</span>
          </button>

          {/* Longitudinal Lab Trends Tab */}
          <button
            onClick={() => {
              setActiveMode("trends");
              if (selectedPatientId) fetchTrends(selectedPatientId);
            }}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              activeMode === "trends"
                ? "bg-amber-600 text-white shadow-lg shadow-amber-600/20"
                : "text-slate-400 hover:text-white hover:bg-slate-800/60"
            }`}
          >
            <Activity className="w-4 h-4 text-amber-300" />
            <span>Longitudinal Trends & Trajectories</span>
            {labTrends && labTrends.critical_panic_alerts && labTrends.critical_panic_alerts.length > 0 && (
              <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-red-600 text-white font-bold animate-pulse">
                {labTrends.critical_panic_alerts.length} Panic
              </span>
            )}
          </button>
        </div>

        {/* Action Controls on right */}
        <div className="flex items-center gap-2">
          {activeDoc && activeMode === "view" && (
            <>
              <button
                onClick={handleReSummarize}
                disabled={isSummarizing}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium transition-colors cursor-pointer"
                title="Re-run medical summary with active engine"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-teal-400 ${isSummarizing ? "animate-spin" : ""}`} />
                <span>{isSummarizing ? "Analyzing..." : "Re-Summarize"}</span>
              </button>

              <button
                onClick={handleCopySummary}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium transition-colors cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5 text-sky-400" />
                <span>{copiedSummary ? "Copied!" : "Copy Report"}</span>
              </button>
            </>
          )}

          {onNavigateToAgent && (
            <button
              onClick={onNavigateToAgent}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-950/80 hover:bg-indigo-900 border border-indigo-700/50 text-indigo-200 text-xs font-medium transition-colors cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 text-indigo-400" />
              <span>Full Medical Agent</span>
              <ArrowUpRight className="w-3 h-3 text-indigo-400" />
            </button>
          )}
        </div>
      </div>

      {/* ========================================================================= */}
      {/* SECTION 1: PREVIOUS REPORTS HISTORY BROWSER (Dedicated History Section)  */}
      {/* ========================================================================= */}
      {activeMode === "history" && (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-2xl space-y-5">
          {/* History Header & Search / Filters */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-slate-800">
            <div>
              <div className="flex items-center gap-2">
                <span className="p-2 bg-purple-500/10 border border-purple-500/20 text-purple-400 rounded-xl">
                  <History className="w-5 h-5" />
                </span>
                <div>
                  <h2 className="text-lg font-bold text-white flex items-center gap-2">
                    <span>Clinical Reports & Document History</span>
                    <span className="px-2 py-0.5 rounded-full text-xs font-mono font-bold bg-purple-950 text-purple-300 border border-purple-800">
                      {filteredHistoryDocs.length} stored reports
                    </span>
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    All previous clinical reports and lab scans are stored here. Select any report to open instantly for view with its complete medical summary.
                  </p>
                </div>
              </div>
            </div>

            {/* Filter toolbar */}
            <div className="flex flex-wrap items-center gap-3">
              {/* Scope filter: Current patient vs All patients */}
              <div className="flex items-center p-1 bg-slate-950 border border-slate-800 rounded-xl text-xs">
                <button
                  onClick={() => setHistoryScope("current")}
                  className={`px-3 py-1 rounded-lg font-medium transition-colors ${
                    historyScope === "current"
                      ? "bg-purple-600 text-white shadow-sm"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  Current Patient ({selectedPatient?.first_name || "Patient"})
                </button>
                <button
                  onClick={() => setHistoryScope("all")}
                  className={`px-3 py-1 rounded-lg font-medium transition-colors ${
                    historyScope === "all"
                      ? "bg-purple-600 text-white shadow-sm"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  All Patients
                </button>
              </div>

              {/* Triage Severity filter */}
              <select
                value={historySeverityFilter}
                onChange={(e) => setHistorySeverityFilter(e.target.value)}
                className="bg-slate-950 border border-slate-800 text-xs text-slate-200 rounded-xl px-3 py-1.5 focus:outline-none focus:border-purple-500"
              >
                <option value="all">All Severities</option>
                <option value="critical">Critical Only</option>
                <option value="urgent">Urgent Only</option>
                <option value="abnormal">Abnormal Only</option>
                <option value="normal">Normal Only</option>
              </select>

              {/* Search by filename or root cause */}
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-2.5" />
                <input
                  type="text"
                  placeholder="Search root cause, filename, test..."
                  value={historySearch}
                  onChange={(e) => setHistorySearch(e.target.value)}
                  className="bg-slate-950 border border-slate-800 rounded-xl pl-8 pr-3 py-1.5 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-purple-500 w-56"
                />
              </div>
            </div>
          </div>

          {/* Loading or Empty State */}
          {isLoadingHistory ? (
            <div className="p-12 text-center text-xs text-slate-400 space-y-2">
              <RefreshCw className="w-6 h-6 text-purple-400 animate-spin mx-auto mb-2" />
              <p>Loading previous clinical reports history...</p>
            </div>
          ) : filteredHistoryDocs.length === 0 ? (
            <div className="bg-slate-950/60 border border-slate-800 rounded-2xl p-12 text-center space-y-3">
              <div className="p-3 bg-slate-900 w-12 h-12 rounded-2xl mx-auto flex items-center justify-center border border-slate-800">
                <History className="w-6 h-6 text-slate-500" />
              </div>
              <h3 className="text-sm font-bold text-white">No previous reports found</h3>
              <p className="text-xs text-slate-400 max-w-sm mx-auto">
                No clinical reports match your filter criteria. Upload a document or lab scan to generate and store its medical summary.
              </p>
              <button
                onClick={() => setActiveMode("upload")}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white transition-colors cursor-pointer"
              >
                Upload First Clinical Report
              </button>
            </div>
          ) : (
            /* Previous Reports Cards Grid */
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredHistoryDocs.map((doc) => {
                const isActive = activeDoc?.id === doc.id;
                const triage = (doc.triage_level || "normal").toLowerCase();

                return (
                  <div
                    key={doc.id}
                    onClick={() => openDocumentInstantly(doc)}
                    className={`bg-slate-950 border rounded-2xl p-4.5 flex flex-col justify-between transition-all cursor-pointer hover:shadow-xl hover:-translate-y-0.5 ${
                      isActive
                        ? "border-sky-500 bg-sky-950/20 shadow-lg shadow-sky-500/10 ring-1 ring-sky-500"
                        : "border-slate-800 hover:border-purple-500/60"
                    }`}
                  >
                    <div>
                      {/* Card Header: Date, Severity, & Filename */}
                      <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-slate-800/80">
                        <div className="flex items-center gap-2">
                          <FileText className="w-4 h-4 text-sky-400 shrink-0" />
                          <div>
                            <div className="text-xs font-bold text-white truncate max-w-[170px]" title={doc.filename}>
                              {doc.filename}
                            </div>
                            <div className="text-[10px] text-slate-400 flex items-center gap-1.5 mt-0.5">
                              <Clock className="w-3 h-3 text-slate-500" />
                              <span>{doc.created_at ? new Date(doc.created_at).toLocaleString() : "Recent"}</span>
                            </div>
                          </div>
                        </div>

                        {/* Severity Badge */}
                        <span className={`px-2 py-0.5 rounded-lg text-[10px] font-mono font-bold uppercase tracking-wider border shrink-0 ${
                          triage === "critical"
                            ? "bg-rose-950 text-rose-300 border-rose-700 animate-pulse"
                            : triage === "urgent"
                            ? "bg-amber-950 text-amber-300 border-amber-700"
                            : triage === "abnormal"
                            ? "bg-yellow-950 text-yellow-300 border-yellow-700"
                            : "bg-emerald-950 text-emerald-300 border-emerald-800"
                        }`}>
                          {triage}
                        </span>
                      </div>

                      {/* Patient & Confidence Tag */}
                      <div className="flex items-center justify-between mt-2.5 text-[11px] text-slate-400">
                        <span>Patient: <strong className="text-slate-200">{doc.patient_name || selectedPatient?.first_name || "Patient"}</strong></span>
                        {doc.confidence_score && (
                          <span className="text-emerald-400 font-mono text-[10px]">{doc.confidence_score}% conf</span>
                        )}
                      </div>

                      {/* PRIMARY ROOT CAUSE CALLOUT IN CARD */}
                      <div className="mt-3 bg-gradient-to-r from-amber-950/40 to-slate-900 border border-amber-500/30 rounded-xl p-2.5">
                        <div className="text-[10px] font-bold text-amber-400 uppercase tracking-wider flex items-center gap-1">
                          <AlertTriangle className="w-3 h-3 text-amber-400" />
                          <span>Identified Root Cause:</span>
                        </div>
                        <div className="text-xs font-bold text-white mt-0.5 line-clamp-2">
                          {doc.primary_root_cause || "Clinical evaluation available"}
                        </div>
                      </div>

                      {/* Quick Metrics Statistics */}
                      <div className="mt-2.5 flex items-center gap-2 text-[10px] font-mono">
                        <span className="px-2 py-0.5 rounded bg-slate-900 border border-slate-800 text-slate-300">
                          {doc.exact_metrics_count || (doc.summary_json?.exact_metrics?.length || 0)} exact numbers
                        </span>
                        {(doc.out_of_range_count || 0) > 0 && (
                          <span className="px-2 py-0.5 rounded bg-rose-950/80 border border-rose-800 text-rose-300 font-bold">
                            {doc.out_of_range_count} out of range
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Open Button */}
                    <div className="mt-4 pt-3 border-t border-slate-800/80 flex items-center justify-between text-xs">
                      <span className="text-slate-400 text-[11px]">Click to open instantly</span>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          openDocumentInstantly(doc);
                        }}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-bold bg-purple-600 hover:bg-purple-500 text-white transition-colors shadow-md shadow-purple-600/20"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Open & View</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* SECTION 2: UPLOAD DROPZONE SECTION                                        */}
      {/* ========================================================================= */}
      {activeMode === "upload" && (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-800">
            <div>
              <h2 className="text-base font-bold text-white flex items-center gap-2">
                <Upload className="w-4 h-4 text-emerald-400" />
                <span>Upload Clinical Document or Lab Scan</span>
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Target Patient: <strong className="text-slate-200">{selectedPatient ? `${selectedPatient.first_name} ${selectedPatient.last_name} (${selectedPatient.mrn})` : "Selected"}</strong>
              </p>
            </div>
            <button
              onClick={() => setActiveMode("history")}
              className="text-xs text-purple-400 hover:text-purple-300 flex items-center gap-1 cursor-pointer"
            >
              <History className="w-3.5 h-3.5" />
              <span>Or Browse Reports History ({documents.length})</span>
            </button>
          </div>

          <label className="block w-full cursor-pointer">
            <input
              type="file"
              accept="image/*"
              disabled={isUploading}
              onChange={handleDocumentUpload}
              className="hidden"
            />
            <div className="border-2 border-dashed border-slate-800 hover:border-emerald-500 rounded-2xl p-10 text-center transition-all bg-slate-950/60 hover:bg-slate-950/80 group">
              <div className="p-3 bg-slate-900 w-16 h-16 rounded-2xl mx-auto mb-3 flex items-center justify-center border border-slate-800 group-hover:border-emerald-500/50 transition-colors">
                <Upload className="w-8 h-8 text-emerald-400 group-hover:scale-110 transition-transform" />
              </div>
              <h3 className="text-sm font-semibold text-white">
                {isUploading
                  ? "Executing OpenCV DIP & Medical Root Cause Summarization..."
                  : "Upload Clinical Document, Lab Sheet, or Diagnostic Scan"}
              </h3>
              <p className="text-xs text-slate-400 mt-1 max-w-xl mx-auto">
                Supports PDF, JPG, PNG, TIFF, WEBP scans. The system deskews and enhances with CLAHE, runs OCR, extracts all exact numbers, diagnoses the primary root cause, and saves it to history.
              </p>
            </div>
          </label>
        </div>
      )}

      {/* ========================================================================= */}
      {/* SECTION 2.5: LONGITUDINAL LAB TRENDS & CRITICAL PANIC VALUE ALERTS       */}
      {/* ========================================================================= */}
      {activeMode === "trends" && (
        <div className="space-y-6">
          {/* Critical Panic Alert Banner */}
          {labTrends && labTrends.critical_panic_alerts && labTrends.critical_panic_alerts.length > 0 && (
            <div className="bg-red-950/90 border-2 border-red-500 rounded-2xl p-5 shadow-2xl text-red-200 space-y-3">
              <div className="flex items-center gap-3">
                <span className="p-2.5 bg-red-600 text-white rounded-xl shadow-lg shadow-red-600/40 animate-pulse">
                  <AlertOctagon className="w-6 h-6" />
                </span>
                <div>
                  <h3 className="text-base font-black text-white uppercase tracking-wider flex items-center gap-2">
                    <span>Critical Panic Value Alert</span>
                    <span className="px-2.5 py-0.5 rounded-full text-xs font-mono font-bold bg-white text-red-900">
                      {labTrends.critical_panic_alerts.length} Life-Threatening Breach{labTrends.critical_panic_alerts.length > 1 ? "es" : ""}
                    </span>
                  </h3>
                  <p className="text-xs text-red-200/90">
                    Deterministic clinical safety system detected laboratory values breaching hospital panic thresholds. Immediate attending physician review required.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
                {labTrends.critical_panic_alerts.map((alert, idx) => (
                  <div key={idx} className="p-3.5 bg-red-900/40 border border-red-700/60 rounded-xl space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-white text-sm">{alert.test_name}</span>
                      <span className="px-2 py-0.5 rounded font-mono font-black text-xs bg-red-600 text-white">
                        {alert.value} {alert.unit}
                      </span>
                    </div>
                    <p className="text-xs text-red-100 font-medium">{alert.warning}</p>
                    <div className="text-[11px] text-red-300 font-mono flex items-center justify-between pt-1">
                      <span>Date: {alert.date}</span>
                      <span>Scan: {alert.document_filename || "Laboratory Report"}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Metric Overview Cards Header */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-800">
              <div className="flex items-center gap-3">
                <span className="p-2.5 bg-amber-500/10 border border-amber-500/20 text-amber-400 rounded-xl">
                  <Activity className="w-5 h-5" />
                </span>
                <div>
                  <h2 className="text-lg font-bold text-white flex items-center gap-2">
                    <span>Longitudinal Biomarker Trajectories</span>
                    <span className="px-2 py-0.5 rounded-full text-xs font-mono font-bold bg-amber-950 text-amber-300 border border-amber-800">
                      {labTrends?.total_tracked_tests || 0} Tracked Biomarkers
                    </span>
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Patient: <strong className="text-slate-200">{selectedPatient ? `${selectedPatient.first_name} ${selectedPatient.last_name}` : "Patient"}</strong> (MRN: {selectedPatient?.mrn}) • Trajectory across clinical visits
                  </p>
                </div>
              </div>

              <button
                onClick={() => selectedPatientId && fetchTrends(selectedPatientId)}
                disabled={isLoadingTrends}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium transition-colors cursor-pointer self-start sm:self-center"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-amber-400 ${isLoadingTrends ? "animate-spin" : ""}`} />
                <span>{isLoadingTrends ? "Updating..." : "Refresh Trends"}</span>
              </button>
            </div>

            {/* Biomarker Selector Cards Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              {labTrends && labTrends.trends.map((metric) => {
                const isSelected = selectedTrendTest === metric.test_name;
                const isGood = metric.clinical_direction === "improving";
                return (
                  <button
                    key={metric.test_name}
                    onClick={() => setSelectedTrendTest(metric.test_name)}
                    className={`p-4 rounded-xl border text-left transition-all cursor-pointer relative overflow-hidden ${
                      isSelected
                        ? "bg-slate-800/90 border-amber-500 ring-2 ring-amber-500/30 shadow-lg shadow-amber-500/10"
                        : "bg-slate-950/60 border-slate-800 hover:border-slate-700 hover:bg-slate-900/60"
                    }`}
                  >
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs font-semibold text-slate-300 truncate max-w-[150px]" title={metric.test_name}>
                        {metric.test_name}
                      </span>
                      <span className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold uppercase ${
                        isGood
                          ? "bg-emerald-950 text-emerald-400 border border-emerald-800"
                          : metric.clinical_direction === "stable"
                          ? "bg-slate-800 text-slate-300"
                          : "bg-rose-950 text-rose-400 border border-rose-800"
                      }`}>
                        {metric.clinical_direction}
                      </span>
                    </div>

                    <div className="flex items-baseline gap-1.5">
                      <span className="text-2xl font-black font-mono text-white">
                        {metric.latest_value}
                      </span>
                      <span className="text-xs text-slate-400 font-mono">{metric.unit}</span>
                    </div>

                    <div className="mt-2 flex items-center justify-between text-[11px] text-slate-400 pt-2 border-t border-slate-800/80">
                      <span>Baseline: {metric.baseline_value}</span>
                      <span className={`font-mono font-bold flex items-center gap-0.5 ${
                        metric.delta < 0 ? "text-emerald-400" : metric.delta > 0 ? "text-amber-400" : "text-slate-400"
                      }`}>
                        {metric.delta < 0 ? <TrendingDown className="w-3 h-3" /> : metric.delta > 0 ? <TrendingUp className="w-3 h-3" /> : null}
                        {metric.delta > 0 ? `+${metric.delta}` : metric.delta} ({metric.percent_change}%)
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Interactive SVG Chart for Selected Biomarker */}
            {(() => {
              const currentMetric = labTrends?.trends.find((t) => t.test_name === selectedTrendTest) || (labTrends?.trends[0] || null);
              if (!currentMetric || currentMetric.datapoints.length === 0) {
                return (
                  <div className="py-12 text-center text-slate-500">
                    No longitudinal data points available for chart display.
                  </div>
                );
              }

              const pts = currentMetric.datapoints;
              const values = pts.map((p) => p.value);
              const allNumbers = [...values];
              if (currentMetric.reference_low !== undefined && currentMetric.reference_low !== null) allNumbers.push(currentMetric.reference_low);
              if (currentMetric.reference_high !== undefined && currentMetric.reference_high !== null) allNumbers.push(currentMetric.reference_high);

              const minVal = Math.min(...allNumbers) * 0.9;
              const maxVal = Math.max(...allNumbers) * 1.1 || 10;
              const valRange = maxVal - minVal || 1;

              const svgWidth = 800;
              const svgHeight = 280;
              const padding = { top: 30, right: 40, bottom: 40, left: 60 };
              const chartWidth = svgWidth - padding.left - padding.right;
              const chartHeight = svgHeight - padding.top - padding.bottom;

              const getX = (idx: number) => padding.left + (idx / Math.max(pts.length - 1, 1)) * chartWidth;
              const getY = (val: number) => padding.top + chartHeight - ((val - minVal) / valRange) * chartHeight;

              const pointsCoords = pts.map((p, idx) => ({
                x: getX(idx),
                y: getY(p.value),
                point: p
              }));

              const pathD = pointsCoords.reduce((acc, curr, idx) => {
                return idx === 0 ? `M ${curr.x} ${curr.y}` : `${acc} L ${curr.x} ${curr.y}`;
              }, "");

              const areaD = `${pathD} L ${pointsCoords[pointsCoords.length - 1].x} ${padding.top + chartHeight} L ${pointsCoords[0].x} ${padding.top + chartHeight} Z`;

              // Normal reference band rect
              let refBandY = 0;
              let refBandHeight = 0;
              if (currentMetric.reference_low !== undefined && currentMetric.reference_high !== undefined) {
                const highY = getY(currentMetric.reference_high);
                const lowY = getY(currentMetric.reference_low);
                refBandY = highY;
                refBandHeight = Math.max(lowY - highY, 4);
              }

              return (
                <div className="bg-slate-950/70 border border-slate-800 rounded-2xl p-5 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <h3 className="text-base font-bold text-white flex items-center gap-2">
                        <span>{currentMetric.test_name}</span>
                        <span className="text-xs font-mono font-normal text-slate-400">({currentMetric.unit})</span>
                      </h3>
                      <p className="text-xs text-slate-400">
                        Normal Reference Range: <strong className="text-emerald-400 font-mono">{currentMetric.reference_low ?? "—"} - {currentMetric.reference_high ?? "—"} {currentMetric.unit}</strong>
                      </p>
                    </div>

                    <div className="flex items-center gap-3 text-xs">
                      <span className="flex items-center gap-1.5 text-slate-300">
                        <span className="w-3 h-3 rounded-full bg-emerald-500/30 border border-emerald-400" />
                        Normal Band
                      </span>
                      <span className="flex items-center gap-1.5 text-slate-300">
                        <span className="w-3 h-3 rounded-full bg-amber-400" />
                        Abnormal
                      </span>
                      <span className="flex items-center gap-1.5 text-slate-300">
                        <span className="w-3 h-3 rounded-full bg-rose-500 animate-pulse" />
                        Panic Threshold
                      </span>
                    </div>
                  </div>

                  {/* SVG Canvas */}
                  <div className="overflow-x-auto">
                    <svg viewBox={`0 0 ${svgWidth} ${svgHeight}`} className="w-full h-auto min-w-[600px] select-none">
                      <defs>
                        <linearGradient id="trendGradient" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#f59e0b" stopOpacity="0.35" />
                          <stop offset="100%" stopColor="#f59e0b" stopOpacity="0.0" />
                        </linearGradient>
                      </defs>

                      {/* Normal Reference Range Band */}
                      {refBandHeight > 0 && (
                        <rect
                          x={padding.left}
                          y={refBandY}
                          width={chartWidth}
                          height={refBandHeight}
                          fill="#10b981"
                          fillOpacity="0.10"
                          stroke="#10b981"
                          strokeDasharray="4 4"
                          strokeOpacity="0.4"
                        />
                      )}

                      {/* Horizontal Grid lines */}
                      {[0, 0.25, 0.5, 0.75, 1].map((pct, idx) => {
                        const y = padding.top + chartHeight * pct;
                        const valLabel = (maxVal - pct * valRange).toFixed(1);
                        return (
                          <g key={idx}>
                            <line x1={padding.left} y1={y} x2={svgWidth - padding.right} y2={y} stroke="#334155" strokeDasharray="2 2" strokeOpacity="0.5" />
                            <text x={padding.left - 10} y={y + 4} fill="#64748b" fontSize="10" textAnchor="end" fontFamily="monospace">
                              {valLabel}
                            </text>
                          </g>
                        );
                      })}

                      {/* Gradient Filled Area */}
                      <path d={areaD} fill="url(#trendGradient)" />

                      {/* Trend Line */}
                      <path d={pathD} fill="none" stroke="#f59e0b" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />

                      {/* Data Point Circles and Value Labels */}
                      {pointsCoords.map((pt, idx) => {
                        const isPanic = pt.point.is_critical_panic;
                        const isOut = pt.point.flag !== "NORMAL";
                        const dotColor = isPanic ? "#ef4444" : isOut ? "#f59e0b" : "#10b981";

                        return (
                          <g key={idx} className="cursor-pointer">
                            {isPanic && (
                              <circle cx={pt.x} cy={pt.y} r="12" fill="#ef4444" fillOpacity="0.25" className="animate-ping" />
                            )}
                            <circle cx={pt.x} cy={pt.y} r="6" fill={dotColor} stroke="#0f172a" strokeWidth="2" />
                            <text x={pt.x} y={pt.y - 12} fill="#ffffff" fontSize="11" fontWeight="bold" textAnchor="middle" fontFamily="monospace">
                              {pt.point.value}
                            </text>
                            <text x={pt.x} y={padding.top + chartHeight + 20} fill="#94a3b8" fontSize="10" textAnchor="middle" fontFamily="monospace">
                              {pt.point.date}
                            </text>
                          </g>
                        );
                      })}
                    </svg>
                  </div>

                  {/* Historical Datapoints Table */}
                  <div className="pt-3 border-t border-slate-800">
                    <h4 className="text-xs font-semibold text-slate-300 uppercase tracking-wider mb-2">
                      Chronological Lab Datapoints & Source Documents
                    </h4>
                    <div className="overflow-x-auto rounded-xl border border-slate-800">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-900 text-slate-400 text-[11px] font-mono uppercase">
                          <tr>
                            <th className="py-2.5 px-3">Date</th>
                            <th className="py-2.5 px-3">Measured Value</th>
                            <th className="py-2.5 px-3">Clinical Status</th>
                            <th className="py-2.5 px-3">Delta vs Baseline</th>
                            <th className="py-2.5 px-3">Source Report Scan</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/80 bg-slate-950/40 text-slate-200">
                          {pts.map((p, idx) => {
                            const isFirst = idx === 0;
                            const dVal = (p.value - pts[0].value).toFixed(2);
                            return (
                              <tr key={idx} className="hover:bg-slate-900/40 transition-colors">
                                <td className="py-2.5 px-3 font-mono text-slate-300">{p.date}</td>
                                <td className="py-2.5 px-3 font-mono font-bold text-white">
                                  {p.value} {currentMetric.unit}
                                </td>
                                <td className="py-2.5 px-3">
                                  {p.is_critical_panic ? (
                                    <span className="px-2 py-0.5 rounded font-mono font-bold bg-red-950 text-red-300 border border-red-800 animate-pulse">
                                      CRITICAL PANIC
                                    </span>
                                  ) : p.flag === "HIGH" ? (
                                    <span className="px-2 py-0.5 rounded font-mono font-bold bg-amber-950 text-amber-300 border border-amber-800">
                                      ELEVATED
                                    </span>
                                  ) : p.flag === "LOW" ? (
                                    <span className="px-2 py-0.5 rounded font-mono font-bold bg-amber-950 text-amber-300 border border-amber-800">
                                      LOW
                                    </span>
                                  ) : (
                                    <span className="px-2 py-0.5 rounded font-mono font-bold bg-emerald-950 text-emerald-300 border border-emerald-800">
                                      NORMAL
                                    </span>
                                  )}
                                </td>
                                <td className="py-2.5 px-3 font-mono">
                                  {isFirst ? (
                                    <span className="text-slate-500">Baseline</span>
                                  ) : Number(dVal) < 0 ? (
                                    <span className="text-emerald-400">{dVal} {currentMetric.unit}</span>
                                  ) : Number(dVal) > 0 ? (
                                    <span className="text-amber-400">+{dVal} {currentMetric.unit}</span>
                                  ) : (
                                    <span className="text-slate-400">0.00</span>
                                  )}
                                </td>
                                <td className="py-2.5 px-3 text-slate-400 truncate max-w-[200px]" title={p.document_filename}>
                                  {p.document_filename || "Clinical Lab Report"}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* SECTION 3: INSTANT VIEW & SUMMARY SECTION ("at a time it get open instently */}
      {/* for view and under that its summary")                                      */}
      {/* ========================================================================= */}
      {activeMode === "view" && activeDoc && (
        <div className="space-y-6">
          {/* Breadcrumb & Navigation Bar */}
          <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-3 px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-md">
            <div className="flex items-center gap-3">
              <button
                onClick={() => setActiveMode("history")}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-800 hover:border-slate-700 text-slate-300 text-xs font-semibold transition-colors cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4 text-purple-400" />
                <span>All Reports History</span>
              </button>

              <div className="h-4 w-px bg-slate-800 hidden sm:block" />

              <div>
                <span className="text-[10px] text-slate-500 font-mono uppercase tracking-wider">Active Clinical Report</span>
                <div className="text-xs font-bold text-white flex items-center gap-2">
                  <span>{activeDoc.filename}</span>
                  <span className="text-[11px] text-slate-400 font-normal">
                    • {activeDoc.created_at ? new Date(activeDoc.created_at).toLocaleDateString() : "Recent"}
                  </span>
                </div>
              </div>
            </div>

            {/* Actions: Import Document & Toggle Scan Visibility */}
            <div className="flex items-center gap-2">
              <button
                onClick={() => fileInputRef.current?.click()}
                disabled={isUploading}
                className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-md shadow-emerald-600/20 transition-all cursor-pointer"
                title="Upload a new document or lab report from your system"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Import from System</span>
              </button>

              <button
                onClick={() => setShowScanSection(!showScanSection)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-800 hover:border-slate-700 text-slate-300 text-xs font-medium transition-colors cursor-pointer"
              >
                {showScanSection ? <EyeOff className="w-3.5 h-3.5 text-sky-400" /> : <Eye className="w-3.5 h-3.5 text-sky-400" />}
                <span>{showScanSection ? "Hide Document Scan" : "Show Document Scan"}</span>
              </button>

              {showScanSection && (
                <button
                  onClick={() => setIsScanExpanded(!isScanExpanded)}
                  className="p-1.5 rounded-xl bg-slate-950 border border-slate-800 hover:border-slate-700 text-slate-400 hover:text-white transition-colors cursor-pointer"
                  title={isScanExpanded ? "Compact View" : "Expand View"}
                >
                  {isScanExpanded ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
                </button>
              )}
            </div>
          </div>

          {/* ----------------------------------------------------------------------- */}
          {/* TOP PART: DOCUMENT SCAN VIEWER ("at a time it get open instently for view") */}
          {/* ----------------------------------------------------------------------- */}
          {showScanSection && (() => {
            const currentImageKey = `${activeDoc.id}_${activeStepTab}`;
            const imageLoadFailed = failedImageKey === currentImageKey;
            const dipStepImg = (activeDoc.dip_steps || ocrResult?.dip_steps)?.[activeStepTab];
            const hasDipImage = Boolean(dipStepImg);
            const hasSignedUrl = Boolean(activeDoc.signed_url);
            const resolvedSrc = hasDipImage ? resolveImageUrl(dipStepImg) : (hasSignedUrl ? resolveImageUrl(activeDoc.signed_url) : "");

            return (
              <div className="glass-panel rounded-2xl p-5 shadow-2xl border border-white/10 space-y-4 relative overflow-hidden">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-white/[0.08]">
                  <div className="flex items-center gap-2.5">
                    <span className="p-2 bg-cyan-500/10 border border-cyan-500/20 text-cyan-400 rounded-xl shadow-[0_0_12px_rgba(6,182,212,0.15)]">
                      <FileScan className="w-4 h-4" />
                    </span>
                    <div>
                      <h3 className="text-sm font-bold text-white flex items-center gap-2">
                        <span>Document Scan & OpenCV DIP Enhancement</span>
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-violet-950/60 text-violet-300 border border-violet-500/30 font-mono">
                          9-Step Pipeline
                        </span>
                      </h3>
                      <p className="text-[11px] text-slate-400">High-resolution clinical scan with automated deskew & bilateral contrast filters.</p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => fileInputRef.current?.click()}
                      disabled={isUploading}
                      className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-emerald-600/30 to-teal-600/30 hover:from-emerald-600/40 hover:to-teal-600/40 text-emerald-300 text-xs font-semibold border border-emerald-500/40 transition-all cursor-pointer shadow-md shadow-emerald-950/30"
                      title="Upload or replace scan from your system"
                    >
                      <Upload className="w-3.5 h-3.5 text-emerald-400" />
                      <span>Import Document</span>
                    </button>

                    {/* DIP Step Tabs if available */}
                    {(ocrResult?.dip_steps || activeDoc.dip_steps) && (
                      <div className="flex flex-wrap gap-1 p-1 rounded-xl bg-[#060c1d]/90 border border-white/10 text-xs backdrop-blur-md shadow-inner">
                        {(["original", "grayscale", "denoised", "clahe", "thresholded"] as const).map((step) => (
                          <button
                            key={step}
                            onClick={() => {
                              setFailedImageKey(null);
                              setActiveStepTab(step);
                            }}
                            className={`py-1 px-2.5 rounded-lg text-xs font-medium capitalize transition-all cursor-pointer ${
                              activeStepTab === step
                                ? "bg-gradient-to-r from-violet-600 to-blue-600 text-white shadow-md shadow-violet-600/30 font-semibold"
                                : "text-slate-400 hover:text-white hover:bg-white/[0.05]"
                            }`}
                          >
                            {step}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Document Image Display */}
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragging(true);
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDragging(false);
                    const file = e.dataTransfer.files?.[0];
                    if (file) processUploadedFile(file);
                  }}
                  className={`bg-[#060c1d]/90 rounded-2xl border ${
                    isDragging ? "border-cyan-400 bg-cyan-950/20 ring-2 ring-cyan-500/30" : "border-white/10"
                  } p-3 flex flex-col items-center justify-center overflow-hidden transition-all relative group shadow-inner ${
                    isScanExpanded ? "min-h-[600px] max-h-[850px]" : "min-h-[320px] max-h-[460px]"
                  }`}
                >
                  {/* Upload Overlay when processing */}
                  {isUploading && (
                    <div className="absolute inset-0 bg-[#060c1d]/95 backdrop-blur-md z-20 flex flex-col items-center justify-center p-6 text-center space-y-3">
                      <RefreshCw className="w-8 h-8 text-cyan-400 animate-spin" />
                      <div className="text-sm font-bold text-white">Importing Document from System...</div>
                      <p className="text-xs text-slate-400 max-w-sm">
                        Executing OpenCV DIP pipeline (Deskew, CLAHE contrast enhancement) and Tesseract OCR text extraction.
                      </p>
                    </div>
                  )}

                  {/* Drag-over indicator */}
                  {isDragging && (
                    <div className="absolute inset-0 bg-cyan-950/80 border-2 border-dashed border-cyan-400 z-10 flex flex-col items-center justify-center text-cyan-300 backdrop-blur-sm">
                      <Upload className="w-10 h-10 animate-bounce mb-2" />
                      <span className="font-bold text-sm">Drop document here to import</span>
                    </div>
                  )}

                  {/* If image URL is available and has not failed */}
                  {!imageLoadFailed && resolvedSrc ? (
                    <div className="relative w-full h-full flex items-center justify-center">
                      <img
                        key={resolvedSrc}
                        src={resolvedSrc}
                        alt={`${activeDoc.filename} (${activeStepTab})`}
                        onError={() => setFailedImageKey(currentImageKey)}
                        className="max-h-full w-auto object-contain rounded-xl shadow-2xl ring-1 ring-white/10"
                      />
                      <button
                        onClick={() => fileInputRef.current?.click()}
                        className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity bg-[#060c1d]/90 hover:bg-[#0a1228] border border-white/20 text-slate-200 text-xs px-3 py-1.5 rounded-xl flex items-center gap-1.5 shadow-xl backdrop-blur-md cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5 text-cyan-400" />
                        <span>Replace Scan</span>
                      </button>
                    </div>
                  ) : (
                    /* Clean Fallback / Import Prompt when image file is missing or failed */
                    <div className="text-center p-6 space-y-3">
                      <div className="w-12 h-12 rounded-2xl bg-[#080f24] border border-white/10 flex items-center justify-center mx-auto text-cyan-400 shadow-lg shadow-cyan-950/40">
                        <Upload className="w-6 h-6" />
                      </div>
                      <div>
                        <h4 className="text-sm font-bold text-white">Import Clinical Document from System</h4>
                        <p className="text-xs text-slate-400 mt-1 max-w-sm mx-auto">
                          Import a prescription, lab test, or clinical document from your computer to run the 9-step OpenCV DIP pipeline and view instant enhancements.
                        </p>
                      </div>
                      <div className="flex items-center justify-center gap-2 pt-1">
                        <button
                          onClick={() => fileInputRef.current?.click()}
                          disabled={isUploading}
                          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 text-white text-xs font-bold transition-all shadow-lg shadow-violet-600/25 cursor-pointer"
                        >
                          <Upload className="w-4 h-4" />
                          <span>Choose File from Computer</span>
                        </button>
                        {imageLoadFailed && (
                          <button
                            onClick={() => setFailedImageKey(null)}
                            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/[0.08] hover:bg-white/[0.12] text-slate-200 text-xs font-semibold border border-white/10 transition-colors cursor-pointer"
                          >
                            <RefreshCw className="w-3.5 h-3.5 text-slate-400" />
                            <span>Retry</span>
                          </button>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 font-mono">
                        Supports PDF, PNG, JPG, WEBP, TIFF (Auto Deskew & CLAHE)
                      </p>
                    </div>
                  )}
                </div>

              {/* Bottom metadata & Raw OCR Text Toggle */}
              <div className="flex items-center justify-between text-xs pt-1">
                <span className="text-[11px] text-slate-500">
                  Active Filter: <strong className="text-slate-300 capitalize font-mono">{activeStepTab}</strong>
                  {activeDoc.confidence_score && (
                    <span className="ml-3 text-emerald-400 font-mono">({activeDoc.confidence_score}% OCR confidence)</span>
                  )}
                </span>

                <button
                  onClick={() => setShowRawTextEditor(!showRawTextEditor)}
                  className="text-xs text-sky-400 hover:text-sky-300 font-medium flex items-center gap-1 cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>{showRawTextEditor ? "Hide Raw OCR Text" : "Inspect / Edit Raw OCR Text"}</span>
                </button>
              </div>

              {/* Collapsible Raw OCR Text Editor & Doctor Verification */}
              {showRawTextEditor && (
                <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 space-y-3 mt-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-white flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-teal-400" />
                      <span>Extracted OCR Clinical Text</span>
                    </span>
                    <span className="text-[11px] text-slate-400 font-mono">
                      {verifiedText.split(/\s+/).filter(Boolean).length} words
                    </span>
                  </div>

                  <textarea
                    value={verifiedText}
                    onChange={(e) => {
                      setVerifiedText(e.target.value);
                      if (isVerified) setIsVerified(false);
                    }}
                    rows={8}
                    className="w-full bg-slate-900 border border-slate-800 rounded-xl p-3 text-xs text-slate-200 font-mono focus:outline-none focus:border-sky-500 leading-relaxed"
                  />

                  <div className="flex justify-end">
                    <button
                      onClick={handleVerify}
                      disabled={isVerified}
                      className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 transition-all cursor-pointer ${
                        isVerified
                          ? "bg-emerald-950 text-emerald-300 border border-emerald-800"
                          : "bg-emerald-600 hover:bg-emerald-500 text-white shadow-md shadow-emerald-600/20"
                      }`}
                    >
                      {isVerified ? (
                        <>
                          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                          <span>Doctor Verified & Attached</span>
                        </>
                      ) : (
                        <>
                          <ShieldCheck className="w-4 h-4" />
                          <span>Doctor Verify & Update Medical Summary</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })()}

          {/* ----------------------------------------------------------------------- */}
          {/* BOTTOM PART: COMPLETE SUMMARY ("and under that its summary")              */}
          {/* ----------------------------------------------------------------------- */}
          {isSummarizing ? (
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-10 text-center shadow-lg space-y-3">
              <RefreshCw className="w-6 h-6 text-sky-400 animate-spin mx-auto" />
              <h3 className="text-sm font-bold text-white">Synthesizing Clinical Summary & Identifying Root Cause...</h3>
              <p className="text-xs text-slate-400 max-w-sm mx-auto">
                Correlating laboratory numbers, evaluating reference boundaries, and constructing the pathophysiological root cause analysis.
              </p>
            </div>
          ) : medicalSummary ? (
            <div className="space-y-6">
              {/* PRIMARY HIGHLIGHT 1: IDENTIFIED PRIMARY ROOT CAUSE BANNER */}
              <div className="bg-gradient-to-r from-amber-950/40 via-slate-900 to-indigo-950/40 border-2 border-amber-500/40 rounded-2xl p-6 shadow-2xl relative overflow-hidden">
                <div className="absolute top-0 right-0 p-6 opacity-10 pointer-events-none">
                  <Activity className="w-32 h-32 text-amber-400" />
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-amber-500/20">
                  <div className="flex items-center gap-2.5">
                    <span className="p-2 bg-amber-500/20 border border-amber-500/40 rounded-xl text-amber-400">
                      <AlertTriangle className="w-5 h-5" />
                    </span>
                    <div>
                      <span className="text-[11px] font-bold tracking-wider uppercase text-amber-400">
                        PRIMARY ETIOLOGY & CLINICAL ROOT CAUSE
                      </span>
                      <h2 className="text-lg font-bold text-white leading-tight">
                        {medicalSummary.primary_root_cause || "Clinical Etiology Identified"}
                      </h2>
                    </div>
                  </div>

                  {/* Triage Badge */}
                  <div className="flex items-center gap-2">
                    <span className={`px-3 py-1 rounded-full text-xs font-bold font-mono uppercase tracking-wide border shadow-sm ${
                      medicalSummary.triage_level === "critical"
                        ? "bg-rose-950/80 text-rose-300 border-rose-600/80 animate-pulse"
                        : medicalSummary.triage_level === "urgent"
                        ? "bg-amber-950/80 text-amber-300 border-amber-600/80"
                        : medicalSummary.triage_level === "abnormal"
                        ? "bg-yellow-950/80 text-yellow-300 border-yellow-600/80"
                        : "bg-emerald-950/80 text-emerald-300 border-emerald-600/80"
                    }`}>
                      Triage: {medicalSummary.triage_level}
                    </span>

                    <span className="px-2.5 py-1 rounded-full text-[11px] font-medium bg-slate-800 text-slate-300 border border-slate-700">
                      {medicalSummary.record_title}
                    </span>
                  </div>
                </div>

                {/* Root Cause Pathophysiological Mechanism */}
                <div className="mt-4 bg-slate-950/70 border border-amber-500/20 rounded-xl p-4">
                  <div className="flex items-center gap-2 mb-1.5 text-xs font-bold text-amber-300">
                    <Activity className="w-4 h-4 text-amber-400" />
                    <span>Pathophysiological Mechanism & Progression Cascade</span>
                  </div>
                  <p className="text-xs text-slate-200 leading-relaxed">
                    {medicalSummary.root_cause_analysis ||
                      "The documented laboratory metrics reflect discrete physiological deviations from homeostatic baselines directly related to the underlying diagnosis."}
                  </p>
                </div>
              </div>

              {/* PRIMARY HIGHLIGHT 2: EXACT NUMBERS & QUANTITATIVE BIOMARKERS GRID */}
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl space-y-4">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-800">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="p-1.5 bg-sky-500/10 border border-sky-500/20 text-sky-400 rounded-lg">
                        <TrendingUp className="w-4 h-4" />
                      </span>
                      <h3 className="text-base font-bold text-white">
                        Exact Quantitative Findings & Numerical Biomarkers
                      </h3>
                    </div>
                    <p className="text-xs text-slate-400 mt-1">
                      Verbatim numerical values, clinical measurement units, reference intervals, and calculated percentage deviations.
                    </p>
                  </div>

                  {/* Filtering Controls */}
                  <div className="flex flex-wrap items-center gap-2.5">
                    <div className="relative">
                      <input
                        type="text"
                        placeholder="Search biomarker or value..."
                        value={searchBiomarker}
                        onChange={(e) => setSearchBiomarker(e.target.value)}
                        className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-1.5 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-sky-500 w-44"
                      />
                    </div>

                    <button
                      onClick={() => setFilterOutOfRangeOnly(!filterOutOfRangeOnly)}
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors cursor-pointer ${
                        filterOutOfRangeOnly
                          ? "bg-rose-950 text-rose-300 border-rose-700"
                          : "bg-slate-950 text-slate-400 border-slate-800 hover:text-white"
                      }`}
                    >
                      <Filter className="w-3.5 h-3.5" />
                      <span>Out-of-Range Only</span>
                      {medicalSummary.exact_metrics && (
                        <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-rose-900/60 text-rose-300 font-mono">
                          {medicalSummary.exact_metrics.filter(m => m.is_out_of_range).length}
                        </span>
                      )}
                    </button>
                  </div>
                </div>

                {/* Stats Bar */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="bg-slate-950/80 border border-slate-800 rounded-xl p-3">
                    <span className="text-[10px] text-slate-400 uppercase font-bold tracking-wider">Total Extracted Numbers</span>
                    <div className="text-xl font-bold font-mono text-white mt-0.5">
                      {(medicalSummary.exact_metrics || []).length}
                    </div>
                  </div>

                  <div className="bg-slate-950/80 border border-rose-900/30 rounded-xl p-3">
                    <span className="text-[10px] text-rose-400 uppercase font-bold tracking-wider">Out of Normal Range</span>
                    <div className="text-xl font-bold font-mono text-rose-400 mt-0.5">
                      {(medicalSummary.exact_metrics || []).filter(m => m.is_out_of_range).length}
                    </div>
                  </div>

                  <div className="bg-slate-950/80 border border-emerald-900/30 rounded-xl p-3">
                    <span className="text-[10px] text-emerald-400 uppercase font-bold tracking-wider">Within Normal Range</span>
                    <div className="text-xl font-bold font-mono text-emerald-400 mt-0.5">
                      {(medicalSummary.exact_metrics || []).filter(m => !m.is_out_of_range).length}
                    </div>
                  </div>

                  <div className="bg-slate-950/80 border border-amber-900/30 rounded-xl p-3">
                    <span className="text-[10px] text-amber-400 uppercase font-bold tracking-wider">Clinical Alerts</span>
                    <div className="text-xl font-bold font-mono text-amber-400 mt-0.5">
                      {(medicalSummary.clinical_alerts || []).length}
                    </div>
                  </div>
                </div>

                {/* Metrics Cards */}
                {filteredMetrics.length === 0 ? (
                  <div className="bg-slate-950 rounded-xl p-8 text-center text-xs text-slate-500">
                    No quantitative metrics matched the active filter criteria.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 pt-2">
                    {filteredMetrics.map((metric, idx) => {
                      const isHigh = metric.flag.includes("HIGH");
                      const isLow = metric.flag.includes("LOW");
                      const isCritical = metric.flag.includes("CRITICAL");

                      return (
                        <div
                          key={idx}
                          className={`rounded-xl p-4 border transition-all ${
                            isCritical
                              ? "bg-rose-950/30 border-rose-600/60 shadow-lg shadow-rose-950/20"
                              : metric.is_out_of_range
                              ? "bg-amber-950/20 border-amber-600/40"
                              : "bg-slate-950/60 border-slate-800"
                          }`}
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <div className="text-xs font-bold text-white">{metric.parameter_name}</div>
                              <div className="text-[11px] text-slate-400 font-mono mt-0.5">
                                Reference: <span className="text-slate-300">{metric.reference_range || "Baseline"}</span>
                              </div>
                            </div>

                            <span className={`px-2 py-0.5 rounded-lg text-[10px] font-mono font-bold uppercase tracking-wider border shrink-0 ${
                              isCritical
                                ? "bg-rose-900/80 text-rose-200 border-rose-600 animate-pulse"
                                : isHigh
                                ? "bg-orange-950 text-orange-300 border-orange-700"
                                : isLow
                                ? "bg-amber-950 text-amber-300 border-amber-700"
                                : "bg-emerald-950 text-emerald-300 border-emerald-800"
                            }`}>
                              {metric.flag}
                            </span>
                          </div>

                          <div className="mt-3 flex items-baseline gap-2 pb-2.5 border-b border-slate-800/80">
                            <span className={`text-2xl font-black font-mono tracking-tight ${
                              isCritical
                                ? "text-rose-400"
                                : metric.is_out_of_range
                                ? "text-amber-400"
                                : "text-emerald-400"
                            }`}>
                              {metric.exact_value}
                            </span>

                            {metric.deviation_description && (
                              <span className={`text-[11px] font-medium flex items-center gap-1 ${
                                metric.is_out_of_range ? "text-rose-400" : "text-emerald-400"
                              }`}>
                                {isHigh ? <TrendingUp className="w-3.5 h-3.5" /> : isLow ? <TrendingDown className="w-3.5 h-3.5" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                                <span>{metric.deviation_description}</span>
                              </span>
                            )}
                          </div>

                          <div className="mt-2.5 space-y-1.5 text-xs">
                            {metric.clinical_interpretation && (
                              <div className="text-slate-300 leading-snug">
                                <span className="font-semibold text-slate-400">Interpretation: </span>
                                {metric.clinical_interpretation}
                              </div>
                            )}

                            {metric.root_cause_link && (
                              <div className="text-[11px] text-amber-300/90 leading-snug bg-amber-950/30 rounded-lg p-2 border border-amber-500/20">
                                <span className="font-semibold text-amber-400">Root Cause Link: </span>
                                {metric.root_cause_link}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* SECTION 3: EXECUTIVE MEDICAL SUMMARY & CLINICAL DETAILS */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <div className="lg:col-span-2 space-y-6">
                  {/* Executive Summary Card */}
                  <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-xl space-y-3">
                    <div className="flex items-center gap-2 pb-3 border-b border-slate-800">
                      <Stethoscope className="w-4 h-4 text-sky-400" />
                      <h3 className="text-sm font-bold text-white">Executive Clinical Medical Summary</h3>
                    </div>

                    <div className="text-xs text-slate-200 leading-relaxed bg-slate-950 p-4 rounded-xl border border-slate-800">
                      {medicalSummary.executive_clinical_summary}
                    </div>

                    {medicalSummary.key_symptoms_and_complaints.length > 0 && (
                      <div className="pt-2">
                        <span className="text-[11px] font-semibold text-slate-400">Associated Manifestations:</span>
                        <div className="flex flex-wrap gap-1.5 mt-1.5">
                          {medicalSummary.key_symptoms_and_complaints.map((symp, i) => (
                            <span key={i} className="px-2.5 py-1 rounded-lg text-xs bg-slate-800 text-slate-200 border border-slate-700">
                              {symp}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Differential Diagnoses Card */}
                  {medicalSummary.differential_diagnoses.length > 0 && (
                    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-xl space-y-3">
                      <div className="flex items-center gap-2 pb-3 border-b border-slate-800">
                        <Activity className="w-4 h-4 text-indigo-400" />
                        <h3 className="text-sm font-bold text-white">Differential Diagnoses & Workup</h3>
                      </div>

                      <div className="space-y-3">
                        {medicalSummary.differential_diagnoses.map((diff, i) => (
                          <div key={i} className="bg-slate-950 rounded-xl p-3.5 border border-slate-800 space-y-2">
                            <div className="flex items-center justify-between">
                              <div className="text-xs font-bold text-white flex items-center gap-2">
                                <span>{diff.condition_name}</span>
                                {diff.icd10_code && (
                                  <span className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-indigo-950 text-indigo-300 border border-indigo-800">
                                    ICD-10: {diff.icd10_code}
                                  </span>
                                )}
                              </div>
                              <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                diff.likelihood.toLowerCase() === "high"
                                  ? "bg-rose-950 text-rose-300 border border-rose-800"
                                  : "bg-slate-800 text-slate-300"
                              }`}>
                                {diff.likelihood} Likelihood
                              </span>
                            </div>

                            {diff.supporting_evidence.length > 0 && (
                              <div className="text-[11px] text-slate-300">
                                <span className="text-slate-400 font-medium">Supporting Evidence: </span>
                                {diff.supporting_evidence.join("; ")}
                              </div>
                            )}

                            {diff.recommended_confirmatory_workup.length > 0 && (
                              <div className="text-[11px] text-sky-300/90 bg-sky-950/30 rounded-lg p-2 border border-sky-800/40">
                                <span className="text-sky-400 font-semibold">Recommended Confirmatory Workup: </span>
                                {diff.recommended_confirmatory_workup.join("; ")}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Right Col: Alerts & Actions */}
                <div className="space-y-6">
                  {/* Alerts */}
                  {medicalSummary.clinical_alerts.length > 0 && (
                    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-xl space-y-3">
                      <div className="flex items-center gap-2 pb-3 border-b border-slate-800">
                        <AlertTriangle className="w-4 h-4 text-rose-400" />
                        <h3 className="text-sm font-bold text-white">Clinical Safety Alerts</h3>
                      </div>

                      <div className="space-y-3">
                        {medicalSummary.clinical_alerts.map((alert, i) => (
                          <div key={i} className="bg-rose-950/30 border border-rose-700/50 rounded-xl p-3.5 space-y-1.5">
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-bold text-rose-300">{alert.title}</span>
                              <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 bg-rose-900 text-rose-200 rounded">
                                {alert.severity}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-300">{alert.description}</p>
                            <div className="text-[11px] text-rose-200/90 font-medium bg-rose-950/60 p-2 rounded-lg border border-rose-800/40">
                              <span className="font-semibold text-rose-300">Action: </span>
                              {alert.recommended_action}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Recommended Actions */}
                  {medicalSummary.recommended_actions.length > 0 && (
                    <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-xl space-y-3">
                      <div className="flex items-center gap-2 pb-3 border-b border-slate-800">
                        <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                        <h3 className="text-sm font-bold text-white">Recommended Actions</h3>
                      </div>

                      <div className="space-y-2.5">
                        {medicalSummary.recommended_actions.map((act, i) => (
                          <div key={i} className="bg-slate-950 border border-slate-800 rounded-xl p-3 space-y-1">
                            <div className="flex items-center justify-between">
                              <span className="text-[10px] font-mono uppercase px-2 py-0.5 bg-slate-800 text-slate-300 rounded font-bold">
                                {act.category}
                              </span>
                              <span className="text-[10px] text-slate-400 capitalize">{act.urgency}</span>
                            </div>
                            <div className="text-xs font-medium text-slate-200">{act.action}</div>
                            <div className="text-[11px] text-slate-400">{act.rationale}</div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Engine Metadata Card */}
                  <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 text-[11px] text-slate-400 space-y-1 font-mono">
                    <div>AI Provider: <span className="text-slate-200 uppercase">{medicalSummary.provider_info.provider}</span></div>
                    <div>Model: <span className="text-slate-200">{medicalSummary.provider_info.model}</span></div>
                    <div>Examined At: <span className="text-slate-200">{new Date(medicalSummary.examined_at).toLocaleTimeString()}</span></div>
                    <div className="pt-2 text-[10px] text-slate-500 leading-tight">
                      {medicalSummary.disclaimer}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center text-xs text-slate-400">
              No summary available for this report. Click "Re-Summarize" to generate.
            </div>
          )}
        </div>
      )}
    </div>
  );
};
