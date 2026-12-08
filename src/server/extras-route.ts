import QRCode from "qrcode";
import { AdministrationError, type AdminAttachment, type Administration } from "./administration";
import { MISS_REASONS, type Attachment } from "../extras";
import type { Team } from "../types";

/**
 * The board's extras (v0.7.0) for a team's tool, as one route handler. Mount
 * it once, behind the tool's sign-in:
 *
 *   // app/api/board/x/[...path]/route.ts
 *   export const { GET, POST, PATCH, PUT, DELETE } = boardExtrasRoute({
 *     team: "Software", admin: adminClient, actor: actorToken, signedIn,
 *   });
 *
 * and, outside the sign-in (the phone has none; the token is the whole
 * permission, for one job, for 15 minutes):
 *
 *   // app/api/phone-upload/[token]/route.ts
 *   export const { GET, POST } = phoneUploadRoute({ admin: adminClient });
 *   // app/m/upload/[token]/route.ts
 *   export const { GET } = phoneUploadPage({ appName: "Research Software" });
 *
 * Every change goes to Research Administration as the signed-in person, and
 * Administration decides; its refusal comes back in its words as `{ error }`.
 */
export interface ExtrasRouteOptions {
  team: Team;
  admin(): Administration | null;
  /** The signed-in person's Suite session token. */
  actor(): Promise<string | null>;
  /** null when someone is signed in; otherwise the response to send (401). */
  signedIn(req: Request): Promise<Response | null>;
  /** Where the route is mounted. Default /api/board/x. */
  base?: string;
  /** The phone page, a token appended. Default /m/upload/. */
  phonePath?: string;
}

type Handler = (req: Request, ctx: { params: Promise<{ path?: string[]; token?: string }> }) => Promise<Response>;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "private, no-store" } });
const err = (status: number, error: string) => json({ error }, status);
const noContent = () => new Response(null, { status: 204 });

/** Administration's refusal passed on as it was: its message says why. */
export function passOn(e: unknown): Response {
  if (e instanceof AdministrationError) {
    let message = e.message;
    try {
      const b = JSON.parse(e.body) as { error?: string; message?: string };
      message = b.error || b.message || message;
    } catch { /* not JSON */ }
    return err([400, 403, 404, 409, 410].includes(e.status) ? e.status : 502, message);
  }
  return err(502, e instanceof Error ? e.message : "Research Administration could not be reached");
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
class Bad extends Error {}
const day = (v: string | null, name: string) => { if (!v || !DAY.test(v)) throw new Bad(`${name} must be YYYY-MM-DD`); return v; };
const uuid = (v: string | undefined, name: string) => { if (!v || !UUID.test(v)) throw new Bad(`${name} is not an id`); return v; };

async function body(req: Request): Promise<Record<string, unknown>> {
  const b = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!b || typeof b !== "object" || Array.isArray(b)) throw new Bad("Send a JSON object");
  return b;
}

async function fileFrom(req: Request): Promise<{ file: File; title: string }> {
  const form = await req.formData().catch(() => null);
  const f = form?.get("file");
  if (!form || !(f instanceof File)) throw new Bad("Send the file as multipart form data, field \"file\"");
  const title = typeof form.get("title") === "string" ? String(form.get("title")).trim().slice(0, 200) : "";
  return { file: f, title };
}

