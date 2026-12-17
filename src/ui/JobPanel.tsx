"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { PLANNED_ROW, STANDARD_DAY_HOURS, type BoardRow } from "../layout";
import type { BoardJob, JobPatch, JobStatus, JobTemplateOption, NewJob } from "../types";
import type { BoardExtras } from "../extras-client";
import { Dictate } from "./Dictate";
import { useMovable } from "./movable";

/**
 * One job, opened from the board, or a new one: the Planner's JobDrawer and
 * CreateJobModal, shared by every team's tool. What only one tool has goes in
 * `fields` (Grounds' plots, trials and venue, which it saves) or `extras`
 * (things it only shows).
 */

export type PanelTarget =
  | { kind: "edit"; job: BoardJob }
  | { kind: "new"; assigneeId: string | null; date: string | null; template?: JobTemplateOption | null };

/**
 * A tool's own fields in the job panel (v0.8.0): their values travel with the
 * save as `extra`, to the tool's own routes, which pass them to Administration.
 */
export interface JobFields {
  /** The values for a job (null: a new one, or a copy's source). */
  initial(job: BoardJob | null): Record<string, unknown>;
  render(p: {
    job: BoardJob | null;
    value: Record<string, unknown>;
    set(next: Record<string, unknown>): void;
    readOnly: boolean;
    /** The standard job chosen, if any (its category says where the work happens). */
    template: JobTemplateOption | null;
    /** The job's day, as the form has it. */
    date: string;
  }): ReactNode;
  /** What must be filled in before the job can be completed ("a plot or a trial"). */
  missing?(value: Record<string, unknown>, template: JobTemplateOption | null): string[];
}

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
  /** The tool's own fields, saved with the job. */
  fields?: JobFields;
  /** Below the job's fields: its attachments (v0.7.0). */
  below?: ReactNode;
  /** Polish with AI and the like. */
  client?: BoardExtras;
  /** Notes saved as they're typed on an existing job (v0.8.0). */
  onAutosave?(notes: string): Promise<boolean>;
  onSave(input: JobPatch | Omit<NewJob, "team">): Promise<boolean>;
  onDelete?(): Promise<boolean>;
  onClose(): void;
  /** Above the form: the add window's Job / Time away tabs (v0.12.0). */
  tabs?: ReactNode;
  /** Move the window by its title bar (v0.13.0). */
  movable?: boolean;
  /** Inside the allocator (v0.14.0): the form alone, no backdrop or title bar. */
  embedded?: boolean;
  /** The Cancel button's words when embedded ("Back"). */
  cancelLabel?: string;
}

const STATUSES: JobStatus[] = ["Scheduled", "In Progress", "Completed", "Cancelled"];
const MAX_HOURS = 16;

interface Form {
  templateId: string;
  label: string;
  assigneeId: string;
  date: string;
  status: JobStatus;
  hours: string;
  notes: string;
  extra: Record<string, unknown>;
}

function initial(t: PanelTarget, fields?: JobFields): Form {
  if (t.kind === "new") {
    const tm = t.template;
    return {
      templateId: tm?.id ?? "", label: "", assigneeId: t.assigneeId ?? PLANNED_ROW, date: t.date ?? "", status: "Scheduled",
      hours: tm?.hours != null ? String(tm.hours) : "", notes: "", extra: fields?.initial(null) ?? {},
    };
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
    extra: fields?.initial(j) ?? {},
  };
}

