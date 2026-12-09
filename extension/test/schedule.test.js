import assert from "node:assert/strict";
import { test } from "node:test";
import { isStale, lastFlyerStart, nextFlyerStart } from "../lib/schedule.js";
import { endLabel, flyerWeekEnd, hasEnded } from "../lib/schedule.js";

const at = (s) => new Date(s); // local time
const fmt = (d) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;

test("the latest flyer switch is the most recent Thursday 6 a.m.", () => {
  assert.equal(fmt(lastFlyerStart(at("2026-12-09T12:00"))), "2026-12-3 6:00"); // Wednesday
  assert.equal(fmt(lastFlyerStart(at("2026-12-10T05:59"))), "2026-12-3 6:00"); // Thursday, before 6
  assert.equal(fmt(lastFlyerStart(at("2026-12-10T06:00"))), "2026-12-10 6:00"); // Thursday, at 6
  assert.equal(fmt(lastFlyerStart(at("2026-12-13T09:00"))), "2026-12-10 6:00"); // Sunday
});

test("the next switch is a week after the latest", () => {
  assert.equal(fmt(nextFlyerStart(at("2026-12-09T12:00"))), "2026-12-10 6:00");
  assert.equal(fmt(nextFlyerStart(at("2026-12-10T06:00"))), "2026-12-17 6:00");
  assert.equal(fmt(nextFlyerStart(at("2027-03-05T12:00"))), "2027-3-11 6:00"); // across the DST change
});

test("data from before the latest switch is stale", () => {
  const now = at("2026-12-10T08:00");
  assert.equal(isStale(null, now), true);
  assert.equal(isStale(at("2026-12-09T20:00").toISOString(), now), true);
  assert.equal(isStale(at("2026-12-10T07:00").toISOString(), now), false);
});

test("sale end labels", () => {
  const today = "2026-12-09"; // a Wednesday
  assert.equal(endLabel(null, today), null);
  assert.equal(endLabel("2026-12-08", today), "ended");
  assert.equal(endLabel("2026-12-09", today), "ends today");
  assert.equal(endLabel("2026-12-10", today), "ends tomorrow");
  assert.equal(endLabel("2026-12-13", today), "ends Sun");
  assert.equal(endLabel("2026-12-31", today), "until Dec 31");
  assert.ok(hasEnded("2026-12-08", today));
  assert.ok(!hasEnded("2026-12-09", today));
  assert.ok(!hasEnded(null, today));
});

test("the flyer week ends on the Wednesday", () => {
  assert.equal(flyerWeekEnd(new Date(2026, 11, 9, 12)), "2026-12-09"); // Wednesday
  assert.equal(flyerWeekEnd(new Date(2026, 11, 10, 7)), "2026-12-16"); // Thursday, after the switch
  assert.equal(flyerWeekEnd(new Date(2026, 11, 10, 5)), "2026-12-09"); // Thursday, before 6 a.m.
});
