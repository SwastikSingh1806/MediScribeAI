// MediScribe AI - Comprehensive Typed API Client

export const getApiBase = (): string => {
  if (typeof window !== "undefined" && window.location && window.location.hostname) {
    return `http://${window.location.hostname}:8000/api/v1`;
  }
  return "http://localhost:8000/api/v1";
};

export const API_BASE = getApiBase();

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
  interactions?: DDIInteraction[];
}

export interface ClinicalNote {
  id: string;
  encounter_id: string;
  version: number;
  status: string;
  is_mock?: boolean;
  chief_complaint?: string;
  history_of_present_illness?: string;
  medical_history?: string;
  allergies?: string;
  current_medications?: string;
  examination_findings?: string;
  assessment?: string;
  treatment_plan?: string;
  follow_up?: string;
  summary_json?: Record<string, any>;
  integrity_hash?: string;
  is_tampered?: boolean;
  approved_by_id?: string;
  approved_at?: string;
  created_at?: string;
}

export interface AIProviderInfo {
  id: string;
  name: string;
  default_model: string;
  is_configured: boolean;
  is_active: boolean;
  requires_api_key: boolean;
  description: string;
}

export interface AIProvidersResponse {
  active_provider: string;
  active_model: string;
  providers: AIProviderInfo[];
}

export interface SummarizeResponse {
  note: ClinicalNote;
  conversation_summary: string;
  provider_info?: {
    provider: string;
    model: string;
    is_fallback: boolean;
    fallback_reason?: string;
  };
}

export type TriageSeverity = "critical" | "urgent" | "abnormal" | "borderline" | "normal";

export interface AbnormalFinding {
  test_or_parameter: string;
  observed_value: string;
  reference_range?: string;
  severity: TriageSeverity;
  clinical_significance: string;
  organ_system?: string;
  source_quote: string;
}

export interface ClinicalAlert {
  alert_type: string;
  severity: TriageSeverity;
  title: string;
  description: string;
  clinical_rationale: string;
  recommended_action: string;
  evidence_quote: string;
}

export interface DifferentialDiagnosisItem {
  condition_name: string;
  icd10_code?: string;
  likelihood: string;
  supporting_evidence: string[];
  opposing_or_missing_evidence: string[];
  recommended_confirmatory_workup: string[];
}

export interface MedicationReviewItem {
  drug_name: string;
  dose_and_frequency?: string;
  route?: string;
  indication?: string;
  safety_status: string;
  clinical_notes?: string;
  correlated_lab_values: string[];
}

export interface RecommendedAction {
  category: string;
  action: string;
  urgency: string;
  rationale: string;
}

export interface ExactMetricItem {
  parameter_name: string;
  exact_value: string;
  numeric_value?: number;
  unit?: string;
  reference_range?: string;
  flag: "NORMAL" | "HIGH" | "LOW" | "CRITICAL_HIGH" | "CRITICAL_LOW" | string;
  is_out_of_range: boolean;
  deviation_description?: string;
  clinical_interpretation?: string;
  root_cause_link?: string;
}

export interface ClinicalExaminationReport {
  record_type: string;
  record_title: string;
  patient_identifier?: string;
  patient_demographics?: string;
  triage_level: TriageSeverity;
  primary_root_cause?: string;
  root_cause_analysis?: string;
  exact_metrics?: ExactMetricItem[];
  executive_clinical_summary: string;
  key_symptoms_and_complaints: string[];
  vital_signs_summary?: string;
  abnormal_findings: AbnormalFinding[];
  clinical_alerts: ClinicalAlert[];
  differential_diagnoses: DifferentialDiagnosisItem[];
  medication_review: MedicationReviewItem[];
  recommended_actions: RecommendedAction[];
  evidence_grounding: string[];
  disclaimer: string;
  examined_at: string;
  provider_info: {
    provider: string;
    model: string;
    is_fallback: boolean;
  };
}

export interface ClinicalDocumentItem {
  id: string;
  patient_id: string;
  patient_name?: string;
  patient_mrn?: string;
  encounter_id?: string;
  filename: string;
  status: string;
  confidence_score?: number;
  created_at: string;
  has_text: boolean;
  extracted_text?: string;
  signed_url?: string;
  dip_steps?: DIPSteps;
  summary_json?: ClinicalExaminationReport;
  primary_root_cause?: string;
  triage_level?: string;
  exact_metrics_count?: number;
  out_of_range_count?: number;
}