/** The form as the store's fields. */
function fieldsOf(f: Form) {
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

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Only what changed, so a save never rewrites a field someone else just changed. */
export function diff(before: Form, after: Form): JobPatch {
  const a = fieldsOf(before);
  const b = fieldsOf(after);
  const out: JobPatch = {};
  if (a.templateId !== b.templateId) out.templateId = b.templateId;
  if (b.label !== undefined && (a.label !== b.label || a.templateId !== b.templateId)) out.label = b.label;
  if (a.assigneeId !== b.assigneeId) out.assigneeId = b.assigneeId;
  if (a.date !== b.date) out.date = b.date;
  if (a.status !== b.status) out.status = b.status;
  if (a.hours !== b.hours) out.hours = b.hours;
  if (a.notes !== b.notes) out.notes = b.notes;
  const extra: Record<string, unknown> = {};
  for (const k of new Set([...Object.keys(before.extra), ...Object.keys(after.extra)])) {
    if (!same(before.extra[k], after.extra[k])) extra[k] = after.extra[k];
  }
  if (Object.keys(extra).length) out.extra = extra;
  return out;
}

/** What a job needs before it can be completed (the Planner's rule): who, when, what, how long, and the tool's own. */
export function missingToComplete(f: Form, template: JobTemplateOption | null, fields?: JobFields): string[] {
  const out: string[] = [];
  if (f.assigneeId === PLANNED_ROW) out.push("who did it");
  if (!f.date) out.push("the day");
  if (!f.templateId && !f.label.trim()) out.push("the job");
  if (!(Number(f.hours) > 0)) out.push("the time it took");
  return [...out, ...(fields?.missing?.(f.extra, template) ?? [])];
}

type Saving = { state: "idle" | "dirty" | "saving" | "saved" | "failed"; at?: string };

export function JobPanel(p: JobPanelProps) {
  const start = useMemo(() => initial(p.target, p.fields), [p.target, p.fields]);
  const [form, setForm] = useState<Form>(start);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [polished, setPolished] = useState<string | null>(null);
  const [polishing, setPolishing] = useState(false);
  const [autosave, setAutosave] = useState<Saving>({ state: "idle" });
  const savedNotes = useRef(start.notes);
  const first = useRef<HTMLSelectElement | HTMLInputElement | null>(null);
  const isNew = p.target.kind === "new";
  const mv = useMovable(!!p.movable);
  const locked = p.readOnly;

  useEffect(() => { setForm(start); setProblem(null); savedNotes.current = start.notes; }, [start]);
  useEffect(() => { first.current?.focus(); }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !polished) p.onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [p, polished]);

  // Notes save themselves as they're typed (the Planner's 800 ms autosave).
  useEffect(() => {
    if (isNew || locked || !p.onAutosave || form.notes === savedNotes.current) return;
    setAutosave({ state: "dirty" });
    const t = window.setTimeout(async () => {
      const notes = form.notes;
      setAutosave({ state: "saving" });
      const ok = await p.onAutosave!(notes);
      if (ok) savedNotes.current = notes;
      setAutosave(ok ? { state: "saved", at: new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) } : { state: "failed" });
    }, 800);
    return () => window.clearTimeout(t);
  }, [form.notes, isNew, locked, p.onAutosave]); // eslint-disable-line react-hooks/exhaustive-deps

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

  const template = (p.templates ?? []).find((t) => t.id === form.templateId) ?? null;
  // A template already on the job stays selectable even if the tool no longer offers it.
  const unknownTemplate = form.templateId && !template;
  const hours = Number(form.hours) || 0;
  const over = hours > STANDARD_DAY_HOURS ? hours - STANDARD_DAY_HOURS : 0;
  const sliderMax = Math.min(MAX_HOURS, Math.max(8, Math.ceil(hours) + 1));
  const wasDone = !isNew && (p.target as { job: BoardJob }).job.status === "Completed";

  function pickTemplate(id: string) {
    const t = (p.templates ?? []).find((x) => x.id === id);
    setForm((f) => ({
      ...f,
      templateId: id,
      // Fill in the usual hours only when none are set.
      hours: f.hours === "" && t?.hours != null ? String(t.hours) : f.hours,
    }));
  }

  async function submit(f: Form) {
    if (locked) return;
    if (!f.templateId && !f.label.trim()) { setProblem("Choose a job or give it a name."); return; }
    const h = f.hours.trim();
    if (h && !(Number(h) >= 0 && Number(h) <= 24)) { setProblem("Hours must be between 0 and 24."); return; }
    if (f.status === "Completed" && !wasDone) {
      const missing = missingToComplete(f, template, p.fields);
      if (missing.length) { setProblem(`Required to mark complete: ${missing.join(", ")}.`); return; }
    }
    setBusy(true);
    setProblem(null);
    const input = isNew ? (() => {
      const x = fieldsOf(f);
      return { ...x, label: x.label ?? "", ...(Object.keys(f.extra).length ? { extra: f.extra } : {}) };
    })() : diff({ ...start, notes: savedNotes.current }, f);
    if (!isNew && Object.keys(input).length === 0) { setBusy(false); p.onClose(); return; }
    const ok = await p.onSave(input);
    setBusy(false);
    if (ok) p.onClose(); else setProblem("That didn't save. The board shows why above.");
  }
  function save(e: FormEvent) {
    e.preventDefault();
    void submit(form);
  }
  // The status changes on the form only once the save goes through.
  function complete() {
    void submit({ ...form, status: "Completed" });
  }
  function reopen() {
    void submit({ ...form, status: "Scheduled" });
  }

  async function del() {
    if (!p.onDelete || !window.confirm("Delete this job for good? This can't be undone.")) return;
    setBusy(true);
    const ok = await p.onDelete();
    setBusy(false);
    if (ok) p.onClose();
  }

  async function polish() {
    if (!p.client?.polish || !form.notes.trim()) return;
    setPolishing(true);
    setProblem(null);
    try {
      const context = [template?.name ?? form.label, template?.category].filter(Boolean).join(" · ");
      setPolished(await p.client.polish(form.notes, context || undefined));
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
    } finally {
      setPolishing(false);
    }
  }

  const title = isNew ? "New job" : (p.target as { job: BoardJob }).job.label || "Job";
  const saving: Record<Saving["state"], string> = {
    idle: "autosaves while you type", dirty: "• unsaved", saving: "• saving…", saved: `✓ saved at ${autosave.at ?? ""}`, failed: "! save failed: it will retry as you type",
  };

  const body = (
      <form ref={mv.ref} style={mv.style} className={p.embedded ? "tb-embedded" : "tb-panel"} role={p.embedded ? undefined : "dialog"}
        aria-modal={p.embedded ? undefined : true} aria-label={title} onSubmit={save}>
        {!p.embedded && <header className="tb-panel-head" {...mv.handle}>
          <h2>{title}</h2>
          {!isNew && (p.target as { job: BoardJob }).job.completedViaRescue && (
            <span className="tb-panel-status tb-rescued" title="Marked complete after the fact, from the jobs left undone">Rescued</span>
          )}
          {!isNew && <span className="tb-panel-status" data-status={form.status}>{form.status}</span>}
          <button type="button" className="tb-panel-x" onClick={p.onClose} aria-label="Close">×</button>
        </header>}
        {p.tabs}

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

          <div className="tb-field tb-time">
            <span>Time to complete <b>{form.hours === "" ? "not set" : `${hours}h`}</b>
              {!locked && form.hours !== "" && <button type="button" className="tbp-link" onClick={() => set("hours", "")}>clear</button>}
            </span>
            <div className="tb-time-track" style={{ ["--tb-mark" as string]: `${(STANDARD_DAY_HOURS / sliderMax) * 100}%` }}>
              <input type="range" min={0} max={sliderMax} step={0.25} value={hours} disabled={locked} aria-label="Hours"
                onChange={(e) => set("hours", e.target.value === "0" ? "" : e.target.value)} />
              <i className="tb-time-mark" title={`${STANDARD_DAY_HOURS}h, a standard day`}>▲ {STANDARD_DAY_HOURS}h</i>
            </div>
            {over > 0 && (
              <p className="tb-warn">{over}h beyond a standard day. Overtime and TOIL are recorded on the day itself, not on one job: use the day&apos;s chip on the board.</p>
            )}
          </div>

          <div className="tb-field">
            <span className="tb-notes-head">
              Notes
              {!locked && <Dictate onText={(t) => setForm((f) => ({ ...f, notes: f.notes ? `${f.notes.replace(/\s+$/, "")} ${t}` : t }))} />}
              {!locked && p.client?.polish && (
                <button type="button" className="tb-mini" disabled={polishing || !form.notes.trim()} onClick={polish} title="Rewrite the notes as a clear diary entry">
                  {polishing ? "Polishing…" : "✨ Polish with AI"}
                </button>
              )}
            </span>
            <textarea rows={5} value={form.notes} disabled={locked} maxLength={4000} onChange={(e) => set("notes", e.target.value)} />
            {!isNew && !locked && p.onAutosave && <span className="tb-quiet tb-autosave" data-state={autosave.state}>{saving[autosave.state]}</span>}
          </div>

          {polished !== null && (
            <div className="tb-polish" role="dialog" aria-label="Polished notes">
              <p className="tb-quiet">Claude&apos;s version. Use it, or keep yours.</p>
              <div className="tb-polish-cols">
                <div><b>Yours</b><pre>{form.notes}</pre></div>
                <div><b>Polished</b><pre>{polished}</pre></div>
              </div>
              <div className="tbp-actions">
                <button type="button" onClick={() => setPolished(null)}>Keep mine</button>
                <button type="button" className="tb-primary" onClick={() => { set("notes", polished); setPolished(null); }}>Use this</button>
              </div>
            </div>
          )}

          {p.fields?.render({
            job: isNew ? null : (p.target as { job: BoardJob }).job,
            value: form.extra,
            set: (next) => set("extra", next),
            readOnly: locked,
            template,
            date: form.date,
          })}

          {p.extras}

          {p.below}

          {problem && <p className="tb-error" role="alert">{problem}</p>}
        </div>

        <footer className="tb-panel-foot">
          {!isNew && p.canDelete && !locked && (
            <button type="button" className="tb-danger" onClick={del} disabled={busy}>Delete</button>
          )}
          <span className="tb-spacer" />
          <button type="button" onClick={p.onClose} disabled={busy}>{locked ? "Close" : p.cancelLabel ?? "Cancel"}</button>
          {!locked && !isNew && (wasDone
            ? <button type="button" onClick={reopen} disabled={busy}>Reopen</button>
            : <button type="button" onClick={complete} disabled={busy}>Save &amp; mark complete</button>)}
          {!locked && <button type="submit" className="tb-primary" disabled={busy}>{busy ? "Saving…" : isNew ? "Add job" : wasDone ? "Save changes" : "Save"}</button>}
        </footer>
      </form>
  );
  if (p.embedded) return body;
  return (
    <div className="tb-panel-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) p.onClose(); }}>
      {body}
    </div>
  );
}
