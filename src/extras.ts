import { addDays, parseDay } from "./dates";
import type { BoardJob, Team } from "./types";

/**
 * The old Planner board's extras, on every team's board (v0.7.0; Sam, 8 Dec
 * 2026): the week plan and its Monday review, personal to-dos, jobs left
 * undone, attachments with a phone photo link, and overtime or TOIL on a
 * person's day. Kept in Research Administration; these are the shapes a board
 * sees, and the pure rules it needs to draw them at once while dragging.
 */

// ── The week plan ────────────────────────────────────────────────────────────

export type Importance = "high" | "normal";
export type Quadrant = "do_now" | "plan_in" | "fit_around" | "someday";
export type PlanStatus = "backlog" | "scheduled" | "done" | "dropped";

export interface PlanItem {
  id: string;
  team: Team;
  title: string;
  templateId: string | null;
  category: string;
  importance: Importance;
  /** yyyy-mm-dd or null. */
  neededBy: string | null;
  /** null: worked out from neededBy. */
  urgentOverride: boolean | null;
  estimatedHours: number | null;
  suggestedPerson: { id: string; name: string } | null;
  notes: string;
  status: PlanStatus;
  /** The Monday it was committed to. */
  plannedWeek: string | null;
  rolloverCount: number;
  createdAt: string;
}

export interface NewPlanItem {
  title: string;
  templateId?: string | null;
  category?: string;
  importance?: Importance;
  neededBy?: string | null;
  estimatedHours?: number | null;
  suggestedPersonId?: string | null;
  notes?: string;
}

export type PlanPatch = Partial<Omit<NewPlanItem, "title">> & { title?: string; urgentOverride?: boolean | null; plannedWeek?: string | null };

export const QUADRANTS: Quadrant[] = ["do_now", "plan_in", "fit_around", "someday"];

export const QUADRANT_META: Record<Quadrant, { label: string; blurb: string; importance: Importance; timeCritical: boolean }> = {
  do_now: { label: "Do this week", blurb: "Important and time-critical: event prep, faults, disease", importance: "high", timeCritical: true },
  plan_in: {
    label: "Plan it in",
    blurb: "Important but not yet pressing: renovation, servicing, training. The work that becomes an emergency if it keeps slipping",
    importance: "high", timeCritical: false,
  },
  fit_around: { label: "Fit around", blurb: "Time-critical but lower value: ad-hoc requests, tidy-ups", importance: "normal", timeCritical: true },
  someday: { label: "Someday", blurb: "Neither pressing nor critical: review now and then, drop freely", importance: "normal", timeCritical: false },
};

/** The Monday of the week holding `day` (weeks run Monday to Sunday). */
export function mondayOf(day: string): string {
  const w = parseDay(day).getUTCDay();
  return addDays(day, w === 0 ? -6 : 1 - w);
}
export const sundayOf = (day: string) => addDays(mondayOf(day), 6);

export function isTimeCritical(item: Pick<PlanItem, "neededBy" | "urgentOverride">, today: string): boolean {
  if (item.urgentOverride !== null && item.urgentOverride !== undefined) return item.urgentOverride;
  if (!item.neededBy) return false;
  return item.neededBy <= sundayOf(today);
}

export function quadrantFor(item: Pick<PlanItem, "importance" | "neededBy" | "urgentOverride">, today: string): Quadrant {
  const critical = isTimeCritical(item, today);
  if (item.importance === "high") return critical ? "do_now" : "plan_in";
  return critical ? "fit_around" : "someday";
}

/**
 * What dragging a card into a column changes, as in the Planner: importance
 * directly; time-critical through a real date where it can (the end of this
 * week, or pushed to next week when leaving a critical column), so the board
 * keeps itself up to date.
 */
export function changesForDrop(item: Pick<PlanItem, "importance" | "neededBy" | "urgentOverride">, target: Quadrant, today: string): PlanPatch {
  const meta = QUADRANT_META[target];
  const out: PlanPatch = {};
  if (item.importance !== meta.importance) out.importance = meta.importance;
  if (isTimeCritical(item, today) === meta.timeCritical) return out;
  out.urgentOverride = null;
  if (meta.timeCritical) out.neededBy = sundayOf(today);
  else if (item.neededBy && item.neededBy <= sundayOf(today)) out.neededBy = addDays(sundayOf(today), 7);
  return out;
}

export function isRolledOver(item: Pick<PlanItem, "plannedWeek" | "status">, today: string): boolean {
  return item.status === "backlog" && !!item.plannedWeek && item.plannedWeek < mondayOf(today);
}

export function weeksWaiting(createdAt: string, today: string): number {
  const ms = parseDay(today).getTime() - new Date(createdAt).getTime();
  return Number.isFinite(ms) ? Math.max(0, Math.floor(ms / (7 * 86_400_000))) : 0;
}

export function daysOverdue(neededBy: string | null, today: string): number {
  if (!neededBy) return 0;
  return Math.max(0, Math.round((parseDay(today).getTime() - parseDay(neededBy).getTime()) / 86_400_000));
}

