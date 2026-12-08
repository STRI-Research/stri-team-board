"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { today as todayUk } from "../dates";
import { NTH_NAMES, WEEKDAY_NAMES, recurrenceLabel, shortDate, type Recurrence, type Todo, type TodoInput, type TodoTick } from "../extras";
import type { BoardExtras } from "../extras-client";

/**
 * A person's own to-dos (the Planner's PersonTodoModal): reminders that show
 * on their row on the days they fall due, one-off or repeating. The person
 * changes their own; a Team Admin of their team may too. Administration decides.
 */
export interface TodosDialogProps {
  extras: BoardExtras;
  personId: string;
  name: string;
  /** Whether to offer changes (themselves, or a Team Admin of their team). */
  canManage: boolean;
  categories: string[];
  onChanged(): void;
  onClose(): void;
}

const blank = (): TodoInput => ({ title: "", category: "", recurrence: "once", recurrenceDayOfWeek: 1, recurrenceWeekOfMonth: null, nextDate: todayUk() });

/** What to send for a form: the day of the week only where the repeat uses it. */
function cleaned(f: TodoInput, nth: boolean): TodoInput {
  const r = f.recurrence;
  return {
    ...f,
    title: f.title.trim(),
    recurrenceDayOfWeek: r === "once" || (r === "monthly" && !nth) ? null : f.recurrenceDayOfWeek,
    recurrenceWeekOfMonth: r === "monthly" && nth ? f.recurrenceWeekOfMonth ?? 1 : null,
  };
}

