import type { AwayDay, AwayState, BoardJob, BoardPerson, JobPatch, JobStatus, JobTemplateOption, MarkAway, NewJob, Team } from "../types";
import type { MyTraining, TrainingSession } from "../training";
import type { NewsDay, NewsKind, NewsNote, TickerItem } from "../news";
import type { DayExtra, MissReason, NewPlanItem, Overdue, PlanItem, PlanPatch, Todo, TodoDay, TodoInput, TodoTick } from "../extras";

/**
 * Server-side client for Administration, the master of the Research staff
 * directory and the teams. Holds an API key, so never import this into a
 * client component (the `./server` entry exists to keep it out of bundles).
 *
 * Key scopes a team tool needs: `staff:read` (people and the change feed),
 * `teams:write` (reporting its user list), `jobs:read` and `jobs:write` (its
 * board), `absences:read` and `absences:write` (who is away, Mark away), `training:read`
 * and `training:write` (the person's own training, and marking self-study).
 * `staff:write` only if the tool adds people who never sign in.
 */

export interface AdministrationOptions {
  /** e.g. https://stri-research-admin.vercel.app. Not a host that redirects:
   *  a redirect drops the Authorization header. */
  baseUrl: string;
  apiKey: string;
  /** Vercel "Protection Bypass for Automation" secret, when Administration is a
   *  protected preview (the branch build). Sent as x-vercel-protection-bypass. */
  bypassToken?: string;
  fetch?: typeof fetch;
}

/** A job as Administration gives it (GET /api/v1/jobs). */
export interface AdminJob {
  id: string;
  team: Team;
  templateId: string | null;
  /** What the card says: the job's own name, else its standard job's. */
  name: string;
  category: string | null;
  assignee: { id: string; name: string } | null;
  date: string | null;
  status: JobStatus;
  notes: string;
  hours: number | null;
  venue: string;
  plots: { id: string; name: string }[];
  records: { app: string; kind: string; id: string; label: string }[];
  completedViaRescue: boolean;
  createdAt: string;
  updatedAt: string;
}

/** Administration's job as the board draws it. */
export function toBoardJob(j: AdminJob): BoardJob {
  return {
    id: j.id,
    team: j.team,
    assigneeId: j.assignee?.id ?? null,
    date: j.date,
    status: j.status,
    label: j.name,
    templateId: j.templateId,
    notes: j.notes,
    hours: j.hours,
    completedViaRescue: j.completedViaRescue,
    meta: {
      category: j.category,
      venue: j.venue || null,
      plotCount: j.plots.length,
      plots: j.plots,
      trialNames: j.records.filter((r) => r.kind === "trial").map((r) => r.label),
      records: j.records,
    },
  };
}

/** The board's change as Administration's PATCH body: only what was sent. */
export function toAdminPatch(p: JobPatch): Record<string, unknown> {
  // The tool's own fields first (plotIds, links, venue): Administration checks them.
  const out: Record<string, unknown> = { ...(p.extra ?? {}) };
  if (p.assigneeId !== undefined) out.assigneeId = p.assigneeId;
  if (p.date !== undefined) out.date = p.date;
  if (p.status !== undefined) out.status = p.status;
  if (p.hours !== undefined) out.hours = p.hours;
  if (p.notes !== undefined) out.notes = p.notes;
  if (p.templateId !== undefined) out.templateId = p.templateId;
  if (p.label !== undefined) out.name = p.label;
  if (p.completedViaRescue !== undefined) out.completedViaRescue = p.completedViaRescue;
  return out;
}

/** A job added on the board, as Administration's POST body. */
export function toAdminNew(team: Team, j: Omit<NewJob, "team">): Record<string, unknown> {
  // A job made from a standard job is named by it, unless the tool gives it its own name (extra.name).
  const own = typeof j.extra?.name === "string" ? j.extra.name : undefined;
  return { ...toAdminPatch(j), team, name: j.templateId ? own ?? "" : j.label };
}

/** Mark away as Administration's POST /absences body. */
export function toAdminAway(m: MarkAway): Record<string, unknown> {
  return {
    staffIds: m.personIds,
    startDate: m.startDate,
    endDate: m.endDate,
    category: m.reason,
    notes: m.notes ?? "",
    includeWeekends: m.includeWeekends === true,
    ...(m.reason === "toil" && m.toilHours !== undefined ? { toilHours: m.toilHours } : {}),
  };
}