export function boardExtrasRoute(o: ExtrasRouteOptions): Record<"GET" | "POST" | "PATCH" | "PUT" | "DELETE", Handler> {
  const base = (o.base ?? "/api/board/x").replace(/\/+$/, "");
  const phonePath = o.phonePath ?? "/m/upload/";
  const toAttachment = (a: AdminAttachment): Attachment => ({
    id: a.id, jobId: a.jobId, title: a.title, mimeType: a.mimeType, sizeBytes: a.sizeBytes, createdAt: a.createdAt,
    href: `${base}/files/${a.path.split("/").map(encodeURIComponent).join("/")}`,
  });

  const handle = (method: string): Handler => async (req, ctx) => {
    const refused = await o.signedIn(req);
    if (refused) return refused;
    const admin = o.admin();
    if (!admin) return err(503, "Research Administration is not connected on this deployment");
    const path = (await ctx.params).path ?? [];
    const url = new URL(req.url);
    const sp = url.searchParams;
    const route = `${method} ${path.map((p, i) => (i > 0 && (UUID.test(p) || path[0] === "files") ? ":id" : p)).join("/")}`;
    try {
      // Reads that need no person.
      if (route.startsWith("GET files")) {
        const r = await admin.jobFile(path.slice(1).join("/"));
        return r ?? err(404, "No such file");
      }
      if (route === "GET qr") {
        const target = sp.get("url") ?? "";
        // Only this app's own phone links.
        if (!target.startsWith(`${url.origin}${phonePath}`)) return err(400, "Not a phone upload link");
        const png = await QRCode.toBuffer(target, { width: 320, margin: 1, errorCorrectionLevel: "M" });
        return new Response(new Uint8Array(png), { headers: { "content-type": "image/png", "cache-control": "private, max-age=900" } });
      }
      if (route === "GET todos") {
        const ids = (sp.get("staffIds") ?? "").split(",").filter(Boolean);
        return json({ items: await admin.todoDays(ids, day(sp.get("from"), "from"), day(sp.get("to"), "to")) });
      }

      const actor = await o.actor();
      if (!actor) return err(401, "Sign in again");
      const id = path[1];
      switch (route) {
        // ── The week plan
        case "GET plan": return json(await admin.plan(actor, o.team));
        case "POST plan": return json(await admin.addPlan(actor, o.team, (await body(req)) as never), 201);
        case "PATCH plan/:id": {
          // The team is this board's; another team's plan is changed in its app.
          const { team: _t, ...patch } = await body(req);
          void _t;
          return json(await admin.changePlan(actor, uuid(id, "id"), patch));
        }
        case "DELETE plan/:id": await admin.dropPlan(actor, uuid(id, "id"), sp.get("reason") ?? ""); return noContent();
        case "POST plan/:id/schedule": {
          const b = await body(req);
          const assignee = b.assigneeId == null || b.assigneeId === "" ? null : uuid(String(b.assigneeId), "assigneeId");
          return json(await admin.schedulePlan(actor, uuid(id, "id"), assignee, day(String(b.date ?? ""), "date")), 201);
        }
        case "POST plan/from-job": {
          const b = await body(req);
          return json(await admin.planFromJob(actor, uuid(String(b.jobId ?? ""), "jobId"), {
            importance: b.importance === "high" ? "high" : "normal",
            neededBy: b.neededBy ? day(String(b.neededBy), "neededBy") : null,
            notes: typeof b.notes === "string" ? b.notes : undefined,
            keepJob: b.keepJob === true,
          }), 201);
        }
        case "GET plan/review": return json(await admin.review(actor, o.team, day(sp.get("week"), "week")));
        case "POST plan/review": {
          const b = await body(req);
          if (!Array.isArray(b.ids)) throw new Bad("ids must be a list");
          return json(await admin.commitWeek(actor, b.ids.map(String), day(String(b.week ?? ""), "week")));
        }
        // ── Personal to-dos
        case "GET people/:id/todos": return json(await admin.todos(actor, uuid(id, "id")));
        case "POST people/:id/todos": return json(await admin.addTodo(actor, uuid(id, "id"), (await body(req)) as never), 201);
        case "PATCH todos/:id": return json(await admin.changeTodo(actor, uuid(id, "id"), (await body(req)) as never));
        case "DELETE todos/:id": await admin.deleteTodo(actor, uuid(id, "id")); return noContent();
        case "PUT todos/:id/done": {
          const b = await body(req);
          await admin.tickTodo(actor, uuid(id, "id"), day(String(b.dueDate ?? ""), "dueDate"), b.done === true);
          return noContent();
        }
        // ── Jobs left undone
        case "GET overdue": return json({ ...(await admin.overdue(actor, o.team, sp.get("sorted") === "1")), reasons: MISS_REASONS });
        case "POST misses": {
          const b = await body(req);
          if (!Array.isArray(b.items)) throw new Bad("items must be a list");
          await admin.recordMisses(actor, b.items as never);
          return noContent();
        }
        case "DELETE misses": await admin.clearMiss(actor, uuid(sp.get("jobId") ?? "", "jobId"), day(sp.get("missedDate"), "missedDate")); return noContent();
        // ── Attachments
        case "GET jobs/:id/attachments": return json({ items: (await admin.attachments(actor, uuid(id, "id"))).map(toAttachment) });
        case "POST jobs/:id/attachments": {
          const { file, title } = await fileFrom(req);
          return json(toAttachment(await admin.attach(actor, uuid(id, "id"), file, file.name || "file", title)), 201);
        }
        case "DELETE jobs/:id/attachments/:id": await admin.detach(actor, uuid(id, "id"), uuid(path[3], "attachmentId")); return noContent();
        case "POST jobs/:id/upload-link": {
          const l = await admin.uploadLink(actor, uuid(id, "id"));
          return json({ ...l, url: `${url.origin}${phonePath}${l.token}` }, 201);
        }
        // ── Overtime and TOIL
        case "GET hours": return json(await admin.hours(actor, day(sp.get("from"), "from"), day(sp.get("to"), "to")));
        case "POST hours": {
          const b = await body(req);
          const kind = b.kind === "overtime" ? "overtime" : b.kind === "toil_accrued" ? "toil_accrued" : null;
          if (!kind) throw new Bad("kind must be overtime or toil_accrued");
          const hours = Number(b.hours);
          if (!Number.isFinite(hours) || hours <= 0 || hours > 24) throw new Bad("Set some hours first.");
          await admin.recordHours(actor, uuid(String(b.staffId ?? ""), "staffId"), day(String(b.date ?? ""), "date"), kind, hours, typeof b.notes === "string" ? b.notes : "");
          return noContent();
        }
        case "POST polish": {
          const b = await body(req);
          const text = typeof b.text === "string" ? b.text.trim() : "";
          if (!text) throw new Bad("Nothing to polish");
          return json({ text: await admin.polish(actor, text.slice(0, 8000), typeof b.context === "string" ? b.context.slice(0, 500) : undefined) });
        }
        case "DELETE hours": await admin.clearHours(actor, uuid(sp.get("staffId") ?? "", "staffId"), day(sp.get("date"), "date")); return noContent();
      }
      return err(404, "Not found");
    } catch (e) {
      if (e instanceof Bad) return err(400, e.message);
      return passOn(e);
    }
  };
  return { GET: handle("GET"), POST: handle("POST"), PATCH: handle("PATCH"), PUT: handle("PUT"), DELETE: handle("DELETE") };
}

