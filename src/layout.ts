import type { BoardJob, BoardPerson, JobPatch, Team } from "./types";

/**
 * Turns people and jobs into one team's board: which rows, which cells, what
 * is in each. Pure, so every tool draws the same board from the same data.
 */

/** The row for the team's work nobody has been given yet (the Planner's
 *  "Grounds Planned Work" / "Trials Planned Work", now on every board). */
export const PLANNED_ROW = "__planned__";

export interface BoardRow {
  id: string;
  name: string;
  /** In this team's tool user list. */
  member: boolean;
  teamAdmin: boolean;
  /** Not on the team, but holds one of its jobs in view: someone from
   *  another team helping out, or a person Administration no longer lists. */
  guest: boolean;
  planned: boolean;
}

export interface BoardLayout {
  rows: BoardRow[];
  /** Keyed by cellId(row, day). */
  cells: Map<string, BoardJob[]>;
  /** This team's jobs with no day yet (the jobs rail). */
  unscheduled: BoardJob[];
}

export function cellId(rowId: string, day: string): string {
  return `${rowId}::${day}`;
}

export function parseCellId(id: string): { rowId: string; day: string } | null {
  const m = /^(.+)::(\d{4}-\d{2}-\d{2})$/.exec(id);
  return m ? { rowId: m[1], day: m[2] } : null;
}

/** What a drop on a cell changes. The team never changes on a drag. */
export function dropPatch(target: string): JobPatch | null {
  const c = parseCellId(target);
  if (!c) return null;
  return { assigneeId: c.rowId === PLANNED_ROW ? null : c.rowId, date: c.day };
}

export function membership(p: BoardPerson, team: Team) {
  return p.teams.find((t) => t.team === team) ?? null;
}

/** On the team's roster for any of these days: active, a member, and not
 *  before their start or after their end. */
export function onRoster(p: BoardPerson, team: Team, days: string[]): boolean {
  if (!p.active || !membership(p, team)) return false;
  const first = days[0];
  const last = days[days.length - 1];
  if (p.startDate && first && p.startDate > last) return false;
  if (p.endDate && last && p.endDate < first) return false;
  return true;
}

function display(p: BoardPerson): string {
  return p.knownAs?.trim() || p.name;
}

export function buildBoard(team: Team, people: BoardPerson[], jobs: BoardJob[], days: string[]): BoardLayout {
  const inView = new Set(days);
  const mine = jobs.filter((j) => j.team === team);
  const byId = new Map(people.map((p) => [p.id, p]));

  const members = people
    .filter((p) => onRoster(p, team, days))
    .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || display(a).localeCompare(display(b)))
    .map<BoardRow>((p) => ({
      id: p.id,
      name: display(p),
      member: true,
      teamAdmin: membership(p, team)?.teamRole === "Team Admin",
      guest: false,
      planned: false,
    }));
  const shown = new Set(members.map((r) => r.id));

  const guests: BoardRow[] = [];
  for (const j of mine) {
    if (!j.assigneeId || !j.date || !inView.has(j.date) || shown.has(j.assigneeId)) continue;
    shown.add(j.assigneeId);
    const p = byId.get(j.assigneeId);
    guests.push({
      id: j.assigneeId,
      name: p ? display(p) : "Someone no longer listed",
      member: false, teamAdmin: false, guest: true, planned: false,
    });
  }
  guests.sort((a, b) => a.name.localeCompare(b.name));

  const planned: BoardRow = { id: PLANNED_ROW, name: `${team} planned work`, member: false, teamAdmin: false, guest: false, planned: true };
  const rows = [planned, ...members, ...guests];

  const cells = new Map<string, BoardJob[]>();
  const unscheduled: BoardJob[] = [];
  const put = (key: string, j: BoardJob) => {
    const list = cells.get(key);
    if (list) list.push(j); else cells.set(key, [j]);
  };
  for (const j of mine) {
    if (!j.date) { unscheduled.push(j); continue; }
    if (!inView.has(j.date)) continue;
    put(cellId(j.assigneeId ?? PLANNED_ROW, j.date), j);
  }
  // A row shows its person's whole day: other teams' jobs too, read-only
  // (Sam, 4 Dec 2026). Only on rows already on this board; never on the
  // planned-work row or the rail, which are this team's own.
  for (const j of jobs) {
    if (j.team === team || !j.assigneeId || !j.date || !inView.has(j.date) || !shown.has(j.assigneeId)) continue;
    put(cellId(j.assigneeId, j.date), j);
  }
  return { rows, cells, unscheduled };
}

/** A job this board's team manages (others' show on their people's rows, read-only). */
export function isOwn(j: Pick<BoardJob, "team">, team: Team): boolean {
  return j.team === team;
}

/** Planned hours in a cell, cancelled jobs aside. */
export function cellHours(jobs: BoardJob[]): number {
  return jobs.reduce((n, j) => n + (j.status === "Cancelled" ? 0 : j.hours ?? 0), 0);
}

/** Past its day and neither done nor cancelled. */
export function isOverdue(j: BoardJob, todayIso: string): boolean {
  return !!j.date && j.date < todayIso && j.status !== "Completed" && j.status !== "Cancelled";
}

/** The Planner's standard working day, the line a cell is "full" at. */
export const STANDARD_DAY_HOURS = 7.5;
