"use client";

import { useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { STANDARD_DAY_HOURS } from "../layout";
import type { BoardJob } from "../types";

/**
 * The day view's track (the Planner's DayPlanner): a person's day as one
 * standard day wide, each job as wide as its hours. Drag a job's right edge to
 * change its hours in quarter-hours: from the middle of the day it borrows
 * from the next job; the last one simply grows the day.
 */
export const DAY_PX_PER_HOUR = 80;
const SNAP = 0.25;
const MIN = 0.25;
const snap = (h: number) => Math.max(MIN, Math.round(h / SNAP) * SNAP);

export function DayTrack({ jobs, editable, renderCard, onResize }: {
  jobs: BoardJob[];
  /** Whether hours may be dragged (the person may change this row; another team's jobs never). */
  editable: (job: BoardJob) => boolean;
  renderCard(job: BoardJob): ReactNode;
  onResize(changes: { id: string; hours: number }[]): void;
}) {
  const [live, setLive] = useState<Record<string, number> | null>(null);
  const drag = useRef<{ i: number; x: number; base: number[] } | null>(null);
  const hoursOf = (j: BoardJob, i: number) => live?.[j.id] ?? (drag.current?.base[i] ?? (j.hours ?? 1));
  const total = jobs.reduce((n, j, i) => n + hoursOf(j, i), 0);
  const width = Math.max(STANDARD_DAY_HOURS, total) * DAY_PX_PER_HOUR;

  function down(e: ReactPointerEvent, i: number) {
    e.stopPropagation();
    e.preventDefault();
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { i, x: e.clientX, base: jobs.map((j) => j.hours ?? 1) };
    setLive({});
  }
  function move(e: ReactPointerEvent) {
    const d = drag.current;
    if (!d) return;
    const delta = (e.clientX - d.x) / DAY_PX_PER_HOUR;
    const next: Record<string, number> = {};
    const mine = snap(d.base[d.i] + delta);
    if (d.i < jobs.length - 1 && editable(jobs[d.i + 1])) {
      // Zero-sum with the next job.
      const pair = d.base[d.i] + d.base[d.i + 1];
      const a = Math.min(mine, pair - MIN);
      next[jobs[d.i].id] = a;
      next[jobs[d.i + 1].id] = snap(pair - a);
    } else {
      next[jobs[d.i].id] = mine;
    }
    setLive(next);
  }
  function up() {
    const d = drag.current;
    drag.current = null;
    const changes = Object.entries(live ?? {})
      .map(([id, hours]) => ({ id, hours }))
      .filter((c) => {
        const i = jobs.findIndex((j) => j.id === c.id);
        return i >= 0 && d && c.hours !== d.base[i];
      });
    setLive(null);
    if (changes.length) onResize(changes);
  }

  return (
    <div className="tb-track" style={{ width }} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      <div className="tb-track-day" style={{ width: STANDARD_DAY_HOURS * DAY_PX_PER_HOUR }} />
      {jobs.map((j, i) => (
        <div key={j.id} className="tb-block" style={{ width: hoursOf(j, i) * DAY_PX_PER_HOUR }}
          title={`${hoursOf(j, i)}h · ${j.label}${editable(j) ? ` · drag the right edge to ${i < jobs.length - 1 ? "borrow time from the next job" : "extend the day"}` : ""}`}>
          {renderCard(j)}
          <span className="tb-block-h">{hoursOf(j, i)}h</span>
          {editable(j) && <span className="tb-block-edge" onPointerDown={(e) => down(e, i)} role="separator" aria-label={`Change ${j.label}'s hours`} />}
        </div>
      ))}
    </div>
  );
}
