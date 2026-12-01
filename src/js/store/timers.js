/** Actions on countdown timers, their running state and the stopwatch. */
import { isLiveRun, isTimerMinutes, startedRun } from "../domain/timers.js";
import { changed, emit } from "./bus.js";
import { state, running, doneUntil, setRunning } from "./data.js";

export const findTimer = (id) => state.timers.find((t) => t.id === id);

/* ---- the timers themselves (topics: "timers" = the list changed, "timer-edited" = one timer changed) ---- */
export function addTimer(timer) {
  state.timers.push(timer);
  changed("config", "timers");
}
/** Returns what restoreTimer() needs to put it back, or null. */
export function removeTimer(id) {
  const index = state.timers.findIndex((t) => t.id === id);
  if (index < 0) return null;
  const timer = state.timers[index];
  state.timers = state.timers.filter((t) => t !== timer);
  stopTimer(id);
  changed("config", "timers");
  return { timer, index };
}
export function restoreTimer({ timer, index }) {
  state.timers.splice(Math.min(index, state.timers.length), 0, timer);
  changed("config", "timers");
}
export function setTimerSound(id, sound) {
  const timer = findTimer(id);
  if (!timer) return;
  timer.sound = sound;
  changed("config");
}
export function setTimerColor(id, color) {
  const timer = findTimer(id);
  if (!timer) return;
  timer.color = color;
  changed("config", "timer-edited", id);
}
/** A new length stops the timer if it is running. Lengths out of range are ignored. */
export function setTimerMinutes(id, minutes) {
  const timer = findTimer(id);
  if (!timer || !isTimerMinutes(minutes)) return;
  timer.minutes = minutes;
  stopTimer(id);
  changed("config", "timer-edited", id);
}

/* ---- running countdowns (topic "running") ---- */
export function startTimer(id, now = Date.now()) {
  const timer = findTimer(id);
  if (!timer) return;
  running[id] = startedRun(timer.minutes, now);
  delete doneUntil[id];
  changed("running", "running");
}
export function stopTimer(id) {
  if (!running[id]) return;
  delete running[id];
  changed("running", "running");
}
/** Ends the countdowns that are due and returns them: [{ id, end, timer }]. */
export function finishDueTimers(now = Date.now()) {
  const finished = Object.entries(running).filter(([, run]) => now >= run.end)
    .map(([id, run]) => ({ id, end: run.end, timer: findTimer(id) }));
  for (const { id } of finished) {
    delete running[id];
    doneUntil[id] = now + 5000;
  }
  if (finished.length) changed("running", "running");
  return finished;
}
/** At start-up: forget countdowns that ended while the page was closed, or whose timer is gone. Saves in any case. */
export function pruneRunning(now = Date.now()) {
  for (const [id, run] of Object.entries(running)) if (!findTimer(id) || !isLiveRun(run, now)) delete running[id];
  changed("running");
}
export function clearRunning() {
  setRunning({});
  changed("running", "running");
}
/** Countdowns that arrived from another tab or device: the sync layer saves them, so only the views are told. */
export function replaceRunning(incoming, now = Date.now()) {
  const next = {};
  for (const [id, run] of Object.entries(incoming || {})) {
    if (findTimer(id) && isLiveRun(run, now)) next[id] = { end: run.end, total: run.total };
  }
  setRunning(next);
  emit("running");
}

/* ---- stopwatch (topic "stopwatch") ---- */
export function startStopwatch(now = Date.now()) {
  state.stopwatch = { elapsedMs: 0, startedAt: now, originAt: now };
  changed("config", "stopwatch", now);
}
export function resetStopwatch() {
  state.stopwatch = { elapsedMs: 0, startedAt: 0, originAt: 0 };
  changed("config", "stopwatch");
}
