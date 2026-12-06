import { eventsChanged, findEvent, removeEvent, restoreEvent, ensureEventPlace } from "../store/events.js";
import { $ } from "../core/constants.js";
import { save, saveDone } from "../sync/persistence.js";
import { buildFace } from "../dial/build-face.js";
import { pushUndo } from "../components/undo-bar.js";
import {
  eventSettingsTitle, eventSettingsBody, lwCollapsed, catOf, eventSettings, eventSettingsId, setEventSettingsId,
  eventSettingsReturnFocus, setEventSettingsReturnFocus, lwin, nextFive,
} from "../windows/window-state.js";
import { labelNodes } from "../dial/face.js";
import { cardOf, removeCard, detachEvent, scheduleCard } from "../unscheduled/cards-model.js";
import { renderCards } from "../unscheduled/cards-view.js";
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
  eventSettingsBody.appendChild(eventForm(model, { unscheduled: !!card, onChange: (f) => (card ? cardEdited(card, model) : eventEdited(item, f)) }));
  const b = $("#eventSettingsDetach");
  b.textContent = card ? "Schedule" : "Unschedule";
  b.title = card ? "Put it on the clock" : "Take it off the clock and keep it as a floating card";
}
function cardEdited(k, model) {
  k.name = model.name; k.cat = model.cat; k.place = model.place || ""; if (k.place && k.ev && k.ev.alarm) { k.ev.alarm = false; if (!(k.ev.durationMinutes > 0)) k.ev.durationMinutes = 30; model.placeOff = false; } k.urg = !!model.urg; k.imp = !!model.imp;
  eventSettingsTitle.textContent = `${k.name} settings`;
  save(); renderCards();
}
// the element an item is shown as, for the settings window to open beside
function shownAs(id) {
  const node = labelNodes.find((n) => n.l.id === id);
  const el = node ? node.pill : $(`.fc[data-id="${id}"]`) || $(`.us[data-id="${id}"]`);
  return el && el.getClientRects().length ? el : $("#gear");
}
export function openSettingsBeside(id) { openEventSettings(id, shownAs(id)); }
/* The footer button: unschedule an event, or schedule a card. The window stays open on the result. */
export function toggleScheduled() {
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
  eventSettings.dataset.kind = ""; $("#eventSettingsDelete").textContent = "Delete event";
  eventSettingsBody.textContent = "";
  setEventSettingsId(null);
  const target = eventSettingsReturnFocus;
  setEventSettingsReturnFocus(null);
  if (target && target.isConnected) target.focus();
  else if (!lwin.hidden) $("#lwClose").focus();
  else $("#gear").focus();
}
export function deleteEvent(id) {
  if (eventSettings.dataset.kind === "place") { document.dispatchEvent(new CustomEvent("place-settings-delete")); return; }   // the shared window is showing a place
  const card = cardOf(id);
  if (card) return removeCard(card);
  if (!findEvent(id)) return;
  if (eventSettingsId === id) closeEventSettings();   // before the lists redraw, so the focus can go back where it was
  const removed = removeEvent(id);
  pushUndo(`Removed event: ${removed.event.name || "event"}`, () => restoreEvent(removed));
}

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  sheetQuery = matchMedia("(max-width: 640px)");
}