/**
 * The phone photo link's route, outside the tool's sign-in: the token is the
 * whole permission (one job, 15 minutes), checked by Administration.
 *
 *   GET  {token}  the job it is for, or 410 once expired
 *   POST {token}  multipart file, title?: a photo added to that job
 */
export function phoneUploadRoute(o: { admin(): Administration | null }): Record<"GET" | "POST", Handler> {
  const TOKEN = /^[A-Za-z0-9_-]{20,64}$/;
  const gone = () => err(410, "This upload link has expired. Ask the desktop to refresh the QR.");
  return {
    async GET(_req, ctx) {
      const token = (await ctx.params).token ?? "";
      const admin = o.admin();
      if (!admin) return err(503, "Research Administration is not connected on this deployment");
      if (!TOKEN.test(token)) return gone();
      try {
        const job = await admin.uploadLinkJob(token);
        return job ? json(job) : gone();
      } catch (e) {
        return passOn(e);
      }
    },
    async POST(req, ctx) {
      const token = (await ctx.params).token ?? "";
      const admin = o.admin();
      if (!admin) return err(503, "Research Administration is not connected on this deployment");
      if (!TOKEN.test(token)) return gone();
      try {
        const { file, title } = await fileFrom(req);
        const a = await admin.uploadByLink(token, file, file.name || "photo.jpg", title);
        return json({ ok: true, attachment: { id: a.id, title: a.title } }, 201);
      } catch (e) {
        if (e instanceof Bad) return err(400, e.message);
        return passOn(e);
      }
    },
  };
}
