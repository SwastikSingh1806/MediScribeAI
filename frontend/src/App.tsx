import React, { useState, useEffect, useCallback } from "react";
import { AuthProvider, useAuth } from "./store/authContext";
import { ThemeProvider } from "./store/themeContext";
import { ToastContainer } from "./components/Toast";
import { Sidebar, type NavTab } from "./components/Sidebar";
import { TopBar } from "./components/TopBar";
import { NewConsultationModal } from "./components/NewConsultationModal";
import { LoginPage } from "./pages/LoginPage";
import { RoleSelectionPage } from "./pages/RoleSelectionPage";
import { PatientLoginPage } from "./pages/PatientLoginPage";
import { AdminDashboardPage } from "./pages/AdminDashboardPage";
import { DashboardPage } from "./pages/DashboardPage";
import { ConsultationRoomPage } from "./pages/ConsultationRoomPage";
import { PatientSearchPage } from "./pages/PatientSearchPage";
import { DocumentOCRPage } from "./pages/DocumentOCRPage";
import { AnalyticsPage } from "./pages/AnalyticsPage";
import { SettingsPage } from "./pages/SettingsPage";
import { MedicalAgentPage } from "./pages/MedicalAgentPage";
import { PatientPortalPage } from "./pages/PatientPortalPage";
import { AnimatePresence, motion } from "framer-motion";
import { ClinicalErrorBoundary } from "./components/ClinicalErrorBoundary";

function normalizePath(path: string): string {
  if (!path || path === "/") return "/";
  return path.replace(/\/+$/, "") || "/";
}

function hasPatientSession(): boolean {
  return Boolean(
    localStorage.getItem("mediscribe_patient_token") ||
      sessionStorage.getItem("mediscribe_patient_token")
  );
}

function getStaffDashboardPath(role?: string): string {
  return role === "admin" ? "/admin/dashboard" : "/doctor/dashboard";
}

