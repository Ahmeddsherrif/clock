/**
 * The checkbox of an event means "show on the clock" and is remembered for today only. Events without a mark are
 * checked. (Topic "done"; its detail says whether the day list has to be rebuilt.)
 */
import { todayStr } from "../domain/time.js";
import { changed, emit } from "./bus.js";
import { doneState, setDoneState } from "./data.js";

const CHECKED = 2, UNCHECKED = 1;
export const isChecked = (event) => doneState.ids[event.id] !== UNCHECKED;
export const hasCheckMark = (id) => doneState.ids[id] !== undefined;

export function setChecked(events, checked, { rebuild = false } = {}) {
  for (const event of events) doneState.ids[event.id] = checked ? CHECKED : UNCHECKED;
  changed("done", "done", { rebuild });
}
/** The automatic changes when events end (`uncheck`) or are moved back out of the past (`forget`). */
export function updateCheckMarks({ uncheck = [], forget = [] }) {
  if (!uncheck.length && !forget.length) return;
  for (const id of uncheck) doneState.ids[id] = UNCHECKED;
  for (const id of forget) delete doneState.ids[id];
  changed("done", "done", {});
}
/** A new day starts with every box checked. */
export function startNewDay(today = todayStr()) {
  if (doneState.date === today) return;
  setDoneState({ date: today, ids: {} });
  changed("done", "done", {});
}
/** Check marks from an imported file. */
export function importDone(next) {
  setDoneState(next);
  changed("done");
}
/** Check marks that arrived from another tab or device: the sync layer saves them. */
export function replaceDone(next) {
  setDoneState(next);
  emit("done", {});
}
