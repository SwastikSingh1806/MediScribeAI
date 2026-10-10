import React, { useState } from "react";
import { AuthProvider, useAuth } from "./store/authContext";
import { ToastContainer } from "./components/Toast";
import { Navbar, type NavTab } from "./components/Navbar";
import { LoginPage } from "./pages/LoginPage";
import { DashboardPage } from "./pages/DashboardPage";
import { ConsultationRoomPage } from "./pages/ConsultationRoomPage";
import { PatientSearchPage } from "./pages/PatientSearchPage";
import { DocumentOCRPage } from "./pages/DocumentOCRPage";
import { AnalyticsPage } from "./pages/AnalyticsPage";

const MainLayout: React.FC = () => {
  const { user, isLoading } = useAuth();
  const [activeTab, setActiveTab] = useState<NavTab>("dashboard");

  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center">
        <div className="text-center">
          <div className="w-10 h-10 border-3 border-sky-500/30 border-t-sky-500 rounded-full animate-spin mx-auto mb-3" />
          <p className="text-xs text-slate-400">Initializing Clinical Console...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <ToastContainer />
        <LoginPage />
      </>
    );
  }

  return (
    <div className="min-h-screen bg-[#090d16] text-slate-100 flex flex-col font-sans">
      <ToastContainer />
      <Navbar activeTab={activeTab} setActiveTab={setActiveTab} />

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {activeTab === "dashboard" && (
          <DashboardPage onSelectPatientTab={() => setActiveTab("patients")} />
        )}
        {activeTab === "consultation" && <ConsultationRoomPage />}
        {activeTab === "patients" && <PatientSearchPage />}
        {activeTab === "ocr" && <DocumentOCRPage />}
        {activeTab === "analytics" && <AnalyticsPage />}
      </main>

      <footer className="border-t border-slate-800/80 bg-slate-950 py-4 px-6 text-center text-xs text-slate-500">
        MediScribe AI • BCA College Healthcare Prototype • All Patient Records Synthetic • Confidential Doctor Console
      </footer>
    </div>
  );
};

export default function App() {
  return (
    <AuthProvider>
      <MainLayout />
    </AuthProvider>
  );
}
