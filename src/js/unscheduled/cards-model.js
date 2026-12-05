import { setAddMode } from "../ui/add-mode.js";
import { dropEvent, eventsChanged, removeEvent, restoreEvent } from "../store/events.js";
import { fmt12, toMin } from "../domain/time.js";
import { $, MAX_NAME, uid } from "../core/constants.js";
import { clamp } from "../core/utils.js";
import { save, saveDone } from "../sync/persistence.js";
import { clockEl, labelNodes } from "../dial/face.js";
import { dialMin } from "../dial/angles.js";
import { editingTpl } from "../schedule/day-view.js";
import { buildFace } from "../dial/build-face.js";
import { createLabel } from "../events/create-event.js";
import { pushUndo } from "../components/undo-bar.js";
import { eventSettingsId } from "../windows/window-state.js";
import { renderLabelList } from "../windows/events-list.js";
import { closeEventSettings } from "../events/event-settings.js";
import { toast } from "../components/toast.js";
import { renderCards } from "./cards-view.js";
import { closeCardPops } from "./popups.js";
import { state, doneState } from "../store/data.js";

export let floatersEl, wireSvg, wirePath, wireBack, wireDot, wireTip;
export let usBox, usList, usEmpty, usCount, usAddBtn;
const MAX_CARDS = 60;
export const ZONE_OUT = 66; // the drop zone around the dial, in dial units (the rim is 50): a little beyond the hour numbers
export const CARD_ICON = {
  time: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>',
  dock: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h10"/></svg>',
  float: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6M20 4l-8 8"/><path d="M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4"/></svg>',
  x: '<svg viewBox="0 0 24 24" width="10" height="10" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  cat: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.6 13.4l-7.2 7.2a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1.3" fill="currentColor"/></svg>',
  del: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  grip: '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/></svg>',
};
export const cardOf = (id) => state.cards.find((k) => k.id === id);
export const inMode = (k) => (k.tpl || "") === editingTpl; // normal mode and template design are separate: each shows only its own unscheduled events
export const modeCards = () => state.cards.filter(inMode);
export const looseHidden = () => state.simpleView || !state.showLabels || document.body.classList.contains("clockOnly");
export const typing = () => !!document.activeElement && !!document.activeElement.closest && !!document.activeElement.closest(".fcRen, .usNew");

