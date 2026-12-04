import { test } from "node:test";
import assert from "node:assert/strict";
import { memoryAwaySource, httpAwaySource } from "./store";
import { administration, toAdminAway } from "./server/administration";

test("marking skips weekends unless asked, and a new reason replaces the old", async () => {
  const src = memoryAwaySource();
  // Fri 11 Dec 2026 to Mon 14 Dec 2026.
  assert.equal(await src.mark!({ personIds: ["p"], startDate: "2026-12-11", endDate: "2026-12-14", reason: "annual_leave" }), 2);
  assert.deepEqual((await src.list("2026-12-01", "2026-12-31")).map((d) => d.date), ["2026-12-11", "2026-12-14"]);
  await src.mark!({ personIds: ["p"], startDate: "2026-12-11", endDate: "2026-12-11", reason: "wfh" });
  assert.equal((await src.list("2026-12-11", "2026-12-11"))[0].state, "remote");
  await src.clear!("p", "2026-12-11");
  assert.equal((await src.list("2026-12-11", "2026-12-11")).length, 0);
});

test("Mark away goes to Administration as its own body; TOIL hours only with TOIL", () => {
  assert.deepEqual(toAdminAway({ personIds: ["a", "b"], startDate: "2026-12-14", endDate: "2026-12-15", reason: "sick", toilHours: 7.5 }), {
    staffIds: ["a", "b"], startDate: "2026-12-14", endDate: "2026-12-15", category: "sick", notes: "", includeWeekends: false,
  });
  assert.equal(toAdminAway({ personIds: ["a"], startDate: "2026-12-14", endDate: "2026-12-14", reason: "toil", toilHours: 3.75 }).toilHours, 3.75);
});

test("the server client sends the person, and reads states back as person ids", async () => {
  const seen: { url: string; actor: string | null; method: string }[] = [];
  const fake: typeof fetch = async (input, init) => {
    const h = new Headers(init?.headers);
    seen.push({ url: String(input), actor: h.get("x-stri-actor"), method: init?.method ?? "GET" });
    if (String(input).includes("/hours")) return Response.json({ items: [], balances: [{ staffId: "a", balance: 4.5 }] });
    if (init?.method === "POST") return Response.json({ marked: 3 }, { status: 201 });
    if (init?.method === "DELETE") return new Response(null, { status: 204 });
    return Response.json({ items: [{ staffId: "a", date: "2026-12-14", state: "away" }] });
  };
  const admin = administration({ baseUrl: "https://admin.example/", apiKey: "k", fetch: fake });
  assert.deepEqual(await admin.away("2026-12-14", "2026-12-20"), [{ personId: "a", date: "2026-12-14", state: "away" }]);
  assert.equal(seen[0].actor, null);
  assert.equal(await admin.markAway("tok", { personIds: ["a"], startDate: "2026-12-14", endDate: "2026-12-16", reason: "annual_leave" }), 3);
  await admin.clearAway("tok", "a", "2026-12-14");
  assert.match(seen[2].url, /\/api\/v1\/absences\?staffId=a&date=2026-12-14$/);
  assert.deepEqual(await admin.toilBalances("tok"), { a: 4.5 });
  assert.ok(seen.slice(1).every((s) => s.actor === "tok"));
});

test("a refused request shows the route's own words", async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => Response.json({ error: "You can only change your own" }, { status: 403 })) as typeof fetch;
  try {
    await assert.rejects(httpAwaySource("/api/board/away").mark!({ personIds: ["x"], startDate: "2026-12-14", endDate: "2026-12-14", reason: "sick" }),
      /You can only change your own/);
  } finally {
    globalThis.fetch = realFetch;
  }
});