export interface MedicalAgentCapabilities {
  agent_name: string;
  role: string;
  supported_record_types: string[];
  specialties: string[];
  clinical_safety_policies: string[];
  providers: AIProviderInfo[];
}

export interface MedicalAgentSource {
  source_type: "document" | "clinical_note" | "prescription" | string;
  id: string;
  title: string;
  date?: string | null;
  excerpt: string;
}

export interface MedicalAgentQueryResponse {
  answer: string;
  clinical_reasoning: string;
  citations: string[];
  sources?: MedicalAgentSource[];
  language?: string;
  suggested_follow_up_questions: string[];
  provider_info: {
    provider: string;
    model: string;
    is_fallback: boolean;
  };
}

export interface ClinicalMacro {
  id: string;
  trigger: string;
  title: string;
  target_section: string;
  content: string;
  specialty: string;
  is_system_default: boolean;
}

export interface ICD10Match {
  code: string;
  description: string;
  category: string;
  confidence: number;
  matched_text: string;
  is_primary: boolean;
}

export interface MDMScoreInfo {
  level: string;
  score: number;
  rationale: string;
}

export interface CPTSuggestion {
  cpt_code: string;
  title: string;
  patient_type: string;
  overall_complexity: string;
  problems_score: MDMScoreInfo;
  data_score: MDMScoreInfo;
  risk_score: MDMScoreInfo;
  mdm_summary: string;
  typical_time_minutes: number;
  estimated_rvu: number;
  audit_notes: string;
}

export interface BillingAnalysisResponse {
  encounter_id: string;
  note_id: string;
  note_status: string;
  is_confirmed: boolean;
  confirmed_billing?: {
    confirmed_at: string;
    confirmed_by_name: string;
    selected_icd10: ICD10Match[];
    selected_cpt: CPTSuggestion;
    doctor_notes?: string;
  };
  analysis: {
    icd10_suggestions: ICD10Match[];
    primary_icd10?: ICD10Match;
    cpt_suggestion: CPTSuggestion;
    rules_applied: string[];
  };
}

export interface DDIInteraction {
  drug_a: string;
  drug_b: string;
  generic_a: string;
  generic_b: string;
  severity: "CONTRAINDICATED" | "MAJOR" | "MODERATE" | "MINOR";
  title: string;
  mechanism: string;
  clinical_risk: string;
  actionable_guidance: string;
  requires_override: boolean;
}

export interface DDIResponse {
  encounter_id: string;
  total_medicines_checked: number;
  interactions_count: number;
  has_contraindications: boolean;
  has_major_interactions: boolean;
  interactions: DDIInteraction[];
}

export interface LabTrendDatapoint {
  date: string;
  value: number;
  flag: string;
  is_critical_panic: boolean;
  panic_warning?: string;
  document_id?: string;
  document_filename?: string;
}

export interface LabTrendMetric {
  test_name: string;
  unit: string;
  reference_low?: number;
  reference_high?: number;
  baseline_value: number;
  latest_value: number;
  delta: number;
  percent_change: number;
  clinical_direction: "improving" | "deteriorating" | "declining" | "stable";
  datapoints: LabTrendDatapoint[];
}

export interface CriticalPanicAlert {
  test_name: string;
  value: number;
  unit: string;
  date: string;
  warning: string;
  document_filename?: string;
}

export interface PatientLabTrendsResponse {
  patient_id: string;
  patient_name: string;
  mrn: string;
  total_documents_analyzed: number;
  total_tracked_tests: number;
  critical_panic_alerts: CriticalPanicAlert[];
  trends: LabTrendMetric[];
}

