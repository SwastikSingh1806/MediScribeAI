import React, { useState } from "react";
import { Edit3, Save, X, CheckCircle2, AlertTriangle } from "lucide-react";
import type { ClinicalNote } from "../api/client";

export interface StructuredNoteFields {
  chief_complaint: string;
  history_of_present_illness: string;
  medical_history: string;
  examination_findings: string;
  assessment: string;
  treatment_plan: string;
  follow_up: string;
}

const NOTE_SECTIONS: Array<{
  key: keyof StructuredNoteFields;
  label: string;
  placeholder: string;
  rows: number;
}> = [
  { key: "chief_complaint", label: "Chief complaint", placeholder: "Primary reason for visit...", rows: 2 },
  { key: "history_of_present_illness", label: "Symptoms", placeholder: "Symptom onset, duration, severity, and context...", rows: 3 },
  { key: "medical_history", label: "Medical history", placeholder: "Relevant past medical/surgical history...", rows: 2 },
  { key: "examination_findings", label: "Examination", placeholder: "Vitals and physical examination findings...", rows: 2 },
  { key: "assessment", label: "Assessment", placeholder: "Clinical impression and working diagnosis...", rows: 2 },
  { key: "treatment_plan", label: "Treatment plan", placeholder: "Medications, investigations, and counseling...", rows: 3 },
  { key: "follow_up", label: "Follow-up", placeholder: "Return timeframe, warning signs, and monitoring...", rows: 2 },
];

interface StructuredNoteEditorProps {
  note: ClinicalNote;
  onSave: (updates: Partial<ClinicalNote>) => Promise<void>;
}

export const StructuredNoteEditor: React.FC<StructuredNoteEditorProps> = ({ note, onSave }) => {
  const [isEditing, setIsEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [form, setForm] = useState<StructuredNoteFields>({
    chief_complaint: "",
    history_of_present_illness: "",
    medical_history: "",
    examination_findings: "",
    assessment: "",
    treatment_plan: "",
    follow_up: "",
  });

  const startEditing = () => {
    setForm({
      chief_complaint: note.chief_complaint || "",
      history_of_present_illness: note.history_of_present_illness || "",
      medical_history: note.medical_history || "",
      examination_findings: note.examination_findings || "",
      assessment: note.assessment || "",
      treatment_plan: note.treatment_plan || "",
      follow_up: note.follow_up || "",
    });
    setError(null);
    setSavedMsg(null);
    setIsEditing(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setError(null);
    setSavedMsg(null);
    try {
      await onSave({
        chief_complaint: form.chief_complaint.trim(),
        history_of_present_illness: form.history_of_present_illness.trim(),
        medical_history: form.medical_history.trim(),
        examination_findings: form.examination_findings.trim(),
        assessment: form.assessment.trim(),
        treatment_plan: form.treatment_plan.trim(),
        follow_up: form.follow_up.trim(),
      });
      setIsEditing(false);
      setSavedMsg(
        note.status === "approved"
          ? `Saved amendment as new draft v${note.version + 1} (original v${note.version} remains locked).`
          : `Saved clinical note draft v${note.version}.`
      );
    } catch (err: any) {
      setError(err?.message || "Failed to save clinical note edits.");
    } finally {
      setIsSaving(false);
    }
  };

  if (!isEditing) {
    return (
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] text-slate-400">
            Structured into 7 sections: Chief complaint, Symptoms, Medical history, Examination, Assessment, Treatment plan & Follow-up.
          </span>
          <button
            id="btn-edit-structured-note"
            type="button"
            onClick={startEditing}
            className="px-3 py-1.5 rounded-lg bg-sky-950/70 hover:bg-sky-900 border border-sky-700/70 text-sky-200 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Edit3 className="w-3.5 h-3.5" />
            <span>{note.status === "approved" ? `Amend Note (creates v${note.version + 1})` : "Edit & Save Note"}</span>
          </button>
        </div>
        {savedMsg && (
          <div className="p-2 rounded-lg bg-emerald-950/50 border border-emerald-700/50 text-emerald-200 text-[11px] flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            <span>{savedMsg}</span>
          </div>
        )}
      </div>
    );
  }

  return (
    <form
      onSubmit={handleSave}
      className="rounded-xl bg-slate-950 border border-sky-700/60 p-3.5 space-y-3 text-xs"
    >
      <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-2">
        <div className="font-semibold text-sky-200 flex items-center gap-1.5">
          <Edit3 className="w-3.5 h-3.5" />
          <span>
            {note.status === "approved"
              ? `Create Amendment Draft (v${note.version + 1})`
              : `Edit Clinical Note Draft (v${note.version})`}
          </span>
        </div>
        <button
          type="button"
          onClick={() => setIsEditing(false)}
          className="text-slate-400 hover:text-white p-1 rounded cursor-pointer"
          aria-label="Cancel note editing"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {note.status === "approved" && (
        <p className="text-[11px] text-amber-300 bg-amber-950/40 border border-amber-800/60 rounded-lg p-2">
          Approved note v{note.version} is immutable. Saving creates a new editable draft v{note.version + 1} that requires doctor approval.
        </p>
      )}

      {error && (
        <div className="p-2 rounded-lg bg-red-950/60 border border-red-700/60 text-red-200 text-[11px] flex items-center gap-1.5">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="space-y-2.5">
        {NOTE_SECTIONS.map((sec) => (
          <label key={sec.key} className="block space-y-1">
            <span className="text-[11px] font-semibold text-slate-300">{sec.label}</span>
            <textarea
              rows={sec.rows}
              value={form[sec.key]}
              onChange={(e) => setForm((prev) => ({ ...prev, [sec.key]: e.target.value }))}
              placeholder={sec.placeholder}
              className="w-full rounded-lg bg-slate-900 border border-slate-700 focus:border-sky-500 focus:outline-none px-2.5 py-1.5 text-xs text-slate-100 leading-relaxed"
            />
          </label>
        ))}
      </div>

      <div className="flex items-center justify-end gap-2 pt-1">
        <button
          type="button"
          onClick={() => setIsEditing(false)}
          className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold cursor-pointer"
        >
          Cancel
        </button>
        <button
          id="btn-save-structured-note"
          type="submit"
          disabled={isSaving}
          className="px-3.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white font-semibold flex items-center gap-1.5 cursor-pointer"
        >
          <Save className="w-3.5 h-3.5" />
          <span>{isSaving ? "Saving..." : note.status === "approved" ? `Save Amendment v${note.version + 1}` : "Save Note Draft"}</span>
        </button>
      </div>
    </form>
  );
};
