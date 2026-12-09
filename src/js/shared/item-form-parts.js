/* Form pieces that every kind's form uses (the event settings form, the place settings form and the add pop-ups): the
   priority buttons, length presets, colour swatches, an on / off switch and the weekly-pool field. A kind's form builds its own
   layout and asks THIS module for the parts, so a new kind's form is made of the same blocks and cannot drift from the others. */
import { mkEl } from "../core/utils.js";
import { ITEM_COLORS } from "../domain/palette.js";
import { state } from "../store/data.js";
import { KINDS, getStore } from "./item-kinds.js";
import { createPool } from "./card-store.js";

/* ---- priority: Urgent / Important ---- */
export const PRIORITY_ROW_HTML = '<div class="evPri" role="group" aria-label="Priority"><span>Priority</span><button type="button" class="evPriBtn u" data-pri="urg" aria-pressed="false" title="Has a deadline soon">Urgent</button><button type="button" class="evPriBtn i" data-pri="imp" aria-pressed="false" title="Matters for your goals">Important</button></div>';
/** wire the buttons of a PRIORITY_ROW_HTML inside `root` to `item.urg` / `item.imp`; `onChange()` runs after a toggle. Returns paint(). */
export function mountPriority(root, item, onChange) {
  const row = root.querySelector(".evPri"), paint = () => row.querySelectorAll(".evPriBtn").forEach((b) => b.setAttribute("aria-pressed", String(!!item[b.dataset.pri])));
  row.addEventListener("click", (e) => { const b = e.target.closest(".evPriBtn"); if (!b) return; item[b.dataset.pri] = !item[b.dataset.pri]; paint(); if (onChange) onChange(); });
  paint(); return paint;
}

/* ---- length presets: [["30m", 30], ["1h", 60]] ---- */
/** fill `box` with preset buttons; `onPick(minutes)` runs on a click. Returns paint(currentMinutes) which lights the matching one. */
export function mountPresets(box, list, onPick) {
  list.forEach(([text, v]) => { const b = mkEl("button", "qc"); b.type = "button"; b.textContent = text; b.dataset.v = String(v); b.onclick = () => onPick(v); box.append(b); });
  return (cur) => box.querySelectorAll(".qc").forEach((b) => b.setAttribute("aria-pressed", String(Number(b.dataset.v) === cur)));
}

/* ---- colour: the starting palette + a custom colour ---- */
/** fill `box` with swatches and a custom colour input; `onPick(colour)` runs on a choice. Returns paint(currentColour). */
export function mountSwatches(box, current, onPick) {
  ITEM_COLORS.forEach((c) => { const b = mkEl("button", "plDot"); b.type = "button"; b.style.background = c; b.dataset.c = c; b.setAttribute("aria-label", c); b.onclick = () => onPick(c); box.append(b); });
  const ci = mkEl("input", "plDotCustom"); ci.type = "color"; ci.value = current; ci.title = "Custom colour"; ci.setAttribute("aria-label", "Custom colour"); ci.onchange = () => onPick(ci.value); box.append(ci);
  return (cur) => box.querySelectorAll(".plDot").forEach((b) => b.classList.toggle("on", b.dataset.c === cur));
}

/* ---- an on / off switch ---- */
export function switchEl(checked, label, onChange) {
  const l = mkEl("label", "plSwitch"); l.title = label;
  const i = mkEl("input"); i.type = "checkbox"; i.checked = checked; i.setAttribute("aria-label", label);
  i.addEventListener("click", (e) => e.stopPropagation()); l.addEventListener("click", (e) => e.stopPropagation());
  i.addEventListener("change", () => onChange(i.checked));
  l.append(i, mkEl("i")); return l;
}

/* ---- weekly pool of an item (Design only): "N sessions a week". An item of a pool is one session of it; the pool waits in Unscheduled until every session is placed. ---- */
export const POOL_FIELD_HTML = '<div class="evPoolF"><div class="evPoolHead"><span>Weekly pool</span><small>sessions per week, blank = off</small></div><div class="evGrid"><label class="evField"><span>Sessions per week</span><input type="number" min="1" max="7" step="1" inputmode="numeric" placeholder="Off" data-f="pool" aria-label="Sessions per week" /></label><label class="evField"><span>Minutes per session</span><input type="number" min="5" max="1440" step="5" inputmode="numeric" data-f="poolMin" aria-label="Minutes per session" /></label></div></div>';
/** the pool a scheduled item of `kind` belongs to (or undefined) */
export const poolOfItem = (kind, item) => getStore(state, kind, "pools").find((q) => q.id === item[KINDS[kind].itemPoolField]);
/** set / change / remove the pool of an item from the two pool inputs. `lenOf(item)` is the default session length. */
export function applyPoolTo(kind, item, raw, rawMin, lenOf) {
  const K = KINDS[kind], f = K.itemPoolField, n = Math.round(Number(raw)), q = poolOfItem(kind, item), mn = Math.round(Number(rawMin)), mins = mn >= 5 && mn <= 1440 ? mn : 0;
  if (!(n >= 1 && n <= 7)) {
    if (q) { delete item[f]; if (!getStore(state, kind, "items").some((x) => x[f] === q.id)) state[K.stores.pools] = getStore(state, kind, "pools").filter((x) => x !== q); }
    return;
  }
  if (q) { q.times = n; if (mins) q.minutes = mins; return; }
  const nq = createPool(kind, { name: item.name, times: n, minutes: mins || lenOf(item), silent: true, color: item.color, cat: item.cat || "", urg: !!item.urg, imp: !!item.imp, pos: null });
  if (nq) item[f] = nq.id;
}
