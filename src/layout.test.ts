import { test } from "node:test";
import assert from "node:assert/strict";
import { PLANNED_ROW, buildBoard, cellHours, cellId, dropPatch, isOverdue, isOwn } from "./layout";
import { addDays, today, visibleDays } from "./dates";
import { memoryJobStore } from "./store";
import { administration, syncPeople, toAdminNew, toAdminPatch, toBoardJob } from "./server/administration";
import type { BoardJob, BoardPerson } from "./types";

const days = visibleDays("2026-12-07", "week");
const person = (id: string, teams: string[], extra: Partial<BoardPerson> = {}): BoardPerson => ({
  id, name: id.toUpperCase(), active: true, teams: teams.map((t) => ({ team: t, teamRole: "User" })), ...extra,
});
const job = (id: string, extra: Partial<BoardJob>): BoardJob => ({
  id, team: "Grounds", assigneeId: null, date: "2026-12-07", status: "Scheduled", label: id, ...extra,
});

test("dates: a rolling week, month steps, UK today", () => {
  assert.deepEqual(days, ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13"]);
  assert.equal(addDays("2026-03-28", 1), "2026-03-29"); // across the clocks changing
  assert.equal(today(new Date("2026-06-30T23:30:00Z")), "2026-07-01"); // BST
});

test("a row shows its person's whole day; other teams' jobs only there", () => {
  const people = [person("ann", ["Grounds"]), person("bob", ["Trials"])];
  const b = buildBoard("Grounds", people, [
    job("g1", { assigneeId: "ann" }),
    job("t1", { team: "Trials", assigneeId: "ann" }),         // Ann's Trials job: on her row
    job("t2", { team: "Trials", assigneeId: "bob" }),         // Bob is not on this board
    job("t3", { team: "Trials", assigneeId: null }),          // Trials' planned work
    job("t4", { team: "Trials", assigneeId: "ann", date: null }), // undated: not on the rail
  ], days);
  assert.deepEqual(b.cells.get(cellId("ann", "2026-12-07"))!.map((j) => j.id), ["g1", "t1"]);
  assert.deepEqual([...b.cells.values()].flat().map((j) => j.id).sort(), ["g1", "t1"]);
  assert.deepEqual(b.unscheduled, []);
  assert.equal(isOwn(job("t1", { team: "Trials" }), "Grounds"), false);
  assert.equal(b.rows.some((r) => r.id === "bob"), false);
});

test("Administration's jobs to the board and back", () => {
  const a = {
    id: "j1", team: "Grounds" as const, templateId: "t1", name: "Mowing", category: "Turf", assignee: { id: "ann", name: "Ann" },
    date: "2026-12-07", status: "Scheduled" as const, notes: "25mm", hours: 2, venue: "", plots: [{ id: "p1", name: "Pitch 3" }],
    records: [{ app: "Trials", kind: "trial", id: "tr1", label: "J123 · Seed trial" }], completedViaRescue: false, createdAt: "", updatedAt: "",
  };
  const b = toBoardJob(a);
  assert.equal(b.assigneeId, "ann");
  assert.equal(b.label, "Mowing");
  assert.deepEqual(b.meta?.trialNames, ["J123 · Seed trial"]);
  assert.equal(b.meta?.plotCount, 1);
  assert.deepEqual(toAdminPatch({ assigneeId: null, date: "2026-12-08" }), { assigneeId: null, date: "2026-12-08" });
  assert.deepEqual(toAdminPatch({ label: "Fix gate" }), { name: "Fix gate" });
  assert.deepEqual(toAdminNew("Grounds", { label: "Fix gate", date: "2026-12-07" }), { team: "Grounds", name: "Fix gate", date: "2026-12-07" });
  // From a standard job: the name stays empty so the standard job names it.
  assert.equal(toAdminNew("Grounds", { label: "Mowing", templateId: "t1" }).name, "");
});

test("rows: planned work first, members by sort order, then guests", () => {
  const people = [
    person("zed", ["Grounds"], { sortOrder: 1 }),
    person("amy", ["Grounds", "Trials"], { sortOrder: 2, teams: [{ team: "Grounds", teamRole: "Team Admin" }] }),
    person("bob", ["Trials"]),
    person("old", ["Grounds"], { active: false }),
    person("left", ["Grounds"], { endDate: "2026-12-01" }),
  ];
  const b = buildBoard("Grounds", people, [job("help", { assigneeId: "bob" }), job("ghost", { assigneeId: "gone" })], days);
  assert.deepEqual(b.rows.map((r) => r.id), [PLANNED_ROW, "zed", "amy", "bob", "gone"]);
  assert.equal(b.rows[2].teamAdmin, true);
  assert.equal(b.rows.find((r) => r.id === "bob")!.guest, true);
  assert.equal(b.rows.find((r) => r.id === "gone")!.name, "Someone no longer listed");
});

test("cells, the rail, and jobs outside the window", () => {
  const b = buildBoard("Grounds", [person("ann", ["Grounds"])], [
    job("a", { assigneeId: "ann", hours: 3 }),
    job("b", { assigneeId: "ann", hours: 5, status: "Cancelled" }),
    job("p", {}),
    job("u", { date: null }),
    job("later", { date: "2027-01-01" }),
  ], days);
  assert.deepEqual(b.cells.get(cellId("ann", "2026-12-07"))!.map((j) => j.id), ["a", "b"]);
  assert.deepEqual(b.cells.get(cellId(PLANNED_ROW, "2026-12-07"))!.map((j) => j.id), ["p"]);
  assert.deepEqual(b.unscheduled.map((j) => j.id), ["u"]);
  assert.equal(cellHours(b.cells.get(cellId("ann", "2026-12-07"))!), 3);
});

test("a drop moves person and day, never team", () => {
  assert.deepEqual(dropPatch(cellId("ann", "2026-12-08")), { assigneeId: "ann", date: "2026-12-08" });
  assert.deepEqual(dropPatch(cellId(PLANNED_ROW, "2026-12-08")), { assigneeId: null, date: "2026-12-08" });
  assert.equal(dropPatch("nonsense"), null);
});

test("overdue", () => {
  assert.equal(isOverdue(job("x", { date: "2026-12-01" }), "2026-12-03"), true);
  assert.equal(isOverdue(job("x", { date: "2026-12-01", status: "Completed" }), "2026-12-03"), false);
  assert.equal(isOverdue(job("x", { date: null }), "2026-12-03"), false);
});

test("memory store keeps to its team and window", async () => {
  const s = memoryJobStore([job("a", {}), job("t", { team: "Trials" }), job("far", { date: "2027-02-01" }), job("u", { date: null })]);
  assert.deepEqual((await s.list("Grounds", days[0], days[6])).map((j) => j.id), ["a", "u"]);
  await s.update("a", { assigneeId: "ann" });
  assert.equal(s.all()[0].assigneeId, "ann");
});

test("syncPeople reads every page and fetches each person once", async () => {
  const pages: Record<string, unknown> = {
    "0": { items: [
      { seq: "1", entity: "person", id: "p1", op: "upsert" },
      { seq: "2", entity: "site", id: "s1", op: "upsert" },
      { seq: "3", entity: "person", id: "p1", op: "upsert" },
    ], next: "3", more: true },
    "3": { items: [{ seq: "4", entity: "person", id: "p2", op: "delete" }], next: "4", more: false },
  };
  const calls: string[] = [];
  const fake = (async (url: string, init: RequestInit) => {
    calls.push(url);
    assert.equal((init.headers as Record<string, string>).authorization, "Bearer k");
    const u = new URL(url);
    if (u.pathname === "/api/v1/changes") return Response.json(pages[u.searchParams.get("after")!]);
    if (u.pathname === "/api/v1/staff/p1") return Response.json(person("p1", ["Grounds"]));
    return new Response("no", { status: 404 });
  }) as typeof fetch;
  const admin = administration({ baseUrl: "https://adm.example/", apiKey: "k", fetch: fake });
  const up: string[] = [], gone: string[] = [], other: string[] = [];
  const cursor = await syncPeople(admin, "", {
    upsert: (p) => { up.push(p.id); }, remove: (id) => { gone.push(id); }, other: (c) => { other.push(c.id); },
  });
  assert.equal(cursor, "4");
  assert.deepEqual([up, gone, other], [["p1"], ["p2"], ["s1"]]);
  assert.equal(calls.filter((c) => c.includes("/staff/p1")).length, 1);
});

test("the job panel sends only what changed", async () => {
  const { diff } = await import("./ui/JobPanel");
  const base = { templateId: "", label: "Mow", assigneeId: "ann", date: "2026-12-07", status: "Scheduled" as const, hours: "2", notes: "", extra: { plotIds: ["p1"] } };
  assert.deepEqual(diff(base, base), {});
  assert.deepEqual(diff(base, { ...base, assigneeId: PLANNED_ROW, hours: "" }), { assigneeId: null, hours: null });
  assert.deepEqual(diff(base, { ...base, templateId: "t1" }), { templateId: "t1" });
  assert.deepEqual(diff({ ...base, templateId: "t1", label: "" }, { ...base, templateId: "", label: "Roll" }), { templateId: null, label: "Roll" });
  // A tool's own fields go only when they change.
  assert.deepEqual(diff(base, { ...base, extra: { plotIds: ["p1", "p2"] } }), { extra: { plotIds: ["p1", "p2"] } });
});

test("a job can't be completed without who, when, what and how long, and the tool's own", async () => {
  const { missingToComplete } = await import("./ui/JobPanel");
  const f = { templateId: "", label: "Mow", assigneeId: "ann", date: "2026-12-07", status: "Completed" as const, hours: "2", notes: "", extra: {} };
  assert.deepEqual(missingToComplete(f, null), []);
  assert.deepEqual(missingToComplete({ ...f, assigneeId: PLANNED_ROW, hours: "" }, null), ["who did it", "the time it took"]);
  const fields = { initial: () => ({}), render: () => null, missing: (v: Record<string, unknown>) => ((v.plotIds as string[] | undefined)?.length ? [] : ["a plot or trial"]) };
  assert.deepEqual(missingToComplete(f, null, fields), ["a plot or trial"]);
});
