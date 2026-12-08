import { test } from "node:test";
import assert from "node:assert/strict";
import {
  changesForDrop, extraHoursOn, isRolledOver, mondayOf, quadrantFor, recurrenceLabel, sundayOf, urgencyReason, weekLabel,
} from "./extras";
import { toAdminPatch, toBoardJob, type AdminJob } from "./server/administration";
import { boardExtrasRoute } from "./server/extras-route";

// Tuesday 8 December 2026.
const TODAY = "2026-12-08";
const item = (o: Partial<{ importance: "high" | "normal"; neededBy: string | null; urgentOverride: boolean | null }> = {}) =>
  ({ importance: "normal" as const, neededBy: null, urgentOverride: null, ...o });

test("weeks run Monday to Sunday", () => {
  assert.equal(mondayOf(TODAY), "2026-12-07");
  assert.equal(sundayOf(TODAY), "2026-12-13");
  assert.equal(mondayOf("2026-12-13"), "2026-12-07");
  assert.equal(weekLabel("2026-12-07"), "w/c 7 Dec");
});

test("a card's column comes from importance and how soon it is needed", () => {
  assert.equal(quadrantFor(item({ importance: "high", neededBy: "2026-12-13" }), TODAY), "do_now");
  assert.equal(quadrantFor(item({ importance: "high" }), TODAY), "plan_in");
  assert.equal(quadrantFor(item({ neededBy: "2026-12-01" }), TODAY), "fit_around");
  assert.equal(quadrantFor(item(), TODAY), "someday");
  assert.equal(urgencyReason(item({ neededBy: "2026-12-06" }), TODAY), "2 days past its date");
  assert.equal(urgencyReason(item({ neededBy: "2026-12-20" }), TODAY), "Needed by 20 Dec");
});

test("dragging into a column changes the card through a real date where it can", () => {
  // Into "Do this week": important, needed by Sunday.
  assert.deepEqual(changesForDrop(item(), "do_now", TODAY), { importance: "high", urgentOverride: null, neededBy: "2026-12-13" });
  // Out of it into "Plan it in": a date this week is pushed to next.
  assert.deepEqual(changesForDrop(item({ importance: "high", neededBy: "2026-12-10" }), "plan_in", TODAY), { urgentOverride: null, neededBy: "2026-12-20" });
  // Same column, nothing to change.
  assert.deepEqual(changesForDrop(item(), "someday", TODAY), {});
});

test("an item promised to an earlier week is carried over", () => {
  assert.equal(isRolledOver({ plannedWeek: "2026-11-30", status: "backlog" }, TODAY), true);
  assert.equal(isRolledOver({ plannedWeek: "2026-12-07", status: "backlog" }, TODAY), false);
});

test("extra hours: past 7.5, or all of them at a weekend or on a day off", () => {
  assert.equal(extraHoursOn(9, TODAY), 1.5);
  assert.equal(extraHoursOn(6, TODAY), 0);
  assert.equal(extraHoursOn(4, "2026-12-12"), 4);
  assert.equal(extraHoursOn(3, TODAY, true), 3);
});

test("a to-do's repeat reads as the Planner's did", () => {
  const base = { recurrenceDayOfWeek: null, recurrenceWeekOfMonth: null };
  assert.equal(recurrenceLabel({ ...base, recurrence: "once" }), "One-off");
  assert.equal(recurrenceLabel({ ...base, recurrence: "weekly", recurrenceDayOfWeek: 1 }), "Every Monday");
  assert.equal(recurrenceLabel({ recurrence: "monthly", recurrenceDayOfWeek: 1, recurrenceWeekOfMonth: 5 }), "Last Monday of month");
});

test("a job completed after the fact says so, and the board can mark one", () => {
  const j = { id: "j", team: "Grounds", templateId: null, name: "Mow", category: null, assignee: null, date: TODAY, status: "Completed", notes: "",
    hours: 2, venue: "", plots: [], records: [], completedViaRescue: true, createdAt: "", updatedAt: "" } as AdminJob;
  assert.equal(toBoardJob(j).completedViaRescue, true);
  assert.deepEqual(toAdminPatch({ status: "Completed", completedViaRescue: true }), { status: "Completed", completedViaRescue: true });
});

test("the extras route refuses anyone not signed in, and answers 503 without Administration", async () => {
  const signedOut = boardExtrasRoute({
    team: "Grounds", admin: () => null, actor: async () => null,
    signedIn: async () => new Response(JSON.stringify({ error: "Sign in" }), { status: 401 }),
  });
  const ctx = { params: Promise.resolve({ path: ["plan"] }) };
  assert.equal((await signedOut.GET(new Request("http://x/api/board/x/plan"), ctx)).status, 401);
  const noAdmin = boardExtrasRoute({ team: "Grounds", admin: () => null, actor: async () => "t", signedIn: async () => null });
  assert.equal((await noAdmin.GET(new Request("http://x/api/board/x/plan"), ctx)).status, 503);
});

test("the QR route draws only this app's own phone links", async () => {
  const fake = {} as never;
  const r = boardExtrasRoute({ team: "Grounds", admin: () => fake, actor: async () => "t", signedIn: async () => null });
  const ctx = { params: Promise.resolve({ path: ["qr"] }) };
  const ok = await r.GET(new Request(`http://app.test/api/board/x/qr?url=${encodeURIComponent("http://app.test/m/upload/abcdefghijklmnopqrstuvwx")}`), ctx);
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get("content-type"), "image/png");
  const bad = await r.GET(new Request(`http://app.test/api/board/x/qr?url=${encodeURIComponent("https://evil.test/m/upload/x")}`), ctx);
  assert.equal(bad.status, 400);
});
