import { addDays, isWeekend } from "./dates";
import type { AwayDay, BoardJob, JobPatch, MarkAway, NewJob, Team } from "./types";

/**
 * Where a tool keeps its jobs. Each tool owns its own (Sam, 3 Dec 2026): the
 * board only ever asks through this, so Grounds' Drizzle tables, ART's and a
 * new tool's raw SQL all look the same to it.
 */
export interface JobStore {
  /** This team's jobs dated within [from, to], plus every undated one. */
  list(team: Team, from: string, to: string): Promise<BoardJob[]>;
  create(job: NewJob): Promise<BoardJob>;
  update(id: string, patch: JobPatch): Promise<BoardJob | void>;
  /** Delete outright. Leave it out and the board offers no Delete. */
  remove?(id: string): Promise<void>;
}

/**
 * A store over the tool's own REST routes, for a client component:
 *
 *   GET   {base}?team=&from=&to=   -> { items: BoardJob[] }
 *   POST  {base}                    -> BoardJob
 *   PATCH {base}/{id}               -> BoardJob
 *
 * The routes are the tool's, behind its own sign-in and authz checks.
 */
export function httpJobStore(base: string, init?: RequestInit): JobStore {
  const call = async <T>(url: string, method: string, body?: unknown): Promise<T> => {
    const res = await fetch(url, {
      ...init,
      method,
      headers: { ...(init?.headers ?? {}), ...(body === undefined ? {} : { "content-type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!res.ok) throw new Error(await failure(res, method, url));
    return (res.status === 204 ? undefined : await res.json()) as T;
  };
  return {
    async list(team, from, to) {
      const qs = new URLSearchParams({ team, from, to });
      return (await call<{ items: BoardJob[] }>(`${base}?${qs}`, "GET")).items;
    },
    create: (job) => call<BoardJob>(base, "POST", job),
    update: (id, patch) => call<BoardJob | void>(`${base}/${encodeURIComponent(id)}`, "PATCH", patch),
    remove: (id) => call<void>(`${base}/${encodeURIComponent(id)}`, "DELETE"),
  };
}

/** A store held in memory: for tests, demos and Administration's read-only preview. */
export function memoryJobStore(seed: BoardJob[] = []): JobStore & { all(): BoardJob[] } {
  let jobs = seed.map((j) => ({ ...j }));
  let n = 0;
  return {
    all: () => jobs.map((j) => ({ ...j })),
    async list(team, from, to) {
      return jobs.filter((j) => j.team === team && (!j.date || (j.date >= from && j.date <= to))).map((j) => ({ ...j }));
    },
    async create(input) {
      const job: BoardJob = {
        id: `mem-${++n}`, status: "Scheduled", assigneeId: null, date: null, ...input,
      } as BoardJob;
      jobs.push(job);
      return { ...job };
    },
    async update(id, patch) {
      jobs = jobs.map((j) => (j.id === id ? { ...j, ...patch } : j));
      const j = jobs.find((x) => x.id === id);
      return j && { ...j };
    },
    async remove(id) {
      jobs = jobs.filter((j) => j.id !== id);
    },
  };
}

/**
 * The words to show for a refused request: the route's own `{ error }` when
 * it sends one (Administration's refusals are written for people), else the
 * status.
 */
async function failure(res: Response, method: string, url: string): Promise<string> {
  const text = await res.text().catch(() => "");
  try {
    const j = JSON.parse(text) as { error?: unknown };
    if (typeof j.error === "string" && j.error) return j.error;
  } catch { /* not JSON */ }
  return `${method} ${url} failed (${res.status})${text ? `: ${text.slice(0, 200)}` : ""}`;
}

/**
 * Who is away, and marking them: kept in Research Administration for every
 * team (Sam, 4 Dec 2026). The board only ever asks through this. Leave out
 * `mark` and `clear` and the board shows who is away without offering to
 * change it.
 */
export interface AwaySource {
  /** Everyone away on any day in [from, to]: a state, never the reason. */
  list(from: string, to: string): Promise<AwayDay[]>;
  /** Returns the number of person-days marked. */
  mark?(input: MarkAway): Promise<number>;
  clear?(personId: string, date: string): Promise<void>;
  /** TOIL balances (hours) of the people the signed-in person may see. */
  balances?(): Promise<Record<string, number>>;
}

/**
 * An away source over the tool's own routes, for a client component:
 *
 *   GET    {base}?from=&to=              -> { items: AwayDay[] }
 *   POST   {base}                         -> { marked: number }   (body: MarkAway)
 *   DELETE {base}?personId=&date=
 *   GET    {base}/balances                -> { balances: Record<personId, hours> }
 *
 * The routes are the tool's, behind its own sign-in; they pass the change to
 * Administration as the signed-in person, and Administration decides.
 */
export function httpAwaySource(base: string, init?: RequestInit): AwaySource {
  const call = async <T>(url: string, method: string, body?: unknown): Promise<T> => {
    const res = await fetch(url, {
      ...init,
      method,
      headers: { ...(init?.headers ?? {}), ...(body === undefined ? {} : { "content-type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
    });
    if (!res.ok) throw new Error(await failure(res, method, url));
    return (res.status === 204 ? undefined : await res.json()) as T;
  };
  return {
    async list(from, to) {
      return (await call<{ items: AwayDay[] }>(`${base}?${new URLSearchParams({ from, to })}`, "GET")).items;
    },
    async mark(input) {
      return (await call<{ marked: number }>(base, "POST", input)).marked;
    },
    clear: (personId, date) => call<void>(`${base}?${new URLSearchParams({ personId, date })}`, "DELETE"),
    async balances() {
      return (await call<{ balances: Record<string, number> }>(`${base}/balances`, "GET")).balances;
    },
  };
}

/** An away source in memory: for tests and demos. Weekends are skipped unless asked for. */
export function memoryAwaySource(seed: AwayDay[] = []): AwaySource & { all(): AwayDay[] } {
  let days = seed.map((d) => ({ ...d }));
  const stateOf = (r: MarkAway["reason"]) => (r === "wfh" ? "remote" : r === "offsite" ? "offsite" : "away") as AwayDay["state"];
  return {
    all: () => days.map((d) => ({ ...d })),
    async list(from, to) {
      return days.filter((d) => d.date >= from && d.date <= to).map((d) => ({ ...d }));
    },
    async mark(m) {
      let n = 0;
      for (let d = m.startDate, guard = 370; d <= m.endDate && guard > 0; d = addDays(d, 1), guard--) {
        if (!m.includeWeekends && isWeekend(d)) continue;
        for (const personId of m.personIds) {
          days = days.filter((x) => !(x.personId === personId && x.date === d));
          days.push({ personId, date: d, state: stateOf(m.reason) });
          n++;
        }
      }
      return n;
    },
    async clear(personId, date) {
      days = days.filter((x) => !(x.personId === personId && x.date === date));
    },
    async balances() {
      return {};
    },
  };
}
