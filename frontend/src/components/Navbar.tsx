import React from "react";
import { useAuth } from "../store/authContext";
import {
  Stethoscope,
  Users,
  LayoutDashboard,
  LogOut,
  ShieldCheck,
  Activity,
  Mic,
  FileScan,
  BarChart3
} from "lucide-react";

export type NavTab = "dashboard" | "consultation" | "patients" | "ocr" | "analytics";

interface NavbarProps {
  activeTab: NavTab;
  setActiveTab: (tab: NavTab) => void;
}

export const Navbar: React.FC<NavbarProps> = ({ activeTab, setActiveTab }) => {
  const { user, logout } = useAuth();

  return (
    <header className="border-b border-slate-800 bg-slate-900/80 backdrop-blur-md sticky top-0 z-40">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
        {/* Brand */}
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-sky-600 to-teal-400 flex items-center justify-center shadow-lg shadow-sky-500/20">
            <Stethoscope className="w-5 h-5 text-white" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-bold text-lg text-white tracking-tight">MediScribe AI</span>
              <span className="text-[10px] font-semibold bg-sky-950 text-sky-400 border border-sky-800 px-2 py-0.5 rounded-full">
                BCA Prototype
              </span>
            </div>
            <p className="text-[11px] text-slate-400">Clinical Ambient Documentation</p>
          </div>
        </div>

        {/* Navigation Tabs */}
        <nav className="hidden md:flex items-center gap-1.5">
          <button
            onClick={() => setActiveTab("dashboard")}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              activeTab === "dashboard"
                ? "bg-sky-600 text-white shadow-sm"
                : "text-slate-400 hover:text-slate-200 hover:bg-slate-800"
            }`}
          >
            <LayoutDashboard className="w-3.5 h-3.5" />
            Dashboard
          </button>

          <button
            onClick={() => setActiveTab("consultation")}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              activeTab === "consultation"
                ? "bg-sky-600 text-white shadow-sm"
                : "text-slate-400 hover:text-slate-200 hover:bg-slate-800"
            }`}
          >
            <Mic className="w-3.5 h-3.5" />
            Consultation Room
          </button>

          <button
            onClick={() => setActiveTab("patients")}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              activeTab === "patients"
                ? "bg-sky-600 text-white shadow-sm"
                : "text-slate-400 hover:text-slate-200 hover:bg-slate-800"
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            Patients
          </button>

          <button
            onClick={() => setActiveTab("ocr")}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              activeTab === "ocr"
                ? "bg-sky-600 text-white shadow-sm"
                : "text-slate-400 hover:text-slate-200 hover:bg-slate-800"
            }`}
          >
            <FileScan className="w-3.5 h-3.5" />
            DIP & OCR
          </button>

          <button
            onClick={() => setActiveTab("analytics")}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              activeTab === "analytics"
                ? "bg-sky-600 text-white shadow-sm"
                : "text-slate-400 hover:text-slate-200 hover:bg-slate-800"
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5" />
            Analytics & ML
          </button>
        </nav>

        {/* User Profile & Non-negotiable indicator */}
        <div className="flex items-center gap-4">
          <div className="hidden xl:flex items-center gap-1.5 text-xs text-amber-400/90 bg-amber-950/40 border border-amber-800/60 px-2.5 py-1 rounded-full">
            <ShieldCheck className="w-3.5 h-3.5 text-amber-400" />
            <span>AI Draft Only • Doctor Verification Mandate</span>
          </div>

          <div className="flex items-center gap-3 border-l border-slate-800 pl-4">
            <div className="text-right">
              <div className="text-xs font-semibold text-slate-200 flex items-center justify-end gap-1.5">
                <Activity className="w-3.5 h-3.5 text-emerald-400" />
                {user?.full_name}
              </div>
              <div className="text-[10px] text-slate-400">
                {user?.license_number ? `Lic: ${user.license_number}` : user?.role.toUpperCase()}
              </div>
            </div>
            <button
              onClick={logout}
              title="Sign Out"
              className="p-2 text-slate-400 hover:text-rose-400 hover:bg-slate-800 rounded-lg transition-colors"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </header>
  );
};
