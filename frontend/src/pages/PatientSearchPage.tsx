import React, { useState, useEffect } from "react";
import { api, type Patient, type PatientDetail } from "../api/client";
import {
  Search,
  User,
  AlertTriangle,
  Calendar,
  Phone,
  X,
  History,
  CheckCircle2,
  AlertCircle,
  Mic,
  ShieldCheck
} from "lucide-react";

interface PatientSearchPageProps {
  onStartConsultation?: (patientId: string) => void;
}

export const PatientSearchPage: React.FC<PatientSearchPageProps> = ({ onStartConsultation }) => {
  const [searchQuery, setSearchQuery] = useState("");
  const [filterCategory, setFilterCategory] = useState<"all" | "allergies">("all");
  const [patients, setPatients] = useState<Patient[]>([]);
  const [selectedPatient, setSelectedPatient] = useState<PatientDetail | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const fetchPatients = async (query = "") => {
    setIsLoading(true);
    try {
      const data = await api.getPatients(query);
      setPatients(data);
    } catch {
      // handled by global toast
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchPatients(searchQuery);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const openPatientDetail = async (id: string) => {
    try {
      const detail = await api.getPatientDetail(id);
      setSelectedPatient(detail);
    } catch {
      // handled by global toast
    }
  };

  const patientsWithAllergies = patients.filter(
    (p) => p.known_allergies && !p.known_allergies.toLowerCase().includes("none")
  ).length;

  const filteredPatients = patients.filter((patient) => {
    if (filterCategory === "allergies") {
      return Boolean(patient.known_allergies && !patient.known_allergies.toLowerCase().includes("none"));
    }
    return true;
  });

  return (
    <div className="space-y-6">
      {/* Header & Search Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold bg-gradient-to-r from-white via-slate-100 to-cyan-200 bg-clip-text text-transparent tracking-tight">
            Patient Directory
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            Assigned synthetic patients under your clinical care (strict doctor isolation enforced).
          </p>
        </div>

        <div className="relative max-w-md w-full">
          <Search className="w-4 h-4 text-cyan-400 absolute left-3.5 top-3.5" />
          <input
            type="text"
            placeholder="Search by name or MRN (e.g. MRN-1001)..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full bg-[#060c1d]/90 border border-white/10 rounded-xl pl-10 pr-4 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500/50 focus:ring-2 focus:ring-violet-500/30 transition-all shadow-inner"
          />
        </div>
      </div>

      {/* Clinical Metrics & Filter Tabs */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/[0.08] pb-4">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setFilterCategory("all")}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
              filterCategory === "all"
                ? "bg-violet-600 text-white shadow-md shadow-violet-600/30"
                : "bg-white/[0.05] text-slate-400 hover:text-white"
            }`}
          >
            All Patients ({patients.length})
          </button>
          <button
            type="button"
            onClick={() => setFilterCategory("allergies")}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
              filterCategory === "allergies"
                ? "bg-amber-600 text-white shadow-md shadow-amber-600/30"
                : "bg-white/[0.05] text-slate-400 hover:text-white"
            }`}
          >
            <AlertTriangle className="w-3.5 h-3.5 text-amber-300" />
            <span>Allergy Alerts ({patientsWithAllergies})</span>
          </button>
        </div>

        <div className="flex items-center gap-3 text-xs">
          <span className="flex items-center gap-1.5 text-slate-400">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            <span className="font-mono text-cyan-300">DPDP Act Compliant</span>
          </span>
          <span className="text-slate-600">•</span>
          <span className="text-slate-400 font-mono">100% Doctor Tenancy</span>
        </div>
      </div>

      {/* Patients Grid */}
      {isLoading ? (
        <div className="py-16 text-center text-slate-400 animate-pulse">
          Loading assigned patients...
        </div>
      ) : filteredPatients.length === 0 ? (
        <div className="py-16 text-center glass-panel border border-white/10 rounded-2xl p-8">
          <User className="w-12 h-12 text-slate-500 mx-auto mb-3" />
          <h3 className="text-base font-semibold text-white">No patients found</h3>
          <p className="text-xs text-slate-400 mt-1">
            Either no patients match your search or filter criteria.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredPatients.map((patient) => {
            const hasReportedAllergy = patient.known_allergies?.toLowerCase().includes("reported") ||
              patient.known_allergies?.toLowerCase().includes("needs verification");

            return (
              <div
                key={patient.id}
                onClick={() => openPatientDetail(patient.id)}
                className="glass-card-3d rounded-2xl p-5 cursor-pointer transition-all hover:border-cyan-500/40 group relative overflow-hidden flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-start justify-between">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-violet-600 to-blue-600 flex items-center justify-center text-white font-bold shadow-md shadow-violet-600/30 group-hover:scale-105 transition-transform">
                        {patient.first_name[0]}{patient.last_name[0]}
                      </div>
                      <div>
                        <h3 className="text-base font-semibold text-white group-hover:text-cyan-300 transition-colors">
                          {patient.first_name} {patient.last_name}
                        </h3>
                        <span className="font-mono text-xs text-cyan-400">
                          {patient.mrn}
                        </span>
                      </div>
                    </div>
                    <span className="text-xs px-2.5 py-0.5 rounded-full bg-white/[0.05] border border-white/10 text-slate-300 font-medium">
                      {patient.gender}
                    </span>
                  </div>

                  <div className="mt-4 pt-3 border-t border-white/[0.08] space-y-2 text-xs">
                    <div className="flex items-center justify-between text-slate-400">
                      <span className="flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5 text-cyan-400" />
                        DOB:
                      </span>
                      <span className="text-slate-200 font-mono">{patient.date_of_birth}</span>
                    </div>

                    {patient.phone && (
                      <div className="flex items-center justify-between text-slate-400">
                        <span className="flex items-center gap-1.5">
                          <Phone className="w-3.5 h-3.5 text-slate-400" />
                          Phone:
                        </span>
                        <span className="text-slate-200 font-mono">{patient.phone}</span>
                      </div>
                    )}

                    {/* Allergy Highlight Rule */}
                    <div className="pt-2">
                      <span className="text-slate-400 block mb-1">Allergy Documentation:</span>
                      {hasReportedAllergy ? (
                        <div className="p-2 rounded-xl bg-amber-950/60 border border-amber-600/60 text-amber-300 text-[11px] flex items-start gap-1.5 shadow-sm">
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                          <span>{patient.known_allergies}</span>
                        </div>
                      ) : patient.known_allergies ? (
                        <div className="p-2 rounded-xl bg-rose-950/40 border border-rose-600/50 text-rose-300 text-[11px] flex items-start gap-1.5 shadow-sm">
                          <AlertCircle className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" />
                          <span>{patient.known_allergies}</span>
                        </div>
                      ) : (
                        <span className="text-slate-500 text-[11px]">None documented</span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Card Action Footer */}
                <div className="mt-4 pt-3 border-t border-white/[0.08] flex items-center justify-between">
                  {onStartConsultation ? (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onStartConsultation(patient.id);
                      }}
                      className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 text-white text-xs font-semibold flex items-center gap-1.5 shadow-md shadow-violet-600/20 transition-all cursor-pointer"
                    >
                      <Mic className="w-3.5 h-3.5" />
                      <span>Start Visit</span>
                    </button>
                  ) : <span />}
                  <span className="text-[11px] text-cyan-400 group-hover:translate-x-0.5 transition-transform flex items-center gap-1">
                    <span>Clinical Profile</span>
                    <span>&rarr;</span>
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Patient Detail Drawer / Modal */}
      {selectedPatient && (
        <div className="fixed inset-0 z-50 bg-[#030712]/80 backdrop-blur-md flex items-center justify-center p-4">
          <div className="glass-panel border border-white/10 max-w-2xl w-full rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
            {/* Header */}
            <div className="p-5 border-b border-white/[0.08] flex items-center justify-between bg-[#060c1d]/60">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-violet-600 to-blue-600 text-white flex items-center justify-center font-bold shadow-md shadow-violet-600/30">
                  {selectedPatient.first_name[0]}{selectedPatient.last_name[0]}
                </div>
                <div>
                  <h2 className="text-lg font-bold text-white">
                    {selectedPatient.first_name} {selectedPatient.last_name}
                  </h2>
                  <p className="text-xs text-cyan-400 font-mono">
                    MRN: {selectedPatient.mrn} • Assigned to your clinical practice
                  </p>
                </div>
              </div>
              <button
                onClick={() => setSelectedPatient(null)}
                className="p-2 text-slate-400 hover:text-white rounded-xl hover:bg-white/[0.08] transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Body */}
            <div className="p-6 overflow-y-auto space-y-6">
              {/* Demographics */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 p-4 rounded-xl bg-[#060c1d]/80 border border-white/10 text-xs shadow-inner">
                <div>
                  <span className="text-slate-400 block">Date of Birth</span>
                  <span className="text-white font-medium font-mono">{selectedPatient.date_of_birth}</span>
                </div>
                <div>
                  <span className="text-slate-400 block">Gender</span>
                  <span className="text-white font-medium">{selectedPatient.gender}</span>
                </div>
                <div>
                  <span className="text-slate-400 block">Phone</span>
                  <span className="text-white font-medium font-mono">{selectedPatient.phone || "N/A"}</span>
                </div>
                <div className="col-span-2 sm:col-span-3">
                  <span className="text-slate-400 block">Emergency Contact</span>
                  <span className="text-white font-medium">{selectedPatient.emergency_contact || "N/A"}</span>
                </div>
              </div>

              {/* Allergy Warning Note */}
              <div>
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
                  Allergy & Safety Profile
                </h4>
                <div className="p-3.5 rounded-xl bg-[#060c1d]/90 border border-white/10 text-xs text-slate-200">
                  {selectedPatient.known_allergies || "No known allergies documented."}
                </div>
              </div>

              {/* Consultation Encounter History */}
              <div>
                <div className="flex items-center gap-2 mb-3">
                  <History className="w-4 h-4 text-cyan-400" />
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Consultation History ({selectedPatient.encounters.length})
                  </h4>
                </div>

                {selectedPatient.encounters.length === 0 ? (
                  <p className="text-xs text-slate-500 py-3">No consultations recorded for this patient.</p>
                ) : (
                  <div className="space-y-2">
                    {selectedPatient.encounters.map((enc) => (
                      <div
                        key={enc.id}
                        className="p-3.5 rounded-xl bg-[#060c1d]/80 border border-white/10 flex items-center justify-between text-xs"
                      >
                        <div>
                          <div className="font-medium text-white">
                            {new Date(enc.encounter_date).toLocaleDateString()} at {new Date(enc.encounter_date).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </div>
                          <div className="text-slate-400 mt-0.5">
                            Status: <span className="text-slate-300 uppercase font-mono">{enc.status}</span>
                          </div>
                        </div>

                        <div>
                          {enc.consent_status === "granted" ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] bg-emerald-950/80 text-emerald-300 border border-emerald-500/40">
                              <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                              Consent Granted
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] bg-amber-950/80 text-amber-300 border border-amber-500/40">
                              <AlertCircle className="w-3 h-3 text-amber-400" />
                              Consent Pending
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Footer */}
            <div className="p-4 border-t border-white/[0.08] bg-[#060c1d]/60 flex items-center justify-between">
              {onStartConsultation ? (
                <button
                  type="button"
                  onClick={() => {
                    const patId = selectedPatient.id;
                    setSelectedPatient(null);
                    onStartConsultation(patId);
                  }}
                  className="px-4 py-2 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 text-white text-xs font-semibold flex items-center gap-1.5 shadow-md shadow-violet-600/30 transition-all cursor-pointer"
                >
                  <Mic className="w-3.5 h-3.5" />
                  <span>Start Consultation Room</span>
                </button>
              ) : <span />}
              <button
                onClick={() => setSelectedPatient(null)}
                className="px-4 py-2 rounded-xl bg-white/[0.08] hover:bg-white/[0.12] text-white text-xs font-semibold transition-colors cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
