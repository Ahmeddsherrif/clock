import { activeHabits, templateEventOf } from "../habits/habits.js";
import { setAddMode } from "../ui/add-mode.js";
import { dropEvent, eventsChanged, removeEvent, restoreEvent } from "../store/events.js";
import { fmt12, toMin, dayKey, wrapDay } from "../domain/time.js";
import { $, MAX_NAME, uid } from "../core/constants.js";
import { clamp } from "../core/utils.js";
import { ZONE_OUT, dialGeom } from "../shared/dial-drop.js";
import { clampPos } from "../shared/floating.js";
import { registerFloaters, activeKind } from "../shared/kinds.js";
import { save, saveDone } from "../sync/persistence.js";
import { clockEl, labelNodes } from "../dial/face.js";
import { dialMin } from "../dial/angles.js";
import { editingTpl } from "../schedule/day-view.js";
import { buildFace } from "../dial/build-face.js";
import { createLabel } from "../events/create-event.js";
import { pushUndo } from "../components/undo-bar.js";
import { eventSettingsId } from "../windows/window-state.js";
import { renderLabelList } from "../windows/events-list.js";
import { closeEventSettings, openEventSettings } from "../events/event-settings.js";
import { toast } from "../components/toast.js";
import { cardsChanged, cardsRedraw } from "../store/cards.js";
import { closeCardPops } from "./popups.js";
import { state, doneState } from "../store/data.js";
import { ICON_CROSS, ICON_CROSS_L } from "../core/icons.js";
import { addCardTo, removeCardFrom, moveCardTo, unscheduleItem, createPool, updatePool } from "../shared/card-store.js";
import { registerKind, has, KINDS } from "../shared/item-kinds.js";
import { eventSection } from "../domain/events.js";
import { poolSessions, poolMinutesLeft, poolHere } from "../domain/pools.js";

export let floatersEl, wireSvg, wirePath, wireBack, wireDot, wireTip;
export let usBox, usList, usEmpty, usCount, usAddBtn;
const MAX_CARDS = 60;
export const CARD_ICON = {
  time: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>',
  dock: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h10"/></svg>',
  float: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4h6v6M20 4l-8 8"/><path d="M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4"/></svg>',
  x: ICON_CROSS,
  cat: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.6 13.4l-7.2 7.2a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1.3" fill="currentColor"/></svg>',
  del: ICON_CROSS_L,
  grip: '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/></svg>',
};
export const cardOf = (id) => state.cards.find((k) => k.id === id) || habitCards().find((k) => k.id === id) || quotaCards().find((k) => k.id === id);
export const inMode = (k) => (k.tpl || "") === editingTpl; // normal mode and template design are separate: each shows only its own unscheduled events
export const modeCards = () => state.cards.filter(inMode);
/* Every habit is listed in the sidebar: under Scheduled when it has a session today, otherwise under Unscheduled.
   The Unscheduled entry is made from the habit itself (never stored), so it cannot be deleted. */
export function habitCards() {
  if (editingTpl) return [];
  const today = dayKey();
  return activeHabits().filter((h) => !state.labels.some((l) => !l.tpl && l.date === today && String(l.name || "").toLowerCase() === h.name.toLowerCase())
    && !state.cards.some((k) => k.habit === h.id && inMode(k))
    && !state.labels.some((l) => !l.tpl && l.habit === h.id && l.date === today))
    .map((h) => ({ id: "hab_" + h.id, name: h.name, cat: state.categories.some((c) => c.id === h.cat) ? h.cat : "", habit: h.id, est: h.minutes, at: h.at || "", pos: null, ev: templateEventOf(h.id).alarm ? { alarm: true, durationMinutes: h.minutes, reminder: false, windowMin: 60, chime: true, sound: "default" } : null, virtual: true }));
}
/* Weekly pools (Design only): a weekly pool (e.g. Reading, 3 days a week, 1 hour) waits in the Unscheduled list of EVERY template.
   Each session dragged into any template uses one up; unscheduling it (or deleting it from the template) gives it back. */
