import React from "react";
import { getStatusMeta } from "../utils/statusMapping";

interface StatusBadgeProps {
  status: string;
  consentStatus?: string;
  effectiveStatus?: string;
  size?: "sm" | "md";
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({
  status,
  consentStatus,
  effectiveStatus,
  size = "md"
}) => {
  const meta = getStatusMeta(status, consentStatus, effectiveStatus);
  const Icon = meta.icon;

  const sizeClasses = size === "sm" ? "px-2 py-0.5 text-xs" : "px-2.5 py-1 text-xs";
  const iconSize = size === "sm" ? "w-3 h-3" : "w-3.5 h-3.5";

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full font-medium border backdrop-blur-md shadow-sm transition-all ${sizeClasses} ${meta.badgeClass}`}
      role="status"
      aria-label={`Status: ${meta.label}`}
    >
      <Icon className={`${iconSize} shrink-0`} aria-hidden="true" />
      <span>{meta.label}</span>
      <span className="sr-only">({meta.ariaDescription})</span>
    </span>
  );
};