/** Why a card sits where it does, shown on it. */
export function urgencyReason(item: Pick<PlanItem, "neededBy" | "urgentOverride">, today: string): string {
  if (item.urgentOverride === true) return "Marked urgent by hand";
  if (item.urgentOverride === false) return "Held back by hand";
  if (!item.neededBy) return "No date set";
  const over = daysOverdue(item.neededBy, today);
  if (over > 0) return `${over} day${over === 1 ? "" : "s"} past its date`;
  if (item.neededBy <= sundayOf(today)) return "Needed this week";
  return `Needed by ${shortDate(item.neededBy)}`;
}

/** "w/c 7 Dec": how a week reads. */
export function weekLabel(monday: string): string {
  return `w/c ${shortDate(monday)}`;
}

export function shortDate(day: string): string {
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format(parseDay(day));
}

// ── Personal to-dos ──────────────────────────────────────────────────────────

export type Recurrence = "once" | "weekly" | "biweekly" | "monthly";

export interface Todo {
  id: string;
  staffId: string;
  title: string;
  category: string;
  recurrence: Recurrence;
  recurrenceDayOfWeek: number | null;
  recurrenceWeekOfMonth: number | null;
  nextDate: string;
  active: boolean;
}

export interface TodoInput {
  title: string;
  category: string;
  recurrence: Recurrence;
  recurrenceDayOfWeek: number | null;
  recurrenceWeekOfMonth: number | null;
  nextDate: string;
  active?: boolean;
}

/** One day a to-do falls due, as a board draws it. */
export interface TodoDay {
  todoId: string;
  staffId: string;
  title: string;
  category: string;
  dueDate: string;
  done: boolean;
}

export interface TodoTick { todoId: string; title: string; dueDate: string; completedAt: string }

export const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const NTH_NAMES: Record<number, string> = { 1: "First", 2: "Second", 3: "Third", 4: "Fourth", 5: "Last" };

/** "Every Monday", "First Monday of month", "One-off"... */
export function recurrenceLabel(t: Pick<Todo, "recurrence" | "recurrenceDayOfWeek" | "recurrenceWeekOfMonth">): string {
  const day = t.recurrenceDayOfWeek !== null ? WEEKDAY_NAMES[t.recurrenceDayOfWeek] : null;
  switch (t.recurrence) {
    case "once": return "One-off";
    case "weekly": return day ? `Every ${day}` : "Every week";
    case "biweekly": return day ? `Every 2 weeks · ${day}` : "Every 2 weeks";
    case "monthly":
      return day && t.recurrenceWeekOfMonth ? `${NTH_NAMES[t.recurrenceWeekOfMonth]} ${day} of month` : "Every month (same date)";
  }
}

// ── Jobs left undone ─────────────────────────────────────────────────────────

export const MISS_REASONS = ["Weather", "Equipment", "Staffing", "Plot Unavailable", "Time Ran Out", "Other"] as const;
export type MissReason = (typeof MISS_REASONS)[number];

/** A job left undone, with why when it has been sorted. */
export interface OverdueJob {
  job: BoardJob & { assigneeName: string | null };
  reason: { reason: MissReason; notes: string } | null;
}

export interface Overdue {
  today: string;
  overdue: OverdueJob[];
  /** Reasons given in the last 30 days, by count. */
  trends: { reason: MissReason; count: number }[];
}

// ── Attachments ──────────────────────────────────────────────────────────────

export interface Attachment {
  id: string;
  jobId: string;
  title: string;
  /** Where the app serves it, behind its sign-in. */
  href: string;
  mimeType: string | null;
  sizeBytes: number | null;
  createdAt: string;
}

export interface UploadLink { token: string; url: string; expiresAt: string }

/** What may be attached: photos, PDFs, Word and Excel, up to 4 MB (as the Planner). */
export const ATTACH_ACCEPT = "image/*,application/pdf,.doc,.docx,.xls,.xlsx";
export const MAX_ATTACHMENT_BYTES = 4 * 1024 * 1024;

// ── Overtime and TOIL on a day ───────────────────────────────────────────────

export type ExtraKind = "overtime" | "toil_accrued";

/** Overtime or banked TOIL recorded on a person's day. */
export interface DayExtra { staffId: string; date: string; kind: ExtraKind; hours: number; notes: string }

export interface HoursView {
  /** The day choices recorded in the window, for the people the signed-in person may see. */
  items: DayExtra[];
  /** Who may claim paid overtime (everyone may bank TOIL). */
  eligible: string[];
}

export const STANDARD_DAY = 7.5;

/**
 * Hours beyond the day's expectation: past 7.5, or all of them on a weekend
 * or a day off (Away only; working from home or off-site is a working day).
 */
export function extraHoursOn(total: number, day: string, dayOff = false): number {
  const w = parseDay(day).getUTCDay();
  const t = Number.isFinite(total) ? total : 0;
  if (dayOff || w === 0 || w === 6) return Math.round(t * 100) / 100;
  return Math.max(0, Math.round((t - STANDARD_DAY) * 100) / 100);
}

export const EXTRA_LABEL: Record<ExtraKind, string> = { overtime: "Overtime", toil_accrued: "TOIL" };

export function fmtHours(h: number): string {
  return `${Number.isInteger(h) ? h : Number(h.toFixed(2))}h`;
}
