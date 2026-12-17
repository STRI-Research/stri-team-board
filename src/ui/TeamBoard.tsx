"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import {
  DndContext, PointerSensor, KeyboardSensor, pointerWithin, rectIntersection, useDraggable, useDroppable, useSensor, useSensors,
  type CollisionDetection, type DragEndEvent,
} from "@dnd-kit/core";
import { dayLabel, isWeekend, today, type ViewMode } from "../dates";
import {
  PLANNED_ROW, STANDARD_DAY_HOURS, buildBoard, cellHours, cellId, dropPatch, isOverdue, isOwn, type BoardRow,
} from "../layout";
import type { AwaySource, JobStore } from "../store";
import type { AwayMap, AwayState, BoardJob, BoardPerson, JobPatch, JobTemplateOption, MarkAway, NewJob, Team } from "../types";
import {
  EXTRA_LABEL, QUADRANT_META, changesForDrop, extraHoursOn, fmtHours, sundayOf,
  type DayExtra, type HoursView, type PlanItem, type TodoDay,
} from "../extras";
import type { BoardExtras } from "../extras-client";
import { useBoard } from "./use-board";
import { JobPanel, type JobFields, type PanelTarget } from "./JobPanel";
import { Allocator, type AllocTarget } from "./Allocator";
import { JobsPalette } from "./JobsPalette";
import { BulkBar } from "./BulkBar";
import { DayTrack } from "./DayTrack";
import { AwayDialog } from "./AwayDialog";
import { WeekPlan, quadrantOf } from "./WeekPlan";
import { OverduePanel } from "./OverduePanel";
import { TodosDialog } from "./TodosDialog";
import { DayHoursPanel } from "./DayHoursPanel";
import { Attachments } from "./Attachments";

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

  // ── The old Planner board's extras (v0.7.0) ────────────────────────────
  /** The week plan, to-dos, jobs left undone, attachments and overtime / TOIL,
   *  through the tool's routes (`httpBoardExtras()` over `boardExtrasRoute`).
   *  Leave it out and the board is as before. */
  extras?: BoardExtras;
  /** The signed-in person's Administration id. */
  me?: string | null;
  /** May change the team's week plan. Leave it out and Research
   *  Administration says (its Team Admins, and those who administer everyone). */
  canPlan?: boolean;
  /** May change this person's to-dos and record their extra hours. Defaults
   *  to `canMarkAway`. */
  canActFor?: (personId: string) => boolean;
  /** Categories offered for a to-do. Defaults to the standard jobs' categories. */
  todoCategories?: string[];
  /** Anything to draw in a day's header (Grounds: the weather). */
  dayHeader?: (day: string) => ReactNode;

  // ── v0.8.0 ─────────────────────────────────────────────────────────────
  /** The tool's own fields in the job panel, saved with the job (Grounds: plots, trials, venue). */
  jobFields?: JobFields;

  // ── v0.9.0 ─────────────────────────────────────────────────────────────
  /** The day the board opens on (a link to a job: the job's day). Defaults to today. */
  start?: string;
  /** One click on an empty part of a day adds a job (v0.12.0). Default: a double-click. */
  singleClick?: boolean;
  /** Marking someone away is a tab in the add window, beside the job, instead of
   *  its own toolbar button (v0.12.0). The right-click menu still offers it. */
  awayWithJobs?: boolean;
  /** What the away form says about who sees the reason (v0.12.0). Default: Research Administration's wording. */
  awayNote?: ReactNode;
  /** The job and away windows move by their title bar, and stay where they were left (v0.13.0). */
  movable?: boolean;
  /** Adding work and marking someone away happen in the job allocator, a window
   *  beside the board that keeps a person and day as its target (v0.14.0). */
  allocator?: boolean;
  /** A category's colour in the allocator, by category name. */
  categoryTones?: Record<string, string>;
  /** The allocator's footnote: where the standard jobs are kept. */
  allocatorNote?: ReactNode;
  /** A job card's colour (its kind of work, say), on every view (v0.15.0). */
  cardTone?: (job: BoardJob) => string | undefined;
  /** The team's planned work as its own panel above the board, not its first row (v0.15.0). */
  plannedPanel?: boolean;
  /** Hovering a day lights up its person and its date (v0.15.0). */
  hoverCross?: boolean;
  /** Week is Monday to Sunday, month a calendar month, with the range named (v0.16.0). */
  calendar?: boolean;
  /** A Weekends button: off shows the working week. Weekend work still loads, and the button counts it (v0.16.0). */
  weekendToggle?: boolean;
  /** More views beside Day, Week and Month, that the app shows itself (the Consulting Planner's Year) (v0.16.0). */
  extraModes?: { label: string; onSelect(): void }[];
  /** Weekends and the standard jobs list as labelled on/off switches at the right of the bar,
   *  under "Show", instead of plain buttons among the views (v0.17.0). */
  showSwitches?: boolean;
  /** The colour of absences, for the allocator's Absence list (v0.17.0). */
  absenceTone?: string;
  /** A job to open once it is in view: a link from another app, such as a trial's jobs in
   *  Research Trials. Pass `start` as the job's day so it is loaded. */
  openJobId?: string;
}

/** Copied, ready to paste (the Planner's right-click clipboard). */
type Clip = { kind: "job"; job: BoardJob } | { kind: "plan"; item: PlanItem };

const AWAY_LABEL: Record<AwayState, string> = { away: "Away", remote: "WFH", offsite: "Off-site" };

/** "28 Jun – 4 Jul 2027", "June 2027" or "Mon 28 Jun 2027". */
function rangeLabel(days: string[], mode: ViewMode): string {
  const f = (d: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { ...o, timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));
  const a = days[0], b = days[days.length - 1];
  if (!a || !b) return "";
  if (mode === "day") return f(a, { weekday: "short", day: "numeric", month: "short", year: "numeric" });
  if (mode === "month" && a.endsWith("-01")) return f(a, { month: "long", year: "numeric" });
  const sameYear = a.slice(0, 4) === b.slice(0, 4);
  return `${f(a, { day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }) })} – ${f(b, { day: "numeric", month: "short", year: "numeric" })}`;
}

/** A job card's colour, from TeamBoard's `cardTone`. */
const ToneContext = createContext<((job: BoardJob) => string | undefined) | undefined>(undefined);

