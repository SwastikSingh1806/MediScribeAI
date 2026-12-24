import React, { useState, useEffect } from "react";
import {
  api,
  type PatientInfoSummary,
  type PatientPortalRecordsResponse,
  type DoctorOption,
  type AppointmentResponse
} from "../api/client";
import {
  HeartHandshake,
  Calendar,
  FileText,
  Pill,
  Clock,
  ShieldCheck,
  AlertCircle,
  CheckCircle2,
  User,
  Activity,
  Plus,
  RefreshCw,
  Video,
  MapPin,
  CalendarDays
} from "lucide-react";

export const PatientPortalPage: React.FC = () => {
  const [patients, setPatients] = useState<PatientInfoSummary[]>([]);
  const [selectedPatientId, setSelectedPatientId] = useState<string>("");
  const [activeTab, setActiveTab] = useState<"records" | "book" | "appointments">("records");
  const [recordsData, setRecordsData] = useState<PatientPortalRecordsResponse | null>(null);
  const [doctors, setDoctors] = useState<DoctorOption[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Booking Form State
  const [selectedDoctorId, setSelectedDoctorId] = useState<string>("");
  const [scheduledDate, setScheduledDate] = useState<string>(() => {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    return tomorrow.toISOString().split("T")[0];
  });
  const [scheduledTime, setScheduledTime] = useState<string>("10:00");
  const [reasonForVisit, setReasonForVisit] = useState<string>("");
  const [visitType, setVisitType] = useState<"in_person" | "telehealth">("in_person");
  const [bookingNotes, setBookingNotes] = useState<string>("");
  const [isSubmittingBooking, setIsSubmittingBooking] = useState<boolean>(false);
  const [bookingSuccess, setBookingSuccess] = useState<AppointmentResponse | null>(null);

  const [todayStr] = useState<string>(() => new Date().toISOString().split("T")[0]);
  const [nowTimestamp] = useState<number>(() => Date.now());

  // Initial load: Fetch patients and doctors
  useEffect(() => {
    let cancelled = false;
    Promise.all([
      api.patientPortal.getPatientsDirectory(),
      api.patientPortal.getDoctors()
    ])
      .then(([pts, docs]) => {
        if (cancelled) return;
        setPatients(pts);
        setDoctors(docs);
        if (docs.length > 0) setSelectedDoctorId(docs[0].id);
        if (pts.length > 0) {
          setSelectedPatientId(pts[0].id);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        console.error("Failed to load portal directory:", err);
        setErrorMsg("Could not connect to patient portal directory.");
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // Fetch patient records whenever selectedPatientId changes
  useEffect(() => {
    if (!selectedPatientId) return;
    let cancelled = false;

    queueMicrotask(() => {
      if (!cancelled) {
        setIsLoading(true);
        setErrorMsg(null);
      }
    });

    api.patientPortal.getRecords(selectedPatientId)
      .then((data) => {
        if (!cancelled) {
          setRecordsData(data);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          console.error("Failed to load patient records:", err);
          setErrorMsg("Failed to load approved health records.");
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedPatientId]);

  const handleBookAppointment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPatientId || !selectedDoctorId || !reasonForVisit.trim()) {
      return;
    }

    setIsSubmittingBooking(true);
    setBookingSuccess(null);
    setErrorMsg(null);

    const scheduledIso = new Date(`${scheduledDate}T${scheduledTime}:00Z`).toISOString();

    try {
      const appt = await api.patientPortal.bookAppointment({
        patient_id: selectedPatientId,
        doctor_id: selectedDoctorId,
        scheduled_for: scheduledIso,
        reason_for_visit: reasonForVisit.trim(),
        visit_type: visitType,
        notes: bookingNotes.trim() || undefined
      });

      setBookingSuccess(appt);
      setReasonForVisit("");
      setBookingNotes("");
      // Refresh patient records to update appointments list
      api.patientPortal.getRecords(selectedPatientId).then(setRecordsData);
    } catch (err: any) {
      setErrorMsg(err.message || "Failed to book appointment. Please try again.");
    } finally {
      setIsSubmittingBooking(false);
    }
  };

  const handleCancelAppointment = async (appointmentId: string) => {
    if (!window.confirm("Are you sure you want to cancel this scheduled appointment?")) return;
    try {
      await api.patientPortal.cancelAppointment(appointmentId);
      // Refresh records
      if (selectedPatientId) {
        api.patientPortal.getRecords(selectedPatientId).then(setRecordsData);
      }
    } catch (err: any) {
      alert("Failed to cancel appointment: " + (err.message || "Unknown error"));
    }
  };

  const currentPatient = recordsData?.patient || patients.find((p) => p.id === selectedPatientId);

  return (
    <div className="space-y-6 max-w-7xl mx-auto w-full">
      {/* Patient Portal Header Banner */}
      <div className="glass-panel border border-cyan-500/20 bg-gradient-to-r from-[#060c1d]/90 via-[#0a1532]/90 to-[#060c1d]/90 rounded-2xl p-5 sm:p-6 shadow-2xl relative overflow-hidden">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse" />
              <span className="text-[10px] font-mono uppercase tracking-widest text-emerald-300 font-bold bg-emerald-950/80 border border-emerald-500/40 px-2 py-0.5 rounded-full">
                Verified Patient Portal • DPDP Act & ABDM Protected
              </span>
            </div>
            <h1 className="text-xl sm:text-2xl font-bold text-white flex items-center gap-2">
              <HeartHandshake className="w-6 h-6 text-cyan-400" />
              <span>Personal Health Window & Medical Records</span>
            </h1>
            <p className="text-xs text-slate-400 max-w-2xl">
              Inspect your official doctor-approved consultation notes, active prescriptions, lab diagnostics, and schedule outpatient appointments with your attending physicians.
            </p>
          </div>

          {/* Patient Quick Selector (For clinic/demo testing) */}
          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-2 bg-slate-900/80 p-2.5 rounded-xl border border-white/10 shrink-0">
            <div className="flex items-center gap-2 text-xs text-slate-300 font-medium">
              <User className="w-4 h-4 text-cyan-400" />
              <span>Viewing Patient:</span>
            </div>
            <select
              value={selectedPatientId}
              onChange={(e) => setSelectedPatientId(e.target.value)}
              className="bg-slate-950 border border-slate-700 text-xs text-slate-200 rounded-lg px-3 py-1.5 focus:outline-none focus:border-cyan-500 font-medium cursor-pointer"
            >
              {patients.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.full_name} ({p.mrn})
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Current Patient Identity Card */}
        {currentPatient && (
          <div className="mt-5 pt-4 border-t border-white/10 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-black/40 border border-white/5">
              <span className="text-[11px] text-slate-400 block mb-0.5">Patient Name</span>
              <span className="font-bold text-white text-sm">{currentPatient.full_name}</span>
            </div>
            <div className="p-3 rounded-xl bg-black/40 border border-white/5">
              <span className="text-[11px] text-slate-400 block mb-0.5">Medical Record No. (MRN)</span>
              <span className="font-mono font-bold text-cyan-400 text-sm">{currentPatient.mrn}</span>
            </div>
            <div className="p-3 rounded-xl bg-black/40 border border-white/5">
              <span className="text-[11px] text-slate-400 block mb-0.5">Birth Date / Gender</span>
              <span className="font-semibold text-slate-200">
                {currentPatient.date_of_birth} • <span className="capitalize">{currentPatient.gender}</span>
              </span>
            </div>
            <div className="p-3 rounded-xl bg-black/40 border border-white/5">
              <span className="text-[11px] text-slate-400 block mb-0.5">Allergies on File</span>
              {currentPatient.known_allergies ? (
                <span className="px-2 py-0.5 rounded font-mono text-[11px] font-bold bg-rose-950/80 text-rose-300 border border-rose-500/40 inline-block">
                  {currentPatient.known_allergies}
                </span>
              ) : (
                <span className="text-emerald-400 font-semibold">No known allergies</span>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Navigation Sub-Tabs */}
      <div className="flex items-center gap-2 border-b border-white/10 pb-2">
        <button
          type="button"
          onClick={() => setActiveTab("records")}
          className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-all cursor-pointer ${
            activeTab === "records"
              ? "bg-cyan-600 text-white shadow-lg shadow-cyan-600/30"
              : "bg-white/[0.04] text-slate-400 hover:text-white hover:bg-white/[0.08]"
          }`}
        >
          <FileText className="w-4 h-4" />
          <span>My Approved Health Records</span>
          {recordsData?.approved_consultations && (
            <span className="ml-1 px-1.5 py-0.2 rounded-full text-[10px] bg-black/40 text-cyan-200 font-mono">
              {recordsData.approved_consultations.length}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("book")}
          className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-all cursor-pointer ${
            activeTab === "book"
              ? "bg-cyan-600 text-white shadow-lg shadow-cyan-600/30"
              : "bg-white/[0.04] text-slate-400 hover:text-white hover:bg-white/[0.08]"
          }`}
        >
          <Plus className="w-4 h-4" />
          <span>Book Doctor Appointment</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("appointments")}
          className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-all cursor-pointer ${
            activeTab === "appointments"
              ? "bg-cyan-600 text-white shadow-lg shadow-cyan-600/30"
              : "bg-white/[0.04] text-slate-400 hover:text-white hover:bg-white/[0.08]"
          }`}
        >
          <CalendarDays className="w-4 h-4" />
          <span>My Scheduled Appointments</span>
          {recordsData?.appointments && (
            <span className="ml-1 px-1.5 py-0.2 rounded-full text-[10px] bg-black/40 text-cyan-200 font-mono">
              {recordsData.appointments.length}
            </span>
          )}
        </button>
      </div>

      {errorMsg && (
        <div className="p-3.5 rounded-xl bg-rose-950/60 border border-rose-500/40 text-rose-300 text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* ======================================================== */}
      {/* TAB 1: MY HEALTH RECORDS & APPROVED PRESCRIPTIONS       */}
      {/* ======================================================== */}
      {activeTab === "records" && (
        <div className="space-y-6">
          {/* Approved Doctor Consultation Summaries */}
          <div className="glass-panel border border-white/10 rounded-2xl p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div className="flex items-center gap-2">
                <FileText className="w-5 h-5 text-cyan-400" />
                <h2 className="text-base font-bold text-white">Approved Doctor Consultation Notes</h2>
              </div>
              <span className="text-[11px] font-mono text-emerald-400 flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Clinician Signed Only</span>
              </span>
            </div>

            {isLoading ? (
              <div className="p-8 text-center text-xs text-slate-400">Loading approved medical records...</div>
            ) : !recordsData?.approved_consultations || recordsData.approved_consultations.length === 0 ? (
              <div className="p-8 rounded-xl bg-slate-950/50 border border-dashed border-white/10 text-center">
                <FileText className="w-8 h-8 text-slate-600 mx-auto mb-2" />
                <p className="text-sm font-semibold text-slate-300">No approved consultation notes yet</p>
                <p className="text-xs text-slate-500 mt-1">
                  Once your attending doctor reviews and approves a consultation note, it will appear here.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {recordsData.approved_consultations.map((note) => (
                  <div
                    key={note.encounter_id}
                    className="p-5 rounded-xl bg-[#060c1d]/90 border border-white/10 shadow-lg space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2.5">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-white text-sm">{note.doctor_name}</span>
                        <span className="text-[11px] text-slate-400">
                          • {new Date(note.encounter_date).toLocaleDateString(undefined, { dateStyle: "medium" })}
                        </span>
                      </div>
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-emerald-950/80 text-emerald-300 border border-emerald-500/40 font-bold flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3" />
                        <span>Doctor Approved</span>
                      </span>
                    </div>

                    {note.patient_summary && (
                      <div className="p-3.5 rounded-lg bg-cyan-950/30 border border-cyan-500/30">
                        <span className="text-[11px] font-bold text-cyan-300 uppercase tracking-wider block mb-1">
                          Consultation Narrative Summary:
                        </span>
                        <p className="text-xs text-slate-200 leading-relaxed">{note.patient_summary}</p>
                      </div>
                    )}

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                      {note.chief_complaint && (
                        <div className="p-3 rounded-lg bg-black/40 border border-white/5">
                          <strong className="text-slate-400 block mb-0.5">Symptoms Addressed:</strong>
                          <span className="text-slate-200">{note.chief_complaint}</span>
                        </div>
                      )}
                      {note.assessment && (
                        <div className="p-3 rounded-lg bg-black/40 border border-white/5">
                          <strong className="text-slate-400 block mb-0.5">Clinical Assessment / Diagnosis:</strong>
                          <span className="text-slate-200 whitespace-pre-wrap">{note.assessment}</span>
                        </div>
                      )}
                      {note.treatment_plan && (
                        <div className="p-3 rounded-lg bg-black/40 border border-white/5">
                          <strong className="text-slate-400 block mb-0.5">Management & Self-Care Plan:</strong>
                          <span className="text-slate-200 whitespace-pre-wrap">{note.treatment_plan}</span>
                        </div>
                      )}
                      {note.follow_up && (
                        <div className="p-3 rounded-lg bg-black/40 border border-white/5">
                          <strong className="text-slate-400 block mb-0.5">Follow-Up & Safety Advice:</strong>
                          <span className="text-slate-200">{note.follow_up}</span>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Approved Prescriptions */}
          <div className="glass-panel border border-white/10 rounded-2xl p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div className="flex items-center gap-2">
                <Pill className="w-5 h-5 text-emerald-400" />
                <h2 className="text-base font-bold text-white">Active Approved Prescriptions</h2>
              </div>
              <span className="text-[11px] font-mono text-emerald-400">Official Doctor Orders</span>
            </div>

            {!recordsData?.approved_prescriptions || recordsData.approved_prescriptions.length === 0 ? (
              <div className="p-6 rounded-xl bg-slate-950/50 border border-dashed border-white/10 text-center">
                <Pill className="w-6 h-6 text-slate-600 mx-auto mb-1" />
                <p className="text-xs text-slate-400">No active prescriptions on file.</p>
              </div>
            ) : (
              <div className="space-y-3">
                {recordsData.approved_prescriptions.map((rx) => (
                  <div key={rx.id} className="p-4 rounded-xl bg-[#060c1d]/90 border border-white/10 space-y-2.5">
                    <div className="flex items-center justify-between text-xs text-slate-400 border-b border-white/10 pb-2">
                      <span className="font-semibold text-slate-300">Prescribed by {rx.doctor_name}</span>
                      <span>{rx.approved_at ? new Date(rx.approved_at).toLocaleDateString() : "Approved"}</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {rx.items.map((item) => (
                        <div key={item.id} className="p-3 rounded-lg bg-black/50 border border-emerald-500/20 text-xs">
                          <div className="flex items-center justify-between mb-1">
                            <span className="font-bold text-white text-sm">{item.medicine_name}</span>
                            <span className="font-mono text-cyan-300 font-semibold">{item.dose || ""}</span>
                          </div>
                          <div className="text-slate-300 space-y-0.5 text-[11px]">
                            {item.frequency && <div>Frequency: <span className="font-semibold">{item.frequency}</span></div>}
                            {item.duration && <div>Duration: <span className="font-semibold">{item.duration}</span></div>}
                            {item.instructions && <div className="text-emerald-300 italic mt-1">{item.instructions}</div>}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Diagnostic Lab Reports */}
          <div className="glass-panel border border-white/10 rounded-2xl p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div className="flex items-center gap-2">
                <Activity className="w-5 h-5 text-violet-400" />
                <h2 className="text-base font-bold text-white">Clinical Lab Reports & Biomarkers</h2>
              </div>
              <span className="text-[11px] font-mono text-violet-300">DIP Vision & OCR Verified</span>
            </div>

            {!recordsData?.lab_reports || recordsData.lab_reports.length === 0 ? (
              <div className="p-6 rounded-xl bg-slate-950/50 border border-dashed border-white/10 text-center">
                <Activity className="w-6 h-6 text-slate-600 mx-auto mb-1" />
                <p className="text-xs text-slate-400">No laboratory documents uploaded for this patient.</p>
              </div>
            ) : (
              <div className="space-y-3">
                {recordsData.lab_reports.map((report) => (
                  <div key={report.id} className="p-4 rounded-xl bg-[#060c1d]/90 border border-white/10 text-xs space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-white">{report.filename}</span>
                      <span className="text-[10px] font-mono text-slate-400">
                        {report.created_at ? new Date(report.created_at).toLocaleDateString() : ""}
                      </span>
                    </div>
                    <p className="text-slate-300 text-[11px]">{report.summary}</p>
                    {report.tests && report.tests.length > 0 && (
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-white/5">
                        {report.tests.slice(0, 4).map((t: any, idx: number) => (
                          <div key={idx} className="p-2 rounded bg-black/40 border border-white/5 text-[10px]">
                            <span className="text-slate-400 block">{t.name || t.test_name}</span>
                            <span className="font-bold text-white font-mono">{t.value} {t.unit || ""}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* TAB 2: BOOK AN APPOINTMENT                              */}
      {/* ======================================================== */}
      {activeTab === "book" && (
        <div className="glass-panel border border-white/10 rounded-2xl p-6 sm:p-8 shadow-2xl max-w-2xl mx-auto space-y-6">
          <div className="border-b border-white/10 pb-4">
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <Calendar className="w-5 h-5 text-cyan-400" />
              <span>Book Doctor Outpatient Consultation</span>
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              Select your attending doctor, choose a convenient date/time, and describe your symptoms.
            </p>
          </div>

          {bookingSuccess && (
            <div className="p-4 rounded-xl bg-emerald-950/60 border border-emerald-500/40 text-xs text-emerald-200 space-y-2 animate-fadeIn">
              <div className="flex items-center gap-2 font-bold text-sm text-emerald-300">
                <CheckCircle2 className="w-5 h-5" />
                <span>Appointment Successfully Scheduled!</span>
              </div>
              <p>
                Your appointment with <span className="font-bold text-white">{bookingSuccess.doctor_name}</span> has been confirmed for{" "}
                <span className="font-bold text-white">
                  {new Date(bookingSuccess.scheduled_for).toLocaleString(undefined, {
                    dateStyle: "medium",
                    timeStyle: "short"
                  })}
                </span>.
              </p>
              <div className="text-[11px] font-mono text-emerald-400">
                Booking ID: {bookingSuccess.id} • Status: {bookingSuccess.status.toUpperCase()}
              </div>
            </div>
          )}

          <form onSubmit={handleBookAppointment} className="space-y-4 text-xs">
            {/* Attending Physician */}
            <div>
              <label className="text-slate-300 font-semibold block mb-1.5">Select Attending Doctor</label>
              <select
                value={selectedDoctorId}
                onChange={(e) => setSelectedDoctorId(e.target.value)}
                required
                className="w-full bg-slate-950 border border-slate-700 text-xs text-white rounded-xl p-3 focus:outline-none focus:border-cyan-500 cursor-pointer"
              >
                {doctors.map((doc) => (
                  <option key={doc.id} value={doc.id}>
                    Dr. {doc.full_name} ({doc.license_number || doc.email})
                  </option>
                ))}
              </select>
            </div>

            {/* Date & Time Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="text-slate-300 font-semibold block mb-1.5">Appointment Date</label>
                <input
                  type="date"
                  value={scheduledDate}
                  min={todayStr}
                  onChange={(e) => setScheduledDate(e.target.value)}
                  required
                  className="w-full bg-slate-950 border border-slate-700 text-xs text-white rounded-xl p-3 focus:outline-none focus:border-cyan-500"
                />
              </div>

              <div>
                <label className="text-slate-300 font-semibold block mb-1.5">Preferred Time Slot</label>
                <select
                  value={scheduledTime}
                  onChange={(e) => setScheduledTime(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 text-xs text-white rounded-xl p-3 focus:outline-none focus:border-cyan-500 cursor-pointer"
                >
                  <option value="09:00">09:00 AM (Morning Slot)</option>
                  <option value="10:00">10:00 AM (Morning Slot)</option>
                  <option value="11:30">11:30 AM (Late Morning)</option>
                  <option value="14:00">02:00 PM (Afternoon Slot)</option>
                  <option value="15:30">03:30 PM (Afternoon Slot)</option>
                  <option value="17:00">05:00 PM (Evening Slot)</option>
                </select>
              </div>
            </div>

            {/* Visit Mode */}
            <div>
              <label className="text-slate-300 font-semibold block mb-1.5">Consultation Format</label>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setVisitType("in_person")}
                  className={`p-3 rounded-xl border flex items-center justify-center gap-2 cursor-pointer transition-all ${
                    visitType === "in_person"
                      ? "bg-cyan-950/80 border-cyan-500 text-white shadow-md shadow-cyan-500/20"
                      : "bg-slate-950/60 border-slate-800 text-slate-400 hover:text-white"
                  }`}
                >
                  <MapPin className="w-4 h-4 text-cyan-400" />
                  <span className="font-semibold">In-Person Clinic Visit</span>
                </button>

                <button
                  type="button"
                  onClick={() => setVisitType("telehealth")}
                  className={`p-3 rounded-xl border flex items-center justify-center gap-2 cursor-pointer transition-all ${
                    visitType === "telehealth"
                      ? "bg-cyan-950/80 border-cyan-500 text-white shadow-md shadow-cyan-500/20"
                      : "bg-slate-950/60 border-slate-800 text-slate-400 hover:text-white"
                  }`}
                >
                  <Video className="w-4 h-4 text-violet-400" />
                  <span className="font-semibold">Telehealth Audio Visit</span>
                </button>
              </div>
            </div>

            {/* Chief Complaint / Symptoms */}
            <div>
              <label className="text-slate-300 font-semibold block mb-1.5">
                Chief Complaint / Reason for Visit <span className="text-rose-400">*</span>
              </label>
              <textarea
                value={reasonForVisit}
                onChange={(e) => setReasonForVisit(e.target.value)}
                placeholder="e.g. Follow-up on elevated blood pressure and chest discomfort..."
                required
                rows={3}
                className="w-full bg-slate-950 border border-slate-700 text-xs text-white rounded-xl p-3 focus:outline-none focus:border-cyan-500 placeholder-slate-600"
              />
            </div>

            {/* Additional Patient Notes */}
            <div>
              <label className="text-slate-300 font-semibold block mb-1.5">
                Additional Notes for Doctor (Optional)
              </label>
              <input
                type="text"
                value={bookingNotes}
                onChange={(e) => setBookingNotes(e.target.value)}
                placeholder="e.g. Taking Lisinopril 10mg daily; please review recent fasting blood sugar report..."
                className="w-full bg-slate-950 border border-slate-700 text-xs text-white rounded-xl p-3 focus:outline-none focus:border-cyan-500 placeholder-slate-600"
              />
            </div>

            <button
              type="submit"
              disabled={isSubmittingBooking}
              className="w-full py-3 rounded-xl bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 text-white font-bold text-xs shadow-lg shadow-cyan-600/30 transition-all cursor-pointer disabled:opacity-50 flex items-center justify-center gap-2 mt-2"
            >
              {isSubmittingBooking ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>Submitting Appointment to Clinic System...</span>
                </>
              ) : (
                <>
                  <Calendar className="w-4 h-4" />
                  <span>Confirm & Schedule Appointment</span>
                </>
              )}
            </button>
          </form>
        </div>
      )}

      {/* ======================================================== */}
      {/* TAB 3: MY APPOINTMENTS SCHEDULE                         */}
      {/* ======================================================== */}
      {activeTab === "appointments" && (
        <div className="glass-panel border border-white/10 rounded-2xl p-6 shadow-2xl space-y-4">
          <div className="flex items-center justify-between border-b border-white/10 pb-3">
            <div className="flex items-center gap-2">
              <CalendarDays className="w-5 h-5 text-cyan-400" />
              <h2 className="text-base font-bold text-white">Scheduled Outpatient Appointments</h2>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab("book")}
              className="px-3 py-1.5 rounded-lg bg-cyan-600/80 hover:bg-cyan-600 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Appointment</span>
            </button>
          </div>

          {!recordsData?.appointments || recordsData.appointments.length === 0 ? (
            <div className="p-8 rounded-xl bg-slate-950/50 border border-dashed border-white/10 text-center">
              <Calendar className="w-8 h-8 text-slate-600 mx-auto mb-2" />
              <p className="text-sm font-semibold text-slate-300">No appointments scheduled</p>
              <p className="text-xs text-slate-500 mt-1">
                You can book an outpatient consultation with any available attending physician.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {recordsData.appointments.map((appt) => {
                const isUpcoming = new Date(appt.scheduled_for).getTime() > nowTimestamp && appt.status !== "cancelled";
                return (
                  <div
                    key={appt.id}
                    className="p-4 rounded-xl bg-[#060c1d]/90 border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-white text-sm">{appt.doctor_name}</span>
                        <span className={`px-2 py-0.5 rounded-full font-mono text-[10px] font-bold uppercase ${
                          appt.status === "scheduled"
                            ? "bg-cyan-950/80 text-cyan-300 border border-cyan-500/40"
                            : appt.status === "confirmed"
                            ? "bg-emerald-950/80 text-emerald-300 border border-emerald-500/40"
                            : "bg-slate-800 text-slate-400"
                        }`}>
                          {appt.status}
                        </span>
                        <span className="text-[11px] font-mono text-slate-400 capitalize">
                          ({appt.visit_type.replace("_", " ")})
                        </span>
                      </div>
                      <p className="text-slate-300">{appt.reason_for_visit}</p>
                      {appt.notes && <p className="text-[11px] text-slate-400 italic">Note: {appt.notes}</p>}
                    </div>

                    <div className="flex sm:flex-col items-center sm:items-end justify-between sm:justify-center gap-2 shrink-0">
                      <div className="flex items-center gap-1.5 text-cyan-300 font-mono font-semibold">
                        <Clock className="w-3.5 h-3.5 text-cyan-400" />
                        <span>
                          {new Date(appt.scheduled_for).toLocaleString(undefined, {
                            dateStyle: "medium",
                            timeStyle: "short"
                          })}
                        </span>
                      </div>

                      {isUpcoming && (
                        <button
                          type="button"
                          onClick={() => handleCancelAppointment(appt.id)}
                          className="px-2.5 py-1 rounded bg-rose-950/60 hover:bg-rose-900 border border-rose-800 text-rose-300 text-[11px] font-semibold transition-colors cursor-pointer"
                        >
                          Cancel
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
