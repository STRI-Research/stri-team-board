"use client";

import { useMemo, useState, type ReactNode } from "react";
import {
  DndContext, PointerSensor, KeyboardSensor, useDraggable, useDroppable, useSensor, useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { dayLabel, isWeekend, today, type ViewMode } from "../dates";
import {
  PLANNED_ROW, STANDARD_DAY_HOURS, buildBoard, cellHours, cellId, dropPatch, isOverdue, type BoardRow,
} from "../layout";
import type { JobStore } from "../store";
import type { AwayMap, AwayState, BoardJob, BoardPerson, Team } from "../types";
import { useBoard } from "./use-board";

export interface TeamBoardProps {
  team: Team;
  /** From Administration (people() or the tool's synced copy). */
  people: BoardPerson[];
  store: JobStore;
  /** Who is away, keyed `${personId}::${day}`. */
  away?: AwayMap;
  /** Administration's all-teams view: nothing can be moved or added. */
  readOnly?: boolean;
  /** Whether the signed-in person may change this row (a User only their
   *  own, a Team Admin any). Defaults to every row. */
  canEditRow?: (rowId: string) => boolean;
  /** Open the tool's own job panel. */
  onJobClick?: (job: BoardJob) => void;
  /** The tool's own new-job form. Without it, a double-click adds a job by name in the cell. */
  onCreate?: (rowId: string | null, day: string) => void;
  /** Jobs in one cell at which it is flagged as crowded (the Planner's conflict threshold). */
  crowdedAt?: number;
  mode?: ViewMode;
  /** Extra controls at the right of the toolbar. */
  actions?: ReactNode;
}

const AWAY_LABEL: Record<AwayState, string> = { away: "Away", remote: "WFH", offsite: "Off-site" };

export function TeamBoard(props: TeamBoardProps) {
  const { team, people, store, away, readOnly = false, canEditRow = () => true, onJobClick, onCreate, crowdedAt = 4, actions } = props;
  const board = useBoard(team, store, { mode: props.mode });
  const layout = useMemo(() => buildBoard(team, people, board.jobs, board.days), [team, people, board.jobs, board.days]);
  const [adding, setAdding] = useState<string | null>(null);
  const now = today();

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor),
  );

  function onDragEnd(e: DragEndEvent) {
    if (readOnly || !e.over) return;
    const job = e.active.data.current?.job as BoardJob | undefined;
    const patch = dropPatch(String(e.over.id));
    if (!job || !patch) return;
    if (!canEditRow(patch.assigneeId ?? PLANNED_ROW)) return;
    if (job.assigneeId === patch.assigneeId && job.date === patch.date) return;
    void board.update(job.id, patch);
  }

  async function add(row: BoardRow, day: string, label: string) {
    setAdding(null);
    if (!label.trim()) return;
    await board.create({ label: label.trim(), assigneeId: row.planned ? null : row.id, date: day, status: "Scheduled" });
  }

  const cols = `minmax(11rem, 14rem) repeat(${board.days.length}, minmax(${board.mode === "month" ? "4.5rem" : "8rem"}, 1fr))`;

  return (
    <div className="tb" data-team={team} data-readonly={readOnly || undefined}>
      <div className="tb-bar">
        <strong className="tb-title">{team}</strong>
        <div className="tb-nav">
          <button type="button" onClick={board.prev} aria-label="Earlier">‹</button>
          <button type="button" onClick={board.goToday}>Today</button>
          <button type="button" onClick={board.next} aria-label="Later">›</button>
        </div>
        <div className="tb-modes" role="group" aria-label="View">
          {(["day", "week", "month"] as const).map((m) => (
            <button key={m} type="button" aria-pressed={board.mode === m} onClick={() => board.setMode(m)}>
              {m[0].toUpperCase() + m.slice(1)}
            </button>
          ))}
        </div>
        {readOnly && <span className="tb-tag">Read-only</span>}
        <span className="tb-spacer" />
        {actions}
      </div>
      {board.error && <div className="tb-error" role="alert">{board.error}</div>}

      <DndContext sensors={sensors} onDragEnd={onDragEnd}>
        <div className="tb-scroll">
          <div className="tb-grid" style={{ gridTemplateColumns: cols }} aria-busy={board.loading} data-compact={board.mode === "month" || undefined}>
            <div className="tb-corner" />
            {board.days.map((d) => {
              const l = dayLabel(d);
              return (
                <div key={d} className="tb-day" data-weekend={isWeekend(d) || undefined} data-today={d === now || undefined}>
                  <span className="tb-weekday">{l.weekday}</span> <b>{l.day}</b> <span className="tb-month">{l.month}</span>
                </div>
              );
            })}

            {layout.rows.map((row) => (
              <Row key={row.id} row={row}>
                {board.days.map((d) => {
                  const key = cellId(row.id, d);
                  const jobs = layout.cells.get(key) ?? [];
                  const editable = !readOnly && canEditRow(row.id);
                  return (
                    <Cell
                      key={key} id={key} jobs={jobs} day={d} now={now}
                      away={row.planned ? undefined : away?.get(key)}
                      crowded={jobs.length >= crowdedAt}
                      editable={editable}
                      draggable={!readOnly}
                      compact={board.mode === "month"}
                      adding={adding === key}
                      onStartAdd={() => (onCreate ? onCreate(row.planned ? null : row.id, d) : setAdding(key))}
                      onAdd={(label) => add(row, d, label)}
                      onCancelAdd={() => setAdding(null)}
                      onJobClick={onJobClick}
                    />
                  );
                })}
              </Row>
            ))}
          </div>
        </div>

        {layout.unscheduled.length > 0 && (
          <div className="tb-rail">
            <h3>Not yet given a day <span>{layout.unscheduled.length}</span></h3>
            <div className="tb-rail-list">
              {layout.unscheduled.map((j) => (
                <Card key={j.id} job={j} now={now} draggable={!readOnly} onClick={onJobClick} />
              ))}
            </div>
          </div>
        )}
      </DndContext>
    </div>
  );
}

