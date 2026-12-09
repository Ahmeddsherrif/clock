import { KINDS, registerKind } from "../shared/item-kinds.js";
import { eventsChanged, findEvent, removeEvent, restoreEvent, ensureEventPlace } from "../store/events.js";
import { $ } from "../core/constants.js";
import { save, saveDone } from "../sync/persistence.js";
import { buildFace } from "../dial/build-face.js";
import { pushUndo } from "../components/undo-bar.js";
import { emit } from "../store/bus.js";
import { cardsChanged } from "../store/cards.js";
import {
  eventSettingsTitle, eventSettingsBody, lwCollapsed, catOf, eventSettings, eventSettingsId, setEventSettingsId,
  eventSettingsReturnFocus, setEventSettingsReturnFocus, lwin, nextFive,
} from "../windows/window-state.js";
import { labelNodes } from "../dial/face.js";
import { isLocked, cardOf, removeCard, detachEvent, scheduleCard, updateQuota, quotaUsed } from "../unscheduled/cards-model.js";
import { editingTpl } from "../schedule/day-view.js";
import { toast } from "../components/toast.js";
import { uid } from "../core/constants.js";
import { eventForm } from "./event-form.js";
import { renderLabelList } from "../windows/events-list.js";
import { state, doneState } from "../store/data.js";

