"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent, type MouseEvent } from "react";
import { useDraggable, useDroppable } from "@dnd-kit/core";
import {
  QUADRANTS, QUADRANT_META, fmtHours, isRolledOver, mondayOf, quadrantFor, urgencyReason, weekLabel, weeksWaiting,
  type PlanItem, type Quadrant,
} from "../extras";
import type { BoardExtras } from "../extras-client";
import type { JobTemplateOption, Team } from "../types";

/**
 * The week plan: work the team wants done but hasn't given a day, ranked by
 * importance against how soon it's needed (the Planner's, Sam 8 Dec 2026).
 * Drag a card onto the board to give it a day; drag a job up here to put it
 * back. Its Team Admins change it; everyone in the team sees it.
 */

export const PLAN_DRAG = "plan::";
export const QUADRANT_DROP = "quadrant::";
export const planDragId = (id: string) => `${PLAN_DRAG}${id}`;
export const quadrantOf = (overId: string): Quadrant | null =>
  overId.startsWith(QUADRANT_DROP) ? (overId.slice(QUADRANT_DROP.length) as Quadrant) : null;

export interface WeekPlanProps {
  team: Team;
  extras: BoardExtras;
  items: PlanItem[];
  loading: boolean;
  error: string | null;
  today: string;
  /** The team's Team Admins (and those who administer everyone) may change it; Administration decides. */
  canPlan: boolean;
  people: { id: string; name: string }[];
  templates?: JobTemplateOption[];
  open: boolean;
  onToggle(): void;
  /** Reload the plan (and the board, when a job was made or went). */
  onChanged(): void;
  onError(message: string): void;
  /** Right-click a card: copy it, to paste onto a day (v0.8.0). */
  onCopy?(item: PlanItem, e: MouseEvent<HTMLElement>): void;
  /** A copied job, ready to paste into a column. */
  pasteLabel?: string | null;
  onPaste?(quadrant: Quadrant): void;
}

export function WeekPlan(p: WeekPlanProps) {
  const [adding, setAdding] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const byQuadrant = useMemo(() => {
    const m = new Map<Quadrant, PlanItem[]>(QUADRANTS.map((q) => [q, []]));
    for (const i of p.items) m.get(quadrantFor(i, p.today))!.push(i);
    return m;
  }, [p.items, p.today]);
  const carried = p.items.filter((i) => isRolledOver(i, p.today)).length;

  return (
    <section className="tbp" data-open={p.open || undefined} aria-label="Week plan">
      <header className="tbp-head">
        <button type="button" className="tbp-fold" onClick={p.onToggle} aria-expanded={p.open}
          title={p.open ? "Hide the week plan" : "Show the week plan"}>
          <span aria-hidden>{p.open ? "▾" : "▸"}</span> Week plan <span className="tbp-count">({p.items.length} waiting)</span>
        </button>
        {carried > 0 && <span className="tbp-chip tbp-chip--warn" title="Committed to an earlier week and still not done">{carried} carried over</span>}
        <span className="tb-spacer" />
        {p.open && p.canPlan && <button type="button" onClick={() => setReviewing(true)}>Plan the week</button>}
        {p.open && p.canPlan && <button type="button" className="tb-primary" onClick={() => setAdding((a) => !a)}>{adding ? "Cancel" : "+ Add"}</button>}
      </header>
      {p.open && (
        <div className="tbp-body">
          {p.error && <div className="tb-error" role="alert">{p.error}</div>}
          {adding && <AddForm {...p} onDone={() => { setAdding(false); p.onChanged(); }} />}
          {p.loading && !p.items.length ? <p className="tb-quiet">Loading…</p> : !p.items.length && !adding ? (
            <p className="tb-quiet">
              Nothing in the plan for {p.team} yet. {p.canPlan ? "Add work above, or drag a job up here. Then drag it onto the board below when you commit it to a day." : ""}
            </p>
          ) : (
            <div className="tbp-cols">
              {QUADRANTS.map((q) => (
                <Column key={q} {...p} quadrant={q} items={byQuadrant.get(q)!} />
              ))}
            </div>
          )}
        </div>
      )}
      {reviewing && <Review {...p} onClose={() => { setReviewing(false); p.onChanged(); }} />}
    </section>
  );
}

