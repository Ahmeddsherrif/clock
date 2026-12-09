/* The small "add an item" pop-up (name, time, length, category ...) of a kind: created once, closed by Escape or a click outside,
   placed beside the pointer. The event pop-up lives in index.html (#quick); every other kind gets one from here. */
import { mkEl } from "../core/utils.js";
import { closeOnEscape, closeOnOutside } from "../ui/dismiss.js";

/** a hidden dialog element with the shared look (`quick`), closing behaviour and a label; `cls` is the kind's own class */
export function createItemPopup(cls, label, close) {
  const el = mkEl("div", "quick " + cls);
  el.hidden = true; el.setAttribute("role", "dialog"); el.setAttribute("aria-label", label); document.body.append(el);
  closeOnEscape(el, close); closeOnOutside(el, close, { keep: [".addChip, #agAdd, .addModeSeg"] });
  return el;
}
