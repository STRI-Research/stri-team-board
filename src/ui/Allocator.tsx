"use client";

import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { DragOverlay, useDndMonitor, useDraggable } from "@dnd-kit/core";
import { AWAY_REASON_LABELS, type AwayReason, type JobTemplateOption } from "../types";
import { TEMPLATE_DRAG } from "./JobsPalette";
import { useMovable } from "./movable";

/**
 * The job allocator (v0.14.0): the Planner's, from stri-planning's striux-ui
 * branch (Sam, 17 Dec 2026: "its more intuitive, can we replicate").
 *
 * One window for putting anything on the board. It carries a TARGET, the
 * person and day the next job lands on: clicking a day sets it, and clicking
 * another day while it's open moves it. It stays open beside the board
 * rather than over it, so you can keep clicking days and keep allocating.
 *
 * - Jobs: the standard jobs by category. Click one to settle its details with
 *   the person and day filled in (saving comes back to this list, for the
 *   next one), or drag it straight onto any day. "+ New job" is for work that
 *   matches no standard job.
 * - Absence: time away for the same person and day.
 *
 * It is one size whichever tab is showing, moves by its title bar and opens
 * where it was last left.
 */

export interface AllocTarget {
  /** null: the team's planned work. */
  rowId: string | null;
  day: string;
}

type View = { kind: "list" } | { kind: "job"; template: JobTemplateOption | null } | { kind: "absence"; reason?: AwayReason };

/** The kinds of absence, grouped like the jobs (v0.17.0). */
const ABSENCE_GROUPS: { name: string; reasons: AwayReason[] }[] = [
  { name: "Leave", reasons: ["annual_leave", "toil", "bank_holiday", "non_working_day"] },
  { name: "Unwell or personal", reasons: ["sick", "personal"] },
  { name: "Working elsewhere", reasons: ["wfh", "offsite"] },
  { name: "Other", reasons: ["other"] },
];


function prettyDate(ymd: string): string {
  const [y, m, d] = ymd.split("-").map(Number);
  if (!y) return ymd;
  return new Date(y, m - 1, d).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
}

export interface AllocatorProps {
  target: AllocTarget | null;
  /** The name of whoever `target.rowId` is (the planned work row's own name for null). */
  targetName: string | null;
  templates: JobTemplateOption[];
  /** A category's colour, for its heading and its jobs' edge. */
  toneOf?: (category: string) => string | undefined;
  /** Absence is offered (someone may be marked away). */
  canAbsence: boolean;
  /** Opens on this tab: "absence" when it was opened to mark someone away. */
  startOn?: "list" | "absence";
  /** The job form for the target, a standard job filled in or none (embedded JobPanel). */
  renderJob(template: JobTemplateOption | null, done: () => void): ReactNode;
  /** The absence form for the target (embedded AwayDialog), the kind of absence chosen from the list. */
  renderAbsence(reason: AwayReason, done: () => void): ReactNode;
  /** The colour absences wear on the board. */
  absenceTone?: string;
  /** A line under the list: where standard jobs are kept. */
  footnote?: ReactNode;
  onClose(): void;
}