let sheetQuery;
/* One settings window for both kinds. `item` is an event on the clock, or an unscheduled card (shown with the same form). */
export function fillEventSettings(item) {
  eventSettings.dataset.kind = ""; $("#eventSettingsDelete").textContent = "Delete event";
  const card = cardOf(item.id);
  const model = card ? { alarm: state.display.looseWire !== "event", durationMinutes: 30, reminder: false, windowMin: 60, chime: true, sound: "default", ...card.ev, id: card.id, name: card.name, cat: card.cat, place: card.place || "", placeOff: !!(card.ev && card.ev.alarm), urg: !!card.urg, imp: !!card.imp, time: nextFive() } : item;
  eventSettingsTitle.textContent = `${model.name || "Event"} settings`;
  eventSettingsBody.textContent = "";
  const pool = editingTpl ? poolOf(item, card) : null;
  eventSettingsBody.appendChild(eventForm(model, { unscheduled: !!card, onChange: (f) => (card ? cardEdited(card, model) : eventEdited(item, f)), pool, onPool: (p) => poolEdited(item, card, pool, p) }));
  $("#eventSettingsDelete").hidden = !!(card && isLocked(card));
  const b = $("#eventSettingsDetach"); b.hidden = false;
  b.textContent = card ? "Schedule" : "Unschedule";
  b.title = card ? "Put it on the clock" : "Take it off the clock and keep it as a floating card";
}
/* ---- weekly pool: in Design every event (on the clock or unscheduled) can be given "N sessions a week, M minutes each" ---- */
const poolQuota = (it) => it && it.quota ? state.quotas.find((x) => x.id === it.quota) : null;
function poolOf(item, card) {
  const t = card || item, q = poolQuota(t);
  const mins = q ? q.minutes : card ? card.est || 60 : item.alarm ? 60 : item.durationMinutes || 60;
  const note = q ? `Placed in ${quotaUsed(q.id)} of ${q.times} days. It waits in Unscheduled of every day until all are placed.` : "Type the sessions to turn this into a pool that waits in Unscheduled of every day.";
  return { times: q ? String(q.times) : "", minutes: String(mins), note, noSplit: !!(q && q.noSplit), place: q && q.place || "", from: q && q.from || "", to: q && q.to || "" };
}
function refillSettings() {
  const it = state.labels.find((e) => e.id === eventSettingsId) || cardOf(eventSettingsId);
  if (it) fillEventSettings(it);
}
function poolEdited(item, card, pool, key) {
  if (["noSplit", "place", "from", "to"].includes(key)) {   // the optional rules of a habit
    const q = poolQuota(card || item);
    if (!q) { toast("Set the sessions first to make it a weekly routine."); return refillSettings(); }
    if (key === "noSplit") { if (pool.noSplit) q.noSplit = true; else delete q.noSplit; }
    else if (key === "place") { if (pool.place) q.place = pool.place; else delete q.place; }
    else {
      if (pool.from && pool.to) { q.from = pool.from; q.to = pool.to; }
      else if (!pool.from && !pool.to) { delete q.from; delete q.to; }
      else return;   // wait for the other end
    }
    updateQuota(q.id, { name: q.name, times: q.times, minutes: q.minutes });
    return refillSettings();
  }
  const times = Math.round(Number(pool.times)), minutes = Math.round(Number(pool.minutes));
  const target = card || item, q = poolQuota(target);
  if (pool.times === "" || times === 0) {   // blank = no pool
    if (!q) return;   // no pool yet: the minutes typed so far wait for the sessions
    if (card) { toast("To remove a pool, delete it."); return refillSettings(); }
    item.quota = ""; item.minMinutes = 0;
    if (!state.labels.some((l) => l.tpl && l.quota === q.id)) state.quotas = state.quotas.filter((x) => x !== q);
    eventsChanged(); cardsChanged(); return refillSettings();
  }
  if (!(times >= 1 && times <= 7) || !(minutes >= 5 && minutes <= 720)) { toast("Sessions: 1 to 7 a week. Minutes: 5 to 720."); return refillSettings(); }
  if (q) { updateQuota(q.id, { name: q.name, times, minutes }); return refillSettings(); }
  if (state.quotas.length >= 30) { toast("30 weekly pools is the max"); return refillSettings(); }
  const nq = { id: uid().slice(0, 20), name: target.name, cat: target.cat || "", times, minutes };
  if (card) {   // an unscheduled card becomes the pool itself
    if (card.pos) nq.pos = { x: card.pos.x, y: card.pos.y };
    state.cards = state.cards.filter((k) => k !== card);
    state.quotas.push(nq); cardsChanged();
    const id = "quota_" + nq.id; setEventSettingsId(id);
    return refillSettings();
  }
  state.quotas.push(nq); item.quota = nq.id;
  updateQuota(nq.id, { name: nq.name, times, minutes });
  refillSettings();
}
function cardEdited(k, model) {
  if (k.quota) { const q = poolQuota(k); if (q) { q.name = model.name; q.cat = model.cat || ""; } }
  k.name = model.name; k.cat = model.cat; k.place = model.place || ""; if (k.place && k.ev && k.ev.alarm) { k.ev.alarm = false; if (!(k.ev.durationMinutes > 0)) k.ev.durationMinutes = 30; model.placeOff = false; } k.urg = !!model.urg; k.imp = !!model.imp;
  eventSettingsTitle.textContent = `${k.name} settings`;
  cardsChanged();
}
// the element an item is shown as, for the settings window to open beside
function shownAs(id) {
  const node = labelNodes.find((n) => n.l.id === id);
  const el = node ? node.pill : $(`.fc[data-id="${id}"]`) || $(`.us[data-id="${id}"]`);
  return el && el.getClientRects().length ? el : $("#gear");
}
export function openSettingsBeside(id) { openEventSettings(id, shownAs(id)); }
/* The footer button: unschedule an event, or schedule a card. The window stays open on the result. */
/** the footer button of the settings window: each kind says what it does (hooks.toggleShown) */
export const toggleScheduled = () => { const id = eventSettingsId; if (id) KINDS[eventSettings.dataset.kind || "event"].hooks.toggleShown(id); };
function toggleEventScheduled() {
  const id = eventSettingsId, card = id && cardOf(id);
  if (!id) return;
  if (!card) { const k = detachEvent(id); if (k) openSettingsBeside(k.id); return; }
  closeEventSettings();
  const l = scheduleCard(card, nextFive());
  openSettingsBeside(l ? l.id : card.id);
}
function eventEdited(l, f) {
  if (f === "name") eventSettingsTitle.textContent = `${l.name} settings`;
  if (f === "cat") {
    lwCollapsed.delete(state.display.labelOrder === "time" ? "__sequence__" : l.cat || "");
    const k = catOf(l); l.color = k ? k.color : state.uncategorizedColor;
  }
  if (l.quota && (f === "name" || f === "cat")) { const q = poolQuota(l); if (q) { if (f === "name") q.name = l.name; else q.cat = l.cat; } }   // the pool follows its sessions' name and category
  ensureEventPlace(l);
  eventsChanged();   // the form edited the event in place
}
// wide screens: the settings open beside the event (so the dial stays in view); narrow ones: a sheet from the bottom
export function placeEventSettings(anchor) {
  const panel = $(".eventSettingsPanel", eventSettings);
  const pop = !!anchor && anchor.isConnected && !sheetQuery.matches;
  eventSettings.classList.toggle("pop", pop);
  eventSettings.setAttribute("aria-modal", String(!pop));
  panel.style.left = panel.style.top = "";
  if (!pop) return;
  const r = anchor.getBoundingClientRect(), w = panel.offsetWidth, h = panel.offsetHeight, gap = 14, m = 8;
  let x, y = r.top + r.height / 2 - h / 2;
  if (innerWidth - r.right - gap - m >= w) x = r.right + gap;
  else if (r.left - gap - m >= w) x = r.left - gap - w;
  else {
    x = Math.max(m, Math.min(innerWidth - w - m, r.left + r.width / 2 - w / 2));
    y = r.bottom + gap + h + m <= innerHeight ? r.bottom + gap : r.top - gap - h;
  }
  panel.style.left = `${Math.round(x)}px`;
  panel.style.top = `${Math.round(Math.max(m, Math.min(innerHeight - h - m, y)))}px`;
}
export function openEventSettings(id, returnFocus) {
  const l = state.labels.find((event) => event.id === id) || cardOf(id);
  if (!l) return;
  setEventSettingsId(id);
  setEventSettingsReturnFocus(returnFocus || document.activeElement);
  fillEventSettings(l);
  eventSettings.hidden = false;
  placeEventSettings(eventSettingsReturnFocus);
  const nameInput = $("[data-f=name]", eventSettingsBody);
  if (nameInput) nameInput.focus();
}
export function closeEventSettings() {
  if (eventSettings.hidden) return;
  eventSettings.hidden = true;
  eventSettings.classList.remove("pop");
  eventSettings.dataset.kind = ""; $("#eventSettingsDelete").textContent = "Delete event"; $("#eventSettingsDelete").hidden = false;
  eventSettingsBody.textContent = "";
  setEventSettingsId(null);
  const target = eventSettingsReturnFocus;
  setEventSettingsReturnFocus(null);
  if (target && target.isConnected) target.focus();
  else if (!lwin.hidden) $("#lwClose").focus();
  else $("#gear").focus();
}
/** delete the item the shared settings window (or a list) points at: each kind says how (shared/item-kinds.js) */
export const deleteEvent = (id) => KINDS[eventSettings.dataset.kind || "event"].hooks.deleteShown(id);
function deleteEventItem(id) {
  const card = cardOf(id);
  if (card) return removeCard(card);
  if (!findEvent(id)) return;
  if (eventSettingsId === id) closeEventSettings();   // before the lists redraw, so the focus can go back where it was
  const removed = removeEvent(id);
  pushUndo(`Removed event: ${removed.event.name || "event"}`, () => restoreEvent(removed));
}

registerKind("event", { deleteShown: deleteEventItem, toggleShown: () => toggleEventScheduled() });

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  sheetQuery = matchMedia("(max-width: 640px)");
}