function Column(p: WeekPlanProps & { quadrant: Quadrant; items: PlanItem[] }) {
  const meta = QUADRANT_META[p.quadrant];
  const { setNodeRef, isOver } = useDroppable({ id: `${QUADRANT_DROP}${p.quadrant}`, disabled: !p.canPlan });
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  return (
    <div ref={setNodeRef} className="tbp-col" data-q={p.quadrant} data-over={isOver || undefined}
      onContextMenu={(e) => { if (!p.canPlan || !p.onPaste) return; e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY }); }}>
      {menu && (
        <div className="tb-menu-backdrop" onMouseDown={() => setMenu(null)} onContextMenu={(e) => { e.preventDefault(); setMenu(null); }}>
          <div className="tb-menu" role="menu" style={{ left: menu.x, top: menu.y }} onMouseDown={(e) => e.stopPropagation()}>
            <button type="button" role="menuitem" autoFocus disabled={!p.pasteLabel} onClick={() => { p.onPaste?.(p.quadrant); setMenu(null); }}>
              {p.pasteLabel ? `Paste "${p.pasteLabel}" here` : "Nothing copied yet"}
            </button>
          </div>
        </div>
      )}
      <h4>{meta.label} <span>{p.items.length}</span></h4>
      <p className="tbp-blurb">{meta.blurb}</p>
      {p.items.length ? p.items.map((i) => <Card key={i.id} item={i} {...p} />) : <p className="tb-quiet tbp-empty">Nothing here</p>}
    </div>
  );
}

function Card(p: WeekPlanProps & { item: PlanItem }) {
  const { item: i } = p;
  const [editing, setEditing] = useState(false);
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: planDragId(i.id), data: { plan: i }, disabled: !p.canPlan || editing });
  const waiting = weeksWaiting(i.createdAt, p.today);
  if (editing) return <EditCard {...p} onDone={() => { setEditing(false); p.onChanged(); }} />;
  async function drop() {
    if (!window.confirm(`Drop "${i.title}" from the plan?`)) return;
    try { await p.extras.dropPlan(i.id); p.onChanged(); } catch (e) { p.onError(e instanceof Error ? e.message : String(e)); }
  }
  return (
    <div ref={setNodeRef} {...(p.canPlan ? { ...listeners, ...attributes } : {})} className="tbp-card" data-dragging={isDragging || undefined}
      onContextMenu={(e) => { if (!p.onCopy) return; e.stopPropagation(); p.onCopy(i, e); }}
      style={transform ? { transform: `translate(${transform.x}px, ${transform.y}px)`, zIndex: 60 } : undefined}
      title={p.canPlan ? "Drag onto the board below to give it a day, or into another column to re-rank it" : undefined}>
      <div className="tbp-title">{i.title}</div>
      <div className="tbp-meta">
        <span className="tbp-chip">{urgencyReason(i, p.today)}</span>
        {i.category && <span>{i.category}</span>}
        {i.estimatedHours != null && <span>{fmtHours(i.estimatedHours)}</span>}
        {i.suggestedPerson && <span title="Suggested for">→ {i.suggestedPerson.name}</span>}
        {isRolledOver(i, p.today) && <span className="tbp-chip tbp-chip--warn" title="Times carried into a new week">carried ×{i.rolloverCount}</span>}
        {waiting >= 2 && <span className="tb-quiet">waiting {waiting}w</span>}
      </div>
      {i.notes && <div className="tbp-notes">{i.notes}</div>}
      {p.canPlan && (
        <div className="tbp-actions" onPointerDown={(e) => e.stopPropagation()}>
          <button type="button" className="tbp-link" onClick={() => setEditing(true)}>edit</button>
          <button type="button" className="tbp-link" onClick={drop}>drop</button>
        </div>
      )}
    </div>
  );
}

