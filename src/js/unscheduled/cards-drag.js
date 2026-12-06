import { paintName } from "../core/prefix.js";
import { fmtHM, fmt12 } from "../domain/time.js";
import { $ } from "../core/constants.js";
import { mkEl, clamp } from "../core/utils.js";
import { eventColor } from "../state/load-and-backups.js";
import { save } from "../sync/persistence.js";
import { tailDrag } from "../dial/arc-handles.js";
import { cardDrag, setCardDrag, drag } from "../interactions/drag-event.js";
import { hideEventMenu } from "../events/context-menu.js";
import { openSettingsBeside, openEventSettings } from "../events/event-settings.js";
import { toast } from "../components/toast.js";
import {
  dialGeom, ZONE_OUT, wirePath, wireBack, wireDot, wireSvg, wireTip, usBox, scheduleCard, moveCard, floatersEl,
  cardOf, usList, removeCard, freeSpot,
} from "./cards-model.js";
import { renderCards, renameCard, placeCard } from "./cards-view.js";
import { closeCardPops, openTimePop, openCatPop } from "./popups.js";
import { state } from "../store/data.js";

/* ---- dragging a card (floating or from the list): onto the dial = wire it, onto the list = park it, anywhere else = leave it there ---- */
const dialSpotAt = (x, y) => {
  const g = dialGeom(), dx = x - g.cx, dy = y - g.cy, r = Math.hypot(dx, dy) / g.W * 100;
  if (r > ZONE_OUT) return null;
  const dial24 = !!state.display.dial24, steps = dial24 ? 288 : 144;
  const deg = ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360;
  const k = Math.round((deg / 360) * steps) % steps, m = k * 5, a = (k / steps) * 360;
  let half, t;
  if (dial24) { t = m; half = m < 720 ? "am" : "pm"; }
  else {
    const outside = r >= 48.2;   // the ring of ticks: inside it is the half the dial keeps inside, outside it the other one
    half = outside ? (state.display.insideHalf === "am" ? "pm" : "am") : state.display.insideHalf;
    t = half === "am" ? m : m + 720;
  }
  return { time: fmtHM(t), half, a, ex: g.cx + Math.sin((a * Math.PI) / 180) * 0.482 * g.W, ey: g.cy - Math.cos((a * Math.PI) / 180) * 0.482 * g.W };
};
function startCardPress(e, k, el, from) {
  if (e.button > 0 || cardDrag || drag || tailDrag || !e.isPrimary) return;
  if (e.target.closest("button, input, .fcRen")) return;
  if (from === "list" && e.pointerType === "touch" && !e.target.closest(".usGrip")) return;   // on a touch screen only the grip drags, so the list can still scroll
  const rc = el.getBoundingClientRect();
  setCardDrag({ k, el, from, x0: e.clientX, y0: e.clientY, ox: from === "float" ? e.clientX - (rc.left + rc.width / 2) : 0, oy: from === "float" ? e.clientY - (rc.top + rc.height / 2) : 0, started: false, mv: null, spot: null, dock: false, touch: e.pointerType === "touch" });
  addEventListener("pointermove", cardMove);
  addEventListener("pointerup", cardEnd);
  addEventListener("pointercancel", cardEnd);
  addEventListener("keydown", cardKey, true);
}
function cardMove(e) {
  const d = cardDrag;
  if (!d) return;
  if (!d.started) {
    if (Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < (d.touch ? 8 : 4)) return;
    d.started = true;
    closeCardPops(); hideEventMenu();
    if (d.from === "list" && document.body.classList.contains("drawerLeft")) $("#scrim").click();   // narrow screens: get the drawer out of the way so the clock is in view
    if (d.from === "float") { d.mv = d.el; d.el.classList.add("lifting"); }
    else {
      d.mv = mkEl("div", "fc ghost lifting", `<span class="fcBar" aria-hidden="true"></span><span class="fcName"></span>`);
      paintName($(".fcName", d.mv), d.k.name); d.mv.style.setProperty("--c", eventColor(d.k));
      document.body.appendChild(d.mv); d.el.classList.add("dragging");
    }
    document.body.classList.add("dragCard");
  }
  e.preventDefault();
  const x = e.clientX - d.ox, y = e.clientY - d.oy;
  d.mv.style.left = `${x}px`; d.mv.style.top = `${y}px`;
  d.spot = dialSpotAt(e.clientX, e.clientY);
  const c = eventColor(d.k);
  if (d.spot) {
    const s = d.spot, sag = Math.min(70, Math.hypot(s.ex - x, s.ey - y) * 0.2);
    const path = `M${x},${y} C${x + (s.ex - x) * 0.25},${y + (s.ey - y) * 0.25 + sag} ${s.ex - (s.ex - x) * 0.25},${s.ey - (s.ey - y) * 0.25 + sag} ${s.ex},${s.ey}`;
    wirePath.setAttribute("d", path); wireBack.setAttribute("d", path);
    wireDot.setAttribute("cx", s.ex); wireDot.setAttribute("cy", s.ey);
    wireSvg.style.setProperty("--wc", c);
    wireTip.innerHTML = `<b></b><small></small>`;
    $("b", wireTip).textContent = fmt12(s.time);
    $("small", wireTip).textContent = `Release to set ${d.k.ev ? (d.k.ev.alarm ? "an alarm" : "the event") : state.display.looseWire === "event" ? "a 30 min event" : "an alarm"}`;
    wireTip.style.setProperty("--c", c);
    wireTip.hidden = false;
    const tw = wireTip.offsetWidth, th = wireTip.offsetHeight;
    wireTip.style.left = `${clamp(e.clientX + 18, 6, innerWidth - tw - 6)}px`;
    wireTip.style.top = `${clamp(e.clientY - th - 14, 6, innerHeight - th - 6)}px`;
    document.body.classList.add("wiring");
  } else {
    document.body.classList.remove("wiring"); wireTip.hidden = true;
    d.mv.style.pointerEvents = "none";
    const under = document.elementFromPoint(e.clientX, e.clientY);
    d.dock = !!under && !!under.closest && (!!under.closest("#unsched") || (d.from === "float" && !!under.closest("#agenda")));
    usBox.classList.toggle("drop", d.dock);
  }
}
function cardKey(e) {
  if (e.key === "Escape" && cardDrag) { e.preventDefault(); e.stopPropagation(); cardEnd(e, true); }
}
export let lastCardDrag = 0;
function cardEnd(e, cancelled) {
  const d = cardDrag;
  if (!d) return;
  removeEventListener("pointermove", cardMove); removeEventListener("pointerup", cardEnd); removeEventListener("pointercancel", cardEnd); removeEventListener("keydown", cardKey, true);
  setCardDrag(null);
  document.body.classList.remove("dragCard", "wiring"); wireTip.hidden = true; usBox.classList.remove("drop");
  d.el.classList.remove("lifting", "dragging");
  if (d.mv && d.mv !== d.el) d.mv.remove();
  if (!d.started) { if (d.from === "float" && e.type === "pointerup") d.el.focus({ preventScroll: true }); return; }
  lastCardDrag = performance.now();
  if (cancelled === true || e.type === "pointercancel") { renderCards(); return; }
  if (d.spot) {
    const dx = e.clientX - d.ox, dy = e.clientY - d.oy;   // where the card was let go: the pill stays right there
    const drop = { x: Math.round(clamp(dx / innerWidth, 0.02, 0.98) * 10000) / 10000, y: Math.round(clamp(dy / innerHeight, 0.03, 0.97) * 10000) / 10000 };
    if (!scheduleCard(d.k, d.spot.time, drop)) renderCards();
    return;
  }
  if (d.dock) { moveCard(d.k, null); return; }
  const x = e.clientX - d.ox, y = e.clientY - d.oy;
  moveCard(d.k, { x: x / innerWidth, y: y / innerHeight });
}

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
    if (e.target.closest(".fcName")) renameCard($(".fcName", el), k, () => openSettingsBeside(k.id));
    else openSettingsBeside(k.id);
  });
  usList.addEventListener("dblclick", (e) => { const nm = e.target.closest(".usName"), li = e.target.closest(".us"), k = li && cardOf(li.dataset.id); if (nm && k) renameCard(nm, k); });
  floatersEl.addEventListener("keydown", (e) => {
    const el = e.target.closest(".fc"), k = el && cardOf(el.dataset.id);
    if (!k || e.target.closest("button, input")) return;
    const step = (e.shiftKey ? 40 : 10), mv = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (mv) { e.preventDefault(); k.pos = { x: clamp(k.pos.x + mv[0] / innerWidth, 0.02, 0.98), y: clamp(k.pos.y + mv[1] / innerHeight, 0.03, 0.97) }; placeCard(el, k); save(); }
    else if (e.key === "Enter") { e.preventDefault(); openTimePop(k, el); }
    else if (e.key === "F2") { e.preventDefault(); renameCard($(".fcName", el), k, () => openSettingsBeside(k.id)); }
    else if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); removeCard(k); }
  });
  usList.addEventListener("keydown", (e) => {
    const nm = e.target.closest(".usName"), li = e.target.closest(".us"), k = li && cardOf(li.dataset.id);
    if (!nm || !k) return;
    if (e.key === "Enter") { e.preventDefault(); openTimePop(k, li); }
    else if (e.key === "F2") { e.preventDefault(); renameCard(nm, k); }
    else if (e.key === "Delete") { e.preventDefault(); removeCard(k); }
  });
}
