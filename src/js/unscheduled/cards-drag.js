import { startCardPress as startCard } from "../shared/card-drag.js";
export { lastCardDrag } from "../shared/card-drag.js";
import { clampPos } from "../shared/floating.js";
import { $ } from "../core/constants.js";
import { floatColor } from "../state/load-and-backups.js";
import { save } from "../sync/persistence.js";
import { hideEventMenu } from "../events/context-menu.js";
import { openSettingsBeside, openEventSettings } from "../events/event-settings.js";
import { toast } from "../components/toast.js";
import {
  usBox, scheduleCard, moveCard, floatersEl,
  cardOf, usList, removeCard, freeSpot,
} from "./cards-model.js";
import { renderCards, renameCard, editQuota, placeCard } from "./cards-view.js";
import { closeCardPops, openTimePop, openCatPop } from "./popups.js";
import { state } from "../store/data.js";
import { clockEl } from "../dial/face.js";
import { dialMin } from "../dial/angles.js";
import { poolRuleBreak } from "./cards-model.js";

/* while a habit with rules is dragged: the allowed slots glow on the dial, the rest is dimmed */
let allowedEl = null;
function showAllowed(k) {
  if (!clockEl || !k.quota || !(k.noSplit || k.rulePlace || k.from)) return;
  const dur = k.ev ? k.ev.durationMinutes : k.est, D = dialMin(), step = 5, bins = new Array(D / step).fill(false);
  for (let t = 0; t < 1440; t += step) { const hh = `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`; if (!poolRuleBreak(k, hh, dur)) bins[(t % D) / step] = true; }
  const stops = bins.map((ok, i) => `${ok ? "rgba(110,231,160,.38)" : "rgba(0,0,0,.6)"} ${(i / bins.length) * 360}deg ${((i + 1) / bins.length) * 360}deg`).join(",");
  if (!allowedEl) { allowedEl = document.createElement("div"); allowedEl.className = "allowedRing"; allowedEl.setAttribute("aria-hidden", "true"); }
  allowedEl.style.background = `conic-gradient(${stops})`;
  clockEl.appendChild(allowedEl);
}
const hideAllowed = () => { if (allowedEl) allowedEl.remove(); };

/* ---- dragging a card: the controller is shared with places (shared/card-drag.js); this is what is special about events ---- */
const HOOKS = {
  kind: "event",
  color: (k) => floatColor(k), routine: (k) => !!(k.habit || k.tpl || k.quota), alarm: (k) => !!(k.ev && k.ev.alarm),
  tip: (k, spot) => {
    const bad = k.quota ? poolRuleBreak(k, spot.time, k.ev ? k.ev.durationMinutes : k.est) : "";
    return { bad: !!bad, sub: bad ? "Not allowed here" : `Release to set ${k.ev ? (k.ev.alarm ? "an alarm" : "the event") : state.display.looseWire === "event" ? "a 30 min event" : "an alarm"}` };
  },
  isDock: (under, d) => under.closest("#unsched") || (d.from === "float" && under.closest("#agenda")),
  dockBox: () => usBox,
  begin: (d) => { closeCardPops(); hideEventMenu(); showAllowed(d.k); },
  end: () => hideAllowed(),
  schedule: (k, spot, drop) => scheduleCard(k, spot.time, drop),
  move: (k, pos) => moveCard(k, pos),
  rerender: () => renderCards(),
};
const startCardPress = (e, k, el, from) => startCard(e, k, el, from, HOOKS);

/* ---- buttons, double-click to rename, keyboard ---- */
function cardAction(a, k, anchor) {
  if (a === "del") removeCard(k);
  else if (a === "dock") moveCard(k, null);
  else if (a === "float") { if (k.pos) moveCard(k, null); else { const p = freeSpot(); if (p) moveCard(k, p); else toast("No room on the screen"); } }
  else if (a === "settings") openEventSettings(k.id, anchor);
  else if (a === "time") openTimePop(k, anchor);
  else if (a === "cat") openCatPop(k, anchor);
}

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  floatersEl.addEventListener("pointerdown", (e) => { const el = e.target.closest(".fc"), k = el && cardOf(el.dataset.id); if (k) startCardPress(e, k, el, "float"); });
  usList.addEventListener("pointerdown", (e) => { const el = e.target.closest(".us"), k = el && cardOf(el.dataset.id); if (k) startCardPress(e, k, el, "list"); });
  floatersEl.addEventListener("click", (e) => { const b = e.target.closest("[data-a]"), el = e.target.closest(".fc"), k = el && cardOf(el.dataset.id); if (b && k) cardAction(b.dataset.a, k, el); });
  usList.addEventListener("click", (e) => { const b = e.target.closest("[data-a]"), el = e.target.closest(".us"), k = el && cardOf(el.dataset.id); if (b && k) cardAction(b.dataset.a, k, b); });
  // as on an event's pill: double-click the name to rename, anywhere else for the settings
  floatersEl.addEventListener("dblclick", (e) => {
    const el = e.target.closest(".fc"), k = el && cardOf(el.dataset.id);
    if (!k || e.target.closest("button, input")) return;
    if (k.quota) { editQuota($(".fcName", el), k); return; }
    if (e.target.closest(".fcName")) renameCard($(".fcName", el), k, () => openSettingsBeside(k.id));
    else openSettingsBeside(k.id);
  });
  usList.addEventListener("dblclick", (e) => { const nm = e.target.closest(".usName"), li = e.target.closest(".us"), k = li && cardOf(li.dataset.id); if (nm && k && k.quota) editQuota(nm, k); else if (nm && k && !k.virtual) renameCard(nm, k); });
  floatersEl.addEventListener("keydown", (e) => {
    const el = e.target.closest(".fc"), k = el && cardOf(el.dataset.id);
    if (!k || e.target.closest("button, input")) return;
    const step = (e.shiftKey ? 40 : 10), mv = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (mv) { e.preventDefault(); k.pos = clampPos({ x: k.pos.x + mv[0] / innerWidth, y: k.pos.y + mv[1] / innerHeight }); placeCard(el, k); if (k.quota) { const q = state.quotas.find((x) => x.id === k.quota); if (q) q.pos = { x: k.pos.x, y: k.pos.y }; } save(); }
    else if (e.key === "Enter") { e.preventDefault(); openTimePop(k, el); }
    else if (e.key === "F2") { e.preventDefault(); if (k.quota) editQuota($(".fcName", el), k); else renameCard($(".fcName", el), k, () => openSettingsBeside(k.id)); }
    else if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); removeCard(k); }
  });
  usList.addEventListener("keydown", (e) => {
    const nm = e.target.closest(".usName"), li = e.target.closest(".us"), k = li && cardOf(li.dataset.id);
    if (!nm || !k) return;
    if (e.key === "Enter") { e.preventDefault(); openTimePop(k, li); }
    else if (e.key === "F2" && k.quota) { e.preventDefault(); editQuota(nm, k); }
    else if (e.key === "F2" && !k.virtual) { e.preventDefault(); renameCard(nm, k); }
    else if (e.key === "Delete") { e.preventDefault(); removeCard(k); }
  });
}
