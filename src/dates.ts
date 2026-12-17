/**
 * Day arithmetic in plain yyyy-mm-dd strings, in UTC so a day never shifts
 * with the viewer's clock or summer time.
 */

export type ViewMode = "day" | "week" | "month";

const DAY = 86_400_000;

export function isoDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function parseDay(s: string): Date {
  return new Date(`${s}T00:00:00Z`);
}

export function addDays(s: string, n: number): string {
  return isoDay(new Date(parseDay(s).getTime() + n * DAY));
}

/** Today in the UK, which is where every board's day starts. */
export function today(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(now);
}

/** The days a view shows, from `start`: one, a rolling seven, or 28 (as the Planner). */
export function visibleDays(start: string, mode: ViewMode): string[] {
  const n = mode === "day" ? 1 : mode === "week" ? 7 : 28;
  return Array.from({ length: n }, (_, i) => addDays(start, i));
}

/**
 * The days of a calendar view (v0.16.0): the week Monday to Sunday that holds
 * `start`, or the month it falls in, first to last.
 */
export function calendarDays(start: string, mode: ViewMode): string[] {
  if (mode === "day") return [start];
  if (mode === "week") {
    const back = (parseDay(start).getUTCDay() + 6) % 7; // Monday is 0
    const mon = addDays(start, -back);
    return Array.from({ length: 7 }, (_, i) => addDays(mon, i));
  }
  const first = `${start.slice(0, 7)}-01`;
  const d = parseDay(first);
  const n = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  return Array.from({ length: n }, (_, i) => addDays(first, i));
}

/** The calendar view before or after (v0.16.0): a day, a week, or the same day a month on. */
export function calendarStep(start: string, mode: ViewMode, dir: 1 | -1): string {
  if (mode === "day") return addDays(start, dir);
  if (mode === "week") return addDays(start, 7 * dir);
  const d = parseDay(`${start.slice(0, 7)}-01`);
  return isoDay(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + dir, 1)));
}

/** How far the arrows move: a day, except a week in month view (as the Planner). */
export function step(mode: ViewMode): number {
  return mode === "month" ? 7 : 1;
}

export function isWeekend(s: string): boolean {
  const d = parseDay(s).getUTCDay();
  return d === 0 || d === 6;
}

export function dayLabel(s: string): { weekday: string; day: string; month: string } {
  const d = parseDay(s);
  const f = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", { ...o, timeZone: "UTC" }).format(d);
  return { weekday: f({ weekday: "short" }), day: f({ day: "numeric" }), month: f({ month: "short" }) };
}