export interface ConsultationHistoryItem {
  encounter_id: string;
  patient_id: string;
  patient_name: string;
  mrn: string;
  doctor_name: string;
  encounter_date: string;
  status: string;
  consent_status: string;
  has_audio: boolean;
  audio_asset_id?: string;
  duration_seconds?: number;
  audio_filename?: string;
  has_transcript: boolean;
  transcript_raw?: string;
  transcript_segments: Array<{ id: string; speaker: string; text: string; start?: number; end?: number }>;
  has_note: boolean;
  chief_complaint?: string;
  history_of_present_illness?: string;
  examination_findings?: string;
  assessment?: string;
  treatment_plan?: string;
  follow_up?: string;
  conversation_summary?: string;
  note_status?: string;
  note_version?: number;
  prescriptions: Array<{
    medicine_name: string;
    dose?: string;
    frequency?: string;
    duration?: string;
    instructions?: string;
  }>;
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

export interface DashboardInsights {
  time_per_consultation_minutes: number;
  drafts_awaiting_review: number;
  approved_consultations_count: number;
  follow_up_reminders_count: number;
  most_edited_fields: Array<{ field: string; edit_rate_pct: number; reason: string }>;
  ai_weakness_insight: string;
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

export class ApiError extends Error {
  status: number;
  detail: string;
  isTimeout: boolean;
  isNetworkError: boolean;
  isUnauthorized: boolean;

  constructor(
    status: number,
    detail: string,
    flags?: { isTimeout?: boolean; isNetworkError?: boolean; isUnauthorized?: boolean }
  ) {
    super(detail);
    this.name = "ApiError";
    this.status = status;
    this.detail = detail;
    this.isTimeout = Boolean(flags?.isTimeout);
    this.isNetworkError = Boolean(flags?.isNetworkError);
    this.isUnauthorized = Boolean(flags?.isUnauthorized || status === 401);
  }
}

export let toastCallback: ((msg: string, type: "error" | "success" | "info") => void) | null = null;
export const registerToast = (cb: (msg: string, type: "error" | "success" | "info") => void) => {
  toastCallback = cb;
};

export interface ApiRequestOptions extends RequestInit {
  silent404?: boolean;
  silent?: boolean;
  timeoutMs?: number;
}

export async function apiRequest<T>(
  endpoint: string,
  options: ApiRequestOptions = {}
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
  const timeoutMs = options.timeoutMs ?? 30000;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      ...options,
      headers,
      signal: options.signal || controller.signal,
    });
    clearTimeout(timeoutId);

    if (response.status === 401) {
      // Safe Session Recovery: preserve uncommitted draft note snapshot
      if (typeof window !== "undefined") {
        try {
          const unsavedBackup = sessionStorage.getItem("mediscribe_active_draft");
          if (unsavedBackup) {
            localStorage.setItem("mediscribe_draft_recovery_snapshot", unsavedBackup);
          }
        } catch {
          // ignore
        }
      }
      localStorage.removeItem("mediscribe_token");
      localStorage.removeItem("mediscribe_user");
      if (!endpoint.includes("/auth/login")) {
        if (toastCallback) toastCallback("Session expired. Please log in again to preserve your current workspace.", "error");
        if (typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent("mediscribe:auth:session_expired"));
        }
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
    clearTimeout(timeoutId);
    if (err instanceof ApiError) throw err;
    if (err.name === "AbortError") {
      const timeoutMsg = `Request timed out after ${Math.round(timeoutMs / 1000)}s. Please check connection and retry.`;
      if (toastCallback && !options.silent) toastCallback(timeoutMsg, "error");
      throw new ApiError(408, timeoutMsg, { isTimeout: true });
    }
    const fallbackMsg = err.message || "Network error. Backend might be unreachable.";
    if (toastCallback && !options.silent) toastCallback(fallbackMsg, "error");
    throw new ApiError(0, fallbackMsg, { isNetworkError: true });
  }
}

