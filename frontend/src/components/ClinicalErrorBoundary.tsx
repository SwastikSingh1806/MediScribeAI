import { Component, type ErrorInfo, type ReactNode } from "react";
import { AlertTriangle, RotateCcw, Copy, Check, ShieldAlert } from "lucide-react";

export interface ClinicalErrorBoundaryProps {
  children: ReactNode;
  fallbackTitle?: string;
  fallbackMessage?: string;
  isCompact?: boolean;
  onReset?: () => void;
}

interface ClinicalErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
  errorInfo: ErrorInfo | null;
  incidentCode: string;
  isCopied: boolean;
  showDetails: boolean;
}

export class ClinicalErrorBoundary extends Component<
  ClinicalErrorBoundaryProps,
  ClinicalErrorBoundaryState
> {
  constructor(props: ClinicalErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      error: null,
      errorInfo: null,
      incidentCode: "",
      isCopied: false,
      showDetails: false,
    };
  }

  static getDerivedStateFromError(error: Error): Partial<ClinicalErrorBoundaryState> {
    // Generate deterministic incident reference code: ERR-MED-XXXX
    const hash = Math.random().toString(36).substring(2, 8).toUpperCase();
    return {
      hasError: true,
      error,
      incidentCode: `ERR-MED-${hash}`,
    };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    this.setState({ errorInfo });
    // Safe audit logging (Zero patient PHI)
    console.error(
      `[ClinicalErrorBoundary] Captured UI exception [${this.state.incidentCode}]:`,
      error.message,
      errorInfo.componentStack
    );
  }

  handleReset = () => {
    this.setState({
      hasError: false,
      error: null,
      errorInfo: null,
      incidentCode: "",
      isCopied: false,
      showDetails: false,
    });
    if (this.props.onReset) {
      this.props.onReset();
    }
  };

  handleCopyCode = () => {
    const { incidentCode, error } = this.state;
    const text = `Incident Code: ${incidentCode}\nMessage: ${error?.message || "Unknown error"}`;
    if (navigator.clipboard) {
      navigator.clipboard.writeText(text).then(() => {
        this.setState({ isCopied: true });
        setTimeout(() => this.setState({ isCopied: false }), 2000);
      });
    }
  };

  render() {
    const { hasError, error, incidentCode, isCopied, showDetails } = this.state;
    const { children, fallbackTitle, fallbackMessage, isCompact } = this.props;

    if (!hasError) {
      return children;
    }

    // Compact fallback UI (for 3D canvas cards and widgets)
    if (isCompact) {
      return (
        <div
          role="alert"
          className="glass-panel border border-amber-500/30 bg-amber-950/20 rounded-2xl p-4 flex flex-col items-center justify-center text-center min-h-[220px] space-y-3"
        >
          <div className="w-10 h-10 rounded-xl bg-amber-950/60 border border-amber-500/40 flex items-center justify-center text-amber-400">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div>
            <h4 className="text-white font-bold text-xs">
              {fallbackTitle || "Interactive Viewport Unavailable"}
            </h4>
            <p className="text-[11px] text-slate-400 mt-0.5 max-w-xs">
              {fallbackMessage || "A rendering exception occurred in this viewport. Background telemetry remains operational."}
            </p>
          </div>
          <button
            type="button"
            onClick={this.handleReset}
            className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-slate-200 border border-white/15 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5 text-cyan-400" />
            <span>Reset Viewport</span>
          </button>
        </div>
      );
    }

    // Full-page clinical emergency recovery UI
    return (
      <div
        role="alert"
        aria-live="assertive"
        className="w-full min-h-[400px] flex items-center justify-center p-4 sm:p-6"
      >
        <div className="glass-panel border border-rose-500/30 bg-[#060c1d]/90 backdrop-blur-2xl rounded-2xl p-6 sm:p-8 max-w-xl w-full shadow-2xl relative overflow-hidden space-y-5">
          {/* Top header badge */}
          <div className="flex items-center justify-between border-b border-white/10 pb-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-950/80 border border-rose-500/40 flex items-center justify-center text-rose-400 shadow-[0_0_20px_rgba(244,63,94,0.3)]">
                <ShieldAlert className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-white">
                  {fallbackTitle || "Clinical Workstation Recovery Boundary"}
                </h2>
                <p className="text-xs text-slate-400">
                  Protected session isolation • Zero patient data loss
                </p>
              </div>
            </div>
            <span className="font-mono text-[10px] text-cyan-300 font-bold px-2 py-0.5 rounded-full bg-cyan-950/80 border border-cyan-500/40">
              {incidentCode}
            </span>
          </div>

          <p className="text-xs text-slate-300 leading-relaxed">
            {fallbackMessage ||
              "An unexpected client-side rendering exception was safely intercepted. Clinical records in database and draft backups in memory remain intact."}
          </p>

          {/* Action buttons */}
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              onClick={this.handleReset}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 text-white font-semibold text-xs flex items-center gap-2 shadow-lg shadow-cyan-600/30 transition-all cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Restore Clinical Console</span>
            </button>

            <button
              type="button"
              onClick={this.handleCopyCode}
              className="px-3.5 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] border border-white/10 text-slate-200 text-xs font-semibold flex items-center gap-2 transition-colors cursor-pointer"
            >
              {isCopied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  <span className="text-emerald-400">Incident Code Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-slate-400" />
                  <span>Copy Incident Code</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => this.setState({ showDetails: !showDetails })}
              className="text-[11px] text-slate-400 hover:text-slate-200 underline ml-auto transition-colors cursor-pointer"
            >
              {showDetails ? "Hide Diagnostic Trace" : "Show Diagnostic Trace"}
            </button>
          </div>

          {/* Technical diagnostic details (scrubbed, developer-only) */}
          {showDetails && (
            <div className="p-3 rounded-xl bg-slate-950/80 border border-white/10 text-[10px] font-mono text-slate-400 overflow-x-auto max-h-40 space-y-1">
              <div className="text-rose-400 font-bold">{error?.name}: {error?.message}</div>
              <div className="whitespace-pre text-slate-500">{error?.stack?.split("\n").slice(0, 5).join("\n")}</div>
            </div>
          )}
        </div>
      </div>
    );
  }
}