const MainLayout: React.FC = () => {

  const { user, isLoading } = useAuth();
  const [pathname, setPathname] = useState<string>(() =>
    normalizePath(window.location.pathname)
  );
  const [activeTab, setActiveTab] = useState<NavTab>("dashboard");
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [isNewConsultationOpen, setIsNewConsultationOpen] = useState(false);

  const navigate = useCallback((nextPath: string, replace = false) => {
    const clean = normalizePath(nextPath);
    if (window.location.pathname !== clean) {
      if (replace) {
        window.history.replaceState({}, "", clean);
      } else {
        window.history.pushState({}, "", clean);
      }
    }
    setPathname(clean);
  }, []);

  useEffect(() => {
    const handlePopState = () => {
      setPathname(normalizePath(window.location.pathname));
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  // Protected route guards & role-based redirects
  useEffect(() => {
    if (isLoading) return;

    const patientSignedIn = !user && hasPatientSession();

    if (user) {
      const home = getStaffDashboardPath(user.role);
      const authRoutes = ["/login", "/doctor/login", "/admin/login", "/patient/login", "/patient/register", "/patient/dashboard"];
      if (authRoutes.includes(pathname)) {
        queueMicrotask(() => navigate(home, true));
        return;
      }
      // Enforce role isolation between doctor and admin dashboards
      if (user.role === "doctor" && pathname === "/admin/dashboard") {
        queueMicrotask(() => navigate("/doctor/dashboard", true));
        return;
      }
      if (user.role === "admin" && pathname === "/doctor/dashboard") {
        queueMicrotask(() => navigate("/admin/dashboard", true));
        return;
      }
      return;
    }

    if (patientSignedIn) {
      // Authenticated patients can only access /patient/dashboard
      if (pathname !== "/patient/dashboard") {
        queueMicrotask(() => navigate("/patient/dashboard", true));
      }
      return;
    }

    // Unauthenticated users hitting protected dashboards go to the matching login page
    if (pathname === "/doctor/dashboard") {
      queueMicrotask(() => navigate("/doctor/login", true));
    } else if (pathname === "/admin/dashboard") {
      queueMicrotask(() => navigate("/admin/login", true));
    } else if (pathname === "/patient/dashboard") {
      queueMicrotask(() => navigate("/patient/login", true));
    }
  }, [user, isLoading, pathname, navigate]);

  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center">
        <div className="text-center">
          <div className="w-10 h-10 border-2 border-blue-500/30 border-t-blue-500 rounded-full animate-spin mx-auto mb-3" />
          <p className="text-xs text-slate-400">Initializing MediScribe AI Console...</p>
        </div>
      </div>
    );
  }

  // Dedicated unauthenticated portal & patient routes
  if (!user) {
    const redirectAfterStaffLogin = (loggedInUser?: { role?: string }) => {
      navigate(getStaffDashboardPath(loggedInUser?.role), true);
    };

    if (pathname === "/login") {
      return (
        <>
          <ToastContainer />
          <RoleSelectionPage onNavigate={(p) => navigate(p)} />
        </>
      );
    }
    if (pathname === "/doctor/login") {
      return (
        <>
          <ToastContainer />
          <LoginPage
            key="doctor-login"
            portalMode="doctor"
            onBack={() => navigate("/login")}
            onAuthenticated={redirectAfterStaffLogin}
          />
        </>
      );
    }
    if (pathname === "/admin/login") {
      return (
        <>
          <ToastContainer />
          <LoginPage
            key="admin-login"
            portalMode="admin"
            onBack={() => navigate("/login")}
            onAuthenticated={redirectAfterStaffLogin}
          />
        </>
      );
    }
    if (pathname === "/patient/login" || pathname === "/patient/register" || pathname === "/patient/dashboard") {
      const initialMode = pathname === "/patient/register" ? "register" : "password";
      return (
        <>
          <ToastContainer />
          <PatientLoginPage
            key={initialMode}
            initialAuthMode={initialMode}
            onAuthModeChange={(mode) => {
              if (!hasPatientSession()) {
                navigate(mode === "register" ? "/patient/register" : "/patient/login", true);
              }
            }}
            onBack={() => navigate("/login")}
            onAuthenticated={() => navigate("/patient/dashboard", true)}
            onSignOut={() => navigate("/patient/login", true)}
          />
        </>
      );
    }
    return (
      <>
        <ToastContainer />
        <LoginPage
          key="default-login"
          onOpenRoleSelect={() => navigate("/login")}
          onAuthenticated={redirectAfterStaffLogin}
        />
      </>
    );
  }

  // Dedicated Administrator Dashboard route (strictly admin role)
  if (user.role === "admin" && pathname === "/admin/dashboard") {
    return (
      <>
        <ToastContainer />
        <AdminDashboardPage
          onOpenClinicalConsole={() => navigate("/")}
          onLogout={() => navigate("/login", true)}
        />
      </>
    );
  }

  const handleConsultationCreated = () => {
    setActiveTab("consultation");
  };

  return (
    <div className="relative h-[100dvh] w-full bg-[#030712] text-slate-100 flex overflow-hidden font-sans antialiased selection:bg-violet-600/30 selection:text-cyan-200">
      {/* Ambient Lighting & High-Tech Medical Matrix Depth */}
      <div className="fixed inset-0 bg-tech-grid opacity-30 pointer-events-none z-0" aria-hidden="true" />
      <div className="fixed -top-48 -left-48 w-[600px] h-[600px] rounded-full bg-violet-600/12 blur-[140px] pointer-events-none z-0 animate-pulse-subtle" aria-hidden="true" />
      <div className="fixed top-1/3 -right-48 w-[500px] h-[500px] rounded-full bg-blue-600/10 blur-[130px] pointer-events-none z-0" aria-hidden="true" />
      <div className="fixed -bottom-48 left-1/4 w-[650px] h-[650px] rounded-full bg-cyan-500/10 blur-[150px] pointer-events-none z-0" aria-hidden="true" />

      <ToastContainer />

      {/* Part 2: Collapsible Left Sidebar with Translucent Glass */}
      <Sidebar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        isCollapsed={isSidebarCollapsed}
        setIsCollapsed={setIsSidebarCollapsed}
        isMobileOpen={isMobileSidebarOpen}
        setIsMobileOpen={setIsMobileSidebarOpen}
      />

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden relative z-10">
        {/* Part 2: Top Bar with Global Search, Slim Notice, and Profile Menu */}
        <TopBar
          onOpenMobileSidebar={() => setIsMobileSidebarOpen(true)}
          onSelectPatient={(_p) => {
            setActiveTab("patients");
          }}
          onNavigateToTab={(tab) => setActiveTab(tab)}
        />

        {/* Dynamic Page Views: Single scrolling main container with 100dvh boundary */}
        <main
          className={`flex-1 overflow-y-auto overflow-x-hidden ${
            activeTab === "consultation"
              ? "p-2 sm:p-4 lg:p-6 max-w-full w-full"
              : "p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto"
          }`}
          style={{ scrollPaddingTop: "4.5rem" }}
        >
          <ClinicalErrorBoundary
            fallbackTitle="Clinical Module Interrupted"
            fallbackMessage="The active clinical module encountered an unexpected runtime exception. Click below to recover the consultation view safely."
            onReset={() => setActiveTab("dashboard")}
          >
            <AnimatePresence mode="wait">
              <motion.div
                key={activeTab}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.16, ease: "easeOut" }}
                className="w-full"
              >
                {activeTab === "dashboard" && (
                  <DashboardPage
                    onSelectPatientTab={() => setActiveTab("patients")}
                    onOpenNewConsultation={() => setIsNewConsultationOpen(true)}
                    onNavigateToConsultationRoom={(_encId) => setActiveTab("consultation")}
                  />
                )}

                {activeTab === "consultation" && <ConsultationRoomPage />}
                {activeTab === "medical_agent" && <MedicalAgentPage />}
                {activeTab === "patients" && (
                  <PatientSearchPage
                    onStartConsultation={(_patId) => {
                      setActiveTab("consultation");
                    }}
                  />
                )}
                {activeTab === "ocr" && <DocumentOCRPage onNavigateToAgent={() => setActiveTab("medical_agent")} />}
                {activeTab === "analytics" && <AnalyticsPage />}
                {activeTab === "patient_portal" && <PatientPortalPage />}
                {activeTab === "settings" && <SettingsPage />}
              </motion.div>
            </AnimatePresence>
          </ClinicalErrorBoundary>
        </main>
      </div>

      {/* New Consultation Flow Modal */}
      <NewConsultationModal
        isOpen={isNewConsultationOpen}
        onClose={() => setIsNewConsultationOpen(false)}
        onSuccess={handleConsultationCreated}
      />
    </div>
  );
};

export default function App() {
  return (
    <ClinicalErrorBoundary>
      <ThemeProvider>
        <AuthProvider>
          <MainLayout />
        </AuthProvider>
      </ThemeProvider>
    </ClinicalErrorBoundary>
  );
}
