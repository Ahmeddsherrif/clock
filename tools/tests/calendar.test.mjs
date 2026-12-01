import assert from "node:assert/strict";
import { test } from "node:test";
import { load, plain } from "./load.mjs";

const { calSegments_, calReminders_, calDt_ } = load(["src/server/Calendar.gs"], ["calSegments_", "calReminders_", "calDt_"]);

test("an alarm is a 5 minute entry", () => {
  assert.deepEqual(plain(calSegments_({ time: "07:00", alarm: true })), [[420, 425]]);
});

test("an event past midnight becomes two entries on the same day", () => {
  assert.deepEqual(plain(calSegments_({ time: "23:00", durationMinutes: 120 })), [[1380, 1440], [0, 60]]);
});

test("the countdown arc becomes the pop-up reminder", () => {
  const reminders = plain(calReminders_({ windowMin: 30, chime: false }, 0));
  assert.deepEqual(reminders.overrides, [{ method: "popup", minutes: 30 }]);
});

test("24:00 is written as the next day's midnight", () => {
  assert.equal(calDt_("2026-12-31", 1440), "2027-01-01T00:00:00");
});
