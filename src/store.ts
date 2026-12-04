import type { BoardJob, JobPatch, NewJob, Team } from "./types";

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
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`${method} ${url} failed (${res.status})${text ? `: ${text.slice(0, 200)}` : ""}`);
    }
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