function EditCard(p: WeekPlanProps & { item: PlanItem; onDone(): void }) {
  const i = p.item;
  const [title, setTitle] = useState(i.title);
  const [neededBy, setNeededBy] = useState(i.neededBy ?? "");
  const [hours, setHours] = useState(i.estimatedHours == null ? "" : String(i.estimatedHours));
  const [person, setPerson] = useState(i.suggestedPerson?.id ?? "");
  const [notes, setNotes] = useState(i.notes);
  const [busy, setBusy] = useState(false);
  async function save(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setBusy(true);
    try {
      await p.extras.changePlan(i.id, {
        title: title.trim(), neededBy: neededBy || null, estimatedHours: hours === "" ? null : Number(hours),
        suggestedPersonId: person || null, notes,
      });
      p.onDone();
    } catch (err) {
      p.onError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  }
  return (
    <form className="tbp-card tbp-form" onSubmit={save}>
      <input value={title} onChange={(e) => setTitle(e.target.value)} aria-label="What needs doing" maxLength={200} required />
      <div className="tbp-form-row">
        <label>Needed by <input type="date" value={neededBy} onChange={(e) => setNeededBy(e.target.value)} /></label>
        <label>Hours <input type="number" min={0} step={0.5} value={hours} onChange={(e) => setHours(e.target.value)} /></label>
      </div>
      <select value={person} onChange={(e) => setPerson(e.target.value)} aria-label="Suggested for">
        <option value="">Nobody in mind</option>
        {p.people.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
      </select>
      <textarea rows={2} value={notes} placeholder="Notes…" onChange={(e) => setNotes(e.target.value)} />
      <div className="tbp-actions">
        <button type="button" className="tbp-link" onClick={p.onDone}>cancel</button>
        <button type="submit" className="tb-primary" disabled={busy}>{busy ? "Saving…" : "save"}</button>
      </div>
    </form>
  );
}

function AddForm(p: WeekPlanProps & { onDone(): void }) {
  const [title, setTitle] = useState("");
  const [templateId, setTemplate] = useState("");
  const [importance, setImportance] = useState<"normal" | "high">("normal");
  const [neededBy, setNeededBy] = useState("");
  const [hours, setHours] = useState("");
  const [person, setPerson] = useState("");
  const [busy, setBusy] = useState(false);
  const templates = useMemo(() => [...(p.templates ?? [])].sort((a, b) => a.name.localeCompare(b.name)), [p.templates]);
  function pick(id: string) {
    setTemplate(id);
    const t = templates.find((x) => x.id === id);
    if (t && !title.trim()) setTitle(t.name);
  }
  async function add(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    const t = templates.find((x) => x.id === templateId);
    setBusy(true);
    try {
      await p.extras.addPlan({
        title: title.trim(), templateId: templateId || null, category: t?.category ?? "", importance, neededBy: neededBy || null,
        estimatedHours: hours !== "" ? Number(hours) : t?.hours ?? null, suggestedPersonId: person || null,
      });
      p.onDone();
    } catch (err) {
      p.onError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  }
  return (
    <form className="tbp-add" onSubmit={add}>
      <label className="tbp-wide">What needs doing
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Renovate the practice green" maxLength={200} required autoFocus />
      </label>
      <label>Standard job
        <select value={templateId} onChange={(e) => pick(e.target.value)}>
          <option value="">— none —</option>
          {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
      </label>
      <label>Importance
        <select value={importance} onChange={(e) => setImportance(e.target.value as "normal" | "high")}>
          <option value="normal">Normal</option>
          <option value="high">Important</option>
        </select>
      </label>
      <label title="Leave blank if there's no deadline. It sits in Plan it in or Someday until you give it one.">Needed by
        <input type="date" value={neededBy} onChange={(e) => setNeededBy(e.target.value)} />
      </label>
      <label>Hours <input type="number" min={0} step={0.5} value={hours} onChange={(e) => setHours(e.target.value)} /></label>
      <label>For
        <select value={person} onChange={(e) => setPerson(e.target.value)}>
          <option value="">Anyone</option>
          {p.people.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select>
      </label>
      <button type="submit" className="tb-primary" disabled={busy}>{busy ? "Adding…" : "Add"}</button>
    </form>
  );
}

/** The Monday review: what to carry into this week, and what to promise to it. */
function Review(p: WeekPlanProps & { onClose(): void }) {
  const week = mondayOf(p.today);
  const [data, setData] = useState<{ carried: PlanItem[]; uncommitted: PlanItem[] } | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [said, setSaid] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await p.extras.review(week);
      setData(r);
      // Carried items start ticked: untick what isn't happening.
      setPicked(new Set(r.carried.map((i) => i.id)));
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
    }
  }, [p.extras, week]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") p.onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [p]);

  async function commit() {
    if (!picked.size) return;
    setBusy(true);
    setProblem(null);
    try {
      const r = await p.extras.commitWeek([...picked], week);
      setSaid(`${r.rolled} item${r.rolled === 1 ? "" : "s"} committed to ${weekLabel(week)}.${r.skipped ? ` ${r.skipped} skipped: not yours to plan.` : ""}`);
      await load();
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  async function drop(i: PlanItem) {
    const reason = window.prompt(`Drop "${i.title}": why? (optional)`);
    if (reason === null) return;
    try { await p.extras.dropPlan(i.id, reason); await load(); } catch (e) { setProblem(e instanceof Error ? e.message : String(e)); }
  }
  const toggle = (id: string) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const row = (i: PlanItem) => (
    <li key={i.id} className="tbp-review-row">
      <label className="tb-check">
        <input type="checkbox" checked={picked.has(i.id)} onChange={() => toggle(i.id)} />
        <span>
          <b>{i.title}</b>
          <span className="tb-quiet"> {QUADRANT_META[quadrantFor(i, p.today)].label} · {urgencyReason(i, p.today)}{i.suggestedPerson ? ` · ${i.suggestedPerson.name}` : ""}</span>
        </span>
      </label>
      {i.rolloverCount > 0 && <span className="tbp-chip tbp-chip--warn" title="Times this has been carried into a new week">×{i.rolloverCount}</span>}
      {weeksWaiting(i.createdAt, p.today) >= 2 && <span className="tb-quiet">{weeksWaiting(i.createdAt, p.today)}w</span>}
      <button type="button" className="tbp-link" onClick={() => drop(i)}>drop</button>
    </li>
  );
  return (
    <div className="tb-panel-backdrop tb-dialog-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) p.onClose(); }}>
      <div className="tb-panel tb-dialog tbp-review" role="dialog" aria-modal="true" aria-label={`Plan ${weekLabel(week)}`}>
        <header className="tb-panel-head">
          <h2>Plan {weekLabel(week)}</h2>
          <button type="button" className="tb-panel-x" onClick={p.onClose} aria-label="Close">×</button>
        </header>
        <div className="tb-panel-body">
          <p className="tb-quiet">Decide what this week is for, then drag cards onto the board to commit them to a day.</p>
          {problem && <p className="tb-error" role="alert">{problem}</p>}
          {said && <p className="tbp-said" role="status">{said}</p>}
          {!data ? <p className="tb-quiet">Loading…</p> : !data.carried.length && !data.uncommitted.length ? (
            <p className="tb-quiet">Nothing waiting. Add work to the plan and it&apos;ll show up here at the start of each week.</p>
          ) : (
            <>
              {data.carried.length > 0 && (
                <section>
                  <h3>Carried over ({data.carried.length})</h3>
                  <p className="tb-quiet">Promised to an earlier week and still not done. Untick anything you&apos;re not doing, and drop it.</p>
                  <ul className="tbp-review-list">{data.carried.map(row)}</ul>
                </section>
              )}
              {data.uncommitted.length > 0 && (
                <section>
                  <h3>Available ({data.uncommitted.length})</h3>
                  <p className="tb-quiet">On the books, never committed to a week.</p>
                  <ul className="tbp-review-list">{data.uncommitted.map(row)}</ul>
                </section>
              )}
            </>
          )}
        </div>
        <footer className="tb-panel-foot">
          <span className="tb-spacer" />
          <button type="button" onClick={p.onClose}>Done</button>
          <button type="button" className="tb-primary" disabled={busy || !picked.size} onClick={commit}>
            {busy ? "Saving…" : `Commit ${picked.size} to ${weekLabel(week)}`}
          </button>
        </footer>
      </div>
    </div>
  );
}
