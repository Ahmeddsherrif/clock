import { $ } from "../core/constants.js";
import { placeChoices, PLACE_COLORS } from "./places.js";

/* One way to give an event a place, everywhere: chips inside the event form, and a small menu from a row's Place button.
   A place is a name. Choosing a name for a timed event makes sure that place is on the clock where the event is
   (see ensurePlaceFor in places.js). An alarm has no length, so the chips are dimmed there. */
const MAX_PLACE = 24;
let menu = null;
export function closePlaceMenu() { if (menu) { menu.remove(); menu = null; document.removeEventListener("pointerdown", outside, true); } }
function outside(e) { if (menu && !menu.contains(e.target) && !e.target.closest("[data-a=place], .stPlaceBtn")) closePlaceMenu(); }

/** a menu of places under `anchor`; set(name) gets "" for none */
export function openPlaceMenu(anchor, { get, set }) {
  if (menu && menu._anchor === anchor) { closePlaceMenu(); return; }
  closePlaceMenu();
  const m = document.createElement("div"); m.className = "stCatMenu stPlaceMenu"; m.setAttribute("role", "menu"); m._anchor = anchor;
  const cur = (get() || "").toLowerCase();
  const opt = (name, color, label) => {
    const b = document.createElement("button"); b.type = "button"; b.className = "stCatOpt" + (name.toLowerCase() === cur ? " on" : ""); b.style.setProperty("--cc", color);
    b.innerHTML = "<i></i><span></span>"; b.lastChild.textContent = label || name;
    b.addEventListener("click", () => { closePlaceMenu(); set(name === (get() || "") ? "" : name); });
    m.append(b);
  };
  placeChoices().forEach((c) => opt(c.name, c.color));
  opt("", "transparent", "No place");
  const add = document.createElement("input"); add.type = "text"; add.className = "txt stPlaceNew"; add.maxLength = MAX_PLACE; add.placeholder = "New place, Enter"; add.setAttribute("aria-label", "New place name"); add.autocomplete = "off";
  add.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") { e.preventDefault(); const v = add.value.trim(); if (v) { closePlaceMenu(); set(v); } } else if (e.key === "Escape") closePlaceMenu(); });
  m.append(add);
  document.body.append(m); menu = m;
  const r = anchor.getBoundingClientRect();
  m.style.left = Math.max(8, Math.min(innerWidth - m.offsetWidth - 8, r.left)) + "px";
  m.style.top = Math.max(8, Math.min(innerHeight - m.offsetHeight - 8, r.bottom + 6)) + "px";
  document.addEventListener("pointerdown", outside, true);
}

/** chips for the event form: one per place name, "+" for a new one; tapping the chosen chip clears it. off() dims it (alarms). */
export function mountPlacePicker(host, { get, set, off = () => false }) {
  let draft = false;
  const render = () => {
    host.textContent = ""; host.classList.toggle("evOff", !!off());   // dimmed for an alarm, but still there: choosing a place turns it into a timed event
    const cur = (get() || "").toLowerCase();
    placeChoices().forEach((c) => {
      const b = document.createElement("button"); b.type = "button"; b.className = "qc"; b.dataset.place = c.name; b.style.setProperty("--c", c.color);
      b.innerHTML = "<i></i><span></span>"; b.lastChild.textContent = c.name; b.setAttribute("aria-pressed", String(c.name.toLowerCase() === cur));
      host.append(b);
    });
    if (cur && !placeChoices().some((c) => c.name.toLowerCase() === cur)) { /* a name that has no arc yet shows through placeChoices() once an event names it */ }
    if (draft) {
      const inp = document.createElement("input"); inp.type = "text"; inp.className = "txt qcPlaceNew"; inp.maxLength = MAX_PLACE; inp.placeholder = "Place name, Enter"; inp.setAttribute("aria-label", "New place name"); inp.autocomplete = "off";
      inp.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") { e.preventDefault(); const v = inp.value.trim(); draft = false; if (v) set(v); render(); } else if (e.key === "Escape") { e.preventDefault(); draft = false; render(); } });
      host.append(inp); requestAnimationFrame(() => inp.focus());
    } else {
      const add = document.createElement("button"); add.type = "button"; add.className = "qc qcAdd"; add.dataset.newPlace = "1"; add.textContent = "+"; add.title = "New place"; add.setAttribute("aria-label", "Add a new place");
      host.append(add);
    }
  };
  host.addEventListener("click", (e) => {
    if (e.target.closest("[data-new-place]")) { draft = true; render(); return; }
    const b = e.target.closest(".qc[data-place]"); if (!b) return;
    set(b.dataset.place.toLowerCase() === (get() || "").toLowerCase() ? "" : b.dataset.place); render();
  });
  render();
  return { render };
}
