import { $, ARC_SCALE_THRESHOLD_MIN, TIMER_COLORS, uid, PRESETS } from "../core/constants.js";
import { svgEl } from "../core/utils.js";
import { isStopwatchUsed, isTimerMinutes, MAX_TIMERS, nextTimerColor, stopwatchElapsedMs } from "../domain/timers.js";
import { subscribe } from "../store/bus.js";
import { state, running, doneUntil } from "../store/data.js";
import { addTimer, removeTimer, restoreTimer, startTimer, stopTimer, startStopwatch, resetStopwatch } from "../store/timers.js";
import { gTimers, setArcPath, stopwatchArc } from "../dial/face.js";
import { hourAngle, minuteAngle, dialMin } from "../dial/angles.js";
import { pushUndo } from "../components/undo-bar.js";
import { setText } from "../sidebar/readout-and-panel.js";
import { ensureCtx } from "../audio/chime-player.js";
import { toast } from "../components/toast.js";

export const fmtLeft = (min) => {
  if (min < 1) return "<1 min";
  const m = Math.round(min);
  return m >= 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m` : `${m} min`;
};
const fmtClock = (ms) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  if (s >= 3600) return `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}`;
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
export let timerNodes;
export function syncTimerNodes() {
  for (const id of Object.keys(running)) {
    if (timerNodes.has(id)) continue;
    const t = state.timers.find((x) => x.id === id);
    if (!t) continue;
    const g = svgEl("g");
    const elapsed = svgEl("path", { class: "elapsed", stroke: t.color, fill: "none" });
    const remaining = svgEl("path", { class: "edge", stroke: t.color, fill: "none" });
    const endLine = svgEl("line", { stroke: t.color, "stroke-width": 0.5 });
    g.append(elapsed, remaining, endLine);
    gTimers.append(g);
    timerNodes.set(id, { g, elapsed, remaining, endLine });
  }
  for (const [id, n] of timerNodes) if (!running[id]) { n.g.remove(); timerNodes.delete(id); }
}
let compsEl;
let stopwatchToggle;
let stopwatchReadout;
let compRefs;
let CIRC;

export function buildDock() {
  compsEl.textContent = "";
  compRefs.clear();
  state.timers.forEach((t) => {
    const c = document.createElement("div");
    c.className = "comp";
    c.dataset.id = t.id;
    c.style.setProperty("--c", t.color);
    c.innerHTML = `
      <button type="button" class="cbtn">
        <svg viewBox="0 0 54 54" aria-hidden="true"><circle class="trk" cx="27" cy="27" r="23"/><circle class="prg" cx="27" cy="27" r="23" transform="rotate(-90 27 27)"/></svg>
        <span class="num">${t.minutes}</span><span class="sub">min</span>
      </button>
      <button type="button" class="cx" aria-label="Remove ${t.minutes} minute timer">✕</button>`;
    compsEl.appendChild(c);
    compRefs.set(t.id, { el: c, btn: $(".cbtn", c), prg: $(".prg", c), num: $(".num", c), t });
  });
  updateComps();
}

export function updateComps() {
  const now = Date.now();
  for (const [id, r] of compRefs) {
    const run = running[id];
    r.el.classList.toggle("running", !!run);
    r.el.classList.toggle("done", !run && (doneUntil[id] || 0) > now);
    if (run) {
      const left = Math.max(0, run.end - now);
      r.prg.style.strokeDasharray = `${CIRC * (left / run.total)} ${CIRC}`;
      setText(r.num, fmtClock(left));
      r.btn.setAttribute("aria-label", `Stop ${r.t.minutes} minute timer, ${fmtClock(left)} left`);
    } else {
      r.prg.style.strokeDasharray = `0 ${CIRC}`;
      setText(r.num, String(r.t.minutes));
      r.btn.setAttribute("aria-label", `Start ${r.t.minutes} minute timer`);
    }
  }
  updateStopwatch(now);
}

function updateStopwatch(now = Date.now()) {
  const sw = state.stopwatch;
  const elapsed = stopwatchElapsedMs(sw, now);
  const seconds = Math.floor(elapsed / 1000);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainder = seconds % 60;
  const pad = (n) => String(n).padStart(2, "0");
  const display = hours
    ? `${pad(hours)}:${pad(minutes)}`
    : `${pad(Math.floor(seconds / 60))}:${pad(remainder)}`;
  setText(stopwatchReadout, display);
  stopwatchReadout.classList.toggle("long", display.length > 5);
  const active = !!sw.startedAt;
  const action = active || elapsed ? `Reset stopwatch (${display})` : "Start stopwatch";
  stopwatchToggle.classList.toggle("running", active);
  stopwatchToggle.setAttribute("aria-label", action);
  stopwatchToggle.title = action;

  if (elapsed > 0 && sw.originAt) {
    const elapsedMin = elapsed / 60000;
    const useHourScale = state.display.dial24 || elapsedMin > ARC_SCALE_THRESHOLD_MIN;
    const origin = new Date(sw.originAt);
    const startAngle = useHourScale ? hourAngle(origin) : minuteAngle(origin);
    const sweep = useHourScale
      ? Math.min(elapsedMin, dialMin()) / dialMin() * 360
      : elapsedMin * 6;
    setArcPath(stopwatchArc, useHourScale ? 29 : 38, startAngle, sweep);
    stopwatchArc.style.display = "";
  } else {
    stopwatchArc.style.display = "none";
  }
}
function toggleStopwatch() {
  if (isStopwatchUsed(state.stopwatch)) return resetStopwatch();
  ensureCtx();
  startStopwatch();
}

function toggleTimer(id) {
  if (running[id]) return stopTimer(id);
  ensureCtx();
  startTimer(id);
}

function createTimer(minutes) {
  minutes = Math.round(minutes);
  if (!isTimerMinutes(minutes)) return toast("Timers can be 1–180 minutes");
  if (state.timers.length >= MAX_TIMERS) return toast(`${MAX_TIMERS} timers is the max`);
  addTimer({ id: uid(), minutes, color: nextTimerColor(state.timers, TIMER_COLORS), sound: "default" });
}
export function deleteTimer(id) {
  const removed = removeTimer(id);
  if (removed) pushUndo(`Removed ${removed.timer.minutes} min timer`, () => restoreTimer(removed));
}
/* ---- redraw when the store says so ---- */
const showRunning = () => { syncTimerNodes(); updateComps(); };
function showEditedTimer(id) {
  const arc = timerNodes.get(id);
  if (arc) { arc.g.remove(); timerNodes.delete(id); }   // drawn again below, in its new colour
  syncTimerNodes();
  buildDock();
}
const chipClick = (e) => { const b = e.target.closest("[data-add]"); if (b) createTimer(+b.dataset.add); };

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  subscribe("timers", buildDock);
  subscribe("timer-edited", showEditedTimer);
  subscribe("running", showRunning);
  subscribe("stopwatch", updateStopwatch);
  timerNodes = new Map();

  /* ---- dock (complications) ---- */
  compsEl = $("#comps");
  stopwatchToggle = $("#stopwatchToggle");
  stopwatchReadout = $("#stopwatchReadout");
  compRefs = new Map();
  CIRC = 2 * Math.PI * 23;
  stopwatchToggle.addEventListener("click", toggleStopwatch);

  compsEl.addEventListener("click", (e) => {
    const c = e.target.closest(".comp");
    if (!c) return;
    if (e.target.closest(".cx")) deleteTimer(c.dataset.id);
    else toggleTimer(c.dataset.id);
  });

  const chipHTML = PRESETS.map((m) => `<button type="button" data-add="${m}">${m}</button>`).join("");
  $("#settingsChips").innerHTML = chipHTML;
  $("#settingsChips").addEventListener("click", chipClick);
  $("#customAdd").addEventListener("click", () => {
    const v = Number($("#customMin").value);
    if (v) { createTimer(v); $("#customMin").value = ""; }
  });
  $("#customMin").addEventListener("keydown", (e) => { if (e.key === "Enter") $("#customAdd").click(); });
}
