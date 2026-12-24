import React, { useState, useEffect, useMemo } from "react";
import {
  Search,
  Filter,
  ArrowUpDown,
  RotateCcw,
  MoreVertical,
  Plus,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  ExternalLink
} from "lucide-react";
import { getStatusMeta } from "../utils/statusMapping";
import { StatusBadge } from "./StatusBadge";

import { formatConsultationDate } from "../utils/dateFormatter";

export interface EncounterRowData {
  id: string;
  patient_id: string;
  patient_name: string;
  mrn: string;
  patient_age?: number | null;
  patient_gender?: string;
  reason_for_visit?: string;
  doctor_name?: string;
  encounter_date: string;
  consent_status: string;
  status: string;
  effective_status?: string;
  note_status?: string | null;
}

interface ConsultationsTableProps {
  encounters: EncounterRowData[];
  isLoading: boolean;
  error?: string | null;
  onRetry?: () => void;
  onSelectEncounter: (encounterId: string, actionType?: string) => void;
  onNewConsultation: () => void;
  defaultStatusFilter?: string;
}

export const ConsultationsTable: React.FC<ConsultationsTableProps> = ({
  encounters,
  isLoading,
  error,
  onRetry,
  onSelectEncounter,
  onNewConsultation,
  defaultStatusFilter
}) => {
  // Initialize state from URL query parameters
  const [search, setSearch] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get("search") || "";
  });

  const [statusFilter, setStatusFilter] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get("status") || defaultStatusFilter || "ALL";
  });

  const [consentFilter, setConsentFilter] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get("consent") || "ALL";
  });

  const [sortBy, setSortBy] = useState<"date" | "name" | "mrn" | "status">(() => {
    const params = new URLSearchParams(window.location.search);
    const s = params.get("sort");
    if (s === "date" || s === "name" || s === "mrn" || s === "status") return s;
    return "date";
  });

  const [sortOrder, setSortOrder] = useState<"asc" | "desc">(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get("order") === "asc" ? "asc" : "desc";
  });

  const [page, setPage] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    const p = parseInt(params.get("page") || "1", 10);
    return isNaN(p) || p < 1 ? 1 : p;
  });

  const [pageSize, setPageSize] = useState<number>(() => {
    const params = new URLSearchParams(window.location.search);
    const size = parseInt(params.get("pageSize") || "10", 10);
    return [10, 25, 50].includes(size) ? size : 10;
  });

  const [activeMenuId, setActiveMenuId] = useState<string | null>(null);

  // Sync state to URL Query String
  useEffect(() => {
    const params = new URLSearchParams();
    if (search.trim()) params.set("search", search.trim());
    if (statusFilter !== "ALL") params.set("status", statusFilter);
    if (consentFilter !== "ALL") params.set("consent", consentFilter);
    if (sortBy !== "date") params.set("sort", sortBy);
    if (sortOrder !== "desc") params.set("order", sortOrder);
    if (page > 1) params.set("page", page.toString());
    if (pageSize !== 10) params.set("pageSize", pageSize.toString());

    const newQuery = params.toString();
    const newUrl = `${window.location.pathname}${newQuery ? `?${newQuery}` : ""}`;
    window.history.replaceState(null, "", newUrl);
  }, [search, statusFilter, consentFilter, sortBy, sortOrder, page, pageSize]);

  // Handle external defaultStatusFilter prop changes (e.g. clicking summary card)
  const [prevDefaultFilter, setPrevDefaultFilter] = useState(defaultStatusFilter);
  if (defaultStatusFilter && defaultStatusFilter !== prevDefaultFilter) {
    setPrevDefaultFilter(defaultStatusFilter);
    setStatusFilter(defaultStatusFilter);
    setPage(1);
  }

  // Filtering & Sorting Logic
  const filteredAndSortedEncounters = useMemo(() => {
    let list = [...encounters];

    // Text search
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter((item) => {
        const name = item.patient_name.toLowerCase();
        const mrn = item.mrn.toLowerCase();
        const reason = (item.reason_for_visit || "").toLowerCase();
        const doc = (item.doctor_name || "").toLowerCase();
        return name.includes(q) || mrn.includes(q) || reason.includes(q) || doc.includes(q);
      });
    }

    // Status filter
    if (statusFilter !== "ALL") {
      list = list.filter((item) => {
        const meta = getStatusMeta(item.status, item.consent_status, item.effective_status);
        const mappedKey = meta.label.toLowerCase().replace(/\s+/g, "_");
        return (
          mappedKey === statusFilter.toLowerCase() ||
          item.status.toLowerCase() === statusFilter.toLowerCase() ||
          (item.effective_status && item.effective_status.toLowerCase() === statusFilter.toLowerCase())
        );
      });
    }

    // Consent filter
    if (consentFilter !== "ALL") {
      list = list.filter((item) => item.consent_status.toLowerCase() === consentFilter.toLowerCase());
    }

    // Sorting
    list.sort((a, b) => {
      let comparison = 0;
      if (sortBy === "date") {
        comparison = new Date(a.encounter_date).getTime() - new Date(b.encounter_date).getTime();
      } else if (sortBy === "name") {
        comparison = a.patient_name.localeCompare(b.patient_name);
      } else if (sortBy === "mrn") {
        comparison = a.mrn.localeCompare(b.mrn);
      } else if (sortBy === "status") {
        const aMeta = getStatusMeta(a.status, a.consent_status, a.effective_status);
        const bMeta = getStatusMeta(b.status, b.consent_status, b.effective_status);
        comparison = aMeta.label.localeCompare(bMeta.label);
      }
      return sortOrder === "asc" ? comparison : -comparison;
    });

    return list;
  }, [encounters, search, statusFilter, consentFilter, sortBy, sortOrder]);

  // Pagination calculation
  const totalItems = filteredAndSortedEncounters.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const currentPage = Math.min(page, totalPages);
  const startIndex = (currentPage - 1) * pageSize;
  const paginatedEncounters = filteredAndSortedEncounters.slice(startIndex, startIndex + pageSize);

  const clearFilters = () => {
    setSearch("");
    setStatusFilter("ALL");
    setConsentFilter("ALL");
    setSortBy("date");
    setSortOrder("desc");
    setPage(1);
  };

  const hasActiveFilters = search.trim() !== "" || statusFilter !== "ALL" || consentFilter !== "ALL";

  return (
    <section
      className="glass-panel rounded-2xl shadow-2xl overflow-hidden border border-white/10"
      aria-labelledby="consultations-table-heading"
    >
      {/* Table Header & Toolbar */}
      <div className="p-4 sm:p-5 border-b border-white/[0.08] space-y-4 bg-white/[0.01]">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 id="consultations-table-heading" className="type-title text-white font-bold">
              Clinical Consultations
            </h2>
            <p className="type-caption text-slate-400 mt-0.5">
              Doctor ambient review console • Showing {filteredAndSortedEncounters.length} patient consultations
            </p>
          </div>

          <button
            onClick={onNewConsultation}
            className="self-start sm:self-auto flex items-center gap-2 px-3.5 py-2 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 text-white text-xs font-semibold shadow-lg shadow-violet-600/30 ring-1 ring-white/20 transition-all cursor-pointer focus-visible:ring-2 focus-visible:ring-violet-400"
          >
            <Plus className="w-4 h-4" />
            <span>New consultation</span>
          </button>
        </div>

        {/* Toolbar: Text search, Filters, Clear */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 pt-1">
          {/* Text Search */}
          <div className="relative lg:col-span-2">
            <Search className="w-3.5 h-3.5 text-cyan-400/80 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Filter by patient, MRN, reason..."
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-xl bg-[#060c1d]/80 border border-white/10 text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-violet-500/40 focus:border-cyan-400/60 shadow-inner"
              aria-label="Filter consultations by text"
            />
          </div>

          {/* Status Filter */}
          <div>
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              className="w-full px-3 py-1.5 text-xs rounded-xl bg-[#060c1d]/80 border border-white/10 text-slate-200 focus:outline-none focus:ring-2 focus:ring-violet-500/40 focus:border-cyan-400/60 cursor-pointer"
              aria-label="Filter by encounter status"
            >
              <option value="ALL" className="bg-[#080f24]">All Statuses</option>
              <option value="awaiting_consent" className="bg-[#080f24]">Awaiting consent</option>
              <option value="ready_to_record" className="bg-[#080f24]">Ready to record</option>
              <option value="recording" className="bg-[#080f24]">Recording</option>
              <option value="processing" className="bg-[#080f24]">Processing</option>
              <option value="needs_review" className="bg-[#080f24]">Needs review</option>
              <option value="approved" className="bg-[#080f24]">Approved</option>
              <option value="cancelled" className="bg-[#080f24]">Cancelled</option>
            </select>
          </div>

          {/* Consent Filter */}
          <div>
            <select
              value={consentFilter}
              onChange={(e) => {
                setConsentFilter(e.target.value);
                setPage(1);
              }}
              className="w-full px-3 py-1.5 text-xs rounded-xl bg-[#060c1d]/80 border border-white/10 text-slate-200 focus:outline-none focus:ring-2 focus:ring-violet-500/40 focus:border-cyan-400/60 cursor-pointer"
              aria-label="Filter by consent status"
            >
              <option value="ALL" className="bg-[#080f24]">All Consent States</option>
              <option value="granted" className="bg-[#080f24]">Consent Granted</option>
              <option value="pending" className="bg-[#080f24]">Consent Pending</option>
              <option value="revoked" className="bg-[#080f24]">Consent Revoked</option>
            </select>
          </div>

          {/* Clear Filters Button */}
          <div className="flex items-center gap-2">
            {hasActiveFilters && (
              <button
                onClick={clearFilters}
                className="flex items-center justify-center gap-1.5 w-full px-3 py-1.5 rounded-xl border border-white/10 text-xs font-medium text-slate-300 hover:bg-white/[0.08] hover:text-white transition-colors cursor-pointer"
                aria-label="Clear active table filters"
              >
                <RotateCcw className="w-3.5 h-3.5 text-cyan-400" />
                <span>Clear</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Error State */}
      {error && (
        <div className="p-8 text-center space-y-3 bg-red-500/5 border-b border-red-500/20">
          <AlertTriangle className="w-8 h-8 text-red-500 mx-auto" />
          <p className="type-headline text-red-400">Failed to load consultations</p>
          <p className="type-caption text-slate-400">{error}</p>
          {onRetry && (
            <button
              onClick={onRetry}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Retry</span>
            </button>
          )}
        </div>
      )}

      {/* Skeleton Loading State */}
      {isLoading && !error && (
        <div className="p-6 space-y-4 animate-pulse" aria-busy="true" aria-label="Loading consultations">
          {[...Array(5)].map((_, i) => (
            <div
              key={i}
              className="h-14 rounded-xl bg-slate-800/40 dark:bg-slate-800/40 light:bg-slate-100 border border-slate-800/80 dark:border-slate-800 light:border-slate-200"
            />
          ))}
        </div>
      )}

      {/* Desktop & Tablet Table (Hidden on small mobile < 768px) */}
      {!isLoading && !error && filteredAndSortedEncounters.length > 0 && (
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-slate-950/60 dark:bg-slate-950/60 light:bg-slate-50 border-b border-slate-800 dark:border-slate-800 light:border-slate-200 text-slate-400 dark:text-slate-400 light:text-slate-600 font-semibold uppercase tracking-wider">
              <tr>
                <th scope="col" className="py-3 px-4">
                  <button
                    onClick={() => {
                      if (sortBy === "name") setSortOrder(sortOrder === "asc" ? "desc" : "asc");
                      else {
                        setSortBy("name");
                        setSortOrder("asc");
                      }
                    }}
                    className="flex items-center gap-1.5 hover:text-white dark:hover:text-white light:hover:text-slate-900"
                  >
                    <span>Patient & Context</span>
                    <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th scope="col" className="py-3 px-4">
                  <button
                    onClick={() => {
                      if (sortBy === "mrn") setSortOrder(sortOrder === "asc" ? "desc" : "asc");
                      else {
                        setSortBy("mrn");
                        setSortOrder("asc");
                      }
                    }}
                    className="flex items-center gap-1.5 hover:text-white dark:hover:text-white light:hover:text-slate-900"
                  >
                    <span>MRN</span>
                    <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th scope="col" className="py-3 px-4">
                  Reason for Visit
                </th>
                <th scope="col" className="py-3 px-4">
                  Assigned Doctor
                </th>
                <th scope="col" className="py-3 px-4">
                  <button
                    onClick={() => {
                      if (sortBy === "date") setSortOrder(sortOrder === "asc" ? "desc" : "asc");
                      else {
                        setSortBy("date");
                        setSortOrder("desc");
                      }
                    }}
                    className="flex items-center gap-1.5 hover:text-white dark:hover:text-white light:hover:text-slate-900"
                  >
                    <span>Date & Time</span>
                    <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th scope="col" className="py-3 px-4">
                  <button
                    onClick={() => {
                      if (sortBy === "status") setSortOrder(sortOrder === "asc" ? "desc" : "asc");
                      else {
                        setSortBy("status");
                        setSortOrder("asc");
                      }
                    }}
                    className="flex items-center gap-1.5 hover:text-white dark:hover:text-white light:hover:text-slate-900"
                  >
                    <span>Status</span>
                    <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th scope="col" className="py-3 px-4 text-right">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 dark:divide-slate-800/60 light:divide-slate-100">
              {paginatedEncounters.map((enc) => {
                const dateInfo = formatConsultationDate(enc.encounter_date);
                const meta = getStatusMeta(enc.status, enc.consent_status, enc.effective_status);
                const isMenuOpen = activeMenuId === enc.id;

                return (
                  <tr
                    key={enc.id}
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") onSelectEncounter(enc.id, meta.actionLabel);
                    }}
                    className="hover:bg-slate-800/40 dark:hover:bg-slate-800/40 light:hover:bg-slate-50 transition-colors focus:bg-slate-800/50 focus:outline-none"
                  >
                    {/* Patient Name & Demographics */}
                    <td className="py-3.5 px-4">
                      <div className="font-semibold text-white dark:text-white light:text-slate-900">
                        {enc.patient_name}
                      </div>
                      <div className="text-[11px] text-slate-400 dark:text-slate-400 light:text-slate-500 flex items-center gap-1.5 mt-0.5">
                        {enc.patient_age != null && <span>{enc.patient_age} yrs</span>}
                        {enc.patient_gender && <span>• {enc.patient_gender}</span>}
                      </div>
                    </td>

                    {/* MRN */}
                    <td className="py-3.5 px-4">
                      <span className="font-mono text-xs font-semibold text-blue-400 dark:text-blue-400 light:text-blue-600 bg-blue-500/10 px-2 py-0.5 rounded">
                        {enc.mrn}
                      </span>
                    </td>

                    {/* Reason for Visit */}
                    <td className="py-3.5 px-4 max-w-[200px]">
                      <span className="text-slate-300 dark:text-slate-300 light:text-slate-700 truncate block" title={enc.reason_for_visit}>
                        {enc.reason_for_visit || "General Medical Review"}
                      </span>
                    </td>

                    {/* Assigned Doctor */}
                    <td className="py-3.5 px-4 text-slate-300 dark:text-slate-300 light:text-slate-700">
                      {enc.doctor_name || "Attending Physician"}
                    </td>

                    {/* Date with tooltip */}
                    <td className="py-3.5 px-4">
                      <div className="text-slate-200 dark:text-slate-200 light:text-slate-800 font-medium num-tabular">
                        {dateInfo.formatted}
                      </div>
                      <div className="text-[11px] text-slate-400 dark:text-slate-400 light:text-slate-500" title={dateInfo.iso}>
                        {dateInfo.relative}
                      </div>
                    </td>

                    {/* Status Badge */}
                    <td className="py-3.5 px-4">
                      <StatusBadge
                        status={enc.status}
                        consentStatus={enc.consent_status}
                        effectiveStatus={enc.effective_status}
                      />
                    </td>

                    {/* Context-aware action & Row Menu */}
                    <td className="py-3.5 px-4 text-right">
                      <div className="flex items-center justify-end gap-2 relative">
                        {/* Context-Aware Primary Action */}
                        <button
                          onClick={() => onSelectEncounter(enc.id, meta.actionLabel)}
                          className={`px-3 py-1.5 rounded-xl font-medium text-xs flex items-center gap-1 transition-all ${
                            meta.actionLabel === "Review draft"
                              ? "bg-amber-500/15 text-amber-500 dark:text-amber-400 border border-amber-500/30 hover:bg-amber-500/25"
                              : meta.actionLabel === "Start recording" || meta.actionLabel === "Resume"
                              ? "bg-blue-600 text-white hover:bg-blue-500 shadow-sm"
                              : "bg-slate-800 dark:bg-slate-800 light:bg-slate-100 text-slate-200 dark:text-slate-200 light:text-slate-800 hover:bg-slate-700"
                          }`}
                        >
                          <span>{meta.actionLabel}</span>
                          <ExternalLink className="w-3 h-3" />
                        </button>

                        {/* Secondary Menu Dropdown Toggle */}
                        <button
                          onClick={() => setActiveMenuId(isMenuOpen ? null : enc.id)}
                          className="p-1 rounded-lg text-slate-400 hover:text-white dark:hover:text-white light:hover:text-slate-900 hover:bg-slate-800 dark:hover:bg-slate-800 light:hover:bg-slate-100"
                          aria-label={`More actions for encounter ${enc.mrn}`}
                          aria-expanded={isMenuOpen}
                        >
                          <MoreVertical className="w-4 h-4" />
                        </button>

                        {/* Secondary Menu Popover */}
                        {isMenuOpen && (
                          <div className="absolute right-0 top-full mt-1 w-44 bg-slate-900 dark:bg-slate-900 light:bg-white border border-slate-800 dark:border-slate-800 light:border-slate-200 rounded-xl shadow-xl py-1 z-30 text-left">
                            <button
                              onClick={() => {
                                setActiveMenuId(null);
                                onSelectEncounter(enc.id, "View details");
                              }}
                              className="w-full px-3 py-1.5 text-xs text-slate-300 dark:text-slate-300 light:text-slate-700 hover:bg-slate-800 dark:hover:bg-slate-800 light:hover:bg-slate-100"
                            >
                              Encounter Details
                            </button>
                            <button
                              onClick={() => {
                                setActiveMenuId(null);
                                navigator.clipboard?.writeText(enc.mrn);
                              }}
                              className="w-full px-3 py-1.5 text-xs text-slate-300 dark:text-slate-300 light:text-slate-700 hover:bg-slate-800 dark:hover:bg-slate-800 light:hover:bg-slate-100"
                            >
                              Copy MRN
                            </button>
                          </div>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Mobile Card Layout (< 768px) */}
      {!isLoading && !error && filteredAndSortedEncounters.length > 0 && (
        <div className="md:hidden divide-y divide-slate-800 dark:divide-slate-800 light:divide-slate-200">
          {paginatedEncounters.map((enc) => {
            const dateInfo = formatConsultationDate(enc.encounter_date);
            const meta = getStatusMeta(enc.status, enc.consent_status, enc.effective_status);

            return (
              <div key={enc.id} className="p-4 space-y-3">
                <div className="flex items-start justify-between">
                  <div>
                    <div className="font-semibold text-sm text-white dark:text-white light:text-slate-900">
                      {enc.patient_name}
                    </div>
                    <div className="text-xs font-mono text-blue-400 dark:text-blue-400 light:text-blue-600 mt-0.5">
                      {enc.mrn} {enc.patient_age != null ? `• ${enc.patient_age}y` : ""} {enc.patient_gender ? `• ${enc.patient_gender}` : ""}
                    </div>
                  </div>
                  <StatusBadge
                    status={enc.status}
                    consentStatus={enc.consent_status}
                    effectiveStatus={enc.effective_status}
                    size="sm"
                  />
                </div>

                <div className="text-xs text-slate-300 dark:text-slate-300 light:text-slate-600">
                  <span className="text-slate-400 dark:text-slate-400 light:text-slate-500">Reason: </span>
                  {enc.reason_for_visit || "General Consultation"}
                </div>

                <div className="flex items-center justify-between text-xs text-slate-400 dark:text-slate-400 light:text-slate-500 pt-1">
                  <span>{dateInfo.formatted}</span>
                  <button
                    onClick={() => onSelectEncounter(enc.id, meta.actionLabel)}
                    className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-semibold text-xs flex items-center gap-1"
                  >
                    <span>{meta.actionLabel}</span>
                    <ExternalLink className="w-3 h-3" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Empty State */}
      {!isLoading && !error && filteredAndSortedEncounters.length === 0 && (
        <div className="p-12 text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-slate-800 dark:bg-slate-800 light:bg-slate-100 flex items-center justify-center mx-auto text-slate-400">
            <Filter className="w-6 h-6" />
          </div>
          <h3 className="type-headline text-white dark:text-white light:text-slate-900">
            No consultations found
          </h3>
          <p className="type-caption text-slate-400 dark:text-slate-400 light:text-slate-600 max-w-sm mx-auto">
            {hasActiveFilters
              ? "No consultations matched your active search and filter criteria."
              : "No consultations have been scheduled or recorded yet."}
          </p>
          <div className="pt-2 flex items-center justify-center gap-3">
            {hasActiveFilters && (
              <button
                onClick={clearFilters}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200"
              >
                Clear all filters
              </button>
            )}
            <button
              onClick={onNewConsultation}
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white shadow-sm"
            >
              Start new consultation
            </button>
          </div>
        </div>
      )}

      {/* Pagination Footer */}
      {!isLoading && !error && totalItems > 0 && (
        <div className="p-4 border-t border-slate-800 dark:border-slate-800 light:border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-400 dark:text-slate-400 light:text-slate-600">
          <div className="flex items-center gap-2">
            <span>Rows per page:</span>
            <select
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
              className="px-2 py-1 rounded-lg bg-slate-950/60 dark:bg-slate-950/60 light:bg-slate-50 border border-slate-800 dark:border-slate-800 light:border-slate-200 text-slate-300 dark:text-slate-300 light:text-slate-800 focus:outline-none"
              aria-label="Items per page"
            >
              <option value={10}>10</option>
              <option value={25}>25</option>
              <option value={50}>50</option>
            </select>
            <span className="num-tabular ml-2">
              Showing {startIndex + 1} - {Math.min(startIndex + pageSize, totalItems)} of {totalItems}
            </span>
          </div>

          <div className="flex items-center gap-2 self-end sm:self-auto">
            <button
              onClick={() => setPage(Math.max(1, page - 1))}
              disabled={page <= 1}
              className="p-1.5 rounded-lg border border-slate-800 dark:border-slate-800 light:border-slate-200 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-800 dark:hover:bg-slate-800 light:hover:bg-slate-100 text-slate-300 dark:text-slate-300 light:text-slate-800"
              aria-label="Previous page"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="num-tabular font-medium">
              Page {currentPage} of {totalPages}
            </span>
            <button
              onClick={() => setPage(Math.min(totalPages, page + 1))}
              disabled={page >= totalPages}
              className="p-1.5 rounded-lg border border-slate-800 dark:border-slate-800 light:border-slate-200 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-slate-800 dark:hover:bg-slate-800 light:hover:bg-slate-100 text-slate-300 dark:text-slate-300 light:text-slate-800"
              aria-label="Next page"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </section>
  );
};
