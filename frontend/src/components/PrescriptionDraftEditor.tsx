import React, { useState } from "react";
import { AlertTriangle, Edit3, Save, X, ShieldAlert, FilePlus2 } from "lucide-react";
import type { Prescription, PrescriptionItem } from "../api/client";

interface PrescriptionDraftToolbarProps {
  noteApproved: boolean;
  onDraftFromNote: () => Promise<void>;
  isDrafting: boolean;
}

export const PrescriptionDraftToolbar: React.FC<PrescriptionDraftToolbarProps> = ({
  noteApproved,
  onDraftFromNote,
  isDrafting,
}) => (
  <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-950 border border-slate-800 text-[11px]">
    <span className="text-slate-400">
      AI only drafts prescriptions — <strong className="text-slate-200">never automatically issued</strong>.
    </span>
    <button
      id="btn-draft-rx-from-note"
      type="button"
      disabled={!noteApproved || isDrafting}
      onClick={onDraftFromNote}
      title={
        noteApproved
          ? "Generate a draft prescription from the approved consultation note"
          : "Approve the clinical note first before drafting a prescription"
      }
      className="px-3 py-1.5 rounded-lg bg-sky-950 hover:bg-sky-900 disabled:opacity-50 disabled:cursor-not-allowed border border-sky-700/70 text-sky-200 font-semibold flex items-center gap-1.5 cursor-pointer"
    >
      <FilePlus2 className="w-3.5 h-3.5" />
      <span>{isDrafting ? "Drafting..." : "Draft Rx from Approved Note"}</span>
    </button>
  </div>
);

interface PrescriptionSafetyWarningsProps {
  prescription: Prescription;
}

