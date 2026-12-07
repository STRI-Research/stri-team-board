import { test } from "node:test";
import assert from "node:assert/strict";
import { applyVote, shiftDay, type TickerItem } from "./news";

const card = (p: Partial<TickerItem> = {}): TickerItem => ({
  id: "n", source: "note", kind: "news", title: "t", more: false, body: "t", author: null, imageFile: null, imageUrl: null,
  link: null, highlight: false, recurring: false, up: 2, down: 1, you: null, ...p,
});

test("a vote moves the counts before the server answers", () => {
  assert.deepEqual([applyVote(card(), "up").up, applyVote(card(), "up").you], [3, "up"]);
  const switched = applyVote(card({ you: "up", up: 3 }), "down");
  assert.deepEqual([switched.up, switched.down, switched.you], [2, 2, "down"]);
  const cleared = applyVote(card({ you: "down", down: 1 }), null);
  assert.deepEqual([cleared.down, cleared.you], [0, null]);
  assert.equal(applyVote(card({ you: "up", up: 0 }), null).up, 0, "never below nought");
});

test("days step across months and years", () => {
  assert.equal(shiftDay("2026-12-31", 1), "2027-01-01");
  assert.equal(shiftDay("2026-03-01", -1), "2026-02-28");
});
