import React, { useState, useEffect } from "react";
import { api, type Patient, type Encounter } from "../api/client";
import {
  X,
  Search,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Stethoscope,
  ShieldCheck
} from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";

interface NewConsultationModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (encounter: Encounter) => void;
}

export const NewConsultationModal: React.FC<NewConsultationModalProps> = ({
  isOpen,
  onClose,
  onSuccess
}) => {
  const [patients, setPatients] = useState<Patient[]>([]);
  const [isLoadingPatients, setIsLoadingPatients] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedPatient, setSelectedPatient] = useState<Patient | null>(null);
  const [consentConfirmed, setConsentConfirmed] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;

    let isSubscribed = true;
    async function loadPatients() {
      setIsLoadingPatients(true);
      try {
        const data = await api.getPatients();
        if (isSubscribed) setPatients(data);
      } catch {
        if (isSubscribed) setError("Failed to load patient records. Please retry.");
      } finally {
        if (isSubscribed) setIsLoadingPatients(false);
      }
    }

    loadPatients();
    return () => {
      isSubscribed = false;
    };
  }, [isOpen]);

  const handleClose = () => {
    setSelectedPatient(null);
    setConsentConfirmed(true);
    setError(null);
    onClose();
  };

  if (!isOpen) return null;

  const filteredPatients = patients.filter((p) => {
    const q = searchQuery.toLowerCase();
    const fullName = `${p.first_name} ${p.last_name}`.toLowerCase();
    return fullName.includes(q) || p.mrn.toLowerCase().includes(q);
  });

  const handleStartConsultation = async () => {
    if (!selectedPatient) {
      setError("Please select a patient to continue.");
      return;
    }
    if (!consentConfirmed) {
      setError("Patient consent must be confirmed before beginning consultation recording.");
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      // Step 1: Create encounter with idempotency key
      const idempotencyKey = typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : undefined;
      const encounter = await api.createEncounter(selectedPatient.id, idempotencyKey);

      // Step 2: Grant consent
      await api.updateConsent(encounter.id, "granted");

      // Step 3: Advance status to ready_to_record
      const readyEncounter = await api.updateEncounterStatus(encounter.id, "ready_to_record");

      onSuccess(readyEncounter);
      onClose();
    } catch (err: any) {
      setError(err?.message || "Failed to start consultation session. Please check connection.");
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-md"
        role="dialog"
        aria-modal="true"
        aria-labelledby="new-consultation-title"
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 12 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 12 }}
          transition={{ duration: 0.2, ease: "easeOut" }}
          className="w-full max-w-lg glass-panel border border-white/10 rounded-2xl shadow-2xl flex flex-col max-h-[90vh] overflow-hidden"
        >
        {/* Header */}
        <div className="px-6 py-4 border-b border-white/[0.08] flex items-center justify-between bg-white/[0.02]">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-tr from-violet-600 to-cyan-500 text-white flex items-center justify-center shadow-md shadow-violet-500/25 ring-1 ring-white/20">
              <Stethoscope className="w-4 h-4" />
            </div>
            <div>
              <h2 id="new-consultation-title" className="text-base font-bold text-white">
                New Clinical Consultation
              </h2>
              <p className="text-xs text-slate-400">
                Select patient and record consent to initialize ambient documentation
              </p>
            </div>
          </div>
          <button
            onClick={handleClose}
            disabled={isSubmitting}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-5 overflow-y-auto flex-1 no-scrollbar">
          {error && (
            <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-400 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Step 1: Choose Patient */}
          <div>
            <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-2">
              1. Select Patient
            </label>
            <div className="relative mb-2">
              <Search className="w-4 h-4 text-cyan-400/80 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                placeholder="Search patient name or MRN..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-4 py-2 text-xs rounded-xl bg-[#060c1d]/80 border border-white/10 text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-violet-500/40 focus:border-cyan-400/60 shadow-inner"
              />
            </div>

            <div className="border border-white/10 rounded-xl max-h-40 overflow-y-auto divide-y divide-white/[0.04] bg-[#060c1d]/60 no-scrollbar">
              {isLoadingPatients ? (
                <div className="py-6 text-center text-xs text-slate-400">Loading patients...</div>
              ) : filteredPatients.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-400">No matching patients found.</div>
              ) : (
                filteredPatients.map((patient) => {
                  const isSelected = selectedPatient?.id === patient.id;
                  return (
                    <button
                      key={patient.id}
                      type="button"
                      onClick={() => setSelectedPatient(patient)}
                      className={`w-full px-3.5 py-2.5 text-left flex items-center justify-between transition-colors cursor-pointer ${
                        isSelected
                          ? "bg-violet-600/25 text-white border-l-4 border-cyan-400"
                          : "hover:bg-white/[0.05]"
                      }`}
                    >
                      <div>
                        <div className="text-xs font-semibold text-white">
                          {patient.first_name} {patient.last_name}
                        </div>
                        <div className="text-[11px] font-mono text-cyan-400">
                          {patient.mrn} • {patient.gender}
                        </div>
                      </div>
                      {isSelected && <CheckCircle2 className="w-4 h-4 text-cyan-400" />}
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Selected Patient Banner */}
          {selectedPatient && (
            <div className="p-3.5 rounded-xl bg-gradient-to-r from-violet-950/40 to-cyan-950/40 border border-violet-500/30 flex items-center justify-between text-xs shadow-[0_0_15px_rgba(139,92,246,0.12)]">
              <div className="flex items-center gap-2.5">
                <div className="w-7 h-7 rounded-lg bg-violet-600/30 text-cyan-300 flex items-center justify-center font-bold text-xs border border-violet-500/40">
                  {selectedPatient.first_name[0]}{selectedPatient.last_name[0]}
                </div>
                <span className="font-semibold text-white">
                  {selectedPatient.first_name} {selectedPatient.last_name}
                </span>
                <span className="font-mono text-cyan-400 text-[11px]">
                  ({selectedPatient.mrn})
                </span>
              </div>
              <span className="text-[11px] text-emerald-400 flex items-center gap-1 font-semibold">
                <CheckCircle2 className="w-3.5 h-3.5" /> Selected
              </span>
            </div>
          )}

          {/* Step 2: Confirm Informed Consent */}
          <div className="pt-2 border-t border-white/[0.08]">
            <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-2">
              2. Confirm Patient Consent
            </label>
            <label className="flex items-start gap-3 p-3.5 rounded-xl bg-[#060c1d]/80 border border-white/10 cursor-pointer hover:border-white/20 transition-all">
              <input
                type="checkbox"
                checked={consentConfirmed}
                onChange={(e) => setConsentConfirmed(e.target.checked)}
                className="mt-0.5 rounded border-slate-700 text-violet-600 focus:ring-violet-500 w-4 h-4 shrink-0 cursor-pointer"
              />
              <div className="text-xs text-slate-300">
                <span className="font-semibold text-white">
                  Patient Informed Consent Verified
                </span>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  The patient has granted verbal or written consent for ambient transcription. AI generates draft documentation only; attending physician review and sign-off is mandatory.
                </p>
              </div>
            </label>
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-white/[0.08] flex items-center justify-end gap-3 bg-white/[0.02]">
          <button
            type="button"
            onClick={handleClose}
            disabled={isSubmitting}
            className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-400 hover:text-white transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleStartConsultation}
            disabled={!selectedPatient || !consentConfirmed || isSubmitting}
            className="flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-semibold shadow-lg shadow-violet-600/30 ring-1 ring-white/20 transition-all cursor-pointer"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Initializing Session...</span>
              </>
            ) : (
              <>
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Start Consultation</span>
              </>
            )}
          </button>
        </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
};
