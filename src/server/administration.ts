import type { BoardPerson, Team } from "../types.ts";

/**
 * Server-side client for Administration, the master of the Research staff
 * directory and the teams. Holds an API key, so never import this into a
 * client component (the `./server` entry exists to keep it out of bundles).
 *
 * Key scopes a team tool needs: `staff:read` (people and the change feed) and
 * `teams:write` (reporting its user list). `staff:write` only if the tool adds
 * people who never sign in.
 */

export interface AdministrationOptions {
  /** e.g. https://stri-research-admin.vercel.app. Not a host that redirects:
   *  a redirect drops the Authorization header. */
  baseUrl: string;
  apiKey: string;
  fetch?: typeof fetch;
}

/** One entry of GET /api/v1/changes. */
export interface Change {
  seq: string;
  at: string;
  entity: "person" | "site" | "plot" | "role";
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

export function administration(opts: AdministrationOptions) {
  const base = opts.baseUrl.replace(/\/+$/, "");
  const f = opts.fetch ?? fetch;

  async function call<T>(path: string, init: RequestInit & { actor?: string } = {}): Promise<T> {
    const { actor, ...rest } = init;
    const res = await f(`${base}/api/v1${path}`, {
      ...rest,
      redirect: "manual",
      headers: {
        authorization: `Bearer ${opts.apiKey}`,
        accept: "application/json",
        ...(rest.body ? { "content-type": "application/json" } : {}),
        ...(actor ? { "x-stri-actor": actor } : {}),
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
