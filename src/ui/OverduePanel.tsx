"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { dayLabel } from "../dates";
import { MISS_REASONS, STANDARD_DAY, type MissReason, type Overdue, type OverdueJob } from "../extras";
import type { BoardExtras } from "../extras-client";
import type { BoardJob } from "../types";

/**
 * Jobs left undone: the Planner's Uncompleted Tasks panel. Each job past its
 * day and not finished is sorted out here: why it was missed (one click),
 * back into the week plan, completed after all, or deleted.
 */

export interface OverduePanelProps {
  extras: BoardExtras;
  /** Complete a job after the fact, or delete it, through the board's own store. */
  complete(job: BoardJob, hours: number, notes: string): Promise<boolean>;
  remove(job: BoardJob): Promise<boolean>;
  /** Whether a week plan can take the job back. */
  canPlan: boolean;
  onCount(n: number): void;
  onChanged(): void;
  onClose(): void;
}

const HOUR_PILLS = [0.5, 1, 1.5, 2, 3, 4, 6, STANDARD_DAY];

function late(date: string, today: string): string {
  const days = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${date}T00:00:00Z`)) / 86_400_000);
  if (days <= 1) return "yesterday";
  if (days < 14) return `${days} days late`;
  if (days < 60) return `${Math.floor(days / 7)} weeks late`;
  return `${Math.floor(days / 30)} months late`;
}

export function OverduePanel(p: OverduePanelProps) {
  const [data, setData] = useState<Overdue | null>(null);
  const [sorted, setSorted] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [undo, setUndo] = useState<{ label: string; items: { jobId: string; missedDate: string }[]; reason: MissReason } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const busy = useRef(false);

  const load = useCallback(async () => {
    try {
      const d = await p.extras.overdue(sorted);
      setData(d);
      setHidden(new Set());
      p.onCount(d.overdue.filter((o) => !o.reason).length);
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
    }
  }, [p, sorted]);
  useEffect(() => { void load(); }, [load]);
  // Refreshed every minute while open, but never under someone's hand.
  useEffect(() => {
    const t = window.setInterval(() => { if (!picked.size && !undo && !busy.current) void load(); }, 60_000);
    return () => window.clearInterval(t);
  }, [load, picked.size, undo]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") p.onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [p]);

  async function give(items: OverdueJob[], reason: MissReason, notes = "", label?: string) {
    const keys = items.map((o) => ({ jobId: o.job.id, missedDate: o.job.date! }));
    setHidden((h) => new Set([...h, ...keys.map((k) => k.jobId)]));
    busy.current = true;
    try {
      await p.extras.recordMisses(keys.map((k) => ({ ...k, reason, notes })));
      setUndo({ label: label ?? (items.length === 1 ? items[0].job.label : `${items.length} jobs`), items: keys, reason });
      setPicked(new Set());
      p.onCount(Math.max(0, (data?.overdue.filter((o) => !o.reason).length ?? 0) - hidden.size - keys.length));
    } catch (e) {
      setHidden((h) => { const n = new Set(h); keys.forEach((k) => n.delete(k.jobId)); return n; });
      setProblem(e instanceof Error ? e.message : String(e));
    } finally {
      busy.current = false;
    }
  }
  async function takeBack(items: { jobId: string; missedDate: string }[]) {
    try {
      for (const i of items) await p.extras.clearMiss(i.jobId, i.missedDate);
      setUndo(null);
      await load();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
    }
  }

  const pending = (data?.overdue ?? []).filter((o) => !hidden.has(o.job.id) && (sorted || !o.reason));
  const toSort = pending.filter((o) => !o.reason);
  const max = Math.max(1, ...(data?.trends ?? []).map((t) => t.count));

  return (
    <div className="tb-panel-backdrop tbo-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) p.onClose(); }}>
      <aside className="tb-panel tbo" role="dialog" aria-modal="true" aria-label="Jobs left undone">
        <header className="tb-panel-head">
          <h2>Jobs left undone</h2>
          <span className="tbo-chip">{toSort.length} to sort</span>
          <button type="button" className="tb-panel-x" onClick={p.onClose} aria-label="Close">×</button>
        </header>
        <div className="tb-panel-body">
          <div className="tbo-tools">
            <label className="tb-check"><input type="checkbox" checked={sorted} onChange={(e) => { setSorted(e.target.checked); setPicked(new Set()); }} /> Show sorted</label>
            <span className="tb-spacer" />
            {toSort.length > 0 && (picked.size
              ? <button type="button" className="tbp-link" onClick={() => setPicked(new Set())}>clear selection</button>
              : <button type="button" className="tbp-link" onClick={() => setPicked(new Set(toSort.map((o) => o.job.id)))}>select all {toSort.length}</button>)}
          </div>
          {picked.size > 0 && (
            <div className="tbo-bulk">
              <span>Mark {picked.size} as missed because…</span>
              <div className="tbo-pills">
                {MISS_REASONS.map((r) => (
                  <button key={r} type="button" onClick={() => give(toSort.filter((o) => picked.has(o.job.id)), r)}>{r}</button>
                ))}
              </div>
            </div>
          )}
          {undo && (
            <div className="tbo-undo" role="status">
              <span>{undo.label} → <b>{undo.reason}</b></span>
              <button type="button" className="tbp-link" onClick={() => takeBack(undo.items)}>undo</button>
              <button type="button" className="tbp-link" onClick={() => setUndo(null)} aria-label="Dismiss">×</button>
            </div>
          )}
          {problem && <p className="tb-error" role="alert">{problem}</p>}
          {!data ? <p className="tb-quiet">Loading…</p> : pending.length ? (
            <ul className="tbo-list">
              {pending.map((o) => (
                <Row key={o.job.id} o={o} today={data.today} picked={picked.has(o.job.id)} canPlan={p.canPlan}
                  onPick={() => setPicked((s) => { const n = new Set(s); if (n.has(o.job.id)) n.delete(o.job.id); else n.add(o.job.id); return n; })}
                  onReason={(r, notes) => give([o], r, notes)}
                  onUnsort={() => takeBack([{ jobId: o.job.id, missedDate: o.job.date! }])}
                  onBackToPlan={async (r) => {
                    try {
                      await p.extras.planFromJob(o.job.id, { importance: "normal", neededBy: o.job.date, notes: `Carried over from ${o.job.date}.`, keepJob: true });
                      await give([o], r, "Put back in the week plan");
                      p.onChanged();
                    } catch (e) {
                      setProblem(e instanceof Error ? e.message : String(e));
                    }
                  }}
                  onComplete={async (hours, notes) => { if (await p.complete(o.job, hours, notes)) { await load(); p.onChanged(); } }}
                  onDelete={async () => {
                    if (!window.confirm(`Delete "${o.job.label}"? This can't be undone.`)) return;
                    if (await p.remove(o.job)) { await load(); p.onChanged(); }
                  }} />
              ))}
            </ul>
          ) : (
            <div className="tbo-clear"><b>All clear!</b><p className="tb-quiet">{sorted ? "Nothing overdue at all." : "Everything overdue has been accounted for."}</p></div>
          )}
          <section className="tbo-trends">
            <h3>Reasons, last 30 days</h3>
            {data?.trends.length ? data.trends.map((t) => (
              <div key={t.reason} className="tbo-bar"><span>{t.reason}</span><i style={{ width: `${(t.count / max) * 100}%` }} /><b>{t.count}</b></div>
            )) : <p className="tb-quiet">No reasons recorded yet.</p>}
          </section>
        </div>
      </aside>
    </div>
  );
}

