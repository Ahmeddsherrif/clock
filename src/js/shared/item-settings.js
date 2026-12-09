/* The ONE settings window of every kind (#eventSettings): a scheduled item or an unscheduled (floating) card, of any kind, opens in it,
   attached beside the thing it belongs to (the pill, the floating card, a list row), with the same header, footer and the
   Schedule / Unschedule button that puts the item on the clock or takes it off. Kinds supply only the form and what the footer
   button does (hooks.deleteShown / hooks.toggleShown in item-kinds.js). */
import { $ } from "../core/constants.js";
import { eventSettings, eventSettingsBody, eventSettingsTitle, setEventSettingsId, setEventSettingsReturnFocus } from "../windows/window-state.js";
import { placeEventSettings } from "../events/event-settings.js";
import { DEFAULT_KIND } from "./item-kinds.js";

/** open the settings window for `kind`. o = { id, title, form (element), deleteLabel, detach: { label, title } | null, anchor } */
export function openItemSettings(kind, { id, title, form, deleteLabel, detach, anchor }) {
  eventSettings.dataset.kind = kind === DEFAULT_KIND ? "" : kind;   // deleteShown / toggleShown look the kind up from this
  setEventSettingsId(id); setEventSettingsReturnFocus(anchor || document.activeElement);
  eventSettingsTitle.textContent = title;
  eventSettingsBody.textContent = ""; eventSettingsBody.append(form);
  $("#eventSettingsDelete").textContent = deleteLabel; $("#eventSettingsDelete").hidden = false;
  const b = $("#eventSettingsDetach"); b.hidden = !detach;
  if (detach) { b.textContent = detach.label; b.title = detach.title; }
  eventSettings.hidden = false; placeEventSettings(anchor);
  const n = eventSettingsBody.querySelector("[data-f=name]"); if (n) n.focus();
}
