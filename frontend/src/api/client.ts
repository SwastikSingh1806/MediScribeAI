// MediScribe AI - Comprehensive Typed API Client

const API_BASE = "http://localhost:8000/api/v1";

export interface User {
  id: string;
  email: string;
  full_name: string;
  role: "doctor" | "admin";
  license_number?: string;
  is_active: boolean;
  created_at: string;
}

export interface AuthResponse {
  access_token: string;
  token_type: string;
  user: User;
}

export interface Patient {
  id: string;
  assigned_doctor_id?: string;
  mrn: string;
  first_name: string;
  last_name: string;
  date_of_birth: string;
  gender: string;
  phone?: string;
  emergency_contact?: string;
  known_allergies?: string;
  created_at: string;
}

export interface EncounterTeaser {
  id: string;
  encounter_date: string;
  status: string;
  consent_status: string;
}

export interface PatientDetail extends Patient {
  encounters: EncounterTeaser[];
}

export interface Encounter {
  id: string;
  patient_id: string;
  doctor_id: string;
  encounter_date: string;
  consent_status: string;
  consent_timestamp?: string;
  status: string;
  created_at: string;
}

export interface TranscriptSegment {
  id: string;
  start: number;
  end: number;
  speaker: string;
  text: string;
  confidence: number;
  language?: string;
  warning?: string;
}

export interface TranscriptData {
  has_transcript: boolean;
  id?: string;
  version?: number;
  raw_text: string;
  segments: TranscriptSegment[];
  is_mock?: boolean;
}

export interface ClinicalItem {
  value: string;
  source_segment_ids: string[];
  source_segment_id?: string;
  exact_quote?: string;
  start_time?: number;
  end_time?: number;
  status: string;
  confidence?: "high" | "medium" | "low";
  is_confirmed?: boolean;
  rejection_reason?: string;
  agreeing_sources?: string[];
  disagreeing_sources?: string[];
  family_count?: number;
  ensemble_score?: number;
  decision?: "auto_accepted_draft" | "needs_review" | "rejected";
  verifier_flags?: string[];
}

export interface PrescriptionItem {
  id: string;
  medicine_name: string;
  strength?: string;
  dose?: string;
  route?: string;
  frequency?: string;
  duration?: string;
  quantity?: string;
  instructions?: string;
  has_missing_fields: boolean;
  missing_fields_flag?: string;
  source_segment_ids?: string[];
  source_segment_id?: string;
  exact_quote?: string;
  start_time?: number;
  end_time?: number;
  status?: string;
  confidence?: "high" | "medium" | "low";
  candidate_medicines?: string[];
  is_ambiguous?: boolean;
  warnings?: string[];
  agreeing_sources?: string[];
  disagreeing_sources?: string[];
  family_count?: number;
  ensemble_score?: number;
  decision?: "auto_accepted_draft" | "needs_review" | "rejected";
  verifier_flags?: string[];
}

export interface Prescription {
  id: string;
  encounter_id: string;
  version: number;
  status: string;
  notes?: string;
  is_mock?: boolean;
  integrity_hash?: string;
  is_tampered?: boolean;
  approved_at?: string;
  items: PrescriptionItem[];
  blocking_warnings?: string[];
  non_blocking_warnings?: string[];
  has_blocking_warnings?: boolean;
}

export interface ClinicalNote {
  id: string;
  encounter_id: string;
  version: number;
  status: string;
  chief_complaint?: string;
  history_of_present_illness?: string;
  medical_history?: string;
  allergies?: string;
  current_medications?: string;
  examination_findings?: string;
  assessment?: string;
  treatment_plan?: string;
  follow_up?: string;
  summary_json?: any;
  is_mock?: boolean;
  integrity_hash?: string;
  is_tampered?: boolean;
  approved_at?: string;
  created_at: string;
}