export const quotaUsed = (id) => poolSessions(state.labels, id);   // sessions already claimed: one per template, however it is split
/* minutes of this pool's session still to place in the template being designed (a session can be split: 30 min now, 20 min later); extra minutes beyond it are allowed and just ignored here */
export const quotaRemaining = (q) => q.noSplit && poolHere(state.labels, q.id, editingTpl) ? 0 : poolMinutesLeft(q, state.labels, editingTpl, (l) => l.durationMinutes || 0);
export const quotaLeft = (q) => Math.max(0, q.times - quotaUsed(q.id));
export function quotaCards() {
  if (!editingTpl) return [];
  return (state.quotas || []).map((q) => ({ id: "quota_" + q.id, name: q.name, cat: q.cat || "", quota: q.id, est: quotaRemaining(q), total: q.minutes, noSplit: !!q.noSplit, rulePlace: q.place || "", from: q.from || "", to: q.to || "", times: q.times, left: quotaLeft(q), used: quotaUsed(q.id),
    where: state.templates.filter((t) => state.labels.some((l) => l.tpl === t.id && l.quota === q.id)).map((t) => t.name), pos: q.pos || null,
    ev: { alarm: false, durationMinutes: Math.max(5, q.noSplit ? q.minutes : quotaRemaining(q)), reminder: false, windowMin: 60, chime: true, sound: "default" }, virtual: true }));
}
export const updateQuota = (id, patch) => updatePool("event", id, patch);   // the shared pool code; afterPoolUpdate (below) fixes the sessions
export function addQuota({ name, times, minutes, noSplit, place, from, to }) {
  const extra = {};
  if (noSplit) extra.noSplit = true;
  if (String(place || "").trim()) extra.place = String(place).trim();
  if (/^\d\d:\d\d$/.test(from || "") && /^\d\d:\d\d$/.test(to || "")) { extra.from = from; extra.to = to; }
  return createPool("event", { name, times, minutes, ...extra });
}
export const isLocked = (k) => !!k.habit && activeHabits().some((h) => h.id === k.habit);   // a session left over from a removed habit can still be deleted
/* a weekly pool waits in Unscheduled while this template still has minutes to place, and a session is left for it (each session belongs to one template; it can be split into parts there) */
const poolWaiting = (k) => k.est > 0 && (state.labels.some((l) => l.tpl === editingTpl && l.quota === k.quota) || k.left > 0);
export const listCards = () => modeCards().concat(habitCards(), quotaCards().filter(poolWaiting));
export const looseHidden = () => state.simpleView || !state.showLabels || document.body.classList.contains("clockOnly");
export const typing = () => !!document.activeElement && !!document.activeElement.closest && !!document.activeElement.closest(".fcRen, .usNew");

/* ---- cards: create, change, remove ---- */
export function addCard({ name, cat = "", pos = null, habit = "", est = 0 }) {
  if (!has(activeKind(), "unscheduled")) setAddMode("event");   // a kind that always needs a time (places) cannot hold an unscheduled item
  name = String(name || "").trim().slice(0, MAX_NAME);
  if (!name) return null;
  const k = { id: uid(), name, cat: state.categories.some((c) => c.id === cat) ? cat : "", tpl: editingTpl, pos, ev: null };
  if (habit) { k.habit = habit; k.est = est; }
  return addCardTo("event", k);   // the shared store: cap, save, redraw, undo
}
export function removeCard(k, label = "Removed") {
  if (!k.quota && isLocked(k)) return toast("Unscheduled routines can't be deleted. Unmark it in its day (Design mode).");
  removeCardFrom("event", k, { label, onRemove: () => { if (eventSettingsId === k.id) closeEventSettings(); closeCardPops(); } });
}
export const moveCard = (k, pos) => moveCardTo("event", k, pos);   // pos = {x,y} floats it there, null parks it in the list
/* wire a card to the dial: it becomes a real event for today and the card is gone (Undo brings it back) */
export function scheduleCard(k, time, dropPos, day = "") {
  if (k.quota && !k.est) { toast(`All of ${k.name} is placed in this day.`); return false; }
  if (k.quota && !state.labels.some((l) => l.tpl === editingTpl && l.quota === k.quota) && !quotaLeft({ id: k.quota, times: k.times })) { toast(`All ${k.times} sessions of ${k.name} are placed. Unschedule one first.`); return false; }
  if (k.quota) { const bad = poolRuleBreak(k, time, k.ev ? k.ev.durationMinutes : k.est); if (bad) { toast(bad); return false; } }
  const ev = k.ev || { alarm: !k.place && !k.habit && state.display.looseWire !== "event", durationMinutes: k.place || k.habit ? (k.est || 30) : 30, reminder: false, windowMin: 60, chime: true, sound: "default" };
  const future = day && day !== dayKey();
  const l = createLabel({ time, name: k.name, cat: k.cat, urg: k.urg, imp: k.imp, place: k.place || "", habit: k.habit || "", quota: k.quota || k.qFrom || "", minMinutes: k.quota && k.noSplit ? k.total : 0, date: future ? day : "", alarm: ev.alarm, durationMinutes: ev.durationMinutes, reminder: ev.reminder, windowMin: ev.windowMin, chime: ev.chime, sound: ev.sound });
  if (!l) return false;   // the day is full: the card stays
  if (future) l.tpl = "";
  const i = state.cards.indexOf(k);
  if (i >= 0) state.cards.splice(i, 1);
  closeCardPops();
  cardsChanged();
  pushUndo(`${k.name} set to ${fmt12(time)}`, () => {
    if (i >= 0) state.cards.splice(Math.min(i, state.cards.length), 0, k);
    dropEvent(l); cardsRedraw();
  });
  return l;
}
/** the card an event becomes when it is taken off the clock: it remembers every option, so wiring it back restores them.
    A session of a weekly pool keeps its pool in `qFrom`, so wiring it back is again a session of that pool. */