export const PrescriptionSafetyWarnings: React.FC<PrescriptionSafetyWarningsProps> = ({
  prescription,
}) => {
  const blocking = prescription.blocking_warnings || [];
  const nonBlocking = prescription.non_blocking_warnings || [];
  if (blocking.length === 0 && nonBlocking.length === 0) return null;

  return (
    <div className="space-y-2">
      {blocking.length > 0 && (
        <div className="p-2.5 rounded-lg bg-red-950/60 border border-red-600/60 space-y-1 text-[11px] text-red-200">
          <div className="font-bold flex items-center gap-1.5 text-red-300">
            <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
            <span>Blocking Allergy / Safety Warnings ({blocking.length})</span>
          </div>
          <ul className="list-disc pl-4 space-y-0.5">
            {blocking.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </div>
      )}
      {nonBlocking.length > 0 && (
        <div className="p-2.5 rounded-lg bg-amber-950/40 border border-amber-700/50 space-y-1 text-[11px] text-amber-200">
          <div className="font-bold flex items-center gap-1.5 text-amber-300">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>Missing / Advisory Checks ({nonBlocking.length})</span>
          </div>
          <ul className="list-disc pl-4 space-y-0.5">
            {nonBlocking.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};

interface EditablePrescriptionItemCardProps {
  item: PrescriptionItem;
  canEdit: boolean;
  onSaveItem: (itemId: string, updates: Partial<PrescriptionItem>) => Promise<void>;
  renderCitations?: React.ReactNode;
}

export const EditablePrescriptionItemCard: React.FC<EditablePrescriptionItemCardProps> = ({
  item,
  canEdit,
  onSaveItem,
  renderCitations,
}) => {
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [form, setForm] = useState({
    medicine_name: item.medicine_name || "",
    dose: item.dose || "",
    route: item.route || "oral",
    frequency: item.frequency || "",
    duration: item.duration || "",
    instructions: item.instructions || "",
  });

  const missingLabels: string[] = [];
  if (!item.dose) missingLabels.push("Dosage");
  if (!item.frequency) missingLabels.push("Frequency");
  if (!item.duration) missingLabels.push("Duration");

  const startEdit = () => {
    setForm({
      medicine_name: item.medicine_name || "",
      dose: item.dose || "",
      route: item.route || "oral",
      frequency: item.frequency || "",
      duration: item.duration || "",
      instructions: item.instructions || "",
    });
    setErr(null);
    setEditing(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErr(null);
    try {
      await onSaveItem(item.id, {
        medicine_name: form.medicine_name.trim(),
        dose: form.dose.trim(),
        route: form.route.trim(),
        frequency: form.frequency.trim(),
        duration: form.duration.trim(),
        instructions: form.instructions.trim(),
      });
      setEditing(false);
    } catch (error: any) {
      setErr(error?.message || "Failed to update prescription item.");
    } finally {
      setSaving(false);
    }
  };

  if (editing) {
    return (
      <form
        onSubmit={handleSave}
        className="p-3 rounded-lg bg-slate-900 border border-sky-700/70 space-y-2 text-xs"
      >
        <div className="flex items-center justify-between">
          <span className="font-semibold text-sky-300">Edit Medicine Order</span>
          <button type="button" onClick={() => setEditing(false)} className="text-slate-400 hover:text-white cursor-pointer" aria-label="Cancel medicine edit">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
        {err && <div className="text-[11px] text-red-300">{err}</div>}
        <div className="grid grid-cols-2 gap-2">
          <input
            type="text"
            required
            placeholder="Medicine name"
            value={form.medicine_name}
            onChange={(e) => setForm((p) => ({ ...p, medicine_name: e.target.value }))}
            className="col-span-2 bg-slate-950 border border-slate-700 rounded px-2 py-1 text-white"
          />
          <input
            type="text"
            placeholder="Dosage (e.g. 500 mg)"
            value={form.dose}
            onChange={(e) => setForm((p) => ({ ...p, dose: e.target.value }))}
            className="bg-slate-950 border border-slate-700 rounded px-2 py-1 text-white"
          />
          <input
            type="text"
            placeholder="Route (e.g. oral)"
            value={form.route}
            onChange={(e) => setForm((p) => ({ ...p, route: e.target.value }))}
            className="bg-slate-950 border border-slate-700 rounded px-2 py-1 text-white"
          />
          <input
            type="text"
            placeholder="Frequency (e.g. twice daily)"
            value={form.frequency}
            onChange={(e) => setForm((p) => ({ ...p, frequency: e.target.value }))}
            className="bg-slate-950 border border-slate-700 rounded px-2 py-1 text-white"
          />
          <input
            type="text"
            placeholder="Duration (e.g. 5 days)"
            value={form.duration}
            onChange={(e) => setForm((p) => ({ ...p, duration: e.target.value }))}
            className="bg-slate-950 border border-slate-700 rounded px-2 py-1 text-white"
          />
          <input
            type="text"
            placeholder="Instructions"
            value={form.instructions}
            onChange={(e) => setForm((p) => ({ ...p, instructions: e.target.value }))}
            className="col-span-2 bg-slate-950 border border-slate-700 rounded px-2 py-1 text-white"
          />
        </div>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={() => setEditing(false)} className="px-2.5 py-1 rounded bg-slate-800 text-slate-300 cursor-pointer">
            Cancel
          </button>
          <button type="submit" disabled={saving} className="px-3 py-1 rounded bg-sky-600 hover:bg-sky-500 text-white font-semibold flex items-center gap-1 cursor-pointer">
            <Save className="w-3 h-3" /> {saving ? "Saving..." : "Save"}
          </button>
        </div>
      </form>
    );
  }

  return (
    <div
      className={`p-2.5 rounded-lg bg-slate-900 border text-xs space-y-1 ${
        missingLabels.length > 0 || item.is_ambiguous
          ? "border-amber-700/70"
          : "border-slate-800"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold text-white">{item.medicine_name}</span>
        <div className="flex items-center gap-2">
          <span className="text-slate-400 font-mono">
            {item.dose || "Dose missing"} • {item.route || "Oral"}
          </span>
          {canEdit && (
            <button
              type="button"
              onClick={startEdit}
              className="px-2 py-0.5 rounded bg-sky-950/70 hover:bg-sky-900 border border-sky-800 text-sky-300 text-[10px] font-semibold flex items-center gap-1 cursor-pointer"
            >
              <Edit3 className="w-3 h-3" /> Edit
            </button>
          )}
        </div>
      </div>
      <div className="text-slate-400">
        Frequency: <span className={item.frequency ? "text-slate-200" : "text-amber-300 font-semibold"}>{item.frequency || "Missing"}</span> • Duration:{" "}
        <span className={item.duration ? "text-slate-200" : "text-amber-300 font-semibold"}>{item.duration || "Missing"}</span>
      </div>
      {item.instructions && (
        <p className="text-[11px] text-slate-500">{item.instructions}</p>
      )}
      {missingLabels.length > 0 && (
        <div className="text-[10px] text-amber-300 font-semibold flex items-center gap-1">
          <AlertTriangle className="w-3 h-3 shrink-0" />
          <span>Missing required info: {missingLabels.join(", ")}</span>
        </div>
      )}
      {item.is_ambiguous && (
        <div className="text-[10px] text-amber-300 flex items-center gap-1">
          <AlertTriangle className="w-3 h-3 shrink-0" />
          <span>
            Possible look-alike/sound-alike conflict
            {item.candidate_medicines && item.candidate_medicines.length > 0
              ? ` (verify: ${item.candidate_medicines.join(", ")})`
              : ""}
          </span>
        </div>
      )}
      {renderCitations}
    </div>
  );
};