export interface DashboardStats {
  active_encounters_count: number;
  draft_notes_count: number;
  total_patients_count: number;
  avg_consultation_time_minutes?: number | null;
  has_enough_data?: boolean;
  message?: string | null;
  recent_encounters: Array<{
    id: string;
    patient_id: string;
    patient_name: string;
    mrn: string;
    patient_age?: number | null;
    patient_gender?: string;
    reason_for_visit?: string;
    doctor_name?: string;
    effective_status?: string;
    note_status?: string | null;
    encounter_date: string;
    consent_status: string;
    status: string;
    started_at?: string | null;
    ended_at?: string | null;
  }>;
}

export interface DIPSteps {
  original: string;
  grayscale: string;
  denoised: string;
  clahe: string;
  thresholded: string;
}

export interface DocumentOCRResult {
  id: string;
  status: string;
  extracted_text: string;
  confidence_score: number;
  dip_steps: DIPSteps;
  word_count: number;
  engine: string;
}

class ApiError extends Error {
  status: number;
  detail: string;
  constructor(status: number, detail: string) {
    super(detail);
    this.status = status;
    this.detail = detail;
  }
}

export let toastCallback: ((msg: string, type: "error" | "success" | "info") => void) | null = null;
export const registerToast = (cb: (msg: string, type: "error" | "success" | "info") => void) => {
  toastCallback = cb;
};

export async function apiRequest<T>(
  endpoint: string,
  options: RequestInit & { silent404?: boolean; silent?: boolean } = {}
): Promise<T> {
  const token = localStorage.getItem("mediscribe_token");
  const headers: Record<string, string> = {
    ...(options.headers as Record<string, string> || {}),
  };

  if (!(options.body instanceof FormData)) {
    headers["Content-Type"] = "application/json";
  }

  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  const url = `${API_BASE}${endpoint}`;

  try {
    const response = await fetch(url, { ...options, headers });
    
    if (response.status === 401) {
      localStorage.removeItem("mediscribe_token");
      localStorage.removeItem("mediscribe_user");
      if (!endpoint.includes("/auth/login")) {
        if (toastCallback) toastCallback("Session expired. Please log in again.", "error");
        window.location.reload();
      }
    }

    if (!response.ok) {
      let errorMsg = `Request failed: ${response.statusText}`;
      try {
        const errorJson = await response.json();
        if (typeof errorJson.detail === "string") {
          errorMsg = errorJson.detail;
        } else if (errorJson.detail?.message) {
          errorMsg = errorJson.detail.message;
        }
      } catch {
        // fallback
      }
      const shouldSuppressToast = options.silent || (options.silent404 && response.status === 404);
      if (toastCallback && !shouldSuppressToast) toastCallback(errorMsg, "error");
      throw new ApiError(response.status, errorMsg);
    }

    // Handle PDF binary downloads
    if (response.headers.get("content-type")?.includes("application/pdf")) {
      return (await response.blob()) as unknown as T;
    }

    return (await response.json()) as T;
  } catch (err: any) {
    if (err instanceof ApiError) throw err;
    const fallbackMsg = err.message || "Network error. Backend might be unreachable.";
    if (toastCallback) toastCallback(fallbackMsg, "error");
    throw new ApiError(0, fallbackMsg);
  }
}