export function Allocator(p: AllocatorProps) {
  const [view, setView] = useState<View>({ kind: p.startOn === "absence" ? "absence" : "list" });
  const [q, setQ] = useState("");
  const mv = useMovable<HTMLElement>(true, "stri-board-allocator");
  const toList = () => setView({ kind: "list" });

  // Opened again for absence (right-click, Mark away): show that tab.
  useEffect(() => { if (p.startOn === "absence") setView({ kind: "absence" }); }, [p.startOn, p.target]);
  // Planned work has no one to be absent: back to the jobs.
  useEffect(() => { if (!p.canAbsence) setView((v) => (v.kind === "absence" ? { kind: "list" } : v)); }, [p.canAbsence]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // A form open inside goes back to the list first; the list closes the window.
      if (view.kind === "job") toList();
      else if (view.kind === "absence" && view.reason) setView({ kind: "absence" });
      else p.onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const groups = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const m = new Map<string, JobTemplateOption[]>();
    for (const t of p.templates) {
      if (needle && !t.name.toLowerCase().includes(needle) && !(t.category ?? "").toLowerCase().includes(needle)) continue;
      const k = t.category || "Other jobs";
      m.set(k, [...(m.get(k) ?? []), t]);
    }
    // In the order the templates came (the app's own order), not alphabetical.
    return [...m.entries()];
  }, [p.templates, q]);

  const tab = view.kind === "absence" ? "absence" : "jobs";
  const key = p.target ? `${p.target.rowId ?? "planned"}:${p.target.day}` : "none";

  return (
    <section ref={mv.ref} style={mv.style} className="tba-win" role="dialog" aria-label="Job allocator">
      <header className="tb-panel-head" {...mv.handle}>
        <h2>Job allocator</h2>
        <button type="button" className="tb-panel-x" onClick={p.onClose} aria-label="Close the allocator">×</button>
      </header>

      <div className="tba-target" data-set={!!p.target || undefined} title={p.target ? "Click another day on the board to change" : undefined}>
        {p.target ? (
          <>
            <span>Allocating to</span> <b>{p.targetName}</b> <span aria-hidden>·</span> <b>{prettyDate(p.target.day)}</b>
          </>
        ) : <span>Click a day on the board to choose who and when, or drag a job onto a day.</span>}
      </div>

      <div className="tb-tabs" role="tablist" aria-label="Add">
        <button type="button" role="tab" aria-selected={tab === "jobs"} onClick={() => tab !== "jobs" && toList()}>Jobs</button>
        {p.canAbsence && (
          <button type="button" role="tab" aria-selected={tab === "absence"} onClick={() => setView({ kind: "absence" })}>Absence</button>
        )}
      </div>

      <div className="tba-body">
        {view.kind === "list" && (
          <div className="tba-list">
            <div className="tba-find">
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a job…" aria-label="Find a job" autoFocus />
              <button type="button" onClick={() => setView({ kind: "job", template: null })} title="A job that isn't on the list">+ New job</button>
            </div>
            {!groups.length && (
              <p className="tb-quiet tba-empty">{p.templates.length ? `No job matches "${q}".` : "No standard jobs yet. Use + New job."}</p>
            )}
            {groups.map(([cat, list]) => {
              const tone = p.toneOf?.(cat);
              return (
                <section key={cat} className="tba-cat" style={tone ? ({ "--tba-tone": tone } as CSSProperties) : undefined}>
                  <h3><span>{cat}</span><span className="tb-quiet">{list.length}</span></h3>
                  <div className="tba-grid">
                    {list.map((t) => <TypeChip key={t.id} t={t} onPick={() => setView({ kind: "job", template: t })} />)}
                  </div>
                </section>
              );
            })}
          </div>
        )}
        {view.kind === "job" && (
          <div className="tba-form" key={`job:${key}:${view.template?.id ?? "new"}`}>
            {p.renderJob(view.template, toList)}
          </div>
        )}
        {view.kind === "absence" && !view.reason && (
          <div className="tba-list" style={p.absenceTone ? ({ "--tba-tone": p.absenceTone } as CSSProperties) : undefined}>
            <p className="tb-quiet tba-lead">Choose the kind of absence, then the dates.</p>
            {ABSENCE_GROUPS.map((g) => (
              <section key={g.name} className="tba-cat">
                <h3><span>{g.name}</span></h3>
                <div className="tba-grid">
                  {g.reasons.map((r) => (
                    <button key={r} type="button" className="tba-chip tba-chip-away" onClick={() => setView({ kind: "absence", reason: r })}
                      title={`Add ${AWAY_REASON_LABELS[r].toLowerCase()}`}>
                      <span className="tba-chip-name">{AWAY_REASON_LABELS[r]}</span>
                    </button>
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
        {view.kind === "absence" && view.reason && (
          <div className="tba-form" key={`away:${key}:${view.reason}`}>
            {p.renderAbsence(view.reason, () => setView({ kind: "absence" }))}
          </div>
        )}
      </div>

      {view.kind === "list" && p.footnote && <p className="tba-foot tb-quiet">{p.footnote}</p>}
      <TemplateOverlay />
    </section>
  );
}

/** A standard job: click to settle its details for the target, or drag it onto any day. */
function TypeChip({ t, onPick }: { t: JobTemplateOption; onPick(): void }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: `${TEMPLATE_DRAG}${t.id}`, data: { template: t } });
  return (
    <div ref={setNodeRef} {...listeners} {...attributes} role="button" tabIndex={0} className="tba-chip" data-dragging={isDragging || undefined}
      onClick={onPick} onKeyDown={(e) => { if (e.key === "Enter") onPick(); }}
      title={`Click to add "${t.name}", or drag it onto any day`}>
      <span className="tba-chip-name">{t.name}</span>
      {t.hours != null && <span className="tb-quiet">{t.hours}h</span>}
    </div>
  );
}

/** What follows the pointer while a standard job is dragged out of the window. */
function TemplateOverlay() {
  const [active, setActive] = useState<JobTemplateOption | null>(null);
  useDndMonitor({
    onDragStart: (e) => setActive((e.active.data.current?.template as JobTemplateOption | undefined) ?? null),
    onDragEnd: () => setActive(null),
    onDragCancel: () => setActive(null),
  });
  // Into the page itself: the window is moved with a transform, which would carry a fixed overlay with it.
  if (typeof document === "undefined") return null;
  return createPortal(
    <DragOverlay dropAnimation={null}>
      {active ? <div className="tba-chip tba-chip-flying"><span className="tba-chip-name">{active.name}</span>{active.hours != null && <span className="tb-quiet">{active.hours}h</span>}</div> : null}
    </DragOverlay>,
    document.body,
  );
}
