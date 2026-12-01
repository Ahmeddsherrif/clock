import { eventsChanged, findEvent, removeEvent, restoreEvent } from "../store/events.js";
import { $ } from "../core/constants.js";
import { save, saveDone } from "../sync/persistence.js";
import { buildFace } from "../dial/build-face.js";
import { pushUndo } from "../components/undo-bar.js";
import {
  eventSettingsTitle, eventSettingsBody, lwCollapsed, catOf, eventSettings, eventSettingsId, setEventSettingsId,
  eventSettingsReturnFocus, setEventSettingsReturnFocus, lwin,
} from "../windows/window-state.js";
import { eventForm } from "./event-form.js";
import { renderLabelList } from "../windows/events-list.js";
import { state, doneState } from "../store/data.js";

let sheetQuery;
export function fillEventSettings(l) {
  eventSettingsTitle.textContent = `${l.name || "Event"} settings`;
  eventSettingsBody.textContent = "";
  eventSettingsBody.appendChild(eventForm(l, { onChange: (f) => eventEdited(l, f) }));
}
function eventEdited(l, f) {
  if (f === "name") eventSettingsTitle.textContent = `${l.name} settings`;
  if (f === "cat") {
    lwCollapsed.delete(state.display.labelOrder === "time" ? "__sequence__" : l.cat || "");
    const k = catOf(l); l.color = k ? k.color : state.uncategorizedColor;
  }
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
  const l = state.labels.find((event) => event.id === id);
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
  eventSettingsBody.textContent = "";
  setEventSettingsId(null);
  const target = eventSettingsReturnFocus;
  setEventSettingsReturnFocus(null);
  if (target && target.isConnected) target.focus();
  else if (!lwin.hidden) $("#lwClose").focus();
  else $("#gear").focus();
}
export function deleteEvent(id) {
  if (!findEvent(id)) return;
  if (eventSettingsId === id) closeEventSettings();   // before the lists redraw, so the focus can go back where it was
  const removed = removeEvent(id);
  pushUndo(`Removed event: ${removed.event.name || "event"}`, () => restoreEvent(removed));
}

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  sheetQuery = matchMedia("(max-width: 640px)");
}