export const getAuthToken = (): string => {
  return localStorage.getItem("mediscribe_token") || localStorage.getItem("token") || "";
};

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

  getAudioStreamUrl: (encounterId: string) => {
    const token = getAuthToken();
    const qs = token ? `?token=${encodeURIComponent(token)}` : "";
    return `${getApiBase()}/encounters/${encounterId}/recordings/audio${qs}`;
  },

  fetchAudioBlobUrl: async (encounterId: string): Promise<string> => {
    const token = getAuthToken();
    const base = getApiBase();
    const url = `${base}/encounters/${encounterId}/recordings/audio${token ? `?token=${encodeURIComponent(token)}` : ""}`;
    const headers: Record<string, string> = {};
    if (token) headers["Authorization"] = `Bearer ${token}`;
    const resp = await fetch(url, { headers });
    if (!resp.ok) {
      let errDetail = "";
      try {
        const errJson = await resp.json();
        errDetail = errJson.detail || JSON.stringify(errJson);
      } catch {
        errDetail = await resp.text();
      }
      throw new Error(errDetail || `Audio fetch failed with HTTP ${resp.status}`);
    }
    const blob = await resp.blob();
    return URL.createObjectURL(blob);
  },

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

  exportConversation: (encounterId: string) =>
    apiRequest<{ status: string; message: string; files: Record<string, string> }>(
      `/encounters/${encounterId}/export-conversation`,
      { method: "POST" }
    ),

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

  summarizeEncounter: (encounterId: string, options?: { provider?: string; model?: string }) =>
    apiRequest<SummarizeResponse>(`/encounters/${encounterId}/summarize`, {
      method: "POST",
      body: JSON.stringify(options || {}),
    }),

  getAIProviders: () =>
    apiRequest<AIProvidersResponse>(`/ai/providers`),

  getAIStatus: () =>
    apiRequest<any>(`/ai/status`),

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

  draftPrescriptionFromApprovedNote: (encounterId: string) =>
    apiRequest<Prescription>(`/encounters/${encounterId}/prescriptions/draft-from-note`, {
      method: "POST",
    }),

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

  getDocuments: (patientId?: string) => {
    const qs = patientId ? `?patient_id=${patientId}` : "";
    return apiRequest<ClinicalDocumentItem[]>(`/documents${qs}`);
  },

  getDocumentDetails: (docId: string) =>
    apiRequest<ClinicalDocumentItem>(`/documents/${docId}`),

  extractDocumentText: (docId: string) =>
    apiRequest<DocumentOCRResult>(`/documents/${docId}/extract-text`, {
      method: "POST",
    }),

  summarizeDocument: (docId: string, provider?: string, model?: string) => {
    const params = new URLSearchParams();
    if (provider) params.append("provider", provider);
    if (model) params.append("model", model);
    const qs = params.toString() ? `?${params.toString()}` : "";
    return apiRequest<ClinicalExaminationReport>(`/documents/${docId}/summarize${qs}`, {
      method: "POST",
    });
  },

  verifyDocumentText: (docId: string, verified_text: string) =>
    apiRequest<any>(`/documents/${docId}/verify`, {
      method: "POST",
      body: JSON.stringify({ verified_text }),
    }),

  classifySentences: (
    sentences: string[],
    engine?: string,
    threshold?: number
  ) =>
    apiRequest<Array<{
      sentence: string;
      predicted_category: string;
      suggested_section: string;
      confidence: number;
      engine_used: string;
      category_scores?: Record<string, number>;
      matched_anchors?: string[];
      is_above_threshold?: boolean;
      threshold_used?: number;
      badge_label?: string;
      disclaimer?: string;
    }>>("/ml/classify-sentences", {
      method: "POST",
      body: JSON.stringify({ sentences, engine, threshold }),
    }),

  getClassifierConfig: () =>
    apiRequest<{
      default_engine: string;
      default_threshold: number;
      available_engines: string[];
      supported_categories: string[];
      description: string;
    }>("/ml/config"),

  updateClassifierConfig: (config: { default_engine?: string; default_threshold?: number }) =>
    apiRequest<{
      default_engine: string;
      default_threshold: number;
      available_engines: string[];
      supported_categories: string[];
      description: string;
    }>("/ml/config", {
      method: "PATCH",
      body: JSON.stringify(config),
    }),

  getActiveLearningStats: () =>
    apiRequest<{
      config: {
        enabled: boolean;
        min_edit_ratio: number;
        auto_log_on_approval: boolean;
        max_export_limit: number;
      };
      total_feedback_samples: number;
      significant_edits_count: number;
      significant_edit_rate_pct: number;
      average_edit_ratio_pct: number;
      average_levenshtein_distance: number;
      top_modified_sections: Array<{ section: string; count: number }>;
      recent_samples: Array<any>;
    }>("/analytics/active-learning/stats"),

  updateActiveLearningConfig: (config: {
    enabled?: boolean;
    min_edit_ratio?: number;
    auto_log_on_approval?: boolean;
  }) =>
    apiRequest<{
      status: string;
      config: any;
      message: string;
    }>("/analytics/active-learning/config", {
      method: "PATCH",
      body: JSON.stringify(config),
    }),

  simulateActiveLearningDiff: (draft_text: string, approved_text: string) =>
    apiRequest<{
      metrics: {
        levenshtein_distance: number;
        edit_ratio: number;
        added_tokens: string[];
        removed_tokens: string[];
        token_count_before: number;
        token_count_after: number;
      };
      is_significant: boolean;
      simulated_dpo_sample: {
        prompt: string;
        rejected: string;
        chosen: string;
        metadata: any;
      };
    }>("/analytics/active-learning/simulate-diff", {
      method: "POST",
      body: JSON.stringify({ draft_text, approved_text }),
    }),

  exportActiveLearningDataset: async (minEditRatio?: number) => {
    const token = localStorage.getItem("mediscribe_token");
    const query = minEditRatio !== undefined ? `?min_edit_ratio=${minEditRatio}` : "";
    const res = await fetch(`${API_BASE}/analytics/active-learning/export${query}`, {
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });
    if (!res.ok) throw new Error("Failed to export active learning dataset");
    return await res.text();
  },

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

  getAiPipelineTelemetry: () =>
    apiRequest<any>("/analytics/ai-pipeline-telemetry"),

  getDashboardInsights: () =>
    apiRequest<DashboardInsights>("/analytics/dashboard-insights"),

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

  // Medical AI Agent Endpoints
  getAgentCapabilities: () =>
    apiRequest<MedicalAgentCapabilities>("/agent/capabilities"),

  examineRecord: (payload: {
    text: string;
    title?: string;
    record_type?: string;
    patient_context?: string;
    patient_allergies?: string;
    provider?: string;
    model?: string;
  }) =>
    apiRequest<ClinicalExaminationReport>("/agent/examine-record", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  examineDocument: (documentId: string, provider?: string, model?: string) => {
    const params = new URLSearchParams();
    if (provider) params.append("provider", provider);
    if (model) params.append("model", model);
    const qs = params.toString() ? `?${params.toString()}` : "";
    return apiRequest<ClinicalExaminationReport>(`/agent/examine-document/${documentId}${qs}`, {
      method: "POST",
    });
  },

  examineEncounter: (encounterId: string, provider?: string, model?: string) => {
    const params = new URLSearchParams();
    if (provider) params.append("provider", provider);
    if (model) params.append("model", model);
    const qs = params.toString() ? `?${params.toString()}` : "";
    return apiRequest<ClinicalExaminationReport>(`/agent/examine-encounter/${encounterId}${qs}`, {
      method: "POST",
    });
  },

  examinePatient: (patientId: string, provider?: string, model?: string) => {
    const params = new URLSearchParams();
    if (provider) params.append("provider", provider);
    if (model) params.append("model", model);
    const qs = params.toString() ? `?${params.toString()}` : "";
    return apiRequest<ClinicalExaminationReport>(`/agent/examine-patient/${patientId}${qs}`, {
      method: "POST",
    });
  },

  queryMedicalAgent: (payload: {
    question: string;
    patient_id?: string;
    encounter_id?: string;
    document_id?: string;
    custom_record_context?: string;
    language?: string;
    provider?: string;
    model?: string;
  }) =>
    apiRequest<MedicalAgentQueryResponse>("/agent/query", {
      method: "POST",
      body: JSON.stringify(payload),
    }),

  getConsultationHistory: (patientId?: string, limit: number = 50) => {
    const params = new URLSearchParams();
    if (patientId) params.append("patient_id", patientId);
    if (limit) params.append("limit", limit.toString());
    const qs = params.toString() ? `?${params.toString()}` : "";
    return apiRequest<ConsultationHistoryItem[]>(`/encounters/history${qs}`);
  },

  // Advanced Clinical Intelligence & Safety
  getBillingCodes: (encounterId: string) =>
    apiRequest<BillingAnalysisResponse>(`/encounters/${encounterId}/billing-codes`),

  confirmBillingCodes: (
    encounterId: string,
    payload: {
      selected_icd10: any[];
      selected_cpt: any;
      doctor_notes?: string;
    }
  ) =>
    apiRequest<{ status: string; message: string; confirmed_billing: any }>(
      `/encounters/${encounterId}/billing-codes/confirm`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      }
    ),

  getEncounterFHIRJson: (encounterId: string) =>
    apiRequest<any>(`/encounters/${encounterId}/export/fhir`),

  downloadFHIR: async (encounterId: string): Promise<void> => {
    const token = localStorage.getItem("mediscribe_token");
    const headers: Record<string, string> = {};
    if (token) headers["Authorization"] = `Bearer ${token}`;

    const res = await fetch(`${API_BASE}/encounters/${encounterId}/export/fhir`, { headers });
    if (!res.ok) {
      throw new Error(`FHIR Export Failed (${res.status})`);
    }
    const blob = await res.blob();
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `fhir_bundle_${encounterId}.json`;
    document.body.appendChild(a);
    a.click();
    window.URL.revokeObjectURL(url);
    document.body.removeChild(a);
  },

  checkDDI: (encounterId: string, medicines: string[]) =>
    apiRequest<DDIResponse>(`/encounters/${encounterId}/check-ddi`, {
      method: "POST",
      body: JSON.stringify({ medicines }),
    }),

  getPatientLabTrends: (patientId: string) =>
    apiRequest<PatientLabTrendsResponse>(`/documents/patients/${patientId}/lab-trends`),

  getDoctorMacros: () =>
    apiRequest<{ doctor_id: string; total_macros: number; macros: ClinicalMacro[] }>(
      "/doctor/macros"
    ),

  expandDoctorMacros: (text: string) =>
    apiRequest<{ original_text: string; expanded_text: string; has_expanded: boolean }>(
      "/doctor/macros/expand",
      {
        method: "POST",
        body: JSON.stringify({ text }),
      }
    ),

  // Patient Portal & Appointments Gateway
  patientPortal: {
    loginWithMRN: (mrn: string, date_of_birth?: string) =>
      apiRequest<{ access_token: string; token_type: string; patient: PatientInfoSummary }>(
        "/patient-portal/auth/login-mrn",
        {
          method: "POST",
          body: JSON.stringify({ mrn, date_of_birth }),
        }
      ),

    getPatientsDirectory: () =>
      apiRequest<PatientInfoSummary[]>("/patient-portal/patients-list"),

    getDoctors: () =>
      apiRequest<DoctorOption[]>("/patient-portal/doctors"),

    getRecords: (patientId?: string) => {
      const qs = patientId ? `?patient_id=${patientId}` : "";
      return apiRequest<PatientPortalRecordsResponse>(`/patient-portal/records${qs}`);
    },

    bookAppointment: (payload: {
      patient_id: string;
      doctor_id: string;
      scheduled_for: string;
      reason_for_visit: string;
      visit_type?: "in_person" | "telehealth";
      notes?: string;
    }) =>
      apiRequest<AppointmentResponse>("/patient-portal/appointments", {
        method: "POST",
        body: JSON.stringify(payload),
      }),

    cancelAppointment: (appointmentId: string) =>
      apiRequest<AppointmentResponse>(`/patient-portal/appointments/${appointmentId}/cancel`, {
        method: "PATCH",
      }),
  },
};

