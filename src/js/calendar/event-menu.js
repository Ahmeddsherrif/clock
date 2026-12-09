import { mkText } from "../core/utils.js";
import { updateEvent } from "../store/events.js";
import { duplicateEvent, deleteEventUndoable } from "../events/event-actions.js";
import { state } from "../store/data.js";

/* The calendar's right-click menu. It only draws the menu: what each item does is in events/event-actions.js. */
export function createEventMenu({ body, edit }) {
  let menu = null;
  const close = () => { if (menu) { menu.remove(); menu = null; } };
  function open(e, ev) {
    close();
    menu = mkText("div", "calMenu"); menu.style.left = Math.min(e.clientX, innerWidth - 210) + "px"; menu.style.top = Math.min(e.clientY, innerHeight - 260) + "px";
    const item = (label, fn, cls) => { const b = mkText("button", cls || "", label); b.type = "button"; b.addEventListener("click", () => { close(); fn(); }); menu.append(b); };
    item("Edit…", () => edit(ev.id));
    item("Duplicate", () => duplicateEvent(ev));
    const cats = mkText("div", "calMenuCats");
    state.categories.forEach((k) => { const d = mkText("button", "calMenuDot" + (ev.cat === k.id ? " on" : "")); d.type = "button"; d.title = k.name; d.style.background = k.color; d.addEventListener("click", () => { close(); updateEvent(ev.id, { cat: k.id, color: k.color }); }); cats.append(d); });
    menu.append(cats);
    item("Delete", () => deleteEventUndoable(ev), "danger");
    document.body.append(menu);
  }
  return { open, close, isOpen: () => !!menu, contains: (t) => !!menu && menu.contains(t) };
}
