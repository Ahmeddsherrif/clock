/* Which kind of item is being worked on: "event" or "place" (the Event | Place switch).
   Everything that exists for both kinds (floating cards, the sidebar lists) asks THIS module whether it is the active one,
   instead of checking the switch or the CSS class itself. The cards of the other kind stay visible but are inert:
   they cannot be dragged, renamed or clicked until their kind is switched on. */
import { isPlaceMode, onAddMode } from "../ui/add-mode.js";

export const activeKind = () => (isPlaceMode() ? "place" : "event");
export const isActiveKind = (kind) => activeKind() === kind;

const hosts = new Map();
function sync() {
  for (const [kind, el] of hosts) {
    const on = isActiveKind(kind);
    el.inert = !on;   // no pointer, no focus, no keyboard
    el.classList.toggle("otherKind", !on);
  }
}
/** a container of floating cards of one kind: it is made inert whenever the other kind is the active one */
export function registerFloaters(kind, el) { hosts.set(kind, el); sync(); }
onAddMode(sync);
