"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { PLANNED_ROW, type BoardRow } from "../layout";
import type { BoardJob, JobPatch, JobStatus, JobTemplateOption, NewJob } from "../types";

/**
 * One job, opened from the board, or a new one: the Planner's JobDrawer and
 * CreateJobModal cut down to what every team's tool shares. Whatever only one
 * tool has (Grounds' plots and trials, a lab's samples) goes in `extras`.
 */

export type PanelTarget =
  | { kind: "edit"; job: BoardJob }
  | { kind: "new"; assigneeId: string | null; date: string | null };

export interface JobPanelProps {
  target: PanelTarget;
  rows: BoardRow[];
  templates?: JobTemplateOption[];
  /** Nothing can be changed (the admins' all-teams view, or not your job). */
  readOnly: boolean;
  /** Why it is read-only, when there is a reason worth saying (another team's job). */
  lockedReason?: string;
  canEditRow: (rowId: string) => boolean;
  canDelete: boolean;
  extras?: ReactNode;
  /** Below the job's fields: its attachments (v0.7.0). */
  below?: ReactNode;
  onSave(input: JobPatch | Omit<NewJob, "team">): Promise<boolean>;
  onDelete?(): Promise<boolean>;
  onClose(): void;
}

const STATUSES: JobStatus[] = ["Scheduled", "In Progress", "Completed", "Cancelled"];

interface Form {
  templateId: string;
  label: string;
  assigneeId: string;
  date: string;
  status: JobStatus;
  hours: string;
  notes: string;
}

function initial(t: PanelTarget): Form {
  if (t.kind === "new") {
    return { templateId: "", label: "", assigneeId: t.assigneeId ?? PLANNED_ROW, date: t.date ?? "", status: "Scheduled", hours: "", notes: "" };
  }
  const j = t.job;
  return {
    templateId: j.templateId ?? "",
    label: j.templateId ? "" : j.label,
    assigneeId: j.assigneeId ?? PLANNED_ROW,
    date: j.date ?? "",
    status: j.status,
    hours: j.hours == null ? "" : String(j.hours),
    notes: j.notes ?? "",
  };
}

/** The form as the store's fields. */
function fields(f: Form) {
  const hours = f.hours.trim() === "" ? null : Number(f.hours);
  return {
    templateId: f.templateId || null,
    label: f.templateId ? undefined : f.label.trim(),
    assigneeId: f.assigneeId === PLANNED_ROW ? null : f.assigneeId,
    date: f.date || null,
    status: f.status,
    hours: hours != null && Number.isFinite(hours) ? hours : null,
    notes: f.notes,
  };
}

/** Only what changed, so a save never rewrites a field someone else just changed. */
export function diff(before: Form, after: Form): JobPatch {
  const a = fields(before);
  const b = fields(after);
  const out: JobPatch = {};
  if (a.templateId !== b.templateId) out.templateId = b.templateId;
  if (b.label !== undefined && (a.label !== b.label || a.templateId !== b.templateId)) out.label = b.label;
  if (a.assigneeId !== b.assigneeId) out.assigneeId = b.assigneeId;
  if (a.date !== b.date) out.date = b.date;
  if (a.status !== b.status) out.status = b.status;
  if (a.hours !== b.hours) out.hours = b.hours;
  if (a.notes !== b.notes) out.notes = b.notes;
  return out;
}

