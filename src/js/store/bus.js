/**
 * Change notifications. An action changes the data and calls changed(); the sync layer saves it and the views that
 * subscribed redraw. Actions know neither of them. This is the ONLY way modules tell each other that something happened
 * (no browser events, no calling into another module's view).
 *
 * TOPICS lists every topic: using one that is not listed warns in the console (a typo would otherwise fail silently).
 */
export const TOPICS = {
  // data
  settings: "settings, categories or plans changed: saved, then the whole settings-driven UI is refreshed (refreshUI)",
  events: "events were added / edited / removed: the dial and the lists redraw",
  "event-nudged": "like events, without rebuilding the dial (keeps the keyboard focus)",
  cards: "unscheduled events (floating cards) changed",
  places: "places or unscheduled places changed",
  timers: "timers changed", "timer-edited": "one timer was edited", running: "running timers changed", stopwatch: "stopwatch tick", done: "check marks changed",
  // views and modes
  "filter-changed": "a show / hide / group-by filter changed",
  "item-draft": "an add pop-up (any kind) shows / changes / drops its not-yet-saved item: {kind, name, color, start, len, date, tpl} or {kind, off: true}. Dial and calendar draw it as a ghost",
  "agenda-rebuild": "the day list has to be built again",
  "places-rendered": "the place arcs were drawn", "cards-rendered": "the floating cards were drawn",
  "habits-changed": "habits changed", "place-mono": "places in one colour was switched",
  "place-unschedule": "take a place off the clock (detail: {p})"
};
const listeners = new Map();
const known = (topic) => topic in TOPICS || topic.startsWith("save:");
const check = (topic) => { if (!known(topic)) console.warn(`bus: unknown topic "${topic}" (add it to TOPICS)`); };

export function subscribe(topic, listener) {
  check(topic);
  if (!listeners.has(topic)) listeners.set(topic, []);
  listeners.get(topic).push(listener);
}
export function emit(topic, detail) {
  check(topic);
  for (const listener of listeners.get(topic) || []) listener(detail);
}
/** Data of `kind` ("config" | "running" | "done") changed: have it saved first, then redraw what shows `topic`. */
export function changed(kind, topic, detail) {
  emit(`save:${kind}`);
  if (topic) emit(topic, detail);
}
