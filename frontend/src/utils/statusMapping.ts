import {
  Clock,
  Mic,
  Disc,
  Loader2,
  FileEdit,
  CheckCircle2,
  Ban,
  AlertTriangle,
  type LucideIcon
} from "lucide-react";

export type HumanStatus =
  | "Awaiting consent"
  | "Ready to record"
  | "Recording"
  | "Processing"
  | "Needs review"
  | "Approved"
  | "Cancelled"
  | "Failed";

export interface StatusMeta {
  label: HumanStatus;
  icon: LucideIcon;
  badgeClass: string;
  actionLabel: string;
  ariaDescription: string;
}

export const getStatusMeta = (
  rawStatus: string | undefined | null,
  consentStatus?: string | null,
  effectiveStatus?: string | null
): StatusMeta => {
  const norm = (effectiveStatus || rawStatus || "").toLowerCase().trim();
  const consent = (consentStatus || "").toLowerCase().trim();

  // Rule: Consent takes precedence if not granted and not yet cancelled/failed
  if (consent === "pending" || norm === "awaiting_consent") {
    return {
      label: "Awaiting consent",
      icon: Clock,
      badgeClass: "bg-amber-500/10 text-amber-500 dark:text-amber-400 border-amber-500/30",
      actionLabel: "Record consent",
      ariaDescription: "Encounter is awaiting mandatory patient consent before recording can begin"
    };
  }

  if (norm === "ready_to_record" || norm === "ready") {
    return {
      label: "Ready to record",
      icon: Mic,
      badgeClass: "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/30",
      actionLabel: "Start recording",
      ariaDescription: "Patient consent granted; consultation is ready for ambient recording"
    };
  }

  if (norm === "recording") {
    return {
      label: "Recording",
      icon: Disc,
      badgeClass: "bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/30 animate-pulse",
      actionLabel: "Resume",
      ariaDescription: "Active ambient audio recording in progress"
    };
  }

  if (norm === "processing" || norm === "transcribing") {
    return {
      label: "Processing",
      icon: Loader2,
      badgeClass: "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/30",
      actionLabel: "View progress",
      ariaDescription: "Audio pipeline is processing and transcribing consultation"
    };
  }

  if (norm === "needs_review" || norm === "draft_ready" || norm === "review") {
    return {
      label: "Needs review",
      icon: FileEdit,
      badgeClass: "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30",
      actionLabel: "Review draft",
      ariaDescription: "Clinical draft is generated and awaits mandatory doctor review and approval"
    };
  }

  if (norm === "approved" || norm === "completed") {
    return {
      label: "Approved",
      icon: CheckCircle2,
      badgeClass: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30",
      actionLabel: "View record",
      ariaDescription: "Clinical documentation approved and finalized by attending physician"
    };
  }

  if (norm === "cancelled") {
    return {
      label: "Cancelled",
      icon: Ban,
      badgeClass: "bg-slate-500/10 text-slate-600 dark:text-slate-400 border-slate-500/30",
      actionLabel: "View details",
      ariaDescription: "Consultation was cancelled"
    };
  }

  if (norm === "failed") {
    return {
      label: "Failed",
      icon: AlertTriangle,
      badgeClass: "bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/30",
      actionLabel: "Retry",
      ariaDescription: "Encounter encountered an error during recording or processing"
    };
  }

  // Fallback default
  return {
    label: "Processing",
    icon: Loader2,
    badgeClass: "bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/30",
    actionLabel: "View progress",
    ariaDescription: "Consultation is currently in progress"
  };
};
