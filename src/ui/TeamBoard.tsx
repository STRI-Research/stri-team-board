"use client";

import { useCallback, useEffect, useMemo, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import {
  DndContext, PointerSensor, KeyboardSensor, useDraggable, useDroppable, useSensor, useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { dayLabel, isWeekend, today, type ViewMode } from "../dates";
import {
  PLANNED_ROW, STANDARD_DAY_HOURS, buildBoard, cellHours, cellId, dropPatch, isOverdue, isOwn, type BoardRow,
} from "../layout";
import type { AwaySource, JobStore } from "../store";
import type { AwayMap, AwayState, BoardJob, BoardPerson, JobPatch, JobTemplateOption, MarkAway, NewJob, Team } from "../types";
import { useBoard } from "./use-board";
import { JobPanel, type PanelTarget } from "./JobPanel";
import { AwayDialog } from "./AwayDialog";

export interface TeamBoardProps {
  team: Team;
  /** From Administration (people() or the tool's synced copy). */
  people: BoardPerson[];
  store: JobStore;
  /** Who is away, keyed `${personId}::${day}`: a fixed map. Prefer `awaySource`. */
  away?: AwayMap;
  /** Who is away, from Research Administration, loaded for the days in view.
   *  With `mark` and `clear`, the board offers Mark away and Clear away. */
  awaySource?: AwaySource;
  /** Whether the signed-in person may mark this row's person away (themselves;
   *  a Team Admin their team). Defaults to `canEditRow`, and to nobody on a
   *  read-only board. Administration decides in the end. */
  canMarkAway?: (rowId: string) => boolean;
  /** Administration's all-teams view: nothing can be moved or added. */
  readOnly?: boolean;
  /** Whether the signed-in person may change this row (a User only their
   *  own, a Team Admin any). Defaults to every row. */
  canEditRow?: (rowId: string) => boolean;
  /** The tool's standard jobs, offered in the job panel and new-job form. */
  templates?: JobTemplateOption[];
  /** The tool's own fields under the shared ones in the job panel (Grounds'
   *  plots and trials, say). Not shown on a new job. */
  jobExtras?: (job: BoardJob) => ReactNode;
  /** Replace the built-in job panel with the tool's own. */
  onJobClick?: (job: BoardJob) => void;
  /** Replace the built-in new-job form with the tool's own. */
  onCreate?: (rowId: string | null, day: string) => void;
  /** Jobs in one cell at which it is flagged as crowded (the Planner's conflict threshold). */
  crowdedAt?: number;
  mode?: ViewMode;
  /** Extra controls at the right of the toolbar. */
  actions?: ReactNode;
}

const AWAY_LABEL: Record<AwayState, string> = { away: "Away", remote: "WFH", offsite: "Off-site" };

export function TeamBoard(props: TeamBoardProps) {
  const { team, people, store, awaySource, readOnly = false, canEditRow = () => true, templates, jobExtras, crowdedAt = 4, actions } = props;
  const board = useBoard(team, store, { mode: props.mode });
  const layout = useMemo(() => buildBoard(team, people, board.jobs, board.days), [team, people, board.jobs, board.days]);
  const [panel, setPanel] = useState<PanelTarget | null>(null);
  const now = today();

  // ── Who is away ────────────────────────────────────────────────────────
  const from = board.days[0];
  const to = board.days[board.days.length - 1];
  const [loadedAway, setLoadedAway] = useState<AwayMap>(new Map());
  const [awayError, setAwayError] = useState<string | null>(null);
  const [awayReload, setAwayReload] = useState(0);
  const reloadAway = useCallback(() => setAwayReload((n) => n + 1), []);
  useEffect(() => {
    if (!awaySource) return;
    let gone = false;
    awaySource.list(from, to)
      .then((days) => { if (!gone) setLoadedAway(new Map(days.map((d) => [cellId(d.personId, d.date), d.state]))); })
      .catch((e: unknown) => { if (!gone) setAwayError(e instanceof Error ? e.message : String(e)); });
    return () => { gone = true; };
  }, [awaySource, from, to, awayReload]);
  const away = awaySource ? loadedAway : props.away;

  const canMarkAway = props.canMarkAway ?? ((rowId: string) => !readOnly && canEditRow(rowId));
  const marking = !!awaySource?.mark;
  /** The people the signed-in person may mark away. */
  const markable = layout.rows.filter((r) => !r.planned && canMarkAway(r.id));
  const [menu, setMenu] = useState<{ x: number; y: number; rowId: string; name: string; day: string } | null>(null);
  const [awayFor, setAwayFor] = useState<{ personId: string; date: string } | null>(null);

  function openMenu(e: ReactMouseEvent, row: BoardRow, day: string) {
    if (row.planned || !awaySource || !canMarkAway(row.id) || !(awaySource.mark || awaySource.clear)) return;
    e.preventDefault();
    setMenu({ x: e.clientX, y: e.clientY, rowId: row.id, name: row.name, day });
  }
  async function markAway(input: MarkAway): Promise<boolean> {
    if (!awaySource?.mark) return false;
    await awaySource.mark(input); // a refusal is shown in the dialog
    setAwayError(null);
    reloadAway();
    return true;
  }
  async function clearAway(personId: string, date: string) {
    try {
      await awaySource?.clear?.(personId, date);
      setAwayError(null);
      reloadAway();
    } catch (e) {
      setAwayError(e instanceof Error ? e.message : String(e));
    }
  }

  const openJob = props.onJobClick ?? ((job: BoardJob) => setPanel({ kind: "edit", job }));
  const startNew = (rowId: string | null, day: string | null) => {
    if (props.onCreate) props.onCreate(rowId, day ?? now);
    else setPanel({ kind: "new", assigneeId: rowId, date: day });
  };
  // The toolbar's New job: onto planned work if this person may, else their own row.
  const newRow = canEditRow(PLANNED_ROW) ? null : layout.rows.find((r) => !r.planned && canEditRow(r.id))?.id ?? null;
  const canAdd = !readOnly && (canEditRow(PLANNED_ROW) || newRow !== null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor),
  );

  function onDragEnd(e: DragEndEvent) {
    if (readOnly || !e.over) return;
    const job = e.active.data.current?.job as BoardJob | undefined;
    const patch = dropPatch(String(e.over.id));
    if (!job || !patch) return;
    // Another team's job is changed in that team's app.
    if (!isOwn(job, team)) return;
    if (!canEditRow(patch.assigneeId ?? PLANNED_ROW)) return;
    if (job.assigneeId === patch.assigneeId && job.date === patch.date) return;
    void board.update(job.id, patch);
  }

  async function savePanel(target: PanelTarget, input: JobPatch | Omit<NewJob, "team">): Promise<boolean> {
    if (target.kind === "new") return (await board.create(input as Omit<NewJob, "team">)) !== null;
    return board.update(target.job.id, input as JobPatch);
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
        {canAdd && (
          <button type="button" className="tb-primary" onClick={() => startNew(newRow, now)}>New job</button>
        )}
        {marking && markable.length > 0 && (
          <button type="button" onClick={() => setAwayFor({ personId: markable[0].id, date: now })}>Mark away</button>
        )}
        <span className="tb-spacer" />
        {actions}
      </div>
      {board.error && <div className="tb-error" role="alert">{board.error}</div>}
      {awayError && <div className="tb-error" role="alert">{awayError}</div>}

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
                      team={team}
                      onStartAdd={() => startNew(row.planned ? null : row.id, d)}
                      onJobClick={openJob}
                      onContextMenu={(e) => openMenu(e, row, d)}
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
                <Card key={j.id} job={j} now={now} team={team} draggable={!readOnly && canEditRow(j.assigneeId ?? PLANNED_ROW)} onClick={openJob} />
              ))}
            </div>
          </div>
        )}
      </DndContext>

      {menu && (
        <div className="tb-menu-backdrop" onMouseDown={() => setMenu(null)} onContextMenu={(e) => { e.preventDefault(); setMenu(null); }}>
          <div className="tb-menu" role="menu" style={{ left: menu.x, top: menu.y }} onMouseDown={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.key === "Escape" && setMenu(null)}>
            <div className="tb-menu-head">{menu.name}, {dayLabel(menu.day).weekday} {dayLabel(menu.day).day} {dayLabel(menu.day).month}</div>
            {awaySource?.mark && (
              <button type="button" role="menuitem" autoFocus onClick={() => { setAwayFor({ personId: menu.rowId, date: menu.day }); setMenu(null); }}>
                Mark away…
              </button>
            )}
            {awaySource?.clear && (
              <button type="button" role="menuitem" disabled={!away?.get(cellId(menu.rowId, menu.day))}
                onClick={() => { void clearAway(menu.rowId, menu.day); setMenu(null); }}>
                Clear away
              </button>
            )}
          </div>
        </div>
      )}

      {awayFor && awaySource && (
        <AwayDialog
          people={markable.filter((r) => !r.guest || r.id === awayFor.personId).map((r) => ({ id: r.id, name: r.name, guest: r.guest }))}
          personId={awayFor.personId}
          date={awayFor.date}
          allowWholeTeam={layout.rows.filter((r) => !r.planned && !r.guest).every((r) => canMarkAway(r.id))}
          source={awaySource}
          onMark={markAway}
          onClose={() => setAwayFor(null)}
        />
      )}

      {panel && (
        <JobPanel
          target={panel}
          rows={layout.rows}
          templates={templates}
          readOnly={readOnly || (panel.kind === "edit" && (!isOwn(panel.job, team) || !canEditRow(panel.job.assigneeId ?? PLANNED_ROW)))}
          lockedReason={panel.kind === "edit" && !isOwn(panel.job, team) ? `This is a ${panel.job.team} job. It is changed in the ${panel.job.team} app.` : undefined}
          canEditRow={canEditRow}
          canDelete={!!store.remove}
          extras={panel.kind === "edit" ? jobExtras?.(panel.job) : undefined}
          onSave={(input) => savePanel(panel, input)}
          onDelete={panel.kind === "edit" ? () => board.remove(panel.job.id) : undefined}
          onClose={() => setPanel(null)}
        />
      )}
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
  /** The board's team: other teams' jobs show read-only. */
  team: Team;
  onStartAdd(): void;
  onJobClick?: (job: BoardJob) => void;
  onContextMenu?: (e: ReactMouseEvent) => void;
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
      onContextMenu={p.onContextMenu}
      title={p.editable ? "Double-click to add a job" : "You can't change this row"}
    >
      {p.away && <span className="tb-away">{AWAY_LABEL[p.away]}</span>}
      {p.jobs.map((j) => (
        <Card key={j.id} job={j} now={p.now} team={p.team} draggable={p.draggable && p.editable && isOwn(j, p.team)} compact={p.compact} onClick={p.onJobClick} />
      ))}
      {hours > 0 && !p.compact && (
        <span className="tb-hours" data-over={hours > STANDARD_DAY_HOURS || undefined}>{fmtHours(hours)}</span>
      )}
    </div>
  );
}

function Card({ job, now, team, draggable, compact, onClick }: { job: BoardJob; now: string; team: Team; draggable: boolean; compact?: boolean; onClick?: (j: BoardJob) => void }) {
  const foreign = !isOwn(job, team);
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
      data-foreign={foreign || undefined}
      style={transform ? { transform: `translate(${transform.x}px, ${transform.y}px)`, zIndex: 50 } : undefined}
      onClick={() => onClick?.(job)}
      onDoubleClick={(e) => e.stopPropagation()}
      title={`${foreign ? `${job.team}: ` : ""}${job.label}${job.notes ? `\n${job.notes}` : ""}`}
    >
      {foreign && <span className="tb-card-team">{job.team}</span>}
      <div className="tb-card-label">{job.label || "Untitled job"}</div>
      {job.notes && !compact && <div className="tb-card-notes">{job.notes}</div>}
    </div>
  );
}

function fmtHours(h: number): string {
  return `${Number.isInteger(h) ? h : h.toFixed(1)}h`;
}
