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
  AlertCircle
} from "lucide-react";

export const PatientSearchPage: React.FC = () => {
  const [searchQuery, setSearchQuery] = useState("");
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

  return (
    <div className="space-y-6">
      {/* Header & Search Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white tracking-tight">Patient Directory</h1>
          <p className="text-sm text-slate-400 mt-1">
            Assigned synthetic patients under your clinical care (strict doctor isolation enforced).
          </p>
        </div>

        <div className="relative max-w-md w-full">
          <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-3.5" />
          <input
            type="text"
            placeholder="Search by name or MRN (e.g. MRN-1001)..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full bg-slate-900 border border-slate-800 rounded-xl pl-10 pr-4 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-sky-500 focus:ring-1 focus:ring-sky-500 transition-colors"
          />
        </div>
      </div>

      {/* Patients Grid */}
      {isLoading ? (
        <div className="py-16 text-center text-slate-500">
          Loading assigned patients...
        </div>
      ) : patients.length === 0 ? (
        <div className="py-16 text-center bg-slate-900/40 border border-slate-800 rounded-2xl p-8">
          <User className="w-12 h-12 text-slate-600 mx-auto mb-3" />
          <h3 className="text-base font-semibold text-white">No patients found</h3>
          <p className="text-xs text-slate-400 mt-1">
            Either no patients match your search, or you are not the assigned doctor for those records.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {patients.map((patient) => {
            const hasReportedAllergy = patient.known_allergies?.toLowerCase().includes("reported") ||
              patient.known_allergies?.toLowerCase().includes("needs verification");

            return (
              <div
                key={patient.id}
                onClick={() => openPatientDetail(patient.id)}
                className="bg-slate-900/80 border border-slate-800 hover:border-sky-700/60 rounded-2xl p-5 cursor-pointer transition-all hover:shadow-xl hover:shadow-sky-950/30 group"
              >
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-slate-800 flex items-center justify-center text-sky-400 font-bold group-hover:bg-sky-950 transition-colors">
                      {patient.first_name[0]}{patient.last_name[0]}
                    </div>
                    <div>
                      <h3 className="text-base font-semibold text-white group-hover:text-sky-300 transition-colors">
                        {patient.first_name} {patient.last_name}
                      </h3>
                      <span className="font-mono text-xs text-sky-400">
                        {patient.mrn}
                      </span>
                    </div>
                  </div>
                  <span className="text-xs px-2 py-0.5 rounded-full bg-slate-800 text-slate-400">
                    {patient.gender}
                  </span>
                </div>

                <div className="mt-4 pt-3 border-t border-slate-800/80 space-y-2 text-xs">
                  <div className="flex items-center justify-between text-slate-400">
                    <span className="flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 text-slate-500" />
                      DOB:
                    </span>
                    <span className="text-slate-200">{patient.date_of_birth}</span>
                  </div>

                  {patient.phone && (
                    <div className="flex items-center justify-between text-slate-400">
                      <span className="flex items-center gap-1.5">
                        <Phone className="w-3.5 h-3.5 text-slate-500" />
                        Phone:
                      </span>
                      <span className="text-slate-200">{patient.phone}</span>
                    </div>
                  )}

                  {/* Allergy Highlight Rule */}
                  <div className="pt-2">
                    <span className="text-slate-400 block mb-1">Allergy Documentation:</span>
                    {hasReportedAllergy ? (
                      <div className="p-2 rounded-lg bg-amber-950/60 border border-amber-800/80 text-amber-300 text-[11px] flex items-start gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                        <span>{patient.known_allergies}</span>
                      </div>
                    ) : patient.known_allergies ? (
                      <div className="p-2 rounded-lg bg-rose-950/40 border border-rose-800/60 text-rose-300 text-[11px] flex items-start gap-1.5">
                        <AlertCircle className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" />
                        <span>{patient.known_allergies}</span>
                      </div>
                    ) : (
                      <span className="text-slate-500 text-[11px]">None documented</span>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Patient Detail Drawer / Modal */}
      {selectedPatient && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 max-w-2xl w-full rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
            {/* Header */}
            <div className="p-5 border-b border-slate-800 flex items-center justify-between bg-slate-950/50">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-sky-600 text-white flex items-center justify-center font-bold">
                  {selectedPatient.first_name[0]}{selectedPatient.last_name[0]}
                </div>
                <div>
                  <h2 className="text-lg font-bold text-white">
                    {selectedPatient.first_name} {selectedPatient.last_name}
                  </h2>
                  <p className="text-xs text-sky-400 font-mono">
                    MRN: {selectedPatient.mrn} • Assigned to your clinical practice
                  </p>
                </div>
              </div>
              <button
                onClick={() => setSelectedPatient(null)}
                className="p-2 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Body */}
            <div className="p-6 overflow-y-auto space-y-6">
              {/* Demographics */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 p-4 rounded-xl bg-slate-950/60 border border-slate-800 text-xs">
                <div>
                  <span className="text-slate-400 block">Date of Birth</span>
                  <span className="text-white font-medium">{selectedPatient.date_of_birth}</span>
                </div>
                <div>
                  <span className="text-slate-400 block">Gender</span>
                  <span className="text-white font-medium">{selectedPatient.gender}</span>
                </div>
                <div>
                  <span className="text-slate-400 block">Phone</span>
                  <span className="text-white font-medium">{selectedPatient.phone || "N/A"}</span>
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
                <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-200">
                  {selectedPatient.known_allergies || "No known allergies documented."}
                </div>
              </div>

              {/* Consultation Encounter History */}
              <div>
                <div className="flex items-center gap-2 mb-3">
                  <History className="w-4 h-4 text-sky-400" />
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
                        className="p-3.5 rounded-xl bg-slate-950/80 border border-slate-800 flex items-center justify-between text-xs"
                      >
                        <div>
                          <div className="font-medium text-white">
                            {new Date(enc.encounter_date).toLocaleDateString()} at {new Date(enc.encounter_date).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </div>
                          <div className="text-slate-400 mt-0.5">
                            Status: <span className="text-slate-300 uppercase">{enc.status}</span>
                          </div>
                        </div>

                        <div>
                          {enc.consent_status === "granted" ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] bg-emerald-950 text-emerald-400 border border-emerald-800">
                              <CheckCircle2 className="w-3 h-3" />
                              Consent Granted
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] bg-amber-950 text-amber-400 border border-amber-800">
                              <AlertCircle className="w-3 h-3" />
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
            <div className="p-4 border-t border-slate-800 bg-slate-950/40 flex justify-end">
              <button
                onClick={() => setSelectedPatient(null)}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold transition-colors"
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
