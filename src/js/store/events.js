/**
 * Actions on events. Topic "events": the dial and the lists redraw. Topic "event-nudged": the same, without
 * rebuilding the dial, so the event keeps the keyboard focus.
 */
import { changed } from "./bus.js";
import { state, doneState } from "./data.js";

let placeEnsurer = null;   // set by the places module: makes sure the place an event names is on the clock where the event is
export const setPlaceEnsurer = (fn) => { placeEnsurer = fn; };
export const ensureEventPlace = (event) => { if (event && placeEnsurer) placeEnsurer(event); };
export const findEvent = (id) => state.labels.find((event) => event.id === id);

/** Events, or something that decides how they show (categories), were edited in place: save and redraw. */
export function eventsChanged() {
  changed("config", "events");
}
export function addEvent(event) {
  state.labels.push(event);
  ensureEventPlace(event);
  eventsChanged();
}
export function updateEvent(id, patch) {
  const event = findEvent(id);
  if (!event) return;
  Object.assign(event, patch);
  ensureEventPlace(event);
  eventsChanged();
}
export function moveEvent(id, time) {
  updateEvent(id, { time });
}
export function nudgeEvent(id, time) {
  const event = findEvent(id);
  if (!event) return;
  event.time = time;
  changed("config", "event-nudged");
}
/** Takes back an event that was just added (its check mark, if any, stays). */
export function dropEvent(event) {
  state.labels = state.labels.filter((x) => x !== event);
  eventsChanged();
}
/** Deletes an event and its check mark. Returns what restoreEvent() needs to put both back, or null. */
export function removeEvent(id) {
  const index = state.labels.findIndex((event) => event.id === id);
  if (index < 0) return null;
  const [event] = state.labels.splice(index, 1);
  const mark = doneState.ids[id];
  delete doneState.ids[id];
  changed("done");
  eventsChanged();
  return { event, index, mark };
}
export function restoreEvent({ event, index, mark }) {
  state.labels.splice(Math.min(index, state.labels.length), 0, event);
  if (mark) doneState.ids[event.id] = mark;
  changed("done");
  eventsChanged();
}
