/** The store works without a page: actions change the data, ask for it to be saved, then tell the views. */
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { subscribe } from "../../src/js/store/bus.js";
import { state, running, doneState, doneUntil, setState, setRunning, setDoneState } from "../../src/js/store/data.js";
import * as done from "../../src/js/store/done.js";
import * as events from "../../src/js/store/events.js";
import * as timers from "../../src/js/store/timers.js";

let log = [];
for (const topic of ["save:config", "save:running", "save:done", "events", "event-nudged", "done", "timers", "timer-edited", "running", "stopwatch"]) {
  subscribe(topic, () => log.push(topic));
}
const NOW = 1_000_000;
beforeEach(() => {
  setState({
    labels: [{ id: "a", time: "09:00" }, { id: "b", time: "10:00" }],
    timers: [{ id: "t1", minutes: 5, color: "red" }],
    stopwatch: { elapsedMs: 0, startedAt: 0, originAt: 0 },
  });
  setRunning({});
  setDoneState({ date: "2026-11-30", ids: {} });
  log = [];
});

test("a change is saved before the views hear of it", () => {
  events.moveEvent("a", "11:15");
  assert.equal(state.labels[0].time, "11:15");
  assert.deepEqual(log, ["save:config", "events"]);
});

test("unknown ids change nothing", () => {
  events.moveEvent("nope", "11:15");
  assert.equal(events.removeEvent("nope"), null);
  assert.equal(timers.removeTimer("nope"), null);
  timers.startTimer("nope", NOW);
  assert.deepEqual(log, []);
});

test("a removed event comes back in its place, with its check mark", () => {
  done.setChecked([state.labels[0]], false);
  const removed = events.removeEvent("a");
  assert.deepEqual([state.labels.map((l) => l.id), doneState.ids], [["b"], {}]);
  events.restoreEvent(removed);
  assert.deepEqual([state.labels.map((l) => l.id), doneState.ids], [["a", "b"], { a: 1 }]);
});

test("a countdown runs, ends once, and flashes as finished", () => {
  timers.startTimer("t1", NOW);
  assert.deepEqual(running.t1, { end: NOW + 300000, total: 300000 });
  assert.deepEqual(timers.finishDueTimers(NOW + 299999), []);
  log = [];
  assert.deepEqual(timers.finishDueTimers(NOW + 300000).map((f) => [f.id, f.timer.minutes]), [["t1", 5]]);
  assert.deepEqual(log, ["save:running", "running"]);
  assert.equal(doneUntil.t1, NOW + 305000);
  assert.deepEqual(timers.finishDueTimers(NOW + 400000), []);
});

test("changing a timer's length stops it; changing its colour does not; bad lengths are ignored", () => {
  timers.startTimer("t1", NOW);
  timers.setTimerColor("t1", "blue");
  assert.ok(running.t1);
  timers.setTimerMinutes("t1", 500);
  assert.equal(state.timers[0].minutes, 5);
  timers.setTimerMinutes("t1", 10);
  assert.equal(running.t1, undefined);
});

test("countdowns from elsewhere are filtered, shown, and not saved again here", () => {
  timers.replaceRunning({ t1: { end: NOW + 5, total: 10 }, gone: { end: NOW + 5, total: 10 } }, NOW);
  assert.deepEqual([Object.keys(running), log], [["t1"], ["running"]]);
  timers.replaceRunning({ t1: { end: NOW - 1, total: 10 } }, NOW);
  assert.deepEqual(running, {});
});

test("a new day forgets yesterday's check marks", () => {
  done.updateCheckMarks({ uncheck: ["a"] });
  done.startNewDay("2026-11-30");
  assert.equal(done.isChecked(state.labels[0]), false);
  done.startNewDay("2026-12-01");
  assert.equal(done.isChecked(state.labels[0]), true);
});