/** Drop where the pointer is (a wide card would otherwise land on the cell it mostly covers); by keyboard, where the card is. */
const underPointer: CollisionDetection = (args) => {
  const hits = pointerWithin(args);
  return hits.length ? hits : rectIntersection(args);
};
const PLAN_OPEN_KEY = (team: string) => `stri-board-plan-open:${team}`;
const ORDER_KEY = (team: string) => `stri-board-order:${team}`;
const PALETTE_KEY = (team: string) => `stri-board-palette:${team}`;

export function TeamBoard(props: TeamBoardProps) {
  const { team, people, store, awaySource, readOnly = false, canEditRow = () => true, templates, jobExtras, crowdedAt = 4, actions, extras } = props;
  const board = useBoard(team, store, { mode: props.mode, start: props.start, calendar: props.calendar });
  // The weekend folded away (as the Planner's redesign): still loaded, just not drawn.
  const WEEKEND_KEY = `stri-board-weekends:${team}`;
  const [weekends, setWeekends] = useState(!props.weekendToggle);
  useEffect(() => { if (props.weekendToggle) { try { setWeekends(window.localStorage.getItem(WEEKEND_KEY) === "1"); } catch { /* private mode */ } } }, [props.weekendToggle, WEEKEND_KEY]);
  const toggleWeekends = () => setWeekends((w) => { try { window.localStorage.setItem(WEEKEND_KEY, w ? "0" : "1"); } catch { /* private mode */ } return !w; });
  const drawn = useMemo(() => (weekends || board.mode === "day" ? board.days : board.days.filter((d) => !isWeekend(d))), [weekends, board.mode, board.days]);
  const weekendJobs = useMemo(() => (weekends ? 0 : board.jobs.filter((j) => j.team === team && j.date && isWeekend(j.date) && board.days.includes(j.date)).length), [weekends, board.jobs, board.days, team]);
  // The viewer's own order of the team's people, kept in this browser (the Planner's "your order").
  const [order, setOrder] = useState<string[]>([]);
  useEffect(() => { try { setOrder(JSON.parse(window.localStorage.getItem(ORDER_KEY(team)) ?? "[]")); } catch { setOrder([]); } }, [team]);
  const saveOrder = (ids: string[]) => { setOrder(ids); try { window.localStorage.setItem(ORDER_KEY(team), JSON.stringify(ids)); } catch { /* private mode */ } };
  // While a name is dragged, the rows move under it so the new order shows before it's dropped.
  const [preview, setPreview] = useState<string[] | null>(null);
  const shownOrder = preview ?? order;
  const layout = useMemo(() => {
    const l = buildBoard(team, people, board.jobs, board.days);
    if (!shownOrder.length) return l;
    const rank = new Map(shownOrder.map((id, i) => [id, i]));
    const members = l.rows.filter((r) => r.member).sort((a, b) => (rank.get(a.id) ?? 1e6) - (rank.get(b.id) ?? 1e6));
    return { ...l, rows: [...l.rows.filter((r) => r.planned), ...members, ...l.rows.filter((r) => !r.planned && !r.member)] };
  }, [team, people, board.jobs, board.days, shownOrder]);
  const [dragRow, setDragRow] = useState<string | null>(null);
  /** Over another name: move the dragged row to its place, as a preview. */
  function overRow(onto: string) {
    if (!dragRow || dragRow === onto) return;
    const ids = layout.rows.filter((r) => r.member).map((r) => r.id);
    const from = ids.indexOf(dragRow), to = ids.indexOf(onto);
    if (from < 0 || to < 0) return;
    ids.splice(from, 1);
    ids.splice(to, 0, dragRow);
    setPreview(ids);
  }
  function dropRow() {
    if (dragRow && preview) saveOrder(preview);
    setPreview(null);
    setDragRow(null);
  }
  function endRowDrag() { setPreview(null); setDragRow(null); }

  // Several jobs picked with Ctrl / Cmd and click; the palette of standard jobs; the clipboard.
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [palette, setPalette] = useState(false);
  useEffect(() => { try { setPalette(window.localStorage.getItem(PALETTE_KEY(team)) === "1"); } catch { /* */ } }, [team]);
  const togglePalette = () => setPalette((o) => { try { window.localStorage.setItem(PALETTE_KEY(team), o ? "0" : "1"); } catch { /* */ } return !o; });
  const [clip, setClip] = useState<Clip | null>(null);
  const [cardMenu, setCardMenu] = useState<{ x: number; y: number; clip: Clip } | null>(null);
  const [panel, setPanel] = useState<PanelTarget | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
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
  const canActFor = props.canActFor ?? canMarkAway;
  const marking = !!awaySource?.mark;
  /** The people the signed-in person may mark away. */
  const markable = layout.rows.filter((r) => !r.planned && canMarkAway(r.id));
  const [menu, setMenu] = useState<{ x: number; y: number; rowId: string; name: string; day: string } | null>(null);
  const [awayFor, setAwayFor] = useState<{ personId: string; date: string } | null>(null);
  // The job allocator: open, with who and when the next job lands on.
  const [alloc, setAlloc] = useState<{ target: AllocTarget | null; startOn: "list" | "absence"; n: number } | null>(null);

  // ── The extras: week plan, to-dos, overtime / TOIL, jobs left undone ───
  const personIds = useMemo(() => layout.rows.filter((r) => !r.planned).map((r) => r.id), [layout.rows]);
  const idsKey = personIds.join(",");
  const [plan, setPlan] = useState<PlanItem[]>([]);
  const [planLoading, setPlanLoading] = useState(!!extras);
  const [planError, setPlanError] = useState<string | null>(null);
  const [planOpen, setPlanOpen] = useState(false);
  const [planAllowed, setPlanAllowed] = useState(false);
  useEffect(() => { try { setPlanOpen(window.localStorage.getItem(PLAN_OPEN_KEY(team)) === "1"); } catch { /* private mode */ } }, [team]);
  const togglePlan = () => setPlanOpen((o) => { try { window.localStorage.setItem(PLAN_OPEN_KEY(team), o ? "0" : "1"); } catch { /* */ } return !o; });
  const loadPlan = useCallback(async () => {
    if (!extras) return;
    try { const r = await extras.plan(); setPlan(r.items); setPlanAllowed(r.canPlan); setPlanError(null); } catch (e) { setPlanError(e instanceof Error ? e.message : String(e)); } finally { setPlanLoading(false); }
  }, [extras]);
  useEffect(() => { void loadPlan(); }, [loadPlan]);

  const [todoDays, setTodoDays] = useState<TodoDay[]>([]);
  const [todoReload, setTodoReload] = useState(0);
  useEffect(() => {
    if (!extras) return;
    let gone = false;
    extras.todoDays(idsKey ? idsKey.split(",") : [], from, to).then((t) => { if (!gone) setTodoDays(t); }).catch(() => { if (!gone) setTodoDays([]); });
    return () => { gone = true; };
  }, [extras, idsKey, from, to, todoReload]);
  const todosByCell = useMemo(() => {
    const m = new Map<string, TodoDay[]>();
    for (const t of todoDays) { const k = cellId(t.staffId, t.dueDate); m.set(k, [...(m.get(k) ?? []), t]); }
    return m;
  }, [todoDays]);

  const [hours, setHours] = useState<HoursView>({ items: [], eligible: [] });
  const [hoursReload, setHoursReload] = useState(0);
  useEffect(() => {
    if (!extras) return;
    let gone = false;
    extras.hours(from, to).then((h) => { if (!gone) setHours(h); }).catch(() => { if (!gone) setHours({ items: [], eligible: [] }); });
    return () => { gone = true; };
  }, [extras, from, to, hoursReload]);
  const extraByCell = useMemo(() => new Map(hours.items.map((h) => [cellId(h.staffId, h.date), h])), [hours.items]);

  const [overdueCount, setOverdueCount] = useState(0);
  const [overdueOpen, setOverdueOpen] = useState(false);
  useEffect(() => {
    if (!extras) return;
    let gone = false;
    extras.overdue(false).then((o) => { if (!gone) setOverdueCount(o.overdue.filter((x) => !x.reason).length); }).catch(() => {});
    return () => { gone = true; };
  }, [extras, board.jobs]);

  const [todosFor, setTodosFor] = useState<{ id: string; name: string } | null>(null);
  const [hoursFor, setHoursFor] = useState<{ row: BoardRow; day: string; total: number; dayOff: boolean; x: number; y: number } | null>(null);
  const todoCategories = useMemo(
    () => props.todoCategories ?? [...new Set((templates ?? []).map((t) => t.category).filter((c): c is string => !!c))].sort(),
    [props.todoCategories, templates],
  );

  async function tick(t: TodoDay) {
    if (!extras) return;
    setTodoDays((all) => all.map((x) => (x.todoId === t.todoId && x.dueDate === t.dueDate ? { ...x, done: !t.done } : x)));
    try { await extras.tickTodo(t.todoId, t.dueDate, !t.done); } catch (e) { setNotice(e instanceof Error ? e.message : String(e)); }
    setTodoReload((n) => n + 1);
  }

  function openMenu(e: ReactMouseEvent, row: BoardRow, day: string) {
    const away = !row.planned && !!awaySource && canMarkAway(row.id) && !!(awaySource.mark || awaySource.clear);
    const paste = !readOnly && canEditRow(row.id);
    if (!away && !paste) return;
    e.preventDefault();
    setMenu({ x: e.clientX, y: e.clientY, rowId: row.id, name: row.name, day });
  }
  /** A copy of a job, or a week-plan card, made on this day and row. */
  async function paste(c: Clip, rowId: string, day: string) {
    const assigneeId = rowId === PLANNED_ROW ? null : rowId;
    if (c.kind === "job") {
      const extra = props.jobFields?.initial(c.job);
      await board.create({
        templateId: c.job.templateId ?? null, label: c.job.label, notes: c.job.notes ?? "", hours: c.job.hours ?? null,
        assigneeId, date: day, ...(extra && Object.keys(extra).length ? { extra } : {}),
      });
    } else {
      // A plan card copied onto a day makes the job and leaves the card in the plan (as the Planner).
      await board.create({
        templateId: c.item.templateId, label: c.item.title, notes: c.item.templateId ? c.item.notes : [c.item.title, c.item.notes].filter(Boolean).join("\n"),
        hours: c.item.estimatedHours != null && c.item.estimatedHours <= 24 ? c.item.estimatedHours : null, assigneeId, date: day,
      });
    }
  }
  async function applyBulk(patch: JobPatch) {
    const ids = [...picked];
    let failed = 0;
    for (const id of ids) if (!(await board.update(id, patch))) failed++;
    if (failed) setNotice(`${failed} of ${ids.length} couldn't be changed. The board says why above.`);
    else setPicked(new Set());
  }
  async function markAway(input: MarkAway): Promise<boolean> {
    if (!awaySource?.mark) return false;
    await awaySource.mark(input); // a refusal is shown in the dialog
    setAwayError(null);
    reloadAway();
    setHoursReload((n) => n + 1);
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
  // A link to one job (v0.9.0): open it when the board has loaded its day, once.
  const linked = useRef<string | null>(null);
  useEffect(() => {
    const id = props.openJobId;
    if (!id || linked.current === id || board.loading) return;
    linked.current = id;
    const job = board.jobs.find((j) => j.id === id);
    if (job) openJob(job);
    else setNotice("The linked job isn't on this board's days. It may have been moved or deleted.");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.openJobId, board.loading, board.jobs]);
  const startNew = (rowId: string | null, day: string | null) => {
    if (props.onCreate) props.onCreate(rowId, day ?? now);
    else if (props.allocator) setAlloc((a) => ({ target: { rowId, day: day ?? now }, startOn: "list", n: (a?.n ?? 0) + 1 }));
    else setPanel({ kind: "new", assigneeId: rowId, date: day });
  };
  /** Mark someone away: the allocator's Absence tab when there is one, else the dialog. */
  const startAway = (personId: string, date: string) => {
    if (props.allocator) setAlloc((a) => ({ target: { rowId: personId, day: date }, startOn: "absence", n: (a?.n ?? 0) + 1 }));
    else setAwayFor({ personId, date });
  };
  // The toolbar's New job: onto planned work if this person may, else their own row.
  const newRow = canEditRow(PLANNED_ROW) ? null : layout.rows.find((r) => !r.planned && canEditRow(r.id))?.id ?? null;
  const canAdd = !readOnly && (canEditRow(PLANNED_ROW) || newRow !== null);
  const canPlan = !!extras && !readOnly && (props.canPlan ?? planAllowed);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor),
  );

  async function onDragEnd(e: DragEndEvent) {
    if (readOnly || !e.over) return;
    const overId = String(e.over.id);
    const item = e.active.data.current?.plan as PlanItem | undefined;
    const job = e.active.data.current?.job as BoardJob | undefined;
    const tmpl = e.active.data.current?.template as JobTemplateOption | undefined;
    const quadrant = quadrantOf(overId);
    if (tmpl) {
      // A standard job from the palette: a job on that day, or an item in the plan.
      if (quadrant) {
        if (!extras || !canPlan) return;
        const meta = QUADRANT_META[quadrant];
        try {
          await extras.addPlan({ title: tmpl.name, templateId: tmpl.id, category: tmpl.category ?? "", importance: meta.importance, neededBy: meta.timeCritical ? sundayOf(now) : null, estimatedHours: tmpl.hours ?? null });
        } catch (err) { setNotice(err instanceof Error ? err.message : String(err)); }
        void loadPlan();
        return;
      }
      const target = dropPatch(overId);
      if (!target || !canEditRow(target.assigneeId ?? PLANNED_ROW)) return;
      await board.create({ templateId: tmpl.id, label: tmpl.name, assigneeId: target.assigneeId ?? null, date: target.date ?? null, hours: tmpl.hours ?? null });
      return;
    }
    if (item && extras) {
      try {
        if (quadrant) {
          const patch = changesForDrop(item, quadrant, now);
          if (Object.keys(patch).length) { setPlan((l) => l.map((i) => (i.id === item.id ? { ...i, ...patch } as PlanItem : i))); await extras.changePlan(item.id, patch); }
        } else {
          const target = dropPatch(overId);
          if (!target) return;
          setPlan((l) => l.filter((i) => i.id !== item.id));
          await extras.schedulePlan(item.id, target.assigneeId ?? null, target.date!);
          void board.refresh();
        }
      } catch (err) {
        setNotice(err instanceof Error ? err.message : "Couldn't schedule that. Try again.");
      }
      void loadPlan();
      return;
    }
    if (!job) return;
    if (quadrant) {
      // A job put back in the plan: still-needed work, ranked by the column.
      if (!extras || !canPlan || !isOwn(job, team)) return;
      const meta = QUADRANT_META[quadrant];
      try {
        await extras.planFromJob(job.id, { importance: meta.importance, neededBy: meta.timeCritical ? sundayOf(now) : null });
        setNotice(job.status === "Completed" ? `Copied "${job.label}" into the week plan.` : `Moved "${job.label}" back to the week plan.`);
      } catch (err) {
        setNotice(err instanceof Error ? err.message : String(err));
      }
      void board.refresh();
      void loadPlan();
      return;
    }
    const patch = dropPatch(overId);
    if (!patch) return;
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

  // The add window's tabs: a job or an absence, for the same person and day.
  const awayTab = !!props.awayWithJobs && !!awaySource?.mark && markable.length > 0;
  const awayPerson = (rowId: string | null) =>
    rowId && markable.some((r) => r.id === rowId) ? rowId
      : props.me && markable.some((r) => r.id === props.me) ? props.me : markable[0]?.id ?? null;
  const addTabs = (current: "job" | "away", personId: string | null, date: string | null) => awayTab ? (
    <div className="tb-tabs" role="tablist" aria-label="Add">
      <button type="button" role="tab" aria-selected={current === "job"} onClick={() => {
        if (current === "job") return;
        setAwayFor(null); setPanel({ kind: "new", assigneeId: personId, date });
      }}>Job</button>
      <button type="button" role="tab" aria-selected={current === "away"} onClick={() => {
        if (current === "away") return;
        const who = awayPerson(personId);
        if (!who) return;
        setPanel(null); setAwayFor({ personId: who, date: date ?? now });
      }}>Absence</button>
    </div>
  ) : undefined;

  // The planned work panel scrolls sideways with the board, so its days stay over the board's.
  const planned = layout.rows.find((r) => r.planned);
  const mainScroll = useRef<HTMLDivElement | null>(null);
  const plannedScroll = useRef<HTMLDivElement | null>(null);
  const syncScroll = (from: React.RefObject<HTMLDivElement | null>, to: React.RefObject<HTMLDivElement | null>) => {
    if (from.current && to.current && to.current.scrollLeft !== from.current.scrollLeft) to.current.scrollLeft = from.current.scrollLeft;
  };
  /** Hovering a day: its person and its date light up too (straight on the page, not a re-render). */
  const lit = useRef<Element[]>([]);
  const unhover = () => { for (const el of lit.current) el.removeAttribute("data-lit"); lit.current = []; };
  const hover = (e: ReactMouseEvent) => {
    if (!props.hoverCross) return;
    const cell = (e.target as Element).closest(".tb-cell, .tb-person");
    const rowId = cell?.getAttribute("data-row");
    const day = cell?.getAttribute("data-day");
    if (lit.current[0] === cell) return;
    unhover();
    if (!cell) return;
    const root = (e.currentTarget as Element).closest(".tb") ?? document;
    const els: Element[] = [cell];
    if (rowId) root.querySelectorAll(`.tb-person[data-row="${CSS.escape(rowId)}"]`).forEach((el) => els.push(el));
    if (day) root.querySelectorAll(`.tb-day[data-day="${CSS.escape(day)}"]`).forEach((el) => els.push(el));
    for (const el of els) el.setAttribute("data-lit", "");
    lit.current = els;
  };
  /** A row: its person (or the planned work) and its days. */
  const renderRow = (row: BoardRow) => {
              const open = todoDays.filter((t) => t.staffId === row.id && !t.done).length;
              return (
                <Row key={row.id} row={row} mine={!!props.me && row.id === props.me}
                  todos={extras && !row.planned && !row.guest ? { open, onOpen: () => setTodosFor({ id: row.id, name: row.name }) } : undefined}
                  order={row.member ? { dragging: dragRow === row.id, onStart: () => setDragRow(row.id), onOver: () => overRow(row.id), onDrop: dropRow, onEnd: endRowDrag } : undefined}>
                  {drawn.map((d) => {
                    const key = cellId(row.id, d);
                    const jobs = layout.cells.get(key) ?? [];
                    const editable = !readOnly && canEditRow(row.id);
                    const awayState = row.planned ? undefined : away?.get(key);
                    const total = cellHours(jobs);
                    const dayOff = awayState === "away";
                    const person = !row.planned;
                    const canRecord = !!extras && person && !readOnly && canActFor(row.id);
                    return (
                      <Cell
                        key={key} id={key} jobs={jobs} day={d} now={now}
                        away={awayState}
                        crowded={jobs.length >= crowdedAt}
                        editable={editable}
                        draggable={!readOnly}
                        compact={board.mode === "month"}
                        team={team}
                        person={person}
                        mine={!!props.me && row.id === props.me}
                        todos={extras && person ? todosByCell.get(key) : undefined}
                        onTick={tick}
                        extra={extras && person ? extraByCell.get(key) ?? null : null}
                        extraHours={canRecord ? extraHoursOn(total, d, dayOff) : 0}
                        onHours={canRecord ? (ev) => setHoursFor({ row, day: d, total, dayOff, x: ev.clientX, y: ev.clientY }) : undefined}
                        onStartAdd={() => startNew(row.planned ? null : row.id, d)}
                        singleClick={!!props.singleClick}
                        targeted={!!alloc?.target && alloc.target.day === d && (alloc.target.rowId === null ? row.planned : alloc.target.rowId === row.id)}
                        onJobClick={clickJob}
                        onCardMenu={copyMenu}
                        picked={picked}
                        dayView={dayView ? { editable: (j) => editable && isOwn(j, team), onResize: (changes) => { for (const c of changes) void board.update(c.id, { hours: c.hours }); } } : undefined}
                        onContextMenu={(e) => openMenu(e, row, d)}
                      />
                    );
                  })}
                </Row>
              );
  };

  const dayView = board.mode === "day";
  const cols = dayView
    ? "minmax(11rem, 14rem) minmax(min-content, 1fr)"
    : `minmax(11rem, 14rem) repeat(${drawn.length}, minmax(${board.mode === "month" ? "4.5rem" : "8rem"}, 1fr))`;
  /** A click on a card: Ctrl / Cmd picks it for a bulk change; otherwise it opens. */
  const clickJob = (job: BoardJob, e?: ReactMouseEvent) => {
    if (e && (e.ctrlKey || e.metaKey)) {
      if (readOnly || !isOwn(job, team) || !canEditRow(job.assigneeId ?? PLANNED_ROW)) return;
      setPicked((s) => { const n = new Set(s); if (n.has(job.id)) n.delete(job.id); else n.add(job.id); return n; });
      return;
    }
    openJob(job);
  };
  const copyMenu = (job: BoardJob) => (e: ReactMouseEvent) => {
    if (readOnly) return;
    e.preventDefault();
    e.stopPropagation();
    setCardMenu({ x: e.clientX, y: e.clientY, clip: { kind: "job", job } });
  };
  const memberRows = layout.rows.filter((r) => !r.planned && !r.guest);

  const dayHeads = drawn.map((d) => {
    const l = dayLabel(d);
    return (
      <div key={d} className="tb-day" data-day={d} data-weekend={isWeekend(d) || undefined} data-today={d === now || undefined}>
        <span className="tb-weekday">{l.weekday}</span> <b>{l.day}</b> <span className="tb-month">{l.month}</span>
        {props.dayHeader?.(d)}
      </div>
    );
  });

  return (
    <div className="tb" data-team={team} data-readonly={readOnly || undefined}>
      <div className="tb-bar">
        <strong className="tb-title">{team}</strong>
        <div className="tb-nav">
          <button type="button" onClick={board.prev} aria-label="Earlier">‹</button>
          <button type="button" onClick={board.goToday}>Today</button>
          <button type="button" onClick={board.next} aria-label="Later">›</button>
        </div>
        {props.calendar && <span className="tb-range">{rangeLabel(board.days, board.mode)}</span>}
        <div className="tb-modes" role="group" aria-label="View">
          {(["day", "week", "month"] as const).map((m) => (
            <button key={m} type="button" aria-pressed={board.mode === m} onClick={() => board.setMode(m)}>
              {m[0].toUpperCase() + m.slice(1)}
            </button>
          ))}
          {props.extraModes?.map((x) => (
            <button key={x.label} type="button" aria-pressed={false} onClick={x.onSelect}>{x.label}</button>
          ))}
        </div>
        {!props.showSwitches && props.weekendToggle && board.mode !== "day" && (
          <button type="button" className="tb-weekends" aria-pressed={weekends} onClick={toggleWeekends}
            title={weekends ? "Hide Saturday and Sunday" : weekendJobs ? `${weekendJobs} ${weekendJobs === 1 ? "job" : "jobs"} on the weekend, hidden` : "Show Saturday and Sunday"}>
            Weekends{weekendJobs > 0 && <span className="tb-count tb-count-warn">{weekendJobs}</span>}
          </button>
        )}
        {readOnly && <span className="tb-tag">Read-only</span>}
        {canAdd && (
          <button type="button" className="tb-primary" onClick={() => startNew(newRow, now)}>New job</button>
        )}
        {marking && markable.length > 0 && !props.awayWithJobs && !props.allocator && (
          <button type="button" onClick={() => startAway(markable[0].id, now)}>Mark away</button>
        )}
        {!props.showSwitches && !readOnly && (templates?.length ?? 0) > 0 && (
          <button type="button" aria-pressed={palette} onClick={togglePalette} title="Standard jobs to drag onto the board">Jobs</button>
        )}
        {extras && !readOnly && (
          <button type="button" className="tb-undone" data-some={overdueCount > 0 || undefined} onClick={() => setOverdueOpen(true)}
            title="Jobs past their day and not done">
            Left undone{overdueCount > 0 && <span className="tb-count">{overdueCount}</span>}
          </button>
        )}
        <span className="tb-spacer" />
        {props.showSwitches && (
          <div className="tb-switches" role="group" aria-label="Show">
            <span className="tb-switches-label">Show</span>
            {props.weekendToggle && board.mode !== "day" && (
              <button type="button" role="switch" className="tb-switch" aria-checked={weekends} onClick={toggleWeekends}
                title={weekends ? "Hide Saturday and Sunday" : "Show Saturday and Sunday"}>
                <span className="tb-switch-track" aria-hidden><span /></span>
                Weekends
                {!weekends && weekendJobs > 0 && (
                  <span className="tb-count tb-count-warn" title={`${weekendJobs} ${weekendJobs === 1 ? "job" : "jobs"} on the weekend, hidden`}>{weekendJobs}</span>
                )}
              </button>
            )}
            {!readOnly && (templates?.length ?? 0) > 0 && (
              <button type="button" role="switch" className="tb-switch" aria-checked={palette} onClick={togglePalette}
                title="A list of the standard jobs, to drag onto the board">
                <span className="tb-switch-track" aria-hidden><span /></span>
                Job list
              </button>
            )}
          </div>
        )}
        {actions}
      </div>
      {board.error && <div className="tb-error" role="alert">{board.error}</div>}
      {awayError && <div className="tb-error" role="alert">{awayError}</div>}
      {picked.size > 0 && (
        <BulkBar count={picked.size} rows={layout.rows} canEditRow={canEditRow} onApply={applyBulk} onClear={() => setPicked(new Set())} />
      )}
      {notice && (
        <div className="tb-notice" role="status">
          {notice} <button type="button" className="tbp-link" onClick={() => setNotice(null)} aria-label="Dismiss">×</button>
        </div>
      )}

      <ToneContext.Provider value={props.cardTone}>
      <DndContext sensors={sensors} collisionDetection={underPointer} onDragEnd={(e) => void onDragEnd(e)}>
        {extras && (
          <WeekPlan team={team} extras={extras} items={plan} loading={planLoading} error={planError} today={now} canPlan={canPlan}
            people={memberRows.map((r) => ({ id: r.id, name: r.name }))} templates={templates}
            open={planOpen} onToggle={togglePlan} onChanged={() => { void loadPlan(); void board.refresh(); }} onError={setNotice}
            onCopy={(item, e) => { e.preventDefault(); setCardMenu({ x: e.clientX, y: e.clientY, clip: { kind: "plan", item } }); }}
            pasteLabel={clip?.kind === "job" ? clip.job.label : null}
            onPaste={async (q) => {
              if (clip?.kind !== "job") return;
              const meta = QUADRANT_META[q];
              try { await extras.planFromJob(clip.job.id, { importance: meta.importance, neededBy: meta.timeCritical ? sundayOf(now) : null, keepJob: true }); } catch (err) { setNotice(err instanceof Error ? err.message : String(err)); }
              void loadPlan();
            }} />
        )}
        <div className="tb-body" data-palette={palette || undefined}>
        {palette && templates && <JobsPalette templates={templates} onClose={togglePalette} />}
        <div className="tb-stack">
        {props.plannedPanel && planned && (
          <section className="tb-planned" aria-label={planned.name}>
            <header className="tb-planned-head">
              <span className="tb-quiet">Work not yet given to anyone. Click a day to add to it; drag a job onto someone&apos;s row to give it to them.</span>
            </header>
            <div className="tb-scroll tb-scroll-planned" ref={plannedScroll} onScroll={() => syncScroll(plannedScroll, mainScroll)}>
              <div className="tb-grid" style={{ gridTemplateColumns: cols }} data-compact={board.mode === "month" || undefined} onMouseOver={hover} onMouseLeave={unhover}>
                <div className="tb-corner" aria-hidden />
                {dayHeads}
                {renderRow(planned)}
              </div>
            </div>
          </section>
        )}
        <div className="tb-scroll" ref={mainScroll} onScroll={() => syncScroll(mainScroll, plannedScroll)}>
          <div className="tb-grid" style={{ gridTemplateColumns: cols }} aria-busy={board.loading} data-compact={board.mode === "month" || undefined}
            onMouseOver={hover} onMouseLeave={unhover}>
            <div className="tb-corner">
              {order.length > 0 && <button type="button" className="tbp-link" onClick={() => saveOrder([])} title="Back to the team's order">your order · reset</button>}
            </div>
            {dayHeads}

            {(props.plannedPanel ? layout.rows.filter((r) => !r.planned) : layout.rows).map(renderRow)}
          </div>
        </div>
        </div>
        </div>

        {layout.unscheduled.length > 0 && (
          <div className="tb-rail">
            <h3>Not yet given a day <span>{layout.unscheduled.length}</span></h3>
            <div className="tb-rail-list">
              {layout.unscheduled.map((j) => (
                <Card key={j.id} job={j} now={now} team={team} draggable={!readOnly && canEditRow(j.assigneeId ?? PLANNED_ROW)} onClick={clickJob} onMenu={copyMenu(j)} picked={picked.has(j.id)} />
              ))}
            </div>
          </div>
        )}
      {alloc && (() => {
        const t = alloc.target;
        const row = t ? layout.rows.find((r) => (t.rowId === null ? r.planned : r.id === t.rowId)) : undefined;
        const who = t ? awayPerson(t.rowId) : null;
        return (
          <Allocator
            target={t}
            targetName={row?.name ?? (t?.rowId === null ? `${team} planned work` : null)}
            templates={(templates ?? [])}
            toneOf={(c) => props.categoryTones?.[c]}
            absenceTone={props.absenceTone}
            canAbsence={!!awaySource?.mark && markable.length > 0 && t?.rowId !== null}
            startOn={alloc.startOn}
            footnote={props.allocatorNote}
            onClose={() => setAlloc(null)}
            renderJob={(template, done) => (
              <JobPanel
                embedded
                cancelLabel="Back"
                target={{ kind: "new", assigneeId: t?.rowId ?? null, date: t?.day ?? null, template }}
                rows={layout.rows}
                templates={templates}
                readOnly={readOnly}
                canEditRow={canEditRow}
                canDelete={false}
                fields={props.jobFields}
                client={extras}
                onSave={(input) => savePanel({ kind: "new", assigneeId: t?.rowId ?? null, date: t?.day ?? null }, input)}
                onClose={done}
              />
            )}
            renderAbsence={(reason, done) => who ? (
              <AwayDialog
                embedded
                initialReason={reason}
                people={markable.filter((r) => !r.guest || r.id === who).map((r) => ({ id: r.id, name: r.name, guest: r.guest }))}
                personId={who}
                date={t?.day ?? now}
                allowWholeTeam={layout.rows.filter((r) => !r.planned && !r.guest).every((r) => canMarkAway(r.id))}
                source={awaySource!}
                onMark={markAway}
                onClose={done}
                onSaved={done}
                note={props.awayNote}
              />
            ) : <p className="tb-quiet tba-empty">There's no one you can mark away.</p>}
          />
        );
      })()}
      </DndContext>
      </ToneContext.Provider>

      {menu && (
        <div className="tb-menu-backdrop" onMouseDown={() => setMenu(null)} onContextMenu={(e) => { e.preventDefault(); setMenu(null); }}>
          <div className="tb-menu" role="menu" style={{ left: menu.x, top: menu.y }} onMouseDown={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.key === "Escape" && setMenu(null)}>
            <div className="tb-menu-head">{menu.name}, {dayLabel(menu.day).weekday} {dayLabel(menu.day).day} {dayLabel(menu.day).month}</div>
            {!readOnly && canEditRow(menu.rowId) && (
              <button type="button" role="menuitem" disabled={!clip}
                onClick={() => { if (clip) void paste(clip, menu.rowId, menu.day); setMenu(null); }}>
                {!clip ? "Nothing copied yet" : clip.kind === "job" ? `Paste "${clip.job.label}"` : `Schedule "${clip.item.title}" here`}
              </button>
            )}
            {awaySource?.mark && menu.rowId !== PLANNED_ROW && canMarkAway(menu.rowId) && (
              <button type="button" role="menuitem" autoFocus onClick={() => { startAway(menu.rowId, menu.day); setMenu(null); }}>
                Mark away…
              </button>
            )}
            {awaySource?.clear && menu.rowId !== PLANNED_ROW && canMarkAway(menu.rowId) && (
              <button type="button" role="menuitem" disabled={!away?.get(cellId(menu.rowId, menu.day))}
                onClick={() => { void clearAway(menu.rowId, menu.day); setMenu(null); }}>
                Clear away
              </button>
            )}
          </div>
        </div>
      )}

      {cardMenu && (
        <div className="tb-menu-backdrop" onMouseDown={() => setCardMenu(null)} onContextMenu={(e) => { e.preventDefault(); setCardMenu(null); }}>
          <div className="tb-menu" role="menu" style={{ left: cardMenu.x, top: cardMenu.y }} onMouseDown={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.key === "Escape" && setCardMenu(null)}>
            <button type="button" role="menuitem" autoFocus onClick={() => { setClip(cardMenu.clip); setCardMenu(null); }}>
              {cardMenu.clip.kind === "job" ? "Copy job" : "Copy"}
            </button>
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
          tabs={addTabs("away", awayFor.personId, awayFor.date)}
          note={props.awayNote}
          movable={!!props.movable}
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
          fields={props.jobFields}
          client={extras}
          onAutosave={panel.kind === "edit" ? async (notes) => {
            try { await store.update(panel.job.id, { notes }); return true; } catch { return false; }
          } : undefined}
          below={panel.kind === "edit" && extras ? (
            <Attachments extras={extras} jobId={panel.job.id}
              canChange={!readOnly && isOwn(panel.job, team) && canEditRow(panel.job.assigneeId ?? PLANNED_ROW)} />
          ) : undefined}
          onSave={(input) => savePanel(panel, input)}
          onDelete={panel.kind === "edit" ? () => board.remove(panel.job.id) : undefined}
          onClose={() => { setPanel(null); void board.refresh(); }}
          tabs={panel.kind === "new" ? addTabs("job", panel.assigneeId, panel.date) : undefined}
          movable={!!props.movable}
        />
      )}

      {overdueOpen && extras && (
        <OverduePanel extras={extras} canPlan={canPlan}
          complete={(job, h, notes) => board.update(job.id, { status: "Completed", hours: h, notes, completedViaRescue: true })}
          remove={(job) => board.remove(job.id)}
          onCount={setOverdueCount}
          onChanged={() => { void board.refresh(); void loadPlan(); }}
          onClose={() => setOverdueOpen(false)} />
      )}

      {todosFor && extras && (
        <TodosDialog extras={extras} personId={todosFor.id} name={todosFor.name} canManage={!readOnly && canActFor(todosFor.id)}
          categories={todoCategories} onChanged={() => setTodoReload((n) => n + 1)} onClose={() => setTodosFor(null)} />
      )}

      {hoursFor && extras && (
        <DayHoursPanel name={hoursFor.row.name} date={hoursFor.day} dayTotal={hoursFor.total} dayOff={hoursFor.dayOff}
          entry={extraByCell.get(cellId(hoursFor.row.id, hoursFor.day)) ?? null}
          overtimeEligible={hours.eligible.includes(hoursFor.row.id)}
          anchor={{ x: hoursFor.x, y: hoursFor.y }}
          onSave={async (kind, h, notes) => { await extras.recordHours(hoursFor.row.id, hoursFor.day, kind, h, notes); setHoursReload((n) => n + 1); }}
          onClear={async () => { await extras.clearHours(hoursFor.row.id, hoursFor.day); setHoursReload((n) => n + 1); }}
          onClose={() => setHoursFor(null)} />
      )}
    </div>
  );
}

function Row({ row, mine, todos, order, children }: {
  row: BoardRow;
  /** The signed-in person's own row: marked `data-me` for an app to style. */
  mine?: boolean;
  todos?: { open: number; onOpen(): void };
  /** The viewer's own order: drag a person's name onto another's; the rows move as it passes over them. */
  order?: { dragging: boolean; onStart(): void; onOver(): void; onDrop(): void; onEnd(): void };
  children: ReactNode;
}) {
  return (
    <>
      <div className="tb-person" data-planned={row.planned || undefined} data-me={mine || undefined} data-guest={row.guest || undefined} data-dragging={order?.dragging || undefined}
        draggable={!!order} onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; order?.onStart(); }}
        onDragOver={(e) => { if (order) { e.preventDefault(); order.onOver(); } }} onDrop={(e) => { e.preventDefault(); order?.onDrop(); }}
        onDragEnd={() => order?.onEnd()} data-row={row.id}
        title={order ? "Drag to put the rows in your own order" : undefined}>
        {order && <span className="tb-grip" aria-hidden>⠿</span>}
        <span className="tb-name">{row.name}</span>
        {row.teamAdmin && <span className="tb-badge" title="Team Admin">TA</span>}
        {row.guest && <span className="tb-badge tb-badge-guest" title="Not on this team; holds one of its jobs">Guest</span>}
        {todos && (
          <button type="button" className="tb-todo-btn" onClick={todos.onOpen} title="Personal to-dos" aria-label={`${row.name}'s to-dos`}>
            📋{todos.open > 0 && <span className="tb-count">{todos.open}</span>}
          </button>
        )}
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
  /** A person's row (not the team's planned work). */
  person: boolean;
  /** The signed-in person's own row, for an app to style. */
  mine?: boolean;
  todos?: TodoDay[];
  onTick(t: TodoDay): void;
  /** Overtime or TOIL recorded on this day. */
  extra: DayExtra | null;
  /** Hours past the day's expectation, when the signed-in person may record them. */
  extraHours: number;
  onHours?: (e: ReactMouseEvent) => void;
  onStartAdd(): void;
  /** One click on the day's empty space adds, rather than a double-click. */
  singleClick?: boolean;
  /** The allocator's target: where the next job lands. */
  targeted?: boolean;
  onJobClick?: (job: BoardJob, e?: ReactMouseEvent) => void;
  onCardMenu?: (job: BoardJob) => (e: ReactMouseEvent) => void;
  picked?: Set<string>;
  /** The day view: jobs as wide as their hours, resizable. */
  dayView?: { editable(job: BoardJob): boolean; onResize(changes: { id: string; hours: number }[]): void };
  onContextMenu?: (e: ReactMouseEvent) => void;
}

