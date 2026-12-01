import { closeOnOutside } from "../ui/dismiss.js";
import { $ } from "../core/constants.js";
import { save } from "../sync/persistence.js";
import { layoutLabels } from "../dial/leader-lines.js";
import { closeQuick } from "../events/quick-add.js";
import { applyAgendaCollapsed } from "../sidebar/readout-and-panel.js";
import { applyGaugesCollapsed } from "../gauges/view.js";
import { closeGaugePop } from "../gauges/editor.js";
import { applyDone } from "../sidebar/agenda-list.js";
import { hint } from "../scheduler/minute-events.js";
import { eye } from "../settings/panel-elements.js";
import { applyView } from "../settings/refresh-ui.js";
import { eventSettings, lwin, closeToolWins } from "../windows/window-state.js";
import { closeEventSettings } from "../events/event-settings.js";
import { closeLabelsWin } from "../windows/events-window.js";
import { setPanel } from "./settings-panel-toggle.js";
import { state } from "../store/data.js";

/* ---- the eye: one pop-up to show or hide every part of the app ---- */
export var visReady = false;
export var catUiReady = false; // var: buildAgenda() runs before the dropdown below exists
const VIS_ROWS = [
  { group: "On the clock" },
  { id: "events",    label: "Events",         sub: "Event labels and arcs",         get: () => state.showLabels,                 set: (v) => { state.showLabels = v; } },
  { id: "alarms",    label: "Alarms",         sub: "Events with no length",         get: () => state.display.vis.alarms,         set: (v) => { state.display.vis.alarms = v; } },
  { id: "reminders", label: "Notifications",  sub: "Countdown arcs before events",  get: () => state.display.vis.reminders,      set: (v) => { state.display.vis.reminders = v; } },
  { group: "Lists and readouts" },
  { id: "eventList", label: "Event list",     sub: "Today's events",                get: () => state.display.vis.eventList,      set: (v) => { state.display.vis.eventList = v; } },
  { id: "nextEvent", label: "Next event",     sub: "The line under the time",       get: () => state.display.vis.nextEvent,      set: (v) => { state.display.vis.nextEvent = v; } },
  { id: "floaters",  label: "Floating events", sub: "Unscheduled cards on the screen", get: () => state.display.vis.floaters,      set: (v) => { state.display.vis.floaters = v; } },
  { group: "Tools" },
  { id: "timers",    label: "Timers",         sub: "Countdown buttons",             get: () => state.display.vis.timers,         set: (v) => { state.display.vis.timers = v; } },
  { id: "stopwatch", label: "Stopwatch",      sub: "",                              get: () => state.display.vis.stopwatch,      set: (v) => { state.display.vis.stopwatch = v; } },
  { id: "gauges",    label: "Gauges",         sub: "The dashboard",                 get: () => state.display.vis.gauges,         set: (v) => { state.display.vis.gauges = v; } },
  { group: "Shrink" },
  { id: "shrinkList",   label: "Shrink event list", sub: "Keep just the header",     get: () => state.display.agendaCollapsed,    set: (v) => { state.display.agendaCollapsed = v; applyAgendaCollapsed(); } },
  { id: "shrinkGauges", label: "Shrink gauges",     sub: "Keep just the gauge button", get: () => state.display.gaugesCollapsed,  set: (v) => { state.display.gaugesCollapsed = v; applyGaugesCollapsed(); } },
];
export let visPop;
let clockBack;
function setClockOnly(on) {
  document.body.classList.toggle("clockOnly", on);
  clockBack.hidden = !on;
  if (on) {
    setVisPop(false); setPanel(false); closeQuick(); closeGaugePop();
    if (!eventSettings.hidden) closeEventSettings();
    if (!lwin.hidden) closeLabelsWin();
    closeToolWins();
    hint.hidden = true;
    clockBack.focus({ preventScroll: true });
  } else eye.focus({ preventScroll: true });
  requestAnimationFrame(layoutLabels);
}
export function syncVisPop() {
  VIS_ROWS.forEach((r) => { if (r.id) $(`.visRow[data-id="${r.id}"] input`, visPop).checked = !!r.get(); });
}
export function applyVis() {
  const v = state.display.vis, b = document.body.classList;
  b.toggle("hide-alarms", !v.alarms);
  b.toggle("hide-reminders", !v.reminders);
  b.toggle("hide-eventList", !v.eventList);
  b.toggle("hide-nextEvent", !v.nextEvent);
  b.toggle("hide-timers", !v.timers);
  b.toggle("hide-stopwatch", !v.stopwatch);
  b.toggle("hide-gauges", !v.gauges);
  b.toggle("hide-floaters", !v.floaters);
  if (!v.gauges) { closeGaugePop(); document.documentElement.style.setProperty("--gaugeH", "0px"); } else applyGaugesCollapsed();
  applyDone();                       // alarms are hidden or brought back on the clock here
  applyView();
  eye.classList.toggle("partial", Object.values(v).some((x) => !x));
  syncVisPop();
}
function placeVisPop() {
  const r = eye.getBoundingClientRect(), pw = visPop.offsetWidth, ph = visPop.offsetHeight;
  const phone = matchMedia("(max-width: 600px)").matches;
  if (phone) { visPop.style.left = visPop.style.top = visPop.style.right = visPop.style.bottom = ""; return; }
  let left = r.left - pw - 14;
  if (left < 8) left = Math.min(innerWidth - pw - 8, r.right + 14);
  const top = Math.max(8, Math.min(innerHeight - ph - 8, r.top + r.height / 2 - ph / 2));
  visPop.style.left = `${Math.max(8, left)}px`; visPop.style.top = `${top}px`;
}
export function setVisPop(open) {
  if (open) { setPanel(false); syncVisPop(); }
  visPop.hidden = !open;
  eye.setAttribute("aria-expanded", String(open));
  if (open) { placeVisPop(); const first = $("input", visPop); if (first) first.focus({ preventScroll: true }); }
}
export function setVisReady(value) { return (visReady = value); }
export function setCatUiReady(value) { return (catUiReady = value); }

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  visPop = document.createElement("div");
  visPop.className = "visPop";
  visPop.hidden = true;
  visPop.setAttribute("role", "dialog");
  visPop.setAttribute("aria-label", "Show or hide parts of the clock");
  visPop.innerHTML = '<div class="visHead"><b>Show / hide</b><button type="button" class="btn visAll">Show all</button></div><button type="button" class="visFocus"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg><span><b>Clock only</b><small>Hide everything except the dial</small></span></button><div class="visBody"></div>';
  document.body.appendChild(visPop);
  // clock-only mode: nothing but the dial, plus one small return button (Esc also returns; a reload does too)
  clockBack = document.createElement("button");
  clockBack.type = "button";
  clockBack.className = "clockOnlyBack";
  clockBack.hidden = true;
  clockBack.setAttribute("aria-label", "Return to the full view");
  clockBack.title = "Return (Esc)";
  clockBack.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/></svg><span>Return</span>';
  document.body.appendChild(clockBack);
  clockBack.addEventListener("click", () => setClockOnly(false));
  $(".visFocus", visPop).addEventListener("click", () => setClockOnly(true));
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && document.body.classList.contains("clockOnly")) setClockOnly(false); });
  const visBody = $(".visBody", visPop);
  VIS_ROWS.forEach((r) => {
    if (r.group) { const h = document.createElement("div"); h.className = "visGroup"; h.textContent = r.group; visBody.append(h); return; }
    const row = document.createElement("label");
    row.className = "visRow"; row.dataset.id = r.id;
    row.innerHTML = '<span class="visTxt"><b></b><small></small></span><input type="checkbox" class="sw" />';
    $("b", row).textContent = r.label;
    $("small", row).textContent = r.sub; if (!r.sub) $("small", row).remove();
    const input = $("input", row);
    // "Shrink" rows read as "on = shrunk"; every other row reads as "on = shown"
    input.setAttribute("aria-label", r.label);
    input.addEventListener("change", () => { r.set(input.checked); applyVis(); save(); });
    visBody.append(row);
  });
  eye.setAttribute("aria-haspopup", "dialog");
  eye.setAttribute("aria-expanded", "false");
  eye.setAttribute("aria-label", "Show or hide parts of the clock");
  eye.title = "Show / hide (E toggles events)";
  eye.addEventListener("click", () => setVisPop(visPop.hidden));
  $(".visAll", visPop).addEventListener("click", () => {
    Object.keys(state.display.vis).forEach((k) => { state.display.vis[k] = true; });
    state.showLabels = true;
    if (state.display.agendaCollapsed) { state.display.agendaCollapsed = false; applyAgendaCollapsed(); }
    if (state.display.gaugesCollapsed) { state.display.gaugesCollapsed = false; }
    applyVis(); save();
  });
  closeOnOutside(visPop, () => setVisPop(false), { keep: [eye], capture: true });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !visPop.hidden) { setVisPop(false); eye.focus(); } });
  addEventListener("resize", () => { if (!visPop.hidden) placeVisPop(); });
}
