import React, { useState, useRef, useEffect } from "react";
import { useAuth } from "../store/authContext";
import { useTheme, type ThemePreference } from "../store/themeContext";
import {
  Search,
  Menu,
  Shield,
  Sun,
  Moon,
  Laptop,
  LogOut,
  ChevronDown,
  X
} from "lucide-react";

import { api, type Patient } from "../api/client";
import { VoiceCommandBar, type VoiceNavTarget } from "./VoiceCommandBar";

interface TopBarProps {
  onOpenMobileSidebar: () => void;
  onSelectPatient?: (patient: Patient) => void;
  onNavigateToTab?: (tab: VoiceNavTarget) => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  onOpenMobileSidebar,
  onSelectPatient,
  onNavigateToTab,
}) => {
  const { user, logout } = useAuth();
  const { theme, setTheme } = useTheme();

  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<Patient[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isProfileOpen, setIsProfileOpen] = useState(false);

  const searchRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);

  // Close menus on click outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) {
        setIsSearchOpen(false);
      }
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setIsProfileOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Perform quick search
  useEffect(() => {
    const q = searchQuery.trim();
    if (!q) return;

    const timer = setTimeout(async () => {
      setIsSearching(true);
      try {
        const patients = await api.getPatients(q);
        setSearchResults(patients.slice(0, 5));
        setIsSearchOpen(true);
      } catch {
        setSearchResults([]);
      } finally {
        setIsSearching(false);
      }
    }, 250);

    return () => clearTimeout(timer);
  }, [searchQuery]);

  const handlePatientClick = (patient: Patient) => {
    setIsSearchOpen(false);
    setSearchQuery("");
    if (onSelectPatient) {
      onSelectPatient(patient);
    } else if (onNavigateToTab) {
      onNavigateToTab("patients");
    }
  };

  return (
    <header className="h-16 sticky top-0 z-30 border-b border-white/[0.07] bg-[#060c1d]/75 backdrop-blur-2xl px-4 sm:px-6 flex items-center justify-between gap-4 shadow-lg shadow-black/40">
      {/* Left: Mobile hamburger & Global search */}
      <div className="flex items-center gap-3 flex-1 max-w-md">
        <button
          onClick={onOpenMobileSidebar}
          className="md:hidden p-2 rounded-xl text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
          aria-label="Open navigation menu"
        >
          <Menu className="w-5 h-5" />
        </button>

        {/* Global Search */}
        <div ref={searchRef} className="relative flex-1">
          <div className="relative">
            <Search className="w-4 h-4 text-cyan-400/70 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                const val = e.target.value;
                setSearchQuery(val);
                if (!val.trim()) {
                  setSearchResults([]);
                  setIsSearchOpen(false);
                }
              }}
              onFocus={() => searchQuery.trim() && setIsSearchOpen(true)}
              placeholder="Search patients or MRN..."
              className="w-full pl-9 pr-8 py-2 rounded-xl text-xs bg-[#091129]/80 border border-white/10 text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-violet-500/40 focus:border-cyan-400/60 shadow-inner transition-all"
              aria-label="Search patients by name or MRN"
            />
            {searchQuery && (
              <button
                onClick={() => {
                  setSearchQuery("");
                  setSearchResults([]);
                  setIsSearchOpen(false);
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200 p-0.5"
                aria-label="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Quick Search Dropdown */}
          {isSearchOpen && (
            <div className="absolute top-full left-0 right-0 mt-2 bg-[#080f24]/95 backdrop-blur-2xl border border-white/10 rounded-2xl shadow-2xl py-1.5 z-50 max-h-72 overflow-y-auto no-scrollbar">
              {isSearching ? (
                <div className="py-3 text-center text-xs text-slate-400">
                  Searching medical records...
                </div>
              ) : searchResults.length === 0 ? (
                <div className="py-3 text-center text-xs text-slate-400">
                  No patients found matching &quot;{searchQuery}&quot;
                </div>
              ) : (
                searchResults.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => handlePatientClick(p)}
                    className="w-full px-3.5 py-2.5 text-left hover:bg-white/[0.08] flex items-center justify-between transition-colors border-b border-white/[0.04] last:border-b-0"
                  >
                    <div>
                      <div className="text-xs font-semibold text-white">
                        {p.first_name} {p.last_name}
                      </div>
                      <div className="text-[11px] font-mono text-cyan-400">
                        {p.mrn} • {p.gender}
                      </div>
                    </div>
                    <span className="text-[11px] text-violet-300 font-medium">Select</span>
                  </button>
                ))
              )}
            </div>
          )}
        </div>
      </div>

      {/* Center: Slim, neutral always-visible notice & Sample Data badge */}
      <div className="hidden lg:flex items-center gap-3">
        {/* Sample data badge */}
        <span className="text-[10px] font-semibold bg-violet-950/50 text-violet-300 border border-violet-500/30 px-2.5 py-0.5 rounded-full font-mono uppercase tracking-wider shadow-[0_0_10px_rgba(139,92,246,0.15)]">
          SYNTHETIC DEMO DATA
        </span>

        {/* Slim always-visible notice */}
        <div className="flex items-center gap-1.5 text-xs text-slate-300 bg-gradient-to-r from-blue-950/30 via-slate-900/40 to-violet-950/30 px-3 py-1 rounded-full border border-white/[0.08]">
          <Shield className="w-3.5 h-3.5 text-cyan-400 shrink-0" aria-hidden="true" />
          <span>AI drafts only • Doctor approval strictly required</span>
        </div>
      </div>

      {/* Right: Voice Command Control & Profile Menu */}
      <div className="flex items-center gap-2.5">
        {user?.role === "doctor" && (
          <VoiceCommandBar onNavigate={onNavigateToTab} onSignOut={logout} />
        )}
        {/* Mobile sample data badge */}
        <span className="lg:hidden text-[9px] font-semibold bg-violet-950/50 text-violet-300 border border-violet-500/30 px-1.5 py-0.5 rounded-full font-mono">
          SYNTHETIC DEMO
        </span>

        {/* Profile Dropdown */}
        <div ref={profileRef} className="relative">
          <button
            onClick={() => setIsProfileOpen(!isProfileOpen)}
            className="flex items-center gap-2 px-2.5 py-1.5 rounded-xl hover:bg-white/[0.06] transition-colors border border-transparent hover:border-white/10"
            aria-label="User profile and settings"
            aria-expanded={isProfileOpen}
          >
            <div className="w-8 h-8 rounded-full bg-gradient-to-tr from-violet-600/30 to-cyan-500/30 text-cyan-300 flex items-center justify-center font-semibold text-xs border border-cyan-400/40 shadow-[0_0_12px_rgba(6,182,212,0.25)]">
              {user?.full_name ? user.full_name[0] : "D"}
            </div>
            <div className="hidden sm:block text-left">
              <div className="text-xs font-semibold text-white leading-tight">
                {user?.full_name || "Doctor"}
              </div>
              <div className="text-[10px] text-cyan-300/80 font-mono">
                {user?.license_number ? `Lic: ${user.license_number}` : "Physician"}
              </div>
            </div>
            <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
          </button>

          {/* Profile Popover Menu */}
          {isProfileOpen && (
            <div className="absolute right-0 mt-2 w-64 bg-[#080f24]/95 backdrop-blur-2xl border border-white/10 rounded-2xl shadow-2xl py-2 z-50">
              {/* Doctor Details */}
              <div className="px-4 py-2.5 border-b border-white/[0.08]">
                <div className="text-sm font-semibold text-white">
                  {user?.full_name}
                </div>
                <div className="text-xs text-slate-400 mt-0.5">
                  {user?.email}
                </div>
                {user?.license_number && (
                  <div className="text-[11px] font-mono text-cyan-400 mt-1">
                    Medical Licence: {user.license_number}
                  </div>
                )}
              </div>

              {/* Theme Toggle Section */}
              <div className="px-4 py-3 border-b border-white/[0.08]">
                <div className="text-xs font-semibold text-slate-400 mb-2">
                  Theme Preference
                </div>
                <div className="grid grid-cols-3 gap-1 bg-[#050a18] p-1 rounded-xl border border-white/[0.08]">
                  {(["light", "dark", "system"] as ThemePreference[]).map((mode) => {
                    const isSelected = theme === mode;
                    return (
                      <button
                        key={mode}
                        onClick={() => setTheme(mode)}
                        className={`flex items-center justify-center gap-1 py-1 rounded-lg text-xs font-medium capitalize transition-all ${
                          isSelected
                            ? "bg-gradient-to-r from-violet-600 to-blue-600 text-white shadow-sm font-semibold"
                            : "text-slate-400 hover:text-white"
                        }`}
                      >
                        {mode === "light" && <Sun className="w-3 h-3" />}
                        {mode === "dark" && <Moon className="w-3 h-3" />}
                        {mode === "system" && <Laptop className="w-3 h-3" />}
                        <span className="capitalize">{mode}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Doctor Mandate & Sign Out */}
              <div className="p-1">
                <button
                  onClick={() => {
                    setIsProfileOpen(false);
                    logout();
                  }}
                  className="w-full px-3 py-2 text-left text-xs font-medium text-rose-400 hover:bg-rose-500/10 rounded-xl flex items-center gap-2 transition-colors"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Sign out</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
