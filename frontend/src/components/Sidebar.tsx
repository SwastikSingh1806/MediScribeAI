import React from "react";
import {
  LayoutDashboard,
  Mic,
  Users,
  FileScan,
  BarChart3,
  Settings,
  ChevronLeft,
  ChevronRight,
  Stethoscope,
  HeartHandshake,
  X
} from "lucide-react";

export type NavTab = "dashboard" | "consultation" | "medical_agent" | "patients" | "ocr" | "analytics" | "patient_portal" | "settings";

interface SidebarProps {
  activeTab: NavTab;
  setActiveTab: (tab: NavTab) => void;
  isCollapsed: boolean;
  setIsCollapsed: (collapsed: boolean) => void;
  isMobileOpen: boolean;
  setIsMobileOpen: (open: boolean) => void;
}

interface NavItem {
  id: NavTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const navItems: NavItem[] = [
  { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { id: "consultation", label: "Consultations", icon: Mic },
  { id: "medical_agent", label: "Medical AI Agent", icon: Stethoscope },
  { id: "patients", label: "Patients", icon: Users },
  { id: "ocr", label: "Documents (DIP & OCR)", icon: FileScan },
  { id: "analytics", label: "Analytics (ML)", icon: BarChart3 },
  { id: "patient_portal", label: "Patient Portal", icon: HeartHandshake },
  { id: "settings", label: "Settings", icon: Settings },
];

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  setActiveTab,
  isCollapsed,
  setIsCollapsed,
  isMobileOpen,
  setIsMobileOpen,
}) => {
  const handleSelect = (id: NavTab) => {
    setActiveTab(id);
    setIsMobileOpen(false);
  };

  return (
    <>
      {/* Mobile Backdrop */}
      {isMobileOpen && (
        <div
          className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm z-40 md:hidden"
          onClick={() => setIsMobileOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Sidebar Container with Translucent 3D Glass */}
      <aside
        className={`fixed md:sticky top-0 left-0 h-screen z-50 flex flex-col border-r transition-all duration-300 ease-in-out
          bg-[#060c1d]/75 backdrop-blur-2xl border-white/[0.07] text-slate-100 shadow-2xl
          ${
            isMobileOpen
              ? "translate-x-0 w-64 shadow-2xl shadow-black/80"
              : "-translate-x-full md:translate-x-0"
          }
          md:w-16 ${isCollapsed ? "lg:w-16" : "lg:w-64"}
        `}
        aria-label="Main Navigation"
      >
        {/* Brand Header */}
        <div className="h-16 flex items-center justify-between px-3.5 border-b border-white/[0.07] shrink-0 bg-white/[0.02]">
          <div className="flex items-center gap-3 overflow-hidden min-w-0">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-violet-600 via-indigo-600 to-cyan-400 flex items-center justify-center shrink-0 shadow-lg shadow-violet-500/25 ring-1 ring-white/20">
              <Stethoscope className="w-5 h-5 text-white" aria-hidden="true" />
            </div>
            <span
              className={`font-bold text-base whitespace-nowrap tracking-tight bg-gradient-to-r from-white via-slate-100 to-cyan-200 bg-clip-text text-transparent truncate ${
                isMobileOpen
                  ? "inline"
                  : isCollapsed
                  ? "hidden"
                  : "hidden lg:inline"
              }`}
            >
              MediScribe AI
            </span>
          </div>

          {/* Close button for mobile drawer */}
          <button
            onClick={() => setIsMobileOpen(false)}
            className="md:hidden p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors focus:outline-none"
            aria-label="Close sidebar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Items */}
        <nav className="flex-1 py-4 px-2 space-y-1.5 overflow-y-auto no-scrollbar" role="navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => handleSelect(item.id)}
                title={item.label}
                className={`w-full flex items-center rounded-xl text-sm font-medium transition-all duration-200 text-left
                  ${
                    isActive
                      ? "bg-gradient-to-r from-violet-600/30 via-blue-600/25 to-cyan-500/10 border-l-2 border-cyan-400 text-white font-semibold shadow-[0_0_20px_rgba(6,182,212,0.15)] ring-1 ring-white/10"
                      : "text-slate-300 hover:bg-white/[0.06] hover:text-cyan-200"
                  }
                  ${
                    isMobileOpen
                      ? "px-3 py-2.5 gap-3"
                      : isCollapsed
                      ? "justify-center p-2.5"
                      : "justify-center lg:justify-start p-2.5 lg:px-3 lg:py-2.5 lg:gap-3"
                  }
                `}
                aria-current={isActive ? "page" : undefined}
              >
                <Icon
                  className={`w-5 h-5 shrink-0 transition-colors ${
                    isActive ? "text-cyan-300 drop-shadow-[0_0_8px_rgba(6,182,212,0.5)]" : "text-slate-400"
                  }`}
                  aria-hidden="true"
                />
                <span
                  className={`whitespace-nowrap overflow-hidden text-ellipsis ${
                    isMobileOpen
                      ? "inline"
                      : isCollapsed
                      ? "hidden"
                      : "hidden lg:inline"
                  }`}
                >
                  {item.label}
                </span>
              </button>
            );
          })}
        </nav>

        {/* Sidebar Footer: BCA Prototype tag + Collapse Toggle (Desktop) */}
        <div className="p-2.5 border-t border-white/[0.07] shrink-0 space-y-2 bg-white/[0.01]">
          <div
            className={`px-2 py-1.5 rounded-lg bg-gradient-to-r from-violet-950/40 via-slate-900/60 to-cyan-950/40 border border-violet-500/30 text-center shadow-[0_0_12px_rgba(139,92,246,0.12)] ${
              isMobileOpen
                ? "block"
                : isCollapsed
                ? "hidden"
                : "hidden lg:block"
            }`}
          >
            <span className="text-[11px] font-semibold text-cyan-300 font-mono tracking-wider uppercase">
              BCA Prototype
            </span>
          </div>

          {/* Desktop Collapse Toggle (visible on wide screens) */}
          <button
            onClick={() => setIsCollapsed(!isCollapsed)}
            className="hidden lg:flex w-full items-center justify-center p-2 rounded-xl text-slate-400 hover:text-white hover:bg-white/[0.06] transition-colors"
            aria-label={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {isCollapsed ? (
              <ChevronRight className="w-4 h-4 text-cyan-400" />
            ) : (
              <div className="flex items-center gap-2 text-xs">
                <ChevronLeft className="w-4 h-4 text-cyan-400" />
                <span>Collapse menu</span>
              </div>
            )}
          </button>
        </div>
      </aside>
    </>
  );
};