/** A past day's look, as the Planner's: done (all completed, a full day) or not. */
function pastState(jobs: BoardJob[], day: string, now: string, away?: AwayState): "done" | "short" | undefined {
  if (day >= now || !jobs.length || away === "away") return undefined;
  const allDone = jobs.every((j) => j.status === "Completed" || j.status === "Cancelled");
  return allDone && cellHours(jobs) >= STANDARD_DAY_HOURS ? "done" : "short";
}

function Cell(p: CellProps) {
  const { setNodeRef, isOver } = useDroppable({ id: p.id, disabled: !p.editable });
  const hours = cellHours(p.jobs);
  const past = p.person ? pastState(p.jobs, p.day, p.now, p.away) : undefined;
  return (
    <div
      ref={setNodeRef}
      className="tb-cell"
      data-over={(isOver && p.editable) || undefined}
      data-weekend={isWeekend(p.day) || undefined}
      data-away={p.away}
      data-crowded={p.crowded || undefined}
      data-locked={!p.editable || undefined}
      data-past={past}
      data-planned={!p.person || undefined}
      data-me={p.mine || undefined}
      onDoubleClick={() => !p.singleClick && p.editable && p.onStartAdd()}
      onClick={p.singleClick ? (e) => {
        // Only the day's own space: a card, a to-do or the hours open their own thing.
        if (!p.editable || (e.target as Element).closest(".tb-card, button, a, input, select, textarea, [role=button]")) return;
        p.onStartAdd();
      } : undefined}
      onContextMenu={p.onContextMenu}
      data-click-add={(p.singleClick && p.editable) || undefined}
      data-row={p.id.split("::")[0]} data-day={p.day}
      data-target={p.targeted || undefined}
      title={p.editable ? (p.singleClick ? "Click to add a job" : "Double-click to add a job") : "You can't change this row"}
    >
      {p.away && <span className="tb-away">{AWAY_LABEL[p.away]}</span>}
      {p.dayView ? (
        <DayTrack jobs={p.jobs} editable={p.dayView.editable} onResize={p.dayView.onResize}
          renderCard={(j) => <Card job={j} now={p.now} team={p.team} draggable={p.draggable && p.editable && isOwn(j, p.team)} onClick={p.onJobClick} onMenu={p.onCardMenu?.(j)} picked={p.picked?.has(j.id)} />} />
      ) : p.jobs.map((j) => (
        <Card key={j.id} job={j} now={p.now} team={p.team} draggable={p.draggable && p.editable && isOwn(j, p.team)} compact={p.compact}
          onClick={p.onJobClick} onMenu={p.onCardMenu?.(j)} picked={p.picked?.has(j.id)} />
      ))}
      {p.todos?.map((t) => (
        <button key={t.todoId} type="button" className="tb-todo" data-done={t.done || undefined}
          title={`${t.category}: click to ${t.done ? "un-tick" : "mark done"}`}
          onClick={(e) => { e.stopPropagation(); p.onTick(t); }} onDoubleClick={(e) => e.stopPropagation()}>
          {t.done ? "✓" : "○"} {t.title}
        </button>
      ))}
      {!p.compact && (p.extra || p.extraHours > 0) && (
        <button type="button" className="tb-extra" data-kind={p.extra?.kind ?? "suggest"} disabled={!p.onHours}
          title={p.extra ? `${EXTRA_LABEL[p.extra.kind]}: ${fmtHours(p.extra.hours)}${p.extra.notes ? `: ${p.extra.notes}` : ""}` : `${fmtHours(p.extraHours)} beyond the standard day: record as overtime or TOIL`}
          onClick={(e) => { e.stopPropagation(); p.onHours?.(e); }} onDoubleClick={(e) => e.stopPropagation()}>
          {p.extra ? `${p.extra.kind === "overtime" ? "OT" : "TOIL"} ${fmtHours(p.extra.hours)}` : `+${fmtHours(p.extraHours)}`}
        </button>
      )}
      {hours > 0 && !p.compact && (
        <span className="tb-hours" data-over={hours > STANDARD_DAY_HOURS || undefined} data-full={hours === STANDARD_DAY_HOURS || undefined}>
          {p.person ? `${fmtHours(hours).slice(0, -1)}/${STANDARD_DAY_HOURS}h` : fmtHours(hours)}
        </span>
      )}
    </div>
  );
}

