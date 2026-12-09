import { toMin, wrapDay } from "../domain/time.js";
import { MAX_DUR, eventIsPast, splitSegs } from "../domain/events.js";
import { labelNodes, gCtl } from "./face.js";
import { dialMin } from "./angles.js";
import { clockNow } from "../schedule/day-view.js";
import { HEAD_LEN, tailDrag } from "./arc-handles.js";
import { renderGeom } from "./arc-geometry.js";
import { drag } from "../interactions/drag-event.js";
import { state } from "../store/data.js";
import { renderDialLayers } from "../shared/dial-layers.js";

/* Lanes: the rings an event's arc and heads sit on.
   Everything still to come lives in the INNER band: the first ring is just inside the ticks and each further ring steps
   toward the centre. Events that are over move to the OUTER band, outside the ticks, and step outward. An event takes
   the first ring where it does not touch anything else: its notification arc + its length + room for its heads. Alarms
   stack only when they are set to the very same minute; a minute apart or more, they share a ring.
   The gap between rings and the size of the heads follow how many rings are needed (laneGeom), so a full day stays
   readable: few rings = roomy rings and full-size heads, many rings = tighter rings and smaller heads, and it never
   runs into the centre. Both ease to their new values (`n.r` chases `n.rT`, `n.k` chases `n.kT`), so adding, moving or
   resizing one event glides the rest instead of making them jump. It is recomputed from the LIVE values while a handle
   or an event is being dragged.
   Which of two stacked events sits outside is up to you: drag an arc outward (in front) or inward (behind).
   Higher number = placed first = nearest the rim. Kept for this session. */
export let OUTER_R = 52.8;
export let pastRim;
export let layerPri;
export const priOf = (n) => layerPri.get(n.l.id) || 0;
export const LANE_TOP = 42, LANE_FLOOR = 15.5; // inner band: first ring, and the innermost radius an arc may use (clear of the hands' hub)
const lim = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
// ring gap and head size for a band that needs `count` rings
function laneGeom(count, outward) {
  if (outward) {   // same ring gap and head size as the inner band, so AM and PM arcs look alike
    const span = 12;
    const step = count > 1 ? lim(span / (count - 1), 2.6, 4.6) : 4.6;
    return { step, k: lim((step - 0.45) / HEAD_LEN, 0.5, 1), max: Math.floor(span / 2.6) + 1 };
  }
  const step = count > 1 ? lim((LANE_TOP - LANE_FLOOR) / (count - 1), 2.6, 4.6) : 4.6;
  return { step, k: lim((step - 0.45) / HEAD_LEN, 0.5, 1), max: Math.floor((LANE_TOP - LANE_FLOOR) / 2.6) + 1 };
}
const laneSettled = (n) => Math.abs(n.rT - n.r) < 0.02 && Math.abs(n.kT - n.k) < 0.004
  && (n.xrT || []).every((t, i) => t === undefined || (n.xr && n.xr[i] !== undefined && Math.abs(t - n.xr[i]) < 0.02));
