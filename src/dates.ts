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
