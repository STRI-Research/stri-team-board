import { test } from "node:test";
import assert from "node:assert/strict";
import { calendarDays, calendarStep } from "./dates";

test("a calendar week is Monday to Sunday, whatever day it starts from", () => {
  assert.deepEqual(calendarDays("2027-07-01", "week"), ["2027-06-28", "2027-06-29", "2027-06-30", "2027-07-01", "2027-07-02", "2027-07-03", "2027-07-04"]);
  assert.equal(calendarDays("2027-07-04", "week")[0], "2027-06-28"); // a Sunday belongs to the week before it
  assert.equal(calendarDays("2027-06-28", "week")[0], "2027-06-28");
});

test("a calendar month is first to last", () => {
  const feb = calendarDays("2028-02-17", "month");
  assert.equal(feb.length, 29);
  assert.equal(feb[0], "2028-02-01");
  assert.equal(feb[28], "2028-02-29");
});

test("the arrows move a day, a week or a month", () => {
  assert.equal(calendarStep("2027-07-01", "day", 1), "2027-07-02");
  assert.equal(calendarStep("2027-07-01", "week", -1), "2027-06-24");
  assert.equal(calendarStep("2027-01-31", "month", 1), "2027-02-01");
  assert.equal(calendarStep("2027-01-15", "month", -1), "2026-12-01");
});
