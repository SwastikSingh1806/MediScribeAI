import React, { useState, useEffect } from "react";
import { api, type Patient, type DocumentOCRResult } from "../api/client";
import {
  FileScan,
  Upload,
  CheckCircle2,
  Sparkles,
  Layers,
  ShieldCheck
} from "lucide-react";

export const DocumentOCRPage: React.FC = () => {
  const [patients, setPatients] = useState<Patient[]>([]);
  const [selectedPatientId, setSelectedPatientId] = useState("");
  const [isUploading, setIsUploading] = useState(false);
  const [ocrResult, setOcrResult] = useState<DocumentOCRResult | null>(null);
  const [activeStepTab, setActiveStepTab] = useState<"original" | "grayscale" | "denoised" | "clahe" | "thresholded">("thresholded");
  const [verifiedText, setVerifiedText] = useState("");
  const [isVerified, setIsVerified] = useState(false);

  useEffect(() => {
    const fetchPatients = async () => {
      try {
        const pts = await api.getPatients();
        setPatients(pts);
        if (pts.length > 0) setSelectedPatientId(pts[0].id);
      } catch {
        // handled
      }
    };
    fetchPatients();
  }, []);

  const handleDocumentUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !selectedPatientId) return;

    setIsUploading(true);
    setOcrResult(null);
    setIsVerified(false);

    try {
      const formData = new FormData();
      formData.append("patient_id", selectedPatientId);
      formData.append("file", file);

      const doc = await api.uploadDocument(formData);
      // Run DIP + OCR
      const result = await api.extractDocumentText(doc.id);
      setOcrResult(result);
      setVerifiedText(result.extracted_text);
    } catch {
      // handled
    } finally {
      setIsUploading(false);
    }
  };

  const handleVerify = async () => {
    if (!ocrResult) return;
    try {
      await api.verifyDocumentText(ocrResult.id, verifiedText);
      setIsVerified(true);
      alert("Document text verified and attached to patient medical chart.");
    } catch {
      // handled
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white flex items-center gap-2">
            <FileScan className="w-5 h-5 text-sky-400" />
            <span>Digital Image Processing (DIP) & OCR Document Scribe</span>
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            OpenCV pipeline (deskew, bilateral denoise, CLAHE, adaptive threshold) & text extraction.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <span className="text-xs text-slate-400">Target Patient:</span>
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
        </div>
      </div>

      {/* Upload Dropzone */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-lg">
        <label className="block w-full cursor-pointer">
          <input
            type="file"
            accept="image/*"
            disabled={isUploading}
            onChange={handleDocumentUpload}
            className="hidden"
          />
          <div className="border-2 border-dashed border-slate-800 hover:border-sky-500 rounded-2xl p-8 text-center transition-all bg-slate-950/60">
            <Upload className="w-10 h-10 text-slate-600 mx-auto mb-2" />
            <h3 className="text-sm font-semibold text-white">
              {isUploading ? "Executing OpenCV DIP & OCR Pipeline..." : "Upload Clinical Document or Lab Scan"}
            </h3>
            <p className="text-xs text-slate-500 mt-1">
              Supports JPG, PNG, TIFF, WEBP scans. Image deskew and CLAHE contrast run automatically.
            </p>
          </div>
        </label>
      </div>

      {/* Results View */}
      {ocrResult && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* LEFT: OpenCV Pipeline Step-by-Step Viewer */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-lg space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-sky-400" />
                <h3 className="text-sm font-semibold text-white">DIP Enhancement Pipeline</h3>
              </div>
              <span className="text-xs text-emerald-400 font-mono">
                {ocrResult.confidence_score}% Confidence
              </span>
            </div>

            {/* Step Tabs */}
            <div className="flex flex-wrap gap-1.5 p-1 rounded-xl bg-slate-950 border border-slate-800 text-xs">
              {(["original", "grayscale", "denoised", "clahe", "thresholded"] as const).map((step) => (
                <button
                  key={step}
                  onClick={() => setActiveStepTab(step)}
                  className={`flex-1 py-1.5 px-2 rounded-lg font-medium capitalize transition-colors ${
                    activeStepTab === step
                      ? "bg-sky-600 text-white shadow-sm"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  {step}
                </button>
              ))}
            </div>

            {/* Image Preview */}
            <div className="bg-slate-950 rounded-xl border border-slate-800 p-2 flex items-center justify-center min-h-[360px] overflow-hidden">
              <img
                src={ocrResult.dip_steps[activeStepTab]}
                alt={`DIP ${activeStepTab}`}
                className="max-h-[350px] w-auto object-contain rounded-lg shadow-md"
              />
            </div>
            <p className="text-[11px] text-slate-500 text-center">
              Active stage: <span className="text-slate-300 capitalize font-mono">{activeStepTab}</span> filter
            </p>
          </div>

          {/* RIGHT: OCR Text & Doctor Verification Gate */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 shadow-lg flex flex-col justify-between space-y-4">
            <div>
              <div className="flex items-center justify-between pb-3 border-b border-slate-800">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-teal-400" />
                  <h3 className="text-sm font-semibold text-white">Extracted Clinical Text</h3>
                </div>
                <span className="text-xs text-slate-400 font-mono">
                  {ocrResult.word_count} words
                </span>
              </div>

              <div className="mt-4">
                <textarea
                  value={verifiedText}
                  onChange={(e) => setVerifiedText(e.target.value)}
                  rows={14}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 text-xs text-slate-200 font-mono focus:outline-none focus:border-sky-500 leading-relaxed"
                />
              </div>
            </div>

            {/* Doctor Verification Action */}
            <div className="pt-3 border-t border-slate-800/80">
              <button
                onClick={handleVerify}
                disabled={isVerified}
                className={`w-full py-2.5 px-4 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-all ${
                  isVerified
                    ? "bg-emerald-950 text-emerald-300 border border-emerald-800"
                    : "bg-emerald-600 hover:bg-emerald-500 text-white shadow-lg shadow-emerald-600/20"
                }`}
              >
                {isVerified ? (
                  <>
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                    <span>Verified & Attached to Patient Chart</span>
                  </>
                ) : (
                  <>
                    <ShieldCheck className="w-4 h-4" />
                    <span>Doctor Verify & Attach Extracted Text</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
