/**
 * Change notifications. An action changes the data and calls changed(); the sync layer saves it and the views that
 * subscribed redraw. Actions know neither of them.
 */
const listeners = new Map();

export function subscribe(topic, listener) {
  if (!listeners.has(topic)) listeners.set(topic, []);
  listeners.get(topic).push(listener);
}
export function emit(topic, detail) {
  for (const listener of listeners.get(topic) || []) listener(detail);
}
/** Data of `kind` ("config" | "running" | "done") changed: have it saved first, then redraw what shows `topic`. */
export function changed(kind, topic, detail) {
  emit(`save:${kind}`);
  if (topic) emit(topic, detail);
}
