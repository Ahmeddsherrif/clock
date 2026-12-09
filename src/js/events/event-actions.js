import { uid } from "../core/constants.js";
import { addEvent, removeEvent, restoreEvent, eventsChanged } from "../store/events.js";
import { pushUndo } from "../components/undo-bar.js";
import { state } from "../store/data.js";

/* What you can do to an event, with its undo. Any view (calendar menu, lists, dial) calls these instead of repeating them. */
export function duplicateEvent(ev) {
  const c = Object.assign({}, ev, { id: uid(), name: `${ev.name || "Event"} copy` });
  delete c.from; addEvent(c);
  pushUndo(`Duplicated: ${ev.name || "event"}`, () => { state.labels = state.labels.filter((x) => x.id !== c.id); eventsChanged(); });
  return c;
}
export function deleteEventUndoable(ev) {
  const r = removeEvent(ev.id);
  if (r) pushUndo(`Deleted: ${ev.name || "event"}`, () => restoreEvent(r));
  return r;
}
