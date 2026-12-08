/* The floating card (an unscheduled event or place on the screen): how it is built, where it sits, what its colours are.
   Events and places both build their cards here, so they can never look or behave differently by accident. */
import { $ } from "../core/constants.js";
import { mkEl, clamp } from "../core/utils.js";
import { paintName } from "../core/prefix.js";

export const PALETTE = ["#7b9cff", "#5fcf9f", "#ffb454", "#ff7a90", "#c08bff", "#4fd1e0", "#e6d36a", "#9aa6b8"];
const round4 = (v) => Math.round(v * 10000) / 10000;

/** a position as fractions of the window, kept a little inside it */
export const clampPos = (p) => ({ x: round4(clamp(p.x, 0.02, 0.98)), y: round4(clamp(p.y, 0.03, 0.97)) });
/** the same from a screen point in pixels */
export const posAt = (px, py) => clampPos({ x: px / innerWidth, y: py / innerHeight });

/** a card's position is its centre, as a fraction of the window; it is kept on screen */
export function placeFloating(el, k) {
  const w = el.offsetWidth, h = el.offsetHeight;
  el.style.left = `${Math.round(clamp(k.pos.x * innerWidth, w / 2 + 4, Math.max(w / 2 + 4, innerWidth - w / 2 - 4)))}px`;
  el.style.top = `${Math.round(clamp(k.pos.y * innerHeight, h / 2 + 4, Math.max(h / 2 + 4, innerHeight - h / 2 - 4)))}px`;
}

const MINUS = '<svg viewBox="0 0 24 24" width="10" height="10" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M6 12h12"/></svg>';
const CROSS = '<svg viewBox="0 0 24 24" width="10" height="10" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';

/** The floating card. `o`: { kind, color, routine, alarm, deletable, dockLabel, aria }
    Icon = the same one the scheduled pill has (ball / alarm clock / pin) + the repeat icon for a routine (see windows/habits.css). */
export function floatingCardEl(k, o) {
  const el = mkEl("div", "fc" + (o.kind === "place" ? " plFloat" : ""),
    `<i class="fcIc" aria-hidden="true"></i><span class="fcName"></span>` +
    `<button type="button" class="chipX chipU" data-a="dock" title="${o.dockLabel}" aria-label="${o.dockLabel}">${MINUS}</button>` +
    (o.deletable === false ? "" : `<button type="button" class="chipX" data-a="del" title="Delete" aria-label="Delete ${String(k.name).replace(/"/g, "&quot;")}">${CROSS}</button>`));
  el.classList.toggle("isHabit", !!o.routine); el.classList.toggle("isAlarm", !!o.alarm);
  el.dataset.id = k.id; el.dataset.kind = o.kind; el.tabIndex = 0;
  el.style.setProperty("--c", o.color);
  paintName($(".fcName", el), k.name);
  if (o.aria) el.setAttribute("aria-label", o.aria);
  return el;
}
/** the card that follows the pointer while a list row or a card is dragged */
export function ghostEl(k, o) {
  const g = mkEl("div", "fc ghost lifting" + (o.kind === "place" ? " plFloat" : ""), `<i class="fcIc" aria-hidden="true"></i><span class="fcName"></span>`);
  g.classList.toggle("isHabit", !!o.routine); g.classList.toggle("isAlarm", !!o.alarm);
  g.style.setProperty("--c", o.color); paintName($(".fcName", g), k.name);
  return g;
}