export function JobPanel(p: JobPanelProps) {
  const start = useMemo(() => initial(p.target), [p.target]);
  const [form, setForm] = useState<Form>(start);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const first = useRef<HTMLSelectElement | HTMLInputElement | null>(null);
  const isNew = p.target.kind === "new";
  const locked = p.readOnly;

  useEffect(() => { setForm(start); setProblem(null); }, [start]);
  useEffect(() => { first.current?.focus(); }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") p.onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [p]);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));

  const byCategory = useMemo(() => {
    const groups = new Map<string, JobTemplateOption[]>();
    for (const t of p.templates ?? []) {
      const k = t.category || "Other jobs";
      groups.set(k, [...(groups.get(k) ?? []), t]);
    }
    return [...groups.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, list]) => [k, list.sort((a, b) => a.name.localeCompare(b.name))] as const);
  }, [p.templates]);

  // A template already on the job stays selectable even if the tool no longer offers it.
  const unknownTemplate = form.templateId && !(p.templates ?? []).some((t) => t.id === form.templateId);

  function pickTemplate(id: string) {
    const t = (p.templates ?? []).find((x) => x.id === id);
    setForm((f) => ({
      ...f,
      templateId: id,
      // Fill in the usual hours only when none are set.
      hours: f.hours === "" && t?.hours != null ? String(t.hours) : f.hours,
    }));
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    if (locked) return;
    if (!form.templateId && !form.label.trim()) { setProblem("Choose a job or give it a name."); return; }
    const hours = form.hours.trim();
    if (hours && !(Number(hours) >= 0 && Number(hours) <= 24)) { setProblem("Hours must be between 0 and 24."); return; }
    setBusy(true);
    setProblem(null);
    const input = isNew ? (() => {
      const f = fields(form);
      return { ...f, label: f.label ?? "" };
    })() : diff(start, form);
    if (!isNew && Object.keys(input).length === 0) { setBusy(false); p.onClose(); return; }
    const ok = await p.onSave(input);
    setBusy(false);
    if (ok) p.onClose(); else setProblem("That didn't save. The board shows why above.");
  }

  async function del() {
    if (!p.onDelete || !window.confirm("Delete this job for good? This can't be undone.")) return;
    setBusy(true);
    const ok = await p.onDelete();
    setBusy(false);
    if (ok) p.onClose();
  }

  const title = isNew ? "New job" : (p.target as { job: BoardJob }).job.label || "Job";

  return (
    <div className="tb-panel-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) p.onClose(); }}>
      <form className="tb-panel" role="dialog" aria-modal="true" aria-label={title} onSubmit={save}>
        <header className="tb-panel-head">
          <h2>{title}</h2>
          {!isNew && (p.target as { job: BoardJob }).job.completedViaRescue && (
            <span className="tb-panel-status tb-rescued" title="Marked complete after the fact, from the jobs left undone">Rescued</span>
          )}
          {!isNew && <span className="tb-panel-status" data-status={form.status}>{form.status}</span>}
          <button type="button" className="tb-panel-x" onClick={p.onClose} aria-label="Close">×</button>
        </header>

        <div className="tb-panel-body">
          {locked && <p className="tb-panel-note">{p.lockedReason ?? "You can look at this job but not change it."}</p>}

          <label className="tb-field">
            <span>Job</span>
            <select
              ref={(el) => { if (el) first.current = el; }}
              value={form.templateId}
              disabled={locked}
              onChange={(e) => pickTemplate(e.target.value)}
            >
              <option value="">Not on the list: type a name</option>
              {unknownTemplate && <option value={form.templateId}>{isNew ? "Chosen job" : (p.target as { job: BoardJob }).job.label}</option>}
              {byCategory.map(([cat, list]) => (
                <optgroup key={cat} label={cat}>
                  {list.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </optgroup>
              ))}
            </select>
          </label>

          {!form.templateId && (
            <label className="tb-field">
              <span>Name</span>
              <input value={form.label} disabled={locked} maxLength={200} onChange={(e) => set("label", e.target.value)} placeholder="What needs doing" />
            </label>
          )}

          <div className="tb-field-row">
            <label className="tb-field">
              <span>Who</span>
              <select value={form.assigneeId} disabled={locked} onChange={(e) => set("assigneeId", e.target.value)}>
                {p.rows.map((r) => (
                  <option key={r.id} value={r.id} disabled={r.id !== start.assigneeId && !p.canEditRow(r.id)}>
                    {r.planned ? "Nobody yet (planned work)" : r.guest ? `${r.name} (not on this team)` : r.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="tb-field">
              <span>Day</span>
              <input type="date" value={form.date} disabled={locked} onChange={(e) => set("date", e.target.value)} />
            </label>
          </div>

          {!isNew && (
            <fieldset className="tb-field tb-statuses" disabled={locked}>
              <legend>Status</legend>
              {STATUSES.map((s) => (
                <button key={s} type="button" aria-pressed={form.status === s} data-status={s} onClick={() => set("status", s)}>{s}</button>
              ))}
            </fieldset>
          )}

          <label className="tb-field tb-field-hours">
            <span>Hours</span>
            <input type="number" min={0} max={24} step={0.25} inputMode="decimal" value={form.hours} disabled={locked} onChange={(e) => set("hours", e.target.value)} />
          </label>

          <label className="tb-field">
            <span>Notes</span>
            <textarea rows={4} value={form.notes} disabled={locked} maxLength={2000} onChange={(e) => set("notes", e.target.value)} />
          </label>

          {p.extras}

          {p.below}

          {problem && <p className="tb-error" role="alert">{problem}</p>}
        </div>

        <footer className="tb-panel-foot">
          {!isNew && p.canDelete && !locked && (
            <button type="button" className="tb-danger" onClick={del} disabled={busy}>Delete</button>
          )}
          <span className="tb-spacer" />
          <button type="button" onClick={p.onClose} disabled={busy}>{locked ? "Close" : "Cancel"}</button>
          {!locked && <button type="submit" className="tb-primary" disabled={busy}>{busy ? "Saving…" : isNew ? "Add job" : "Save"}</button>}
        </footer>
      </form>
    </div>
  );
}
