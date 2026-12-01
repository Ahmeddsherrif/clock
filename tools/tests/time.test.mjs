import assert from "node:assert/strict";
import { test } from "node:test";
import { fmt12, validDayKey } from "../../src/js/domain/time.js";
import { eventIsNow, eventSection, eventStartsOn, eventTimeText, splitSegs } from "../../src/js/domain/events.js";
import { templateForDate, weekStartKey } from "../../src/js/domain/templates.js";

test("day keys must be real dates", () => {
  assert.equal(validDayKey("2028-02-29"), true);
  assert.equal(validDayKey("2026-02-29"), false);
});

test("times are shown as 12-hour AM/PM", () => {
  assert.equal(fmt12("00:05"), "12:05 AM");
  assert.equal(fmt12("13:00"), "1:00 PM");
  assert.equal(eventTimeText({ time: "09:00", durationMinutes: 60 }), "9:00–10:00 AM");
});

test("an event is cut at noon", () => {
  assert.deepEqual(splitSegs(11 * 60, 120).map((s) => [s.m0, s.o1 - s.o0, s.pm]),
    [[660, 60, false], [720, 60, true]]);
});

test("repeats decide which days an event occurs on", () => {
  const weekly = { date: "2026-11-30", repeat: "weekly" };
  assert.equal(eventStartsOn(weekly, new Date(2026, 11, 7)), true);
  assert.equal(eventStartsOn(weekly, new Date(2026, 11, 8)), false);
  assert.equal(eventStartsOn(weekly, new Date(2026, 10, 23)), false, "not before its first day");
});

test("an event past midnight is still happening early in the same day", () => {
  const night = { time: "23:00", durationMinutes: 120 };
  assert.equal(eventIsNow(night, new Date(2026, 10, 30, 0, 30)), true);
  assert.equal(eventSection(night, new Date(2026, 10, 30, 12, 0)), "upcoming");
});

test("a day's template: own pick first, then the week plan, then none", () => {
  const monday = new Date(2026, 10, 30);
  const data = {
    templates: [{ id: "a" }, { id: "b" }],
    weekPlans: [{ id: "w", days: ["", "a", "", "", "", "", ""] }],
    plan: { dates: {}, weeks: {}, defaultWeek: "w", weekdays: ["", "", "", "", "", "", ""], fallback: "" },
  };
  assert.equal(templateForDate(data, monday), "a");
  data.plan.dates["2026-11-30"] = "b";
  assert.equal(templateForDate(data, monday), "b");
  data.plan.dates["2026-11-30"] = "none";
  assert.equal(templateForDate(data, monday), "");
  assert.equal(weekStartKey(new Date(2026, 11, 6)), "2026-11-30", "weeks start on Monday");
});
