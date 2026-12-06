import { closeOnOutside } from "../ui/dismiss.js";
import { $ } from "../core/constants.js";
import { save } from "../sync/persistence.js";
import { quick } from "../events/category-picker.js";
import { closeQuick } from "../events/quick-add.js";
import { controlsToggle, controlBody, panel, gear } from "../settings/panel-elements.js";
import { applyView } from "../settings/refresh-ui.js";
import { eventSettings, lwin, twin, closeTplWin, wwin, closeWeekWin } from "../windows/window-state.js";
import { closeEventSettings } from "../events/event-settings.js";
import { closeLabelsWin } from "../windows/events-window.js";
import { setPanel, closeSettings, toggleLabels } from "../views/settings-panel-toggle.js";
import { state } from "../store/data.js";

let idleT = 0;
const wake = () => { document.body.classList.remove("idle"); clearTimeout(idleT); idleT = setTimeout(() => document.body.classList.add("idle"), 3500); };

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  /* a child closes with its parent: when the Events / Places / Templates / Week window closes, the settings window and pop-ups opened from it close too */
  const kids = () => { closeEventSettings(); document.querySelectorAll(".placeQuick").forEach((k) => { k.hidden = true; }); closeQuick(); };
  const watch = new MutationObserver((list) => { if (list.some((m) => m.target.hidden)) kids(); });
  ["#lwin", "#pwin", "#twin", "#wwin"].forEach((id) => { const w = $(id); if (w) watch.observe(w, { attributes: true, attributeFilter: ["hidden"] }); });
  controlsToggle.addEventListener("click", () => {
    const open = controlBody.hidden;
    controlBody.hidden = !open;
    controlsToggle.setAttribute("aria-expanded", String(open));
    controlsToggle.setAttribute("aria-label", open ? "Hide clock controls" : "Show clock controls");
    controlsToggle.title = open ? "Hide clock controls" : "Show clock controls";
    if (!open) closeSettings();
  });
  closeOnOutside(panel, () => closeSettings(), { keep: [gear] });

  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "k") {   // Ctrl / Cmd + K: jump to settings search
      e.preventDefault();
      if (panel.hidden) gear.click();
      setTimeout(() => { const b = $("#setSearch"); if (b) { b.focus(); b.select(); } }, 60);
      return;
    }
    if (e.key === "Escape") {
      if (!quick.hidden) { closeQuick(); return; }
      if (!eventSettings.hidden) { closeEventSettings(); return; }
      if (!lwin.hidden) { closeLabelsWin(); return; }
      if (!twin.hidden) { closeTplWin(); return; }
      if (!wwin.hidden) { closeWeekWin(); return; }
      if (!panel.hidden) { closeSettings(); gear.focus(); return; }
    }
    if (!state.display.shortcuts) return;
    const tag = (e.target.tagName || "").toLowerCase();
    if ((e.key === "s" || e.key === "S") && !e.ctrlKey && !e.metaKey && !e.altKey && !["input", "select", "textarea"].includes(tag)) {
      state.simpleView = !state.simpleView;
      applyView(); save();
      const sw = $('[data-k="simpleView"]'); if (sw) sw.checked = state.simpleView;
    }
    if ((e.key === "e" || e.key === "E") && !e.ctrlKey && !e.metaKey && !e.altKey && !["input", "select", "textarea"].includes(tag)) toggleLabels();
  });
  ["pointermove", "pointerdown", "keydown", "touchstart"].forEach((ev) => addEventListener(ev, wake, { passive: true }));
  wake();
}