// Inner rings paint last, so a head's hover buttons (which reach outward) always sit above the rings outside it, never under
// a neighbour. Only reorders when the order really changed, and never in the middle of a drag.
function reorderLayers() {
  if (tailDrag || drag) return;
  const want = labelNodes.slice().sort((p, q) => q.rT - p.rT);
  const cur = gCtl.children;
  if (cur.length === want.length && want.every((n, i) => cur[i] === n.c)) return;
  want.forEach((n) => gCtl.appendChild(n.c));
}
function computeLanes() {
  const D = dialMin(), pad = (3.2 / 360) * D, mod = (v) => ((v % D) + D) % D;
  const now = clockNow();
  OUTER_R = document.body.classList.contains("hasNums") ? 58.6 : 52.8;   // with hour numbers on, the outer band sits beyond them
  // every event is cut at 12:00 into pieces; each piece is placed on its own, inside or outside the clock by its half of the day
  const spans = [];
  labelNodes.forEach((n) => {
    const l = n.l, g = tailDrag && tailDrag.id === l.id ? tailDrag.goal : null;
    const start = wrapDay(g ? g.start : toMin(l.time));
    const dur = g ? Math.min(g.dur, MAX_DUR) : l.alarm ? 0 : Math.min(l.durationMinutes, MAX_DUR);
    const back = l.reminder ? Math.min(g ? g.win : l.windowMin, D) : 0;
    n.isPast = eventIsPast(l, now);
    n.xrT = []; n.kT = undefined;
    splitSegs(start, dur).forEach((sg, i) => {
      const s0 = mod(sg.m0), len = sg.o1 - sg.o0, bk = i === 0 ? back : 0;
      spans.push({ n, i, pm: sg.pm, from: s0 - bk - pad, to: s0 + len + pad, lane: 0, s0, e0: s0 + len, len, back: bk });
    });
  });
  // Pieces that meet exactly (one ends the minute the next starts, midnight included) sit end to end on the same ring.
  const meets = (p, q) => p.len > 0 && q.len > 0 && !q.back && [-D, 0, D].some((k) => Math.abs(p.e0 - (q.s0 + k)) < 0.5);
  // two alarms only clash by their heads (only at the very same minute); a reminder arc reaching back never pushes a neighbouring alarm to another ring
  const clash = (p, q) => (p.len === 0 && q.len === 0) ? [-D, 0, D].some((k) => Math.abs(p.s0 - (q.s0 + k)) < 0.5)
    : !meets(p, q) && !meets(q, p) && [-D, 0, D].some((k) => p.from < q.to + k && q.from + k < p.to);
  const arrange = (group, outward) => {
    if (!group.length) return;
    const rings = [];
    group.slice().sort((p, q) => priOf(q.n) - priOf(p.n) || mod(p.from) - mod(q.from) || (p.n.lane || 0) - (q.n.lane || 0)).forEach((sp) => {
      let lane = 0;
      while (rings[lane] && rings[lane].some((o) => clash(sp, o))) lane++;
      (rings[lane] = rings[lane] || []).push(sp);
      sp.lane = lane;
    });
    const g0 = laneGeom(1, outward), maxRings = g0.max, { step, k, max } = laneGeom(Math.min(rings.length, maxRings), outward);
    group.forEach((sp) => {
      const lane = Math.min(sp.lane, max - 1);      // far more rings than fit: the last ones share
      const kv = rings.length > 1 ? k : g0.k;
      sp.n.kT = sp.n.kT === undefined ? kv : Math.min(sp.n.kT, kv);
      sp.rT = outward ? OUTER_R + lane * step : LANE_TOP - lane * step;
      if (sp.i === 0) { sp.n.lane = lane; sp.n.rT = sp.rT; } else sp.n.xrT[sp.i] = sp.rT;
    });
  };
  const insidePM = state.display.insideHalf === "pm";
  arrange(spans.filter((sp) => sp.pm === insidePM), false);   // the half chosen in Settings: the rings inside the clock
  arrange(spans.filter((sp) => sp.pm !== insidePM), true);    // the other half: the rings outside the clock
  // one head size for the whole dial: the smaller of what the two bands need, so AM and PM heads always match
  const kAll = Math.min(1, ...labelNodes.map((n) => (n.kT === undefined ? 1 : n.kT)));
  labelNodes.forEach((n) => { n.kT = kAll; });
  pastRim = Math.max(OUTER_R, ...spans.filter((sp) => sp.pm !== insidePM).map((sp) => sp.rT)) + 1.8;
  reorderLayers();
  renderDialLayers();
}
let laneRaf = 0, laneLast = 0;
function laneTick(now) {
  laneRaf = 0;
  const e = 1 - Math.exp(-Math.max(0, Math.min(64, now - laneLast)) / 70);   // never negative: a frame stamp can precede the moment it was scheduled
  laneLast = now;
  let moving = false;
  labelNodes.forEach((n) => {
    if (laneSettled(n)) {
      let snap = n.rT !== n.r || n.kT !== n.k;
      n.r = n.rT; n.k = n.kT;
      (n.xrT || []).forEach((t, i) => { if (t !== undefined && (!n.xr || n.xr[i] !== t)) { (n.xr = n.xr || [])[i] = t; snap = true; } });
      if (snap) renderGeom(n);
      return;
    }
    n.r = Math.abs(n.rT - n.r) < 0.02 ? n.rT : n.r + (n.rT - n.r) * e;
    n.k = Math.abs(n.kT - n.k) < 0.004 ? n.kT : n.k + (n.kT - n.k) * e;
    (n.xrT || []).forEach((t, i) => {   // the other pieces glide too
      if (t === undefined) return;
      n.xr = n.xr || [];
      const c = n.xr[i] === undefined ? t : n.xr[i];
      n.xr[i] = Math.abs(t - c) < 0.02 ? t : c + (t - c) * e;
    });
    moving = true; renderGeom(n);
  });
  if (moving) laneRaf = requestAnimationFrame(laneTick);
}
export function relaneLive(fresh) {
  computeLanes();
  if (fresh && labelNodes.every(laneSettled)) return;
  if (!laneRaf && !labelNodes.every(laneSettled)) { laneLast = performance.now(); laneRaf = requestAnimationFrame(laneTick); }
}

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  pastRim = OUTER_R + 1.8; // leaders and dots of outer-ring events start here: beyond their outermost ring, so they never cut through an arc
  layerPri = new Map();
}