function cardFromLabel(l) {
  return { id: uid(), name: l.name, cat: l.cat, place: l.place || "", habit: l.habit || "", urg: !!l.urg, imp: !!l.imp, est: l.habit ? (l.durationMinutes || 0) : 0, tpl: l.tpl || "", qFrom: l.quota || "", pos: null, ev: { alarm: !!l.alarm, durationMinutes: l.durationMinutes, reminder: !!l.reminder, windowMin: l.windowMin, chime: !!l.chime, sound: l.sound } };
}
/* the other way: take an event off the clock and keep it as a floating card, peeling off at the angle it had on the dial */
export function detachEvent(id, toList = false) {   // toList: park it in the list instead of floating it on the screen
  const l = state.labels.find((x) => x.id === id);
  return l ? unscheduleItem("event", l, { toList }) : undefined;
}
/* what only events do when they go on / off the clock (the rest is shared/card-store.js) */
registerKind("event", {
  ops: {   // the operations Today and the calendar share (shared/item-ops.js)
    open: (id, anchor) => openEventSettings(id, anchor),
    unschedule: (id, o = {}) => detachEvent(id, !!o.toList),
    remove: (id) => KINDS.event.hooks.deleteShown(id),
  },
  afterPoolUpdate(q) {
    state.labels.forEach((l) => { if (l.tpl && l.quota === q.id) { l.minMinutes = q.noSplit ? q.minutes : 0; if (q.noSplit && !l.alarm && l.durationMinutes < q.minutes) l.durationMinutes = q.minutes; } });
    eventsChanged();
  },
  addCard: (d) => addCard(d),
  section: (l, now) => eventSection(l, now),
  toCard(l, { toList }) {
    const k = cardFromLabel(l), D = dialMin(), a = (((toMin(l.time) % D) + D) % D) / D * 360;
    k.pos = toList ? null : clearSpot(pillSpot(l.id)) || spotNearAngle(a) || freeSpot();
    if (toList || l.habit) k.est = l.durationMinutes || 0;
    return k;
  },
  detach(l) {
    if (eventSettingsId === l.id) closeEventSettings();
    const removed = removeEvent(l.id);   // saves the new card with it
    return () => restoreEvent(removed);
  },
  afterUnschedule(k, { toList }) { cardsRedraw(); if (!k.pos && !toList) toast("No room on the screen: it is in the Unscheduled list"); },
  undoLabel: (l) => `Unscheduled: ${l.name || "event"}`,
});
// where an event's pill is on the screen now, as a card position
function pillSpot(id) {
  const n = labelNodes.find((x) => x.l.id === id), r = n && n.pill.getBoundingClientRect();
  if (!r || !r.width || n.pill.style.visibility === "hidden") return null;
  const frac = (v) => Math.round(clamp(v, 0.02, 0.98) * 10000) / 10000;
  return { x: frac((r.left + r.width / 2) / innerWidth), y: frac((r.top + r.height / 2) / innerHeight) };
}
const outsideDial = (x, y) => { const g = dialGeom(); return Math.hypot(x - g.cx, y - g.cy) / g.W * 100 > ZONE_OUT + 6; };
const CARD_W = 190, CARD_H = 56;
const roomAt = (x, y) => x >= CARD_W / 2 + 6 && x <= innerWidth - CARD_W / 2 - 6 && y >= CARD_H / 2 + 6 && y <= innerHeight - CARD_H / 2 - 6;
/** every card floating on the screen right now, of EVERY kind (events, places, ...): they share one screen, so they must share one idea of "taken" */
export const floatingNow = () => Object.values(KINDS).flatMap((K) => state[K.stores.cards] || []).filter((k) => k.pos && inMode(k));
const FLOAT_W = 150, FLOAT_H = 46;   // the room one floating card needs (their real width varies with the name)
const clearOfCards = (x, y, except) => floatingNow().every((o) => o === except || Math.abs(o.pos.x * innerWidth - x) >= FLOAT_W || Math.abs(o.pos.y * innerHeight - y) >= FLOAT_H);
/** the nearest spot to `pos` (fractions of the window) where a new floating card does not sit on another one; `pos` itself when it is already free */
export function clearSpot(pos, except) {
  if (!pos) return pos;
  const x0 = pos.x * innerWidth, y0 = pos.y * innerHeight;
  if (clearOfCards(x0, y0, except)) return pos;
  for (let r = 24; r <= 480; r += 24) for (let a = 0; a < 360; a += 30) {
    const x = x0 + Math.cos((a * Math.PI) / 180) * r * 1.6, y = y0 + Math.sin((a * Math.PI) / 180) * r;
    if (roomAt(x, y) && clearOfCards(x, y, except)) return clampPos({ x: x / innerWidth, y: y / innerHeight });
  }
  return pos;
}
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
  floatersEl = $("#floaters"); registerFloaters("event", floatersEl);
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