export interface PatientInfoSummary {
  id: string;
  mrn: string;
  first_name: string;
  last_name: string;
  full_name: string;
  date_of_birth: string;
  gender: string;
  phone?: string;
  known_allergies?: string;
}

export interface ApprovedConsultationRecord {
  encounter_id: string;
  encounter_date: string;
  doctor_name: string;
  chief_complaint?: string;
  history_of_present_illness?: string;
  examination_findings?: string;
  assessment?: string;
  treatment_plan?: string;
  follow_up?: string;
  patient_summary?: string;
  approved_at?: string;
}

export interface ApprovedPrescriptionRecord {
  id: string;
  encounter_id: string;
  doctor_name: string;
  approved_at?: string;
  items: Array<{
    id: string;
    medicine_name: string;
    dose?: string;
    frequency?: string;
    duration?: string;
    route?: string;
    instructions?: string;
  }>;
}

export interface AppointmentResponse {
  id: string;
  patient_id: string;
  doctor_id: string;
  doctor_name: string;
  scheduled_for: string;
  reason_for_visit: string;
  visit_type: "in_person" | "telehealth";
  status: "scheduled" | "confirmed" | "completed" | "cancelled";
  notes?: string;
  created_at: string;
}

export interface DoctorOption {
  id: string;
  full_name: string;
  email: string;
  license_number?: string;
}

export interface PatientPortalRecordsResponse {
  patient: PatientInfoSummary;
  approved_consultations: ApprovedConsultationRecord[];
  approved_prescriptions: ApprovedPrescriptionRecord[];
  lab_reports: Array<{
    id: string;
    filename: string;
    status: string;
    created_at?: string;
    summary?: string;
    tests: any[];
    critical_panic_count: number;
  }>;
  appointments: AppointmentResponse[];
}