function Row(p: {
  o: OverdueJob; today: string; picked: boolean; canPlan: boolean;
  onPick(): void; onReason(r: MissReason, notes: string): void; onUnsort(): void;
  onBackToPlan(r: MissReason): void; onComplete(hours: number, notes: string): void; onDelete(): void;
}) {
  const { job, reason } = p.o;
  const [open, setOpen] = useState<null | "note" | "plan" | "done">(null);
  const [note, setNote] = useState("");
  const [hours, setHours] = useState<number | "">(job.hours ?? "");
  const [other, setOther] = useState("");
  const [done, setDone] = useState(job.notes ?? "");
  const [problem, setProblem] = useState<string | null>(null);
  const l = dayLabel(job.date!);
  return (
    <li className="tbo-row">
      <div className="tbo-row-head">
        {!reason && <input type="checkbox" checked={p.picked} onChange={p.onPick} aria-label={`Select ${job.label}`} />}
        <div>
          <b>{job.label || "(untitled)"}</b>
          <div className="tb-quiet">
            {l.weekday} {l.day} {l.month} · {job.assigneeName ?? "Unassigned"} · <span data-late={late(job.date!, p.today)}>{late(job.date!, p.today)}</span>
          </div>
        </div>
      </div>
      {reason ? (
        <div className="tbo-sorted">
          <span className="tbo-chip tbo-chip--ok">{reason.reason}</span>
          {reason.notes && <span className="tb-quiet">{reason.notes}</span>}
          <button type="button" className="tbp-link" onClick={p.onUnsort}>undo</button>
        </div>
      ) : (
        <>
          <div className="tbo-pills">
            {MISS_REASONS.map((r) => (
              <button key={r} type="button" title={`Log "${r}" and clear this from the list`} onClick={() => p.onReason(r, note)}>{r}</button>
            ))}
          </div>
          <div className="tbo-links">
            {p.canPlan && <button type="button" className="tbp-link" title="Log why it was missed and put the work back in the week plan" onClick={() => setOpen(open === "plan" ? null : "plan")}>back to plan</button>}
            <button type="button" className="tbp-link" onClick={() => setOpen(open === "note" ? null : "note")}>{open === "note" ? "hide note" : "add note"}</button>
            <button type="button" className="tbp-link" onClick={() => setOpen(open === "done" ? null : "done")}>actually completed?</button>
            <button type="button" className="tbp-link tbo-del" onClick={p.onDelete}>delete</button>
          </div>
          {open === "note" && <textarea rows={2} value={note} placeholder="Detail to save with the reason…" onChange={(e) => setNote(e.target.value)} />}
          {open === "plan" && (
            <div className="tbo-box">
              <p className="tb-quiet">Puts this back in the week plan as still-needed work, and logs why it was missed. Pick the reason:</p>
              <div className="tbo-pills">{MISS_REASONS.map((r) => <button key={r} type="button" onClick={() => p.onBackToPlan(r)}>{r}</button>)}</div>
            </div>
          )}
          {open === "done" && (
            <div className="tbo-box">
              <div className="tbo-pills">
                {HOUR_PILLS.map((h) => <button key={h} type="button" aria-pressed={hours === h && !other} onClick={() => { setHours(h); setOther(""); }}>{h}h</button>)}
                <input type="number" min={0.25} max={24} step={0.25} placeholder="other" value={other} onChange={(e) => setOther(e.target.value)} aria-label="Other hours" />
              </div>
              <textarea rows={2} value={done} placeholder="What was done (optional)…" onChange={(e) => setDone(e.target.value)} />
              {problem && <p className="tb-error" role="alert">{problem}</p>}
              <button type="button" className="tb-primary" onClick={() => {
                const h = other ? Number(other) : Number(hours);
                if (!(h > 0)) { setProblem("Pick a number of hours."); return; }
                p.onComplete(h, done);
              }}>Mark complete</button>
            </div>
          )}
        </>
      )}
    </li>
  );
}