/** Unschedule every event of today / the current template at once: each floats on the screen where its pill was, undocked (one undo). */
export function detachAllEvents() {
  const ids = state.labels.filter((l) => (l.tpl || "") === editingTpl).map((l) => l.id);
  if (!ids.length) return toast("Nothing to unschedule");
  const made = [], removedAll = [];
  const spots = new Map(ids.map((id) => [id, pillSpot(id)]));   // read every pill's place first: removing one re-lays-out the dial
  let noRoom = 0;
  for (const id of ids) {
    const l = state.labels.find((x) => x.id === id); if (!l) continue;
    if (state.cards.length >= MAX_CARDS) { toast(`${MAX_CARDS} unscheduled events is the max`); break; }
    const k = cardFromLabel(l);
    // floats exactly where its pill was (not docked); only if that is unknown does it fall back to a nearby free spot
    const D = dialMin(), a = (((toMin(l.time) % D) + D) % D) / D * 360;
    k.pos = clearSpot(spots.get(id)) || spotNearAngle(a) || freeSpot();
    if (!k.pos) noRoom++;
    if (eventSettingsId === id) closeEventSettings();
    state.cards.push(k); made.push(k); removedAll.push(removeEvent(id));
  }
  cardsRedraw();
  if (noRoom) toast(`No room on the screen for ${noRoom}: in the Unscheduled list`);
  pushUndo(`Unscheduled ${removedAll.length} events`, () => {
    state.cards = state.cards.filter((x) => !made.includes(x));
    removedAll.slice().reverse().forEach((r) => r && restoreEvent(r));
    cardsRedraw();
  });
}

export function deleteAllEvents() {
  const ids = state.labels.filter((l) => (l.tpl || "") === editingTpl).map((l) => l.id);
  if (!ids.length) return toast("Nothing to delete");
  const removed = ids.map((id) => { if (eventSettingsId === id) closeEventSettings(); return removeEvent(id); });
  cardsRedraw();
  pushUndo(`Deleted ${removed.length} scheduled events`, () => { removed.slice().reverse().forEach((r) => r && restoreEvent(r)); cardsRedraw(); });
}

/** the optional rules of a weekly habit: a message when dropping it at `time` for `dur` minutes breaks one, else "" */
export function poolRuleBreak(k, time, dur) {
  const start = toMin(time), len = Math.max(1, Math.round(dur) || 0);
  if (k.noSplit && k.est !== k.total) return `${k.name} has to stay in one piece.`;
  if (k.from && k.to) {
    const f = toMin(k.from); let t = toMin(k.to); if (t <= f) t += 1440;
    let s = start; if (s < f) s += 1440;
    if (s < f || s + len > t) return `${k.name} can only be scheduled between ${fmt12(k.from)} and ${fmt12(k.to)}.`;
  }
  if (k.rulePlace) {
    const arcs = (state.places || []).filter((p) => p.enabled !== false && p.tpl === editingTpl && String(p.name || "").trim().toLowerCase() === k.rulePlace.toLowerCase());
    const ok = arcs.some((p) => { const s0 = wrapDay(p.start), l = wrapDay((p.end - p.start)) || 1440, off = wrapDay((start - s0)); return off + len <= l; });
    if (!ok) return `${k.name} can only be scheduled in ${k.rulePlace}${arcs.length ? "" : ". Add that place on the clock first"}.`;
  }
  return "";
}
