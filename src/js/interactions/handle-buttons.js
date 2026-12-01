import { eventsChanged } from "../store/events.js";
import { $$ } from "../core/constants.js";
import { save } from "../sync/persistence.js";
import { gCtl } from "../dial/face.js";
import { buildFace } from "../dial/build-face.js";
import { syncNotifInput } from "./drag-event.js";
import { nodeOf } from "./focus-and-keyboard.js";
import { MIN_WINDOW } from "./drag-handles.js";
import { pushUndo } from "../components/undo-bar.js";
import { fmtLeft } from "../timers/timers.js";
import { eventSettingsId, eventSettings } from "../windows/window-state.js";
import { renderLabelList } from "../windows/events-list.js";
import { fillEventSettings, openEventSettings } from "../events/event-settings.js";
import { state } from "../store/data.js";

/* Touch screens have no hover: tapping a head (without dragging) opens its buttons, tapping anywhere else closes them. */
export function revealCtl(c) {
  $$(".ctl.show", gCtl).forEach((x) => { if (x !== c) x.classList.remove("show"); });
  if (c) c.classList.toggle("show");
}
// a tapped alarm slicer (drag-to-move, not a tail drag) also opens its buttons
export const arcTapReveal = (e, c) => { if (e && e.pointerType && e.pointerType !== "mouse" && c) revealCtl(c); };

/* The hover buttons.  notif: switch the notification on.  dur: give an alarm a length.
   toalarm: take an event's length away (it becomes an alarm).  rmnotif: switch the notification off.
   The old length / countdown are kept, so adding them back restores what you had. */
const CTL_ACTIONS = {
  notif: (l) => { l.reminder = true; if (!(l.windowMin >= MIN_WINDOW)) l.windowMin = 60; return `notification ${fmtLeft(l.windowMin)}`; },
  dur: (l) => { l.alarm = false; if (!(l.durationMinutes > 0)) l.durationMinutes = 30; return `${fmtLeft(l.durationMinutes)} long`; },
  toalarm: (l) => { l.alarm = true; return "alarm"; },
  rmnotif: (l) => { l.reminder = false; return "no notification"; },
};

export function openLabelEditor(id) { openEventSettings(id); }

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  addEventListener("pointerdown", (e) => {
    if (!e.target.closest || !e.target.closest(".ctl")) $$(".ctl.show", gCtl).forEach((x) => x.classList.remove("show"));
  }, true);
  gCtl.addEventListener("click", (e) => {
    const hit = e.target.closest && e.target.closest("[data-act]");
    if (!hit || e.button > 0) return;
    const n = nodeOf(hit), l = n && n.l, act = CTL_ACTIONS[hit.dataset.act];
    if (!l || !act) return;
    e.stopPropagation();
    const before = { alarm: l.alarm, durationMinutes: l.durationMinutes, reminder: l.reminder, windowMin: l.windowMin };
    const what = act(l);
    const refresh = (c) => {
      eventsChanged(); syncNotifInput(c);
      if (eventSettingsId === c.id && !eventSettings.hidden) { const cur = state.labels.find((x) => x.id === c.id); if (cur) fillEventSettings(cur); }   // the open form shows the new alarm/duration too
    };
    refresh(l);
    pushUndo(`${l.name || "Event"}: ${what}`, () => {
      const c = state.labels.find((x) => x.id === l.id);
      if (!c) return;
      Object.assign(c, before);
      refresh(c);
    });
  });
}