export const api = {
  login: (data: { email: string; password: string }) =>
    apiRequest<AuthResponse>("/auth/login", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  getMe: () => apiRequest<User>("/auth/me"),

  getDashboardStats: () => apiRequest<DashboardStats>("/encounters/dashboard/stats"),

  getDashboardSummary: () => apiRequest<DashboardStats>("/encounters/dashboard/summary"),

  getPatients: (search?: string) =>
    apiRequest<Patient[]>(`/patients${search ? `?q=${encodeURIComponent(search)}` : ""}`),

  getPatientDetail: (id: string) => apiRequest<PatientDetail>(`/patients/${id}`),

  createPatient: (data: Partial<Patient>) =>
    apiRequest<Patient>("/patients", {
      method: "POST",
      body: JSON.stringify(data),
    }),

  getEncounters: () => apiRequest<Encounter[]>("/encounters"),

  getEncounter: (id: string) => apiRequest<Encounter>(`/encounters/${id}`),

  createEncounter: (patientId: string, idempotencyKey?: string) =>
    apiRequest<Encounter>("/encounters", {
      method: "POST",
      body: JSON.stringify({
        patient_id: patientId,
        idempotency_key: idempotencyKey || (typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : undefined)
      }),
    }),

  updateEncounterStatus: (encounterId: string, status: string) =>
    apiRequest<Encounter>(`/encounters/${encounterId}/status`, {
      method: "PATCH",
      body: JSON.stringify({ status }),
    }),

  updateConsent: (encounterId: string, consent_status: "granted" | "revoked") =>
    apiRequest<Encounter>(`/encounters/${encounterId}/consent`, {
      method: "POST",
      body: JSON.stringify({ consent_status }),
    }),

  uploadAudio: (encounterId: string, formData: FormData) =>
    apiRequest<any>(`/encounters/${encounterId}/recordings/upload`, {
      method: "POST",
      body: formData,
    }),

  uploadAudioChunk: (encounterId: string, formData: FormData) =>
    apiRequest<{ recording_id: string; chunk_index: number; total_chunks: number; received_bytes: number }>(
      `/encounters/${encounterId}/recordings/chunks`,
      {
        method: "POST",
        body: formData,
      }
    ),

  completeChunkedRecording: (encounterId: string, formData: FormData) =>
    apiRequest<{ id: string; encounter_id: string; filename: string; size_bytes: number; duration_seconds: number; storage_mode: string; status: string }>(
      `/encounters/${encounterId}/recordings/complete`,
      {
        method: "POST",
        body: formData,
      }
    ),

  getRecordingInfo: (encounterId: string) =>
    apiRequest<{ has_audio: boolean; id?: string; filename?: string; size_bytes?: number; duration_seconds?: number; created_at?: string }>(
      `/encounters/${encounterId}/recordings`,
      { silent404: true }
    ),

  getAudioStreamUrl: (encounterId: string) =>
    `http://localhost:8000/api/v1/encounters/${encounterId}/recordings/audio`,

  transcribeEncounter: (encounterId: string) =>
    apiRequest<{ job_id: string; status: string }>(`/encounters/${encounterId}/transcribe`, {
      method: "POST",
    }),

  getJobStatus: (jobId: string) => apiRequest<any>(`/jobs/${jobId}`),

  getTranscript: (encounterId: string) =>
    apiRequest<TranscriptData>(`/encounters/${encounterId}/transcript`, { silent404: true }),

  updateTranscript: (encounterId: string, raw_text: string) =>
    apiRequest<any>(`/encounters/${encounterId}/transcript`, {
      method: "PATCH",
      body: JSON.stringify({ raw_text }),
    }),

  updateTranscriptSegmentSpeaker: (transcriptId: string, segmentId: string, speaker: "doctor" | "patient") =>
    apiRequest<{ id: string; version: number; segments: TranscriptSegment[] }>(
      `/transcripts/${transcriptId}/segments/${segmentId}/speaker`,
      {
        method: "PATCH",
        body: JSON.stringify({ speaker }),
      }
    ),

  generateNotes: (encounterId: string) =>
    apiRequest<ClinicalNote>(`/encounters/${encounterId}/notes/generate`, {
      method: "POST",
    }),

  getEncounterNotes: (encounterId: string) =>
    apiRequest<ClinicalNote[]>(`/encounters/${encounterId}/notes`),

  updateClinicalNote: (noteId: string, data: Partial<ClinicalNote>) =>
    apiRequest<ClinicalNote>(`/clinical-notes/${noteId}`, {
      method: "PATCH",
      body: JSON.stringify(data),
    }),

  approveClinicalNote: (noteId: string) =>
    apiRequest<ClinicalNote>(`/clinical-notes/${noteId}/approve`, {
      method: "POST",
    }),

  getPrescriptions: (encounterId: string) =>
    apiRequest<Prescription[]>(`/encounters/${encounterId}/prescriptions`),

  approvePrescription: (prescriptionId: string, acknowledge_warnings: boolean = true, acknowledgment_reason?: string) =>
    apiRequest<Prescription>(`/prescriptions/${prescriptionId}/approve`, {
      method: "POST",
      body: JSON.stringify({ acknowledge_warnings, acknowledgment_reason }),
    }),

  updatePrescriptionItem: (itemId: string, data: Partial<PrescriptionItem>) =>
    apiRequest<PrescriptionItem>(`/prescription-items/${itemId}`, {
      method: "PUT",
      body: JSON.stringify(data),
    }),

  exportNotePDF: (noteId: string) =>
    apiRequest<Blob>(`/clinical-notes/${noteId}/pdf`),

  uploadDocument: (formData: FormData) =>
    apiRequest<{ id: string; filename: string }>(`/documents`, {
      method: "POST",
      body: formData,
    }),

  extractDocumentText: (docId: string) =>
    apiRequest<DocumentOCRResult>(`/documents/${docId}/extract-text`, {
      method: "POST",
    }),

  verifyDocumentText: (docId: string, verified_text: string) =>
    apiRequest<any>(`/documents/${docId}/verify`, {
      method: "POST",
      body: JSON.stringify({ verified_text }),
    }),

  classifySentences: (sentences: string[]) =>
    apiRequest<Array<{ sentence: string; predicted_category: string; confidence: number; badge_label?: string; disclaimer?: string }>>("/ml/classify-sentences", {
      method: "POST",
      body: JSON.stringify({ sentences }),
    }),

  getNoteTemplates: () =>
    apiRequest<Array<{ id: string; name: string; specialty: string; sections: string[] }>>("/notes/templates"),

  acceptHighConfidenceItems: (noteId: string) =>
    apiRequest<{ note_id: string; status: string; accepted_items_count: number; message: string }>(`/notes/${noteId}/accept-high-confidence`, {
      method: "POST",
    }),

  getPatientSummary: (encounterId: string, language: string = "en") =>
    apiRequest<any>(`/encounters/${encounterId}/patient-summary?language=${language}`, {
      method: "POST",
    }),

  createFollowUpReminders: (encounterId: string) =>
    apiRequest<{ encounter_id: string; reminders_created: number; reminders: any[] }>(`/encounters/${encounterId}/follow-up-reminders`, {
      method: "POST",
    }),

  getEvaluationAnalytics: () =>
    apiRequest<any>("/analytics/evaluation"),

  getDashboardInsights: () =>
    apiRequest<{
      time_per_consultation_minutes: number;
      drafts_awaiting_review: number;
      approved_consultations_count: number;
      follow_up_reminders_count: number;
      most_edited_fields: Array<{ field: string; edit_rate_pct: number; reason: string }>;
      ai_weakness_insight: string;
    }>("/analytics/dashboard-insights"),

  getRLBenchmarkResults: () =>
    apiRequest<{
      disclaimer: string;
      benchmark: {
        config: any;
        aggregate_summary: Record<string, any>;
      };
      reward_weights: {
        weights: Record<string, number>;
        hard_gate_caps: Record<string, number>;
      };
    }>("/analytics/rl-benchmark"),

  getEnsembleBenchmarkResults: () =>
    apiRequest<{
      disclaimer: string;
      benchmark: {
        seeds: number[];
        summary_table: Record<string, {
          system: string;
          macro_precision_mean: number;
          macro_precision_std: number;
          macro_recall_mean: number;
          macro_recall_std: number;
          macro_f1_mean: number;
          macro_f1_std: number;
          unsupported_claim_rate_mean: number;
          invented_dose_count_mean: number;
          negation_error_rate_mean: number;
          mean_latency_ms_mean: number;
          per_kind: Record<string, { precision: number; recall: number; f1: number }>;
        }>;
      };
      qualitative_examples: Array<{
        index: number;
        title: string;
        consultation_id: string;
        patient_name: string;
        transcript_snippet: string;
        single_algorithm_output: string[];
        ensemble_output: string[];
        uncertain_items: string[];
        verifier_reasons: string[];
      }>;
      tuned_weights: Record<string, any>;
    }>("/analytics/ensemble-benchmark"),
};