function Card({ job, now, team, draggable, compact, onClick, onMenu, picked }: {
  job: BoardJob; now: string; team: Team; draggable: boolean; compact?: boolean;
  onClick?: (j: BoardJob, e?: ReactMouseEvent) => void; onMenu?: (e: ReactMouseEvent) => void; picked?: boolean;
}) {
  const foreign = !isOwn(job, team);
  const tone = useContext(ToneContext)?.(job);
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: job.id, data: { job }, disabled: !draggable });
  const style: CSSProperties = { ...(tone ? { ["--tb-tone" as string]: tone } : {}), ...(transform ? { transform: `translate(${transform.x}px, ${transform.y}px)`, zIndex: 50 } : {}) };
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
      style={style}
      data-toned={tone ? true : undefined}
      data-picked={picked || undefined}
      onClick={(e) => onClick?.(job, e)}
      onContextMenu={onMenu}
      onDoubleClick={(e) => e.stopPropagation()}
      title={`${foreign ? `${job.team}: ` : ""}${job.label}${job.notes ? `\n${job.notes}` : ""}`}
    >
      {foreign && <span className="tb-card-team">{job.team}</span>}
      <div className="tb-card-label">{job.label || "Untitled job"}</div>
      {job.notes && !compact && <div className="tb-card-notes">{job.notes}</div>}
    </div>
  );
}
