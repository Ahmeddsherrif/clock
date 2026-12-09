/* The hover controls every scheduled item carries, on the dial pill AND on the calendar block, for every kind:
   settings (gear), unschedule ("-") and delete ("x"). One builder, the dial's button classes (.chipX / .chipU / .chipG), so the two look
   and behave the same; the kind passes in what each button does. */
import { ICON_CROSS, ICON_MINUS } from "../core/icons.js";
import { GEAR_ICON } from "../core/constants.js";

/** adds the buttons to `el`; any handler left out leaves that button out. Presses never reach the drag handlers underneath. */
export function attachItemControls(el, { noun = "item", name = "", settings, unschedule, remove }) {
  const make = (cls, label, title, icon, fn) => {
    if (!fn) return;
    const b = document.createElement("button"); b.type = "button"; b.className = cls; b.title = title; b.setAttribute("aria-label", `${label} ${name || noun}`); b.innerHTML = icon;
    ["pointerdown", "mousedown", "dblclick"].forEach((t) => b.addEventListener(t, (e) => e.stopPropagation()));
    b.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); fn(b); });
    el.append(b);
  };
  make("chipX", "Delete", "Delete", ICON_CROSS, remove);
  make("chipX chipU", "Unschedule", "Unschedule: it floats until you set a time", ICON_MINUS, unschedule);
  make("chipX chipG", "Settings of", "Settings", GEAR_ICON, settings);
}