/** An attachment as Administration gives it: `path` is in its private store. */
export interface AdminAttachment {
  id: string;
  jobId: string;
  title: string;
  path: string;
  mimeType: string | null;
  sizeBytes: number | null;
  createdAt: string;
}

/** One entry of GET /api/v1/changes. */
export interface Change {
  seq: string;
  at: string;
  entity: "person" | "site" | "plot" | "role" | "job";
  id: string;
  op: "upsert" | "delete";
  via: string | null;
}

/** One entry of a tool's user list, as reported to Administration. */
export interface ReportedMember {
  suiteUserId?: string | null;
  /** Administration's id, when the tool already knows it. */
  id?: string | null;
  name?: string | null;
  email?: string | null;
  role?: "Team Admin" | "User";
}

export class AdministrationError extends Error {
  status: number;
  body: string;
  constructor(status: number, body: string, message: string) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

/**
 * A stored file's path as Administration made it (`prefix/uuid-name.ext`,
 * letters, digits, `_`, `.` and `-` only), turned into URL segments. Null for
 * anything else: an empty, `.` or `..` segment, `%`, `\\` or `:`. Without
 * this, `..` passes through encodeURIComponent unchanged and the URL parser
 * collapses it, so `files/../../staff` would reach GET /api/v1/staff with
 * this app's key instead of the file route (F-527).
 */
export function storedFilePath(path: string): string | null {
  if (typeof path !== "string" || path.length === 0 || path.length > 512) return null;
  if (!/^[A-Za-z0-9_.-]+(\/[A-Za-z0-9_.-]+)*$/.test(path)) return null;
  const segments = path.split("/");
  if (segments.some((s) => /^\.+$/.test(s))) return null;
  return segments.map(encodeURIComponent).join("/");
}

function refuseDotSegments(path: string): void {
  if (path.split("?")[0].split("/").some((seg) => /^\.+$/.test(seg))) {
    throw new AdministrationError(400, "", `Refused a path with a dot segment: ${path.split("?")[0]}`);
  }
}

export function administration(opts: AdministrationOptions) {
  const base = opts.baseUrl.replace(/\/+$/, "");
  const f = opts.fetch ?? fetch;

  async function call<T>(path: string, init: RequestInit & { actor?: string } = {}): Promise<T> {
    const { actor, ...rest } = init;
    // An id of "." or ".." survives encodeURIComponent and would be collapsed
    // by the URL parser into a different endpoint. Refuse it outright.
    refuseDotSegments(path);
    const res = await f(`${base}/api/v1${path}`, {
      ...rest,
      redirect: "manual",
      headers: {
        authorization: `Bearer ${opts.apiKey}`,
        accept: "application/json",
        ...(rest.body ? { "content-type": "application/json" } : {}),
        ...(actor ? { "x-stri-actor": actor } : {}),
        ...(opts.bypassToken ? { "x-vercel-protection-bypass": opts.bypassToken } : {}),
        ...(rest.headers ?? {}),
      },
      cache: "no-store",
    });
    if (res.status >= 300 && res.status < 400) {
      throw new AdministrationError(res.status, "", `Administration redirected ${path}; point baseUrl at ${res.headers.get("location") ?? "the new host"} (a redirect drops the API key)`);
    }
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new AdministrationError(res.status, body, `Administration ${init.method ?? "GET"} ${path} failed (${res.status})`);
    }
    if (res.status === 204) return undefined as T;
    return (await res.json()) as T;
  }