export function TodosDialog(p: TodosDialogProps) {
  const [data, setData] = useState<{ todos: Todo[]; completions: TodoTick[] } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);

  // Someone else's list is theirs (and their Team Admins'): only the board's chips show it to others.
  const load = useCallback(async () => {
    if (!p.canManage) return;
    try { setData(await p.extras.todos(p.personId)); } catch (e) { setProblem(e instanceof Error ? e.message : String(e)); }
  }, [p.extras, p.personId, p.canManage]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") p.onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [p]);

  async function run(fn: () => Promise<unknown>) {
    setProblem(null);
    try { await fn(); await load(); p.onChanged(); return true; } catch (e) { setProblem(e instanceof Error ? e.message : String(e)); return false; }
  }

  const active = data?.todos.filter((t) => t.active) ?? [];
  const paused = data?.todos.filter((t) => !t.active) ?? [];
  const row = (t: Todo) => editing === t.id ? (
    <li key={t.id} className="tbd-edit">
      <TodoForm categories={p.categories} start={t} submit="Save" onCancel={() => setEditing(null)}
        onSubmit={async (f) => { if (await run(() => p.extras.changeTodo(t.id, f))) setEditing(null); }} />
    </li>
  ) : (
    <li key={t.id} className="tbd-row" data-paused={!t.active || undefined}>
      <div>
        <b>{t.title}</b> <span className="tbp-chip">{t.category}</span>
        <div className="tb-quiet">{recurrenceLabel(t)} · next: {shortDate(t.nextDate)}</div>
      </div>
      {p.canManage && (
        <div className="tbp-actions">
          <button type="button" className="tbp-link" onClick={() => setEditing(t.id)}>Edit</button>
          <button type="button" className="tbp-link" onClick={() => run(() => p.extras.changeTodo(t.id, { active: !t.active }))}>{t.active ? "Pause" : "Resume"}</button>
          <button type="button" className="tbp-link tbo-del" onClick={() => { if (window.confirm("Delete this to-do and its history?")) void run(() => p.extras.deleteTodo(t.id)); }}>Delete</button>
        </div>
      )}
    </li>
  );

  return (
    <div className="tb-panel-backdrop tb-dialog-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) p.onClose(); }}>
      <div className="tb-panel tb-dialog tbd" role="dialog" aria-modal="true" aria-label={`${p.name}'s to-dos`}>
        <header className="tb-panel-head">
          <h2>{p.name}&apos;s to-dos</h2>
          <button type="button" className="tb-panel-x" onClick={p.onClose} aria-label="Close">×</button>
        </header>
        <div className="tb-panel-body">
          <p className="tb-quiet">Personal to-dos show on the board on the days they fall due. Repeating ones tick over by themselves.</p>
          {problem && <p className="tb-error" role="alert">{problem}</p>}
          {p.canManage ? (
            <section>
              <h3>Add a to-do</h3>
              <TodoForm categories={p.categories} start={blank()} submit="Add to-do" onSubmit={async (f) => run(() => p.extras.addTodo(p.personId, f))} reset />
            </section>
          ) : (
            <p className="tb-panel-note">Only {p.name}, or a Team Admin of their team, can change this list.</p>
          )}
          {!p.canManage ? null : !data ? <p className="tb-quiet">Loading…</p> : (
            <>
              <section>
                <h3>Active ({active.length})</h3>
                {active.length ? <ul className="tbd-list">{active.map(row)}</ul> : <p className="tb-quiet">Nothing on the list yet.</p>}
              </section>
              {paused.length > 0 && <section><h3>Paused</h3><ul className="tbd-list">{paused.map(row)}</ul></section>}
              <section>
                <h3>Done ({data.completions.length})</h3>
                {data.completions.length ? (
                  <ul className="tbd-list">
                    {data.completions.map((c) => (
                      <li key={`${c.todoId}::${c.dueDate}`} className="tbd-row"><span>{c.title}</span><span className="tb-quiet">due {shortDate(c.dueDate)} · done {shortDate(c.completedAt.slice(0, 10))}</span></li>
                    ))}
                  </ul>
                ) : <p className="tb-quiet">Nothing ticked off yet.</p>}
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function TodoForm(p: { categories: string[]; start: TodoInput; submit: string; reset?: boolean; onSubmit(f: TodoInput): Promise<unknown>; onCancel?(): void }) {
  const [f, setF] = useState<TodoInput>(p.start);
  const [nth, setNth] = useState(p.start.recurrence === "monthly" && p.start.recurrenceWeekOfMonth != null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const set = <K extends keyof TodoInput>(k: K, v: TodoInput[K]) => setF((x) => ({ ...x, [k]: v }));
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!f.title.trim() || !f.category) { setProblem("Title and category are required."); return; }
    setBusy(true);
    setProblem(null);
    await p.onSubmit(cleaned(f, nth));
    setBusy(false);
    if (p.reset) setF(p.start);
  }
  const dateLabel = f.recurrence === "once" ? "Due date" : f.recurrence === "monthly" ? (nth ? "Starting in month of" : "First date") : "Starting from";
  const cats = p.categories.includes(f.category) || !f.category ? p.categories : [f.category, ...p.categories];
  return (
    <form className="tbd-form" onSubmit={submit}>
      <input value={f.title} onChange={(e) => set("title", e.target.value)} placeholder="e.g. Call Fred · Take water reading" maxLength={200} aria-label="To-do" />
      <div className="tbd-form-row">
        <select value={f.category} onChange={(e) => set("category", e.target.value)} aria-label="Category">
          <option value="">— category —</option>
          {cats.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <select value={f.recurrence} onChange={(e) => set("recurrence", e.target.value as Recurrence)} aria-label="Repeat">
          <option value="once">One-off</option>
          <option value="weekly">Every week</option>
          <option value="biweekly">Every 2 weeks</option>
          <option value="monthly">Every month</option>
        </select>
        <label>{dateLabel} <input type="date" value={f.nextDate} onChange={(e) => set("nextDate", e.target.value)} required /></label>
      </div>
      {(f.recurrence === "weekly" || f.recurrence === "biweekly") && (
        <label>On day <select value={f.recurrenceDayOfWeek ?? 1} onChange={(e) => set("recurrenceDayOfWeek", Number(e.target.value))}>
          {WEEKDAY_NAMES.map((d, i) => <option key={d} value={i}>Every {d}</option>)}
        </select></label>
      )}
      {f.recurrence === "monthly" && (
        <div className="tbd-form-row">
          <select value={nth ? "nth" : "date"} onChange={(e) => setNth(e.target.value === "nth")} aria-label="Pattern">
            <option value="date">Same date each month</option>
            <option value="nth">Nth weekday of month</option>
          </select>
          {nth && (
            <>
              <select value={f.recurrenceWeekOfMonth ?? 1} onChange={(e) => set("recurrenceWeekOfMonth", Number(e.target.value))} aria-label="Week">
                {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{NTH_NAMES[n]}</option>)}
              </select>
              <select value={f.recurrenceDayOfWeek ?? 1} onChange={(e) => set("recurrenceDayOfWeek", Number(e.target.value))} aria-label="Day">
                {WEEKDAY_NAMES.map((d, i) => <option key={d} value={i}>{d}</option>)}
              </select>
            </>
          )}
        </div>
      )}
      {problem && <p className="tb-error" role="alert">{problem}</p>}
      <div className="tbp-actions">
        {p.onCancel && <button type="button" onClick={p.onCancel}>Cancel</button>}
        <button type="submit" className="tb-primary" disabled={busy}>{busy ? "Saving…" : p.submit}</button>
      </div>
    </form>
  );
}
