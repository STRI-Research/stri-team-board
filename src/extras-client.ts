import type {
  Attachment, HoursView, MissReason, NewPlanItem, Overdue, PlanItem, PlanPatch, Todo, TodoDay, TodoInput, TodoTick, UploadLink,
} from "./extras";
import type { BoardJob } from "./types";

/**
 * The board's extras as a client component reaches them: through the tool's
 * own routes (`boardExtrasRoute` from `@stri/team-board/server`, mounted at
 * `{base}/[...path]`), which pass each change to Research Administration as
 * the signed-in person. Administration decides who may do what; a refusal
 * comes back in its words.
 */
export interface BoardExtras {
  // The week plan, and whether the signed-in person may change it.
  plan(): Promise<{ items: PlanItem[]; canPlan: boolean }>;
  addPlan(item: NewPlanItem): Promise<PlanItem>;
  changePlan(id: string, patch: PlanPatch): Promise<PlanItem>;
  dropPlan(id: string, reason?: string): Promise<void>;
  /** Give an item a day: it becomes a job there and leaves the plan. */
  schedulePlan(id: string, assigneeId: string | null, date: string): Promise<{ job: BoardJob }>;
  /** A job put back in the plan as still-needed work (deleted unless done, or `keepJob`). */
  planFromJob(jobId: string, opts: { importance: "high" | "normal"; neededBy: string | null; notes?: string; keepJob?: boolean }): Promise<PlanItem>;
  review(week: string): Promise<{ week: string; carried: PlanItem[]; uncommitted: PlanItem[] }>;
  commitWeek(ids: string[], week: string): Promise<{ rolled: number; skipped: number }>;
  // Personal to-dos.
  todoDays(staffIds: string[], from: string, to: string): Promise<TodoDay[]>;
  todos(staffId: string): Promise<{ todos: Todo[]; completions: TodoTick[] }>;
  addTodo(staffId: string, t: TodoInput): Promise<Todo>;
  changeTodo(id: string, patch: Partial<TodoInput>): Promise<Todo>;
  deleteTodo(id: string): Promise<void>;
  tickTodo(id: string, dueDate: string, done: boolean): Promise<void>;
  // Jobs left undone.
  overdue(sorted?: boolean): Promise<Overdue>;
  recordMisses(items: { jobId: string; missedDate: string; reason: MissReason; notes?: string }[]): Promise<void>;
  clearMiss(jobId: string, missedDate: string): Promise<void>;
  // Attachments.
  attachments(jobId: string): Promise<Attachment[]>;
  attach(jobId: string, file: File, title?: string): Promise<Attachment>;
  detach(jobId: string, attachmentId: string): Promise<void>;
  uploadLink(jobId: string): Promise<UploadLink>;
  /** A QR code for a link, as an image address. */
  qrSrc(url: string): string;
  // Overtime and TOIL.
  hours(from: string, to: string): Promise<HoursView>;
  recordHours(staffId: string, date: string, kind: "overtime" | "toil_accrued", hours: number, notes: string): Promise<void>;
  clearHours(staffId: string, date: string): Promise<void>;
  // Notes.
  /** A job's notes rewritten as a diary entry by Claude (nothing is saved). Leave it out and the button doesn't show. */
  polish?(text: string, context?: string): Promise<string>;
}

async function failure(res: Response, method: string, url: string): Promise<string> {
  const text = await res.text().catch(() => "");
  try {
    const j = JSON.parse(text) as { error?: unknown; message?: unknown };
    if (typeof j.error === "string" && j.error) return j.error;
    if (typeof j.message === "string" && j.message) return j.message;
  } catch { /* not JSON */ }
  if (res.status === 401) return "Your session has expired. Reload the page and sign in again.";
  return `${method} ${url} failed (${res.status})`;
}

export function httpBoardExtras(base = "/api/board/x"): BoardExtras {
  const call = async <T>(path: string, method = "GET", body?: unknown): Promise<T> => {
    const url = `${base}/${path}`;
    const form = body instanceof FormData;
    const res = await fetch(url, {
      method,
      cache: "no-store",
      headers: body === undefined || form ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : form ? body : JSON.stringify(body),
    });
    if (!res.ok) throw new Error(await failure(res, method, url));
    return (res.status === 204 ? undefined : await res.json()) as T;
  };
  const qs = (o: Record<string, string>) => new URLSearchParams(o).toString();
  const id = encodeURIComponent;
  return {
    plan: async () => { const r = await call<{ items: PlanItem[]; canPlan?: boolean }>("plan"); return { items: r.items, canPlan: r.canPlan === true }; },
    addPlan: (item) => call("plan", "POST", item),
    changePlan: (pid, patch) => call(`plan/${id(pid)}`, "PATCH", patch),
    dropPlan: (pid, reason = "") => call(`plan/${id(pid)}?${qs({ reason })}`, "DELETE"),
    schedulePlan: (pid, assigneeId, date) => call(`plan/${id(pid)}/schedule`, "POST", { assigneeId, date }),
    planFromJob: (jobId, o) => call("plan/from-job", "POST", { jobId, ...o }),
    review: (week) => call(`plan/review?${qs({ week })}`),
    commitWeek: (ids, week) => call("plan/review", "POST", { ids, week }),
    todoDays: async (staffIds, from, to) =>
      staffIds.length ? (await call<{ items: TodoDay[] }>(`todos?${qs({ staffIds: staffIds.join(","), from, to })}`)).items : [],
    todos: (staffId) => call(`people/${id(staffId)}/todos`),
    addTodo: (staffId, t) => call(`people/${id(staffId)}/todos`, "POST", t),
    changeTodo: (tid, patch) => call(`todos/${id(tid)}`, "PATCH", patch),
    deleteTodo: (tid) => call(`todos/${id(tid)}`, "DELETE"),
    tickTodo: (tid, dueDate, done) => call(`todos/${id(tid)}/done`, "PUT", { dueDate, done }),
    overdue: (sorted = false) => call(`overdue${sorted ? "?sorted=1" : ""}`),
    recordMisses: (items) => call("misses", "POST", { items }),
    clearMiss: (jobId, missedDate) => call(`misses?${qs({ jobId, missedDate })}`, "DELETE"),
    attachments: async (jobId) => (await call<{ items: Attachment[] }>(`jobs/${id(jobId)}/attachments`)).items,
    attach: (jobId, file, title) => {
      const f = new FormData();
      f.set("file", file);
      if (title) f.set("title", title);
      return call(`jobs/${id(jobId)}/attachments`, "POST", f);
    },
    detach: (jobId, aid) => call(`jobs/${id(jobId)}/attachments/${id(aid)}`, "DELETE"),
    uploadLink: (jobId) => call(`jobs/${id(jobId)}/upload-link`, "POST"),
    qrSrc: (url) => `${base}/qr?${qs({ url })}`,
    hours: (from, to) => call(`hours?${qs({ from, to })}`),
    recordHours: (staffId, date, kind, hours, notes) => call("hours", "POST", { staffId, date, kind, hours, notes }),
    clearHours: (staffId, date) => call(`hours?${qs({ staffId, date })}`, "DELETE"),
    polish: async (text, context) => (await call<{ text: string }>("polish", "POST", { text, context })).text,
  };
}