  /** A multipart upload (an attachment), refused as `call` refuses. */
  async function upload<T>(path: string, form: FormData, actor?: string): Promise<T> {
    refuseDotSegments(path);
    const res = await f(`${base}/api/v1${path}`, {
      method: "POST",
      redirect: "manual",
      headers: {
        authorization: `Bearer ${opts.apiKey}`,
        accept: "application/json",
        ...(actor ? { "x-stri-actor": actor } : {}),
        ...(opts.bypassToken ? { "x-vercel-protection-bypass": opts.bypassToken } : {}),
      },
      body: form,
      cache: "no-store",
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new AdministrationError(res.status, body, `Administration POST ${path} failed (${res.status})`);
    }
    return (await res.json()) as T;
  }

  return {
    /** Everyone on the directory (former staff too: a past job still needs a
     *  name). Pass a team for just its members. */
    async people(team?: Team): Promise<BoardPerson[]> {
      const { items } = await call<{ items: BoardPerson[] }>("/staff?active=all");
      return team ? items.filter((p) => p.teams.some((t) => t.team === team)) : items;
    },

    /** One person, by Administration id or `suite:<suite user id>`. Null when gone. */
    async person(id: string): Promise<BoardPerson | null> {
      try {
        return await call<BoardPerson>(`/staff/${encodeURIComponent(id)}`);
      } catch (e) {
        if (e instanceof AdministrationError && e.status === 404) return null;
        throw e;
      }
    },

    /** Changes after `after` (a seq; "0" for everything), one page. */
    changes(after: string, limit = 500) {
      return call<{ items: Change[]; next: string; more: boolean }>(`/changes?after=${encodeURIComponent(after)}&limit=${limit}`);
    },

    /**
     * Tell Administration who uses this tool. `whole: true` (PUT) is the entire
     * list and anyone left out leaves the team; `whole: false` (POST) adds or
     * updates a few, e.g. at sign-in. Only the team's own tool's key may.
     */
    reportMembers(team: Team, members: ReportedMember[], whole: boolean) {
      return call<{ team: Team; members: number; changed: number; unknown: number }>(
        `/teams/${encodeURIComponent(team)}/members`,
        { method: whole ? "PUT" : "POST", body: JSON.stringify({ members }) },
      );
    },

    /**
     * A team's board for a window: its own jobs dated in it or undated, and
     * every other job in it assigned to one of its people (each row shows its
     * person's whole day). As the board draws them.
     */
    async boardJobs(team: Team, from: string, to: string): Promise<BoardJob[]> {
      const qs = new URLSearchParams({ team, from, to });
      return (await call<{ items: AdminJob[] }>(`/jobs?${qs}`)).items.map(toBoardJob);
    },

    /** The standard jobs a team uses (Task Management). */
    async templates(team: Team): Promise<JobTemplateOption[]> {
      const { items } = await call<{ items: { id: string; name: string; category: string | null; estimatedHours: number | null; locationMode?: string | null }[] }>(
        `/job-templates?team=${encodeURIComponent(team)}`,
      );
      return items.map((t) => ({
        id: t.id, name: t.name, category: t.category, hours: t.estimatedHours,
        ...(t.locationMode === "plot" || t.locationMode === "venue" || t.locationMode === "none" ? { locationMode: t.locationMode } : {}),
      }));
    },

    /** One job, as the board draws it; null when it's gone. */
    async job(id: string): Promise<BoardJob | null> {
      try {
        return toBoardJob(await call<AdminJob>(`/jobs/${encodeURIComponent(id)}`));
      } catch (e) {
        if (e instanceof AdministrationError && e.status === 404) return null;
        throw e;
      }
    },

    /** Add a job, as the signed-in person (`actor`: their Suite session token). */
    async createJob(actor: string, team: Team, job: Omit<NewJob, "team">): Promise<BoardJob> {
      return toBoardJob(await call<AdminJob>("/jobs", { method: "POST", body: JSON.stringify(toAdminNew(team, job)), actor }));
    },

    /** Move or change a job, as the signed-in person. */
    async updateJob(actor: string, id: string, patch: JobPatch): Promise<BoardJob> {
      return toBoardJob(await call<AdminJob>(`/jobs/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(toAdminPatch(patch)), actor }));
    },

    /** Delete a job, as the signed-in person. */
    async deleteJob(actor: string, id: string): Promise<void> {
      await call<void>(`/jobs/${encodeURIComponent(id)}`, { method: "DELETE", actor });
    },

    /** Who is away on each day of [from, to]: a state, never the reason. */
    async away(from: string, to: string): Promise<AwayDay[]> {
      const { items } = await call<{ items: { staffId: string; date: string; state: AwayState }[] }>(
        `/absences?${new URLSearchParams({ from, to })}`,
      );
      return items.map((i) => ({ personId: i.staffId, date: i.date, state: i.state }));
    },

    /** Mark people away, as the signed-in person: themselves, or the people of
     *  a team they administer. Returns the person-days marked. */
    async markAway(actor: string, input: MarkAway): Promise<number> {
      return (await call<{ marked: number }>("/absences", { method: "POST", body: JSON.stringify(toAdminAway(input)), actor })).marked;
    },

    /** Clear one person's day, as the signed-in person. */
    async clearAway(actor: string, personId: string, date: string): Promise<void> {
      await call<void>(`/absences?${new URLSearchParams({ staffId: personId, date })}`, { method: "DELETE", actor });
    },

    /** TOIL balances (hours) of the people the signed-in person may see. */
    async toilBalances(actor: string): Promise<Record<string, number>> {
      const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(new Date());
      const { balances } = await call<{ balances: { staffId: string; balance: number }[] }>(
        `/hours?${new URLSearchParams({ from: day, to: day })}`, { actor },
      );
      return Object.fromEntries(balances.map((b) => [b.staffId, b.balance]));
    },

    /** The signed-in person's training (`actor`: their Suite session token). */
    myTraining(actor: string): Promise<MyTraining> {
      return call<MyTraining>("/training/mine", { actor });
    },

    /** One session as the person sees it: the record, the outline, the resources. Null when gone. */
    async trainingSession(actor: string, id: string): Promise<TrainingSession | null> {
      try {
        return await call<TrainingSession>(`/training/${encodeURIComponent(id)}`, { actor });
      } catch (e) {
        if (e instanceof AdministrationError && e.status === 404) return null;
        throw e;
      }
    },

    /** The person has read this session's outline; `readSeconds` adds to their reading time. */
    selfComplete(actor: string, id: string, readSeconds = 0): Promise<{ readSeconds: number }> {
      return call(`/training/${encodeURIComponent(id)}/self-complete`, { method: "POST", body: JSON.stringify({ readSeconds }), actor });
    },

    /**
     * A training file from Administration's private store, as a Response to
     * send on from a route behind this app's sign-in (never a public path).
     * Null when there is no such file.
     */
    async trainingFile(path: string): Promise<Response | null> {
      const safe = storedFilePath(path);
      if (safe === null) return null;
      const res = await f(`${base}/api/v1/training/files/${safe}`, {
        redirect: "manual",
        headers: { authorization: `Bearer ${opts.apiKey}`, ...(opts.bypassToken ? { "x-vercel-protection-bypass": opts.bypassToken } : {}) },
        cache: "no-store",
      });
      if (res.status === 404) return null;
      if (!res.ok || !res.body) throw new AdministrationError(res.status, "", `Administration GET /training/files failed (${res.status})`);
      const headers = new Headers({ "x-content-type-options": "nosniff", "content-disposition": "inline", "cache-control": "private, max-age=300" });
      for (const h of ["content-type", "content-length"]) { const v = res.headers.get(h); if (v) headers.set(h, v); }
      return new Response(res.body, { headers });
    },

    /** The day's ticker (default today, London). With `actor`, `you` is the person's own thumbs. */
    async newsTicker(actor?: string | null, date?: string): Promise<TickerItem[]> {
      const { items } = await call<{ items: TickerItem[] }>(`/news/ticker${date ? `?date=${date}` : ""}`, { actor: actor ?? undefined });
      return items;
    },

    /** One day's notes with their reactions, as the person sees them. */
    newsDay(actor: string, date?: string): Promise<NewsDay> {
      return call<NewsDay>(`/news/notes${date ? `?date=${date}` : ""}`, { actor });
    },

    /** The person posts a note for a day (default today). */
    postNews(actor: string, input: { body: string; kind?: NewsKind; date?: string }): Promise<{ id: string }> {
      return call(`/news/notes`, { method: "POST", body: JSON.stringify(input), actor });
    },

    /** The person deletes a note they wrote. */
    deleteNews(actor: string, id: string): Promise<void> {
      return call(`/news/notes/${encodeURIComponent(id)}`, { method: "DELETE", actor });
    },

    /** The person's emoji on a note, on or off; returns the note. */
    reactNews(actor: string, id: string, emoji: string): Promise<NewsNote> {
      return call(`/news/notes/${encodeURIComponent(id)}/reactions`, { method: "POST", body: JSON.stringify({ emoji }), actor });
    },

    /** The person's thumbs on a note from the ticker: up, down or neither. */
    voteNews(actor: string, id: string, vote: "up" | "down" | null): Promise<void> {
      return call(`/news/notes/${encodeURIComponent(id)}/vote`, { method: "PUT", body: JSON.stringify({ vote }), actor });
    },

    /** One to three notes from a dictation, drafted by Administration's AI. Posts nothing. */
    async suggestNews(actor: string, transcript: string): Promise<string[]> {
      const { notes } = await call<{ notes: string[] }>(`/news/suggest`, { method: "POST", body: JSON.stringify({ transcript }), actor });
      return notes;
    },

    /** A standing announcement's image, as a Response to send on from a route behind this app's sign-in. Null when there is none. */
    async newsFile(path: string): Promise<Response | null> {
      const safe = storedFilePath(path);
      if (safe === null) return null;
      const res = await f(`${base}/api/v1/news/files/${safe}`, {
        redirect: "manual",
        headers: { authorization: `Bearer ${opts.apiKey}`, ...(opts.bypassToken ? { "x-vercel-protection-bypass": opts.bypassToken } : {}) },
        cache: "no-store",
      });
      if (res.status === 404) return null;
      if (!res.ok || !res.body) throw new AdministrationError(res.status, "", `Administration GET /news/files failed (${res.status})`);
      const headers = new Headers({ "x-content-type-options": "nosniff", "content-disposition": "inline", "cache-control": "private, max-age=300" });
      for (const h of ["content-type", "content-length"]) { const v = res.headers.get(h); if (v) headers.set(h, v); }
      return new Response(res.body, { headers });
    },

    // ── The board's extras (v0.7.0), kept in Administration for every team ──
    // Each change is made as the signed-in person (`actor`); Administration
    // decides. The key needs jobs:read and jobs:write (absences:read and
    // absences:write for hours).

    /** A team's week plan (items not yet given a day), and whether the person may change it. */
    async plan(actor: string, team: Team): Promise<{ items: PlanItem[]; canPlan: boolean }> {
      const r = await call<{ items: PlanItem[]; canPlan?: boolean }>(`/planned-work?${new URLSearchParams({ team })}`, { actor });
      return { items: r.items, canPlan: r.canPlan === true };
    },
    addPlan(actor: string, team: Team, item: NewPlanItem): Promise<PlanItem> {
      return call("/planned-work", { method: "POST", body: JSON.stringify({ ...item, team }), actor });
    },
    changePlan(actor: string, id: string, patch: PlanPatch): Promise<PlanItem> {
      return call(`/planned-work/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(patch), actor });
    },
    dropPlan(actor: string, id: string, reason = ""): Promise<void> {
      return call(`/planned-work/${encodeURIComponent(id)}?${new URLSearchParams({ reason })}`, { method: "DELETE", actor });
    },
    async schedulePlan(actor: string, id: string, assigneeId: string | null, date: string): Promise<{ item: PlanItem; job: BoardJob }> {
      const r = await call<{ item: PlanItem; job: AdminJob }>(`/planned-work/${encodeURIComponent(id)}/schedule`, { method: "POST", body: JSON.stringify({ assigneeId, date }), actor });
      return { item: r.item, job: toBoardJob(r.job) };
    },
    planFromJob(actor: string, jobId: string, o: { importance: "high" | "normal"; neededBy: string | null; notes?: string; keepJob?: boolean }): Promise<PlanItem> {
      return call("/planned-work/from-job", { method: "POST", body: JSON.stringify({ jobId, ...o }), actor });
    },
    review(actor: string, team: Team, week: string): Promise<{ week: string; carried: PlanItem[]; uncommitted: PlanItem[] }> {
      return call(`/planned-work/review?${new URLSearchParams({ team, week })}`, { actor });
    },
    commitWeek(actor: string, ids: string[], week: string): Promise<{ rolled: number; skipped: number }> {
      return call("/planned-work/review", { method: "POST", body: JSON.stringify({ ids, week }), actor });
    },

    /** The to-dos falling due for these people in [from, to] (up to 62 days). */
    async todoDays(staffIds: string[], from: string, to: string): Promise<TodoDay[]> {
      if (!staffIds.length) return [];
      return (await call<{ items: TodoDay[] }>(`/todos?${new URLSearchParams({ staffIds: staffIds.join(","), from, to })}`)).items;
    },
    todos(actor: string, staffId: string): Promise<{ todos: Todo[]; completions: TodoTick[] }> {
      return call(`/staff/${encodeURIComponent(staffId)}/todos`, { actor });
    },
    addTodo(actor: string, staffId: string, t: TodoInput): Promise<Todo> {
      return call(`/staff/${encodeURIComponent(staffId)}/todos`, { method: "POST", body: JSON.stringify(t), actor });
    },
    changeTodo(actor: string, id: string, patch: Partial<TodoInput>): Promise<Todo> {
      return call(`/todos/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(patch), actor });
    },
    deleteTodo(actor: string, id: string): Promise<void> {
      return call(`/todos/${encodeURIComponent(id)}`, { method: "DELETE", actor });
    },
    tickTodo(actor: string, id: string, dueDate: string, done: boolean): Promise<void> {
      return call(`/todos/${encodeURIComponent(id)}/done`, { method: "PUT", body: JSON.stringify({ dueDate, done }), actor });
    },

    /** A team's jobs left undone, with the reasons of the last 30 days. */
    async overdue(actor: string, team: Team, sorted = false): Promise<Overdue> {
      const r = await call<{ today: string; overdue: (AdminJob & { reason: Overdue["overdue"][number]["reason"] })[]; trends: Overdue["trends"] }>(
        `/jobs/overdue?${new URLSearchParams({ team, ...(sorted ? { sorted: "1" } : {}) })}`, { actor },
      );
      return {
        today: r.today,
        trends: r.trends,
        overdue: r.overdue.map(({ reason, ...j }) => ({ job: { ...toBoardJob(j), assigneeName: j.assignee?.name ?? null }, reason })),
      };
    },
    recordMisses(actor: string, items: { jobId: string; missedDate: string; reason: MissReason; notes?: string }[]): Promise<{ recorded: number }> {
      return call("/jobs/misses", { method: "POST", body: JSON.stringify({ items }), actor });
    },
    clearMiss(actor: string, jobId: string, missedDate: string): Promise<void> {
      return call(`/jobs/misses?${new URLSearchParams({ jobId, missedDate })}`, { method: "DELETE", actor });
    },

    /** A job's attachments; `path` opens through `jobFile`. */
    async attachments(actor: string, jobId: string): Promise<AdminAttachment[]> {
      return (await call<{ items: AdminAttachment[] }>(`/jobs/${encodeURIComponent(jobId)}/attachments`, { actor })).items;
    },
    /** Attach a file (a photo, PDF, Word or Excel file, up to 4 MB), as the signed-in person. */
    async attach(actor: string, jobId: string, file: Blob, name: string, title = ""): Promise<AdminAttachment> {
      const form = new FormData();
      form.set("file", file, name);
      if (title) form.set("title", title);
      return upload<AdminAttachment>(`/jobs/${encodeURIComponent(jobId)}/attachments`, form, actor);
    },
    detach(actor: string, jobId: string, attachmentId: string): Promise<void> {
      return call(`/jobs/${encodeURIComponent(jobId)}/attachments/${encodeURIComponent(attachmentId)}`, { method: "DELETE", actor });
    },
    /** A 15-minute phone photo link for one job. */
    uploadLink(actor: string, jobId: string): Promise<{ token: string; expiresAt: string }> {
      return call(`/jobs/${encodeURIComponent(jobId)}/upload-link`, { method: "POST", actor });
    },
    /** The job a phone link is for; null once it has expired. */
    async uploadLinkJob(token: string): Promise<{ jobId: string; name: string; date: string | null; assignee: string | null } | null> {
      try {
        return await call(`/upload-links/${encodeURIComponent(token)}`);
      } catch (e) {
        if (e instanceof AdministrationError && (e.status === 410 || e.status === 404)) return null;
        throw e;
      }
    },
    /** A photo from a phone link. Throws AdministrationError 410 once the link has expired. */
    uploadByLink(token: string, file: Blob, name: string, title = ""): Promise<AdminAttachment> {
      const form = new FormData();
      form.set("file", file, name);
      if (title) form.set("title", title);
      return upload<AdminAttachment>(`/upload-links/${encodeURIComponent(token)}`, form);
    },
    /** An attachment's bytes, as a Response to send on from a route behind this app's sign-in. Null when there is none. */
    async jobFile(path: string): Promise<Response | null> {
      const safe = storedFilePath(path);
      if (safe === null) return null;
      const res = await f(`${base}/api/v1/job-files/${safe}`, {
        redirect: "manual",
        headers: { authorization: `Bearer ${opts.apiKey}`, ...(opts.bypassToken ? { "x-vercel-protection-bypass": opts.bypassToken } : {}) },
        cache: "no-store",
      });
      if (res.status === 404) return null;
      if (!res.ok || !res.body) throw new AdministrationError(res.status, "", `Administration GET /job-files failed (${res.status})`);
      const headers = new Headers({ "x-content-type-options": "nosniff", "content-disposition": "inline", "cache-control": "private, max-age=300" });
      for (const h of ["content-type", "content-length"]) { const v = res.headers.get(h); if (v) headers.set(h, v); }
      return new Response(res.body, { headers });
    },

    /** Overtime and banked TOIL on people's days, and who may claim paid overtime. */
    async hours(actor: string, from: string, to: string): Promise<{ items: DayExtra[]; eligible: string[] }> {
      const r = await call<{ items: (Omit<DayExtra, "kind"> & { kind: string })[]; eligible?: string[] }>(`/hours?${new URLSearchParams({ from, to })}`, { actor });
      return {
        items: r.items.filter((i): i is DayExtra => i.kind === "overtime" || i.kind === "toil_accrued"),
        eligible: r.eligible ?? [],
      };
    },
    recordHours(actor: string, staffId: string, date: string, kind: "overtime" | "toil_accrued", hours: number, notes = ""): Promise<void> {
      return call("/hours", { method: "POST", body: JSON.stringify({ staffId, date, kind, hours, notes }), actor });
    },
    /** The day's overtime or banked TOIL, gone ("not extra after all"). */
    clearHours(actor: string, staffId: string, date: string): Promise<void> {
      return call(`/hours?${new URLSearchParams({ staffId, date })}`, { method: "DELETE", actor });
    },

    /** A job's notes rewritten as a diary entry by Administration's AI. Saves nothing. */
    async polish(actor: string, text: string, context?: string): Promise<string> {
      return (await call<{ text: string }>("/notes/polish", { method: "POST", body: JSON.stringify({ text, context }), actor })).text;
    },

    /** Add someone to this tool's team who may never sign in. `actor` is the
     *  signed-in person's Suite session token. Joins as a User. */
    addPerson(actor: string, input: { name: string; email?: string; jobTitle?: string; startDate?: string; endDate?: string }) {
      return call<BoardPerson>("/staff", { method: "POST", body: JSON.stringify(input), actor });
    },
  };
}

export type Administration = ReturnType<typeof administration>;

/**
 * Brings a tool's copy of the people up to date from the change feed: reads
 * every page after `cursor`, fetches each person named once, and hands the
 * tool upserts and deletes to apply to its own table (or memory). Returns the
 * cursor to keep. Sites, plots and roles are left to the tool's own handler.
 *
 * Run it every minute or so, and when a page loads after a quiet spell.
 */
export async function syncPeople(
  admin: Administration,
  cursor: string,
  apply: { upsert(p: BoardPerson): Promise<void> | void; remove(id: string): Promise<void> | void; other?(c: Change): Promise<void> | void },
): Promise<string> {
  let after = cursor || "0";
  for (;;) {
    const page = await admin.changes(after);
    // Latest op per person wins; fetch each once.
    const last = new Map<string, Change>();
    for (const c of page.items) {
      if (c.entity === "person") last.set(c.id, c);
      else await apply.other?.(c);
    }
    for (const [id, c] of last) {
      const p = c.op === "delete" ? null : await admin.person(id);
      if (p) await apply.upsert(p); else await apply.remove(id);
    }
    after = page.next;
    if (!page.more) return after;
  }
}