function Row({ row, children }: { row: BoardRow; children: ReactNode }) {
  return (
    <>
      <div className="tb-person" data-planned={row.planned || undefined} data-guest={row.guest || undefined}>
        <span className="tb-name">{row.name}</span>
        {row.teamAdmin && <span className="tb-badge" title="Team Admin">TA</span>}
        {row.guest && <span className="tb-badge tb-badge-guest" title="Not on this team; holds one of its jobs">Guest</span>}
      </div>
      {children}
    </>
  );
}

interface CellProps {
  id: string;
  day: string;
  now: string;
  jobs: BoardJob[];
  away?: AwayState;
  crowded: boolean;
  editable: boolean;
  draggable: boolean;
  compact: boolean;
  adding: boolean;
  onStartAdd(): void;
  onAdd(label: string): void;
  onCancelAdd(): void;
  onJobClick?: (job: BoardJob) => void;
}

function Cell(p: CellProps) {
  const { setNodeRef, isOver } = useDroppable({ id: p.id, disabled: !p.editable });
  const hours = cellHours(p.jobs);
  return (
    <div
      ref={setNodeRef}
      className="tb-cell"
      data-over={(isOver && p.editable) || undefined}
      data-weekend={isWeekend(p.day) || undefined}
      data-away={p.away}
      data-crowded={p.crowded || undefined}
      data-locked={!p.editable || undefined}
      onDoubleClick={() => p.editable && p.onStartAdd()}
      title={p.editable ? undefined : "You can't change this row"}
    >
      {p.away && <span className="tb-away">{AWAY_LABEL[p.away]}</span>}
      {p.jobs.map((j) => (
        <Card key={j.id} job={j} now={p.now} draggable={p.draggable && p.editable} compact={p.compact} onClick={p.onJobClick} />
      ))}
      {p.adding && (
        <input
          className="tb-add" autoFocus placeholder="New job, then Enter"
          onKeyDown={(e) => {
            // Empty the box first, so the blur that follows adds nothing twice.
            const v = e.currentTarget.value;
            if (e.key === "Enter") { e.currentTarget.value = ""; p.onAdd(v); }
            if (e.key === "Escape") { e.currentTarget.value = ""; p.onCancelAdd(); }
          }}
          onBlur={(e) => p.onAdd(e.currentTarget.value)}
        />
      )}
      {hours > 0 && !p.compact && (
        <span className="tb-hours" data-over={hours > STANDARD_DAY_HOURS || undefined}>{fmtHours(hours)}</span>
      )}
    </div>
  );
}

function Card({ job, now, draggable, compact, onClick }: { job: BoardJob; now: string; draggable: boolean; compact?: boolean; onClick?: (j: BoardJob) => void }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: job.id, data: { job }, disabled: !draggable });
  return (
    <div
      ref={setNodeRef}
      {...(draggable ? { ...listeners, ...attributes } : {})}
      className="tb-card"
      data-status={job.status}
      data-overdue={isOverdue(job, now) || undefined}
      data-dragging={isDragging || undefined}
      data-compact={compact || undefined}
      style={transform ? { transform: `translate(${transform.x}px, ${transform.y}px)`, zIndex: 50 } : undefined}
      onClick={() => onClick?.(job)}
      onDoubleClick={(e) => e.stopPropagation()}
      title={job.notes ? `${job.label}\n${job.notes}` : job.label}
    >
      <div className="tb-card-label">{job.label || "Untitled job"}</div>
      {job.notes && !compact && <div className="tb-card-notes">{job.notes}</div>}
    </div>
  );
}

function fmtHours(h: number): string {
  return `${Number.isInteger(h) ? h : h.toFixed(1)}h`;
}