/* ---- cards: create, change, remove ---- */
export function addCard({ name, cat = "", pos = null }) {
  setAddMode("event");   // an unscheduled item is never a place: places always have a time
  name = String(name || "").trim().slice(0, MAX_NAME);
  if (!name) return null;
  if (state.cards.length >= MAX_CARDS) { toast(`${MAX_CARDS} unscheduled events is the max`); return null; }
  const k = { id: uid(), name, cat: state.categories.some((c) => c.id === cat) ? cat : "", tpl: editingTpl, pos, ev: null };
  state.cards.push(k);
  renderCards(); save();
  pushUndo(`Added: ${k.name}`, () => { state.cards = state.cards.filter((x) => x !== k); renderCards(); save(); });
  return k;
}
export function removeCard(k, label = "Removed") {
  const i = state.cards.indexOf(k);
  if (i < 0) return;
  if (eventSettingsId === k.id) closeEventSettings();
  state.cards.splice(i, 1);
  closeCardPops();
  renderCards(); save();
  pushUndo(`${label}: ${k.name}`, () => { state.cards.splice(Math.min(i, state.cards.length), 0, k); renderCards(); save(); });
}
export function moveCard(k, pos) {   // pos = {x,y} floats it there, null parks it in the list
  k.pos = pos ? { x: Math.round(clamp(pos.x, 0.02, 0.98) * 10000) / 10000, y: Math.round(clamp(pos.y, 0.03, 0.97) * 10000) / 10000 } : null;
  renderCards(); save();
}
/* wire a card to the dial: it becomes a real event for today and the card is gone (Undo brings it back) */
export function scheduleCard(k, time, dropPos) {
  const ev = k.ev || { alarm: !k.place && state.display.looseWire !== "event", durationMinutes: k.place ? (k.est || 30) : 30, reminder: false, windowMin: 60, chime: true, sound: "default" };
  const l = createLabel({ time, name: k.name, cat: k.cat, urg: k.urg, imp: k.imp, place: k.place || "", alarm: ev.alarm, durationMinutes: ev.durationMinutes, reminder: ev.reminder, windowMin: ev.windowMin, chime: ev.chime, sound: ev.sound });
  if (!l) return false;   // the day is full: the card stays
  const i = state.cards.indexOf(k);
  if (i >= 0) state.cards.splice(i, 1);
  closeCardPops();
  renderCards(); save();
  pushUndo(`${k.name} set to ${fmt12(time)}`, () => {
    state.cards.splice(Math.min(Math.max(i, 0), state.cards.length), 0, k);
    dropEvent(l); renderCards();
  });
  return l;
}
/* the other way: take an event off the clock and keep it as a floating card, peeling off at the angle it had on the dial */
export function detachEvent(id, toList = false) {   // toList: park it in the list instead of floating it on the screen
  const i = state.labels.findIndex((x) => x.id === id);
  if (i < 0) return;
  if (state.cards.length >= MAX_CARDS) return toast(`${MAX_CARDS} unscheduled events is the max`);
  const l = state.labels[i];
  const k = { id: uid(), name: l.name, cat: l.cat, place: l.place || "", urg: !!l.urg, imp: !!l.imp, est: 0, tpl: l.tpl || "", pos: null, ev: { alarm: !!l.alarm, durationMinutes: l.durationMinutes, reminder: !!l.reminder, windowMin: l.windowMin, chime: !!l.chime, sound: l.sound } };
  const D = dialMin(), a = (((toMin(l.time) % D) + D) % D) / D * 360;
  k.pos = toList ? null : pillSpot(id) || spotNearAngle(a) || freeSpot();
  if (toList) k.est = l.alarm ? 0 : l.durationMinutes || 0;
  if (eventSettingsId === id) closeEventSettings();
  state.cards.push(k);
  const removed = removeEvent(id);   // saves the new card with it
  renderCards();
  if (!k.pos && !toList) toast("No room on the screen: it is in the Unscheduled list");
  pushUndo(`Unscheduled: ${l.name || "event"}`, () => {
    state.cards = state.cards.filter((x) => x !== k);
    restoreEvent(removed);
    renderCards();
  });
  return k;
}
// where an event's pill is on the screen now, as a card position
function pillSpot(id) {
  const n = labelNodes.find((x) => x.l.id === id), r = n && n.pill.getBoundingClientRect();
  if (!r || !r.width || n.pill.style.visibility === "hidden") return null;
  const frac = (v) => Math.round(clamp(v, 0.02, 0.98) * 10000) / 10000;
  return { x: frac((r.left + r.width / 2) / innerWidth), y: frac((r.top + r.height / 2) / innerHeight) };
}
export const dialGeom = () => { const rc = clockEl.getBoundingClientRect(); return { cx: rc.left + rc.width / 2, cy: rc.top + rc.height / 2, W: rc.width }; };
const outsideDial = (x, y) => { const g = dialGeom(); return Math.hypot(x - g.cx, y - g.cy) / g.W * 100 > ZONE_OUT + 6; };
const CARD_W = 190, CARD_H = 56;
const roomAt = (x, y) => x >= CARD_W / 2 + 6 && x <= innerWidth - CARD_W / 2 - 6 && y >= CARD_H / 2 + 6 && y <= innerHeight - CARD_H / 2 - 6;
const clearOfCards = (x, y, except) => modeCards().every((o) => o === except || !o.pos || Math.hypot(o.pos.x * innerWidth - x, o.pos.y * innerHeight - y) > 70);
// the nearest spot to a direction on the dial that is on screen, off the dial and not on top of another card (as fractions)
function spotNearAngle(a) {
  const g = dialGeom(), R = g.W * (ZONE_OUT + 8) / 100;
  for (let d = 0; d <= 180; d += 12) for (const sgn of d ? [1, -1] : [1]) {
    const r = ((a + sgn * d) * Math.PI) / 180, x = g.cx + Math.sin(r) * R, y = g.cy - Math.cos(r) * R;
    if (roomAt(x, y) && clearOfCards(x, y)) return { x: x / innerWidth, y: y / innerHeight };
  }
  return null;
}
export function freeSpot() {   // any quiet place outside the dial, starting at the right-hand margin
  for (const fx of [0.92, 0.08, 0.84, 0.16, 0.5]) for (let fy = 0.14; fy <= 0.9; fy += 0.08) {
    const x = fx * innerWidth, y = fy * innerHeight;
    if (roomAt(x, y) && outsideDial(x, y) && clearOfCards(x, y) && !(x < 310 && fx < 0.5)) return { x: fx, y: fy };
  }
  return null;
}
export const lab = (el, text) => { el.title = text; el.setAttribute("aria-label", text); };
export const catName = (k) => { const c = state.categories.find((x) => x.id === k.cat); return c ? c.name : ""; };

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  /* ------------------------------------------------------------------ *
   *  Unscheduled events ("floating cards")
   *
   *  A card is an event that has no time yet. It lives in one of two places:
   *    - floating: anywhere on the screen outside the clock (state.cards[].pos = {x, y}, fractions of the window)
   *    - parked:   in the "Unscheduled" list in the sidebar (pos = null)
   *  Add one by double-clicking empty space (or N, or the + in the sidebar). Wire it to the clock by dragging it onto the dial:
   *  a wire follows it to the tick it will land on. Inside the ring is one half of the day and outside the ring the other,
   *  exactly like the arcs (Settings > Events on the dial > Placement); on the 24-hour dial there is only one.
   *  The new event is an alarm (or a 30 min event, see settings); from there it is an ordinary event.
   *  Detach (right-click an event, or its settings) turns an event back into a card that remembers all its options.
   *  Cards are part of the synced settings (state.cards), so they follow you to every device.
   * ------------------------------------------------------------------ */
  floatersEl = $("#floaters");
  wireSvg = $("#wireSvg");
  wirePath = $("#wirePath");
  wireBack = $("#wireBack");
  wireDot = $("#wireDot");
  wireTip = $("#wireTip");
  usBox = $("#unsched");
  usList = $("#usList");
  usEmpty = $("#usEmpty");
  usCount = $("#usCount");
  usAddBtn = $("#usAdd");
}
