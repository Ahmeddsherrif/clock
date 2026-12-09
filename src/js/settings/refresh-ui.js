import { $$, $ } from "../core/constants.js";
import { getP, setP } from "../core/utils.js";
import { SOUND_IDS } from "../state/schema.js";
import { save } from "../sync/persistence.js";
import { applyDial, applyStopwatchColor } from "../dial/face.js";
import { clockNow } from "../schedule/day-view.js";
import { applyLiveFx, updatePastEventDim } from "../events/live-status.js";
import { buildFace } from "../dial/build-face.js";
import { layoutLabels } from "../dial/leader-lines.js";
import { buildDock, syncTimerNodes } from "../timers/timers.js";
import { applyAgendaCollapsed } from "../sidebar/readout-and-panel.js";
import { renderGauges, applyGaugesCollapsed } from "../gauges/view.js";
import { fileBuffer, playChime } from "../audio/chime-player.js";
import { syncWake } from "../scheduler/keep-alive.js";
import { eye, fmtOut, panel } from "./panel-elements.js";
import { zoomRaf, sizeNow, setClockSize } from "./clock-size.js";
import { renderLabelList } from "../windows/events-list.js";
import { renderTimerList } from "./timer-list.js";
import { visReady, syncVisPop, applyVis } from "../views/visibility-menu.js";
import { toast } from "../components/toast.js";
import { ensureDay } from "../templates/day-instances.js";
import { renderTemplates } from "../templates/manager-views.js";
import { renderCards } from "../unscheduled/cards-view.js";
import { closeCardPops } from "../unscheduled/popups.js";
import { state } from "../store/data.js";
import { prefixParts, restylePrefixes } from "../core/prefix.js";
import { eventsChanged } from "../store/events.js";
import { emit, subscribe } from "../store/bus.js";

export const applyView = () => {
  document.body.classList.toggle("simple", state.simpleView);
  document.body.classList.toggle("nolabels", !state.showLabels);
  document.body.classList.toggle("pillsHover", !!state.display.pillsOnHover);
  document.body.classList.toggle("placePillsHover", !!state.display.placePillsOnHover);
  document.body.classList.toggle("autoHideBars", state.display.autoHideBars !== false);
  eye.setAttribute("aria-pressed", String(!state.showLabels));
  if (visReady) syncVisPop();
  layoutLabels();
};

import { renderDialLayers } from "../shared/dial-layers.js";
export function refreshUI() {
  if (typeof ensureDay === "function" && ensureDay()) save();
  renderGauges(); applyGaugesCollapsed();
  $$("[data-k]").forEach((el) => {
    const v = getP(state, el.dataset.k);
    if (el.type === "checkbox") el.checked = !!v;
    else {
      const sc = Number(el.dataset.scale) || 1;
      el.value = typeof v === "number" ? Math.round(v / sc) : v;
    }
  });
  $$("[data-out]").forEach((o) => { o.textContent = fmtOut(o.dataset.out, getP(state, o.dataset.out)); });
  $$("#intervalSeg button").forEach((b) => b.setAttribute("aria-pressed", String(+b.dataset.interval === state.chime.interval)));
  $("#fileName").textContent = state.chime.fileName && fileBuffer ? state.chime.fileName : "no file";
  $("#labelOrder").value = state.display.labelOrder;
  $("#lwOrder").value = state.display.labelOrder;
  applyAgendaCollapsed();
  if (typeof zoomRaf !== "undefined" && !zoomRaf && !document.body.classList.contains("sizing") && Math.round(sizeNow) !== state.display.clockSize) setClockSize(state.display.clockSize, false);
  applyView();
  applyDial();
  applyStopwatchColor();
  applyLiveFx();
  syncPicks();
  buildFace();
  buildDock();
  syncTimerNodes();
  renderLabelList();
  renderTimerList();
  renderTemplates();
  if (typeof closeCardPops === "function") { try { closeCardPops(); } catch {} }
  if (typeof renderCards === "function") renderCards();
  syncWake();
  if (typeof visReady !== "undefined" && visReady) applyVis();
}

/** Prefix style typed in Settings: saved, and every name written in the old style is rewritten in the new one, on the dial, in the lists and in the calendar */
function restyleAfter(el, v) {
  const old = prefixParts();
  setP(state, el.dataset.k, v);
  if (restylePrefixes(old, prefixParts())) { eventsChanged(); buildFace(); renderLabelList(); if (typeof renderCards === "function") renderCards(); }
}

// the segmented choices show the saved values
export function syncPicks() {
  $$("[data-pick]").forEach((g) => g.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.v === getP(state, g.dataset.pick)))));
}

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  subscribe("settings", refreshUI);
  panel.addEventListener("input", (e) => {
    const el = e.target;
    if (!el.dataset || !el.dataset.k) return;
    let v;
    if (el.type === "checkbox") v = el.checked;
    else if (el.type === "range" || el.type === "number") v = Number(el.value) * (Number(el.dataset.scale) || 1);
    else v = el.value;
    if (el.dataset.k === "chime.durationSec" || el.dataset.k === "chime.volume" || el.dataset.k === "display.liveSpeed") v = Math.round(v * 100) / 100;
    if (el.dataset.k === "display.prefixBefore" || el.dataset.k === "display.prefixAfter") { restyleAfter(el, v); save(); return; }
    setP(state, el.dataset.k, v);
    const out = $(`[data-out="${el.dataset.k}"]`);
    if (out) out.textContent = fmtOut(el.dataset.k, v);
    if (el.dataset.k === "simpleView") applyView();
    if (el.dataset.k === "display.vis.floaters") applyVis();
    if (el.dataset.k === "display.fillArcs" || el.dataset.k === "display.arcHash") { buildFace(); layoutLabels(); }
    if (el.dataset.k === "display.eventMono") { eventsChanged(); buildFace(); applyLiveFx(); renderCards(); renderLabelList(); }
    if (el.dataset.k === "display.placeMono") emit("place-mono");
    if (el.dataset.k === "display.pillsOnHover" || el.dataset.k === "display.placePillsOnHover" || el.dataset.k === "display.autoHideBars") applyView();
    if (el.dataset.k.startsWith("display.place") || el.dataset.k === "display.showPlaces") renderDialLayers();
    if (el.dataset.k.startsWith("display.live")) { applyLiveFx(); updatePastEventDim(clockNow()); }
    if (["display.numbers12", "display.numbers24", "display.ampm24"].includes(el.dataset.k)) applyDial();
    if (el.dataset.k === "display.stopwatchColor") applyStopwatchColor();
    if (el.tagName === "SELECT" && SOUND_IDS.includes(v)) playChime({ sound: v, silentFlash: true });
    if (el.dataset.k === "display.keepAwake") syncWake();
    if (el.dataset.k === "chime.sound" && v === "file" && !fileBuffer) toast("No file yet. Use Browse.");
    save();
  });
}
