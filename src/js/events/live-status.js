import { toMin } from "../domain/time.js";
import { eventIsNow, eventIsPast } from "../domain/events.js";
import { $, $$ } from "../core/constants.js";
import { labelNodes } from "../dial/face.js";
import { eventOccursOn } from "../schedule/day-view.js";
import { relaneLive } from "../dial/lanes.js";
import { agRefs } from "../sidebar/readout-and-panel.js";
import { state } from "../store/data.js";
import { placeParts } from "../places/places.js";
import { setArcPath } from "../dial/face.js";
import { svgEl } from "../core/utils.js";
import { dialAngle, dialMin } from "../dial/angles.js";

/* glow only the stretch of the event arc that lies in the place happening now (an event crossing several places is one arc, but only its current part is lit) */
function updateLiveSeg(n, live, now) {
  (n.liveSegs || []).forEach((p) => { p.style.display = "none"; });
  if (!live || !n.segs || n.l.alarm) return;
  const m = now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60, D = dialMin();
  const parts = placeParts(n.l);
  let part = null;
  parts.forEach((pt) => { [-1440, 0, 1440].forEach((k) => { if (m + k >= pt.from && m + k < pt.to) part = { lo: pt.from - k, hi: pt.to - k }; }); });
  n.liveSegs = n.liveSegs || [];
  let i = 0;
  n.segs.forEach((sg) => {
    const len = sg.o1 - sg.o0;
    if (!(len > 0.001) || sg.r === undefined) return;
    let lo = sg.m0, hi = sg.m0 + len;
    if (part) {
      let best = null;
      [-1440, 0, 1440, 2880].forEach((k) => {
        const a = Math.max(sg.m0, part.lo + k), b = Math.min(sg.m0 + len, part.hi + k);
        if (b - a > 0.05 && (!best || b - a > best.b - best.a)) best = { a, b };
      });
      if (!best) return;
      lo = best.a; hi = best.b;
    }
    let el = n.liveSegs[i];
    if (!el) { el = svgEl("path", { class: "liveSeg" }); n.g.append(el); n.liveSegs[i] = el; }
    el.setAttribute("stroke", n.color);
    el.style.display = "";
    setArcPath(el, sg.r, dialAngle(((lo % 1440) + 1440) % 1440), Math.max(((hi - lo) / D) * 360, 0.4));
    i++;
  });
}

export function minutesUntilEvent(event, now) {
  if (event.allDay || !eventOccursOn(event, now)) return -1;
  const eventMinute = toMin(event.time);
  const nowMinute = now.getHours() * 60 + now.getMinutes();
  if (eventMinute === nowMinute) return 0;
  if (eventMinute < nowMinute) return -1;
  return eventMinute - nowMinute - (now.getSeconds() + now.getMilliseconds() / 1000) / 60;
}
// should this event glow right now? (settings: whole duration / first N seconds / off)
export function liveWanted(l, now) {
  const d = state.display;
  if (d.liveMode === "off" || l.allDay || !eventIsNow(l, now)) return false;
  if (d.liveMode === "timed") {
    const since = (now.getHours() * 60 + now.getMinutes() - toMin(l.time)) * 60 + now.getSeconds();
    return since >= 0 && since <= d.liveSecs;
  }
  return true;
}
// speed and strength reach the stylesheet as two numbers
export function applyLiveFx() {
  const d = state.display, st = document.documentElement.style;
  st.setProperty("--live-speed", String(d.liveSpeed));
  st.setProperty("--live-k", String({ soft: 0.55, medium: 1, vivid: 1.6 }[d.liveStrength] || 1));
  const row = $("#liveSecsRow"); if (row) row.style.display = d.liveMode === "timed" ? "" : "none";
  const card = $("#liveCard"); if (card) card.classList.toggle("off", d.liveMode === "off");
  const hint = $("#liveHint");
  if (hint) hint.textContent = d.liveMode === "off" ? "No glow" : d.liveMode === "timed" ? `Glows for the first ${d.liveSecs} s of an event` : "Glows until the event ends";
  // the segmented switches and chips show the saved values (so a synced change from another device shows up too)
  const near = (v) => [0.6, 1, 1.8].reduce((best, x) => (Math.abs(x - v) < Math.abs(best - v) ? x : best), 1);
  $$("[data-live]").forEach((g) => g.querySelectorAll("button").forEach((b) => {
    const key = g.dataset.live;
    const on = key === "liveSpeed" ? Number(b.dataset.v) === near(d.liveSpeed) : b.dataset.v === d[key];
    b.setAttribute("aria-pressed", String(on));
  }));
  $$("[data-live-toggle]").forEach((b) => b.setAttribute("aria-pressed", String(!!d[b.dataset.liveToggle])));
}
export function updatePastEventDim(now) {
  const nowMin = now.getHours() * 60 + now.getMinutes();
  let turned = false;
  // the soonest event still to come (earliest start in the future) gets a stronger outline
  let nextNode = null, nextIn = Infinity;
  labelNodes.forEach((n) => {
    if (n.pill.hidden || eventIsPast(n.l, now)) return;
    const m = minutesUntilEvent(n.l, now);
    if (m >= 0 && m < nextIn) { nextIn = m; nextNode = n; }
  });
  labelNodes.forEach((n) => {
    // checked upcoming = normal, checked past = dimmed; unchecked events are hidden entirely (see applyDone)
    if (n.isPast !== eventIsPast(n.l, now)) turned = true;
    const dim = eventIsPast(n.l, now);   // only what has passed is dimmed: everything still to come stays bright
    n.pill.classList.toggle("next", n === nextNode);
    n.pill.classList.toggle("dimmed", dim);
    n.g.classList.toggle("dimmed", dim);
    n.c.classList.toggle("dimmed", dim);
    // "happening now": lights up the pillars, arc and pill (per the glow settings)
    const live = !dim && liveWanted(n.l, now);
    const dd = state.display;
    n.pill.classList.toggle("live", live && dd.liveArc);
    n.g.classList.toggle("live", live && dd.liveArc);
    updateLiveSeg(n, live && dd.liveArc, now);
    n.c.classList.toggle("live", live && dd.livePillars);
  });
  if (turned) relaneLive();   // an event that just ended glides out to the outer band
  agRefs.forEach((r) => {
    const dim = r.past;
    r.li.classList.toggle("dimmed", dim);
    const live = !r.past && !dim && state.display.liveList && (!r.part || r.sec === "now") && liveWanted(r.l, now);
    r.li.classList.toggle("live", live);
  });
}
