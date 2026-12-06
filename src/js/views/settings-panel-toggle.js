import { save } from "../sync/persistence.js";
import { panel, gear } from "../settings/panel-elements.js";
import { showClockSize } from "../settings/clock-size.js";
import { applyView } from "../settings/refresh-ui.js";
import { closeToolWins } from "../windows/window-state.js";
import { closeLabelsWin } from "../windows/events-window.js";
import { state } from "../store/data.js";

/* ------------------------------------------------------------------ *
 *  open / close, idle fade, shortcuts, toast
 * ------------------------------------------------------------------ */
export function setPanel(open) {
  if (!open && panel.dataset.keep === "1") return;   // desktop: a window opened beside the settings leaves them open (see settings/flyout.js)
  panel.hidden = !open;
  if (open) { closeLabelsWin(true); closeToolWins(); }
  gear.setAttribute("aria-expanded", String(open));
  if (open) showClockSize();
  if (open) document.body.classList.remove("idle");
}
/** Close the settings and every window that was opened beside them (Events, Places, Templates, Week, their settings, the add pop-ups). */
export function closeSettings() {
  setPanel(false);
  if (!panel.hidden) return;   // kept open on purpose (a window was just opened beside them)
  document.querySelectorAll(".lwin, .quick, .eventSettingsDialog, .placeQuick").forEach((w) => { w.hidden = true; });
  document.querySelectorAll("#placeBtn, #manageLabels").forEach((b) => b.setAttribute("aria-expanded", "false"));
}
export const toggleLabels = () => { state.showLabels = !state.showLabels; applyView(); save(); };

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  gear.addEventListener("click", () => { if (panel.hidden) setPanel(true); else closeSettings(); });
}
