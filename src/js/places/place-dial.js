import { nameRuns, measureRuns, paintRuns } from "../core/prefix.js";
import { svgEl, mkEl } from "../core/utils.js";
import { toMin, wrapDay, fmt12, fmtShort, dayKey } from "../domain/time.js";
import { clockNow } from "../schedule/day-view.js";
import { state } from "../store/data.js";
import { save } from "../sync/persistence.js";
import { toast } from "../components/toast.js";
import { arcsEl, clockEl, labelNodes, pt, f2, placeLabelItems, layoutFlag } from "../dial/face.js";
import { LANE_TOP, OUTER_R } from "../dial/lanes.js";
import { buildGrip, setTail } from "../dial/arc-handles.js";
import { pillBounds, layoutLabels } from "../dial/leader-lines.js";
import { dialMin, dialAngle } from "../dial/angles.js";
import { isActiveKind } from "../shared/kinds.js";
import { feature, kindShown, hiddenIds } from "../shared/item-kinds.js";
import { registerDialLayer } from "../shared/dial-layers.js";
import { emit, subscribe } from "../store/bus.js";
import { currentPlace, places, editable, active, lenOf, ov, together, clash, pieces } from "./places-model.js";
import { PATH } from "../core/icons.js";
import { markPlaceDragEnd } from "./drag-state.js";
import { startTrack, trackMove } from "../shared/dial-track.js";

/* Place arcs: where you are during a stretch of the day. A place is a coloured band on the rim that sits around the
   events of that period (soft wedge behind, solid rail with the name on top). Places repeat every day. */
/** what the dial needs from the place window (set by place-window.js): the dial never imports it */
export const placeUi = { drawList() {}, editPill() {}, remove() {}, settings() {} };
const SVGNS = "http://www.w3.org/2000/svg";
let layer, glowLayer, chip, gq = 0;
let draft = null;   // the place being added (bus "item-draft"): drawn like a real one, as a ghost
/* Past dimming, like the event arcs: the part of a place band that has already passed is dimmed up to the hour hand, the rest stays bright.
   Each band piece has a mask with two wedges (dim past, bright rest); updatePlaceDim moves the split as time goes. */
let dimSegs = [];
const DIM = .2, WEDGE_R = 80;
const wedge = (a0, sweep) => {
  if (!(sweep > 0.01)) return "";
  sweep = Math.min(sweep, 359.9);
  const [cx, cy] = pt(0, 0), [x0, y0] = pt(WEDGE_R, a0), [x1, y1] = pt(WEDGE_R, a0 + sweep);
  return `M${f2(cx)} ${f2(cy)}L${f2(x0)} ${f2(y0)}A${WEDGE_R} ${WEDGE_R} 0 ${sweep > 180 ? 1 : 0} 1 ${f2(x1)} ${f2(y1)}Z`;
};
/** dim every place band up to the current time of day (minutes since midnight, fractions allowed) */
export function updatePlaceDim(now) {
  if (!dimSegs.length) return;
  const nowFrac = now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60, perMin = 360 / dialMin();
  dimSegs.forEach((s) => {
    const pp = Math.min(Math.max(nowFrac - s.m0, 0), s.len), key = Math.round(pp * 20);
    if (key === s.key) return;
    s.key = key;
    s.past.setAttribute("d", wedge(s.a, pp * perMin));
    s.rest.setAttribute("d", wedge(s.a + pp * perMin, (s.len - pp) * perMin));
  });
}
export const overlaps = (a0, al, b0, bl) => [-1440, 0, 1440].some((k) => a0 < b0 + bl + k && b0 + k < a0 + al + (al === 0 ? 0.01 : 0));
/* the radial extent of everything inside a stretch of the day: the band always wraps all the event arcs of that time */
const RIM = 50.4, MIN_W = 9;
/* how thick the band must be to wrap every event arc of that stretch, on the inside or the outside of the rim */
function need(m0, len, inside) {
  let w = MIN_W;
  labelNodes.forEach((n) => (n.segs || []).forEach((sg, i) => {
    const r = i === 0 ? (n.rT ?? n.r) : ((n.xrT || [])[i] ?? (n.xr || [])[i] ?? n.r);
    if (r === undefined || (r <= 50) !== inside || !overlaps(m0, len, wrapDay(sg.m0), Math.max(0, sg.o1 - sg.o0))) return;
    w = Math.max(w, (inside ? RIM - r : r - RIM) + 3.4);
  }));
  return w;
}
let gesture = null;
/** True while a band is being dragged: incoming changes from other devices wait until you let go. */
export const placeBusy = () => !!gesture;
registerDialLayer("place", { render: () => renderPlaces(), tick: (now) => updatePlaceDim(now), queueGlow: () => queueGlow(), busy: () => placeBusy() });
const snap = () => Number(state.display.placeSnap) || 5;
const STRENGTH = { soft: .45, medium: .7, vivid: 1.15 };
function angleAt(e) {
  const b = arcsEl.getBoundingClientRect();
  const a = (Math.atan2(e.clientX - (b.left + b.width / 2), -(e.clientY - (b.top + b.height / 2))) * 180) / Math.PI;
  return (a + 360) % 360;
}
function startGesture(e, p, kind) {
  if (!isActiveKind("place") || !editable(p)) return;   // places can only be moved / stretched in Place mode (and only places of the current day / template)
  e.preventDefault(); e.stopPropagation();
  gesture = { id: p.id, kind, a: angleAt(e), acc: 0, s0: p.start, l0: lenOf(p), tr: kind === "move" ? startTrack(e, p.start) : null };
  document.body.classList.add("placeDragging");
}
document.addEventListener("pointermove", (e) => {
  if (!gesture) return;
  const p = places().find((x) => x.id === gesture.id);
  if (!p) { gesture = null; return; }
  const a = angleAt(e);
  gesture.acc += ((a - gesture.a + 540) % 360) - 180; gesture.a = a;
  const d = Math.round(((gesture.acc / 360) * dialMin()) / snap()) * snap(), { s0, l0, kind } = gesture, end0 = s0 + l0;
  let ns, nl;
  if (kind === "move") { ns = trackMove(gesture.tr, e, snap()).minute; nl = l0; }   // same tracking as events: dragging across the rim flips AM <-> PM
  else if (kind === "start") { nl = Math.min(1440, Math.max(snap(), l0 - d)); ns = wrapDay(end0 - nl); }
  else { nl = Math.min(1440, Math.max(snap(), l0 + d)); ns = wrapDay(s0); }
  if (kind !== "move") { while (nl > snap() && clash(p, ns, nl)) { nl -= snap(); if (kind === "start") ns = wrapDay(end0 - nl); } }   // stretching stops at the neighbour
  if (clash(p, ns, nl)) return;   // moving into a neighbour: the band waits at the last free spot
  p.start = ns; p.end = wrapDay(ns + nl);
  renderPlaces();
});
const endGesture = () => { if (!gesture) return; gesture = null; markPlaceDragEnd(); document.body.classList.remove("placeDragging"); save(); renderPlaces(); };
document.addEventListener("pointerup", endGesture);
document.addEventListener("pointercancel", endGesture);

/* ---- which place(s) an event is in; an event that crosses from one place into another is split ---- */
export function placeParts(l) {
  if (!l || l.allDay) return [];
  const s = wrapDay(toMin(l.time)), len = l.alarm ? 0 : Math.min(l.durationMinutes || 0, 1440), out = [];
  active().forEach((p) => {
    const pl = lenOf(p);
    [-1440, 0, 1440, 2880].forEach((k) => {
      const a = p.start + k, b = a + pl;
      if (len <= 0.001) { if (s >= a && s < b) out.push({ p, from: s, to: s }); return; }
      const lo = Math.max(s, a), hi = Math.min(s + len, b);
      if (hi - lo > 0.05) out.push({ p, from: lo, to: hi });
    });
  });
  return out.sort((x, y) => x.from - y.from);
}
/** compact "12:35p–4:00p" for one part of an event inside one place */
export const partTime = (pt2) => `${fmtShort(pt2.from)}–${fmtShort(pt2.to)}`;
function fillChips(box, l, only) {
  box.textContent = "";
  if (only) {   // a day-list row that shows just one place of an event that crosses several
    const c = mkEl("span", "evPl"); c.style.setProperty("--pc", pcol(only.p)); c.append(mkEl("i"));
    c.append(document.createTextNode(only.p.name)); box.append(c); box.hidden = false; return;
  }
  const parts = placeParts(l), len = l.alarm ? 0 : Math.min(l.durationMinutes || 0, 1440);
  parts.forEach((pt2) => {
    const whole = parts.length === 1 && (len <= 0.001 || pt2.to - pt2.from >= len - 0.5);
    const c = mkEl("span", "evPl"); c.style.setProperty("--pc", pcol(pt2.p));
    c.append(mkEl("i", "plIco"));
    c.append(document.createTextNode(`${pt2.p.name}${whole || len <= 0.001 ? "" : " " + fmtShort(pt2.from) + "–" + fmtShort(pt2.to)}`));
    box.append(c);
  });
  box.hidden = !parts.length;
}
export function placeChips(l, only) { const b = mkEl("span", "evPlaces"); fillChips(b, l, only); return b; }
function updateAgendaPlaces() {
  let stale = false;
  document.querySelectorAll("li.ag").forEach((li) => {
    const n = labelNodes.find((x) => x.l.id === li.dataset.id), l = n ? n.l : (state.labels || []).find((x) => x.id === li.dataset.id);
    if (!l) return;
    let b = li.querySelector(".evPlaces");
    if (!b) { b = mkEl("span", "evPlaces"); li.append(b); }
    const all = placeParts(l), rows = document.querySelectorAll(`li.ag[data-id="${CSS.escape(l.id)}"]`).length;
    if (Math.max(1, all.length) !== rows) { stale = true; return; }   // the places changed: the list must be rebuilt
    fillChips(b, l, li.dataset.part !== undefined ? all[+li.dataset.part] : undefined);
  });
  if (stale) emit("agenda-rebuild");
}
/* the glow: each event arc is lit, on its outside, in the colour of the place it is in (split where it crosses places) */
const arcAt = (r, a0, sweep) => { sweep = Math.min(Math.max(sweep, 0.4), 359.9); const [x0, y0] = pt(r, a0), [x1, y1] = pt(r, a0 + sweep); return `M${f2(x0)} ${f2(y0)}A${f2(r)} ${f2(r)} 0 ${sweep > 180 ? 1 : 0} 1 ${f2(x1)} ${f2(y1)}`; };
function renderGlows() {
  if (!glowLayer) return;
  glowLayer.textContent = "";
  return;   // event arcs keep their own colour inside a place (no place-coloured glow)
  if (state.display.placeGlow === false || !kindShown(state.display, "place")) return;
  const act = active(), D = dialMin();
  if (!act.length) return;
  labelNodes.forEach((n) => {
    if (n.l.alarm || !n.segs || n.g.style.display === "none") return;
    n.segs.forEach((sg) => {
      const len = sg.o1 - sg.o0;
      if (!(len > 0.001) || sg.r === undefined) return;
      act.forEach((p) => {
        const pl = lenOf(p);
        [-1440, 0, 1440, 2880].forEach((k) => {
          const lo = Math.max(sg.m0, p.start + k), hi = Math.min(sg.m0 + len, p.start + k + pl);
          if (hi - lo < 0.05) return;
          const d = arcAt(sg.r, dialAngle(wrapDay(lo)), ((hi - lo) / D) * 360);
          glowLayer.append(svgEl("path", { class: "pgSoft", d, stroke: pcol(p) }), svgEl("path", { class: "pgCore", d, stroke: pcol(p) }));
        });
      });
    });
  });
}
/** Called whenever event arcs move: redraws the glows (and the place info in the day list) once per frame. */
export function queueGlow() {
  if (gq) return;
  gq = requestAnimationFrame(() => { gq = 0; renderGlows(); updateAgendaPlaces(); });
}

/** places never share time: trim any that already overlap (an older place keeps its time, the newer one gives way) */
function resolveOverlaps() {
  if (feature("place", "overlap") !== "forbid") return;   // this kind may stack: the arcs nest (see the rings below)
  let changed = false;
  for (let guard = 0; guard < 40; guard++) {
    const list = places(); let hit = null;
    for (let i = 0; i < list.length && !hit; i++) for (let j = i + 1; j < list.length; j++) if (list[i].enabled !== false && list[j].enabled !== false && together(list[i], list[j]) && ov(wrapDay(list[i].start), lenOf(list[i]), wrapDay(list[j].start), lenOf(list[j]))) { hit = [list[i], list[j]]; break; }
    if (!hit) break;
    const [a, b] = hit, aEnd = wrapDay(a.start + lenOf(a)), bEnd = wrapDay(b.start + lenOf(b)), bLen = lenOf(b);
    const startsInA = wrapDay(b.start - a.start) < lenOf(a), endsInA = wrapDay(bEnd - 1 - a.start) < lenOf(a);
    if (startsInA && !endsInA) { b.start = aEnd; b.end = bEnd; }          // b begins inside a: it now begins where a ends
    else if (endsInA && !startsInA) { b.end = a.start; }                  // b ends inside a: it now ends where a begins
    else b.enabled = false;                                               // one swallows the other: the newer one is switched off
    if (b.enabled !== false && (b.end === b.start || bLen < 1)) b.enabled = false;
    changed = true;
  }
  if (changed) { save(); toast("Overlapping places were trimmed"); }
}
export function renderPlaces() {
  if (!arcsEl) return;
  resolveOverlaps();
  if (!layer) { layer = svgEl("g", { class: "placeLayer" }); arcsEl.prepend(layer); }
  if (!glowLayer) { glowLayer = svgEl("g", { class: "placeGlowLayer" }); layer.after(glowLayer); }
  layer.textContent = ""; dimSegs = []; placeLabelItems.length = 0;
  const hid = hiddenIds(state.display, "place"), list = !kindShown(state.display, "place") ? [] : active().filter((p) => !hid.includes(p.id)), D = dialMin();
  if (draft) list.push({ id: "_draft", _draft: true, name: draft.name || "New place", color: draft.color, start: draft.start, end: wrapDay(draft.start + draft.len), enabled: true, tpl: "", date: "" });
  const insidePM = state.display.insideHalf === "pm";
  const segs = list.flatMap((p) => pieces(p).map((pc, j, all) => ({ p, first: j === 0, last: j === all.length - 1, m0: pc.m0, len: pc.len, inside: pc.pm === insidePM, a: dialAngle(pc.m0), sweep: (pc.len / D) * 360, from: pc.m0 % D, to: (pc.m0 % D) + pc.len })));
  const rings = [];
  segs.forEach((s) => {   // places that overlap in angle nest: the later one wraps a little wider
    const band = (rings[s.inside ? 0 : 1] = rings[s.inside ? 0 : 1] || []);
    let k = 0;
    while (band.some((o) => o.k === k && s.from < o.to && o.from < s.to)) k++;
    band.push(s); s.k = k;
  });
  // each place is as thick as its own busiest stretch needs (deeper event stacks = a thicker band), the same inside and outside
  const widthOf = new Map();
  segs.forEach((s) => widthOf.set(s.p.id, Math.min(40, Math.max(widthOf.get(s.p.id) || MIN_W, need(s.m0, s.len, s.inside)))));
  const longest = new Map(); segs.forEach((s) => longest.set(s.p.id, Math.max(longest.get(s.p.id) || 0, s.len)));   // a place cut at noon is labelled once, on its longest stretch
  const defs = svgEl("defs"); layer.append(defs);
  segs.forEach((s, i) => {
    const { p } = s, sweep = Math.min(Math.max(s.sweep, 0.6), 359.9), large = sweep > 180 ? 1 : 0;
    const W = widthOf.get(p.id);
    let ri = RIM - W - (s.inside ? s.k * 1.3 : 0), ro = RIM + W + (s.inside ? 0 : s.k * 2.6);
    if (s.inside) { ri = Math.max(6, ri); ro = RIM; } else ri = RIM;
    const P = (r, a) => pt(r, a).map(f2);
    const [ox0, oy0] = P(ro, s.a), [ox1, oy1] = P(ro, s.a + sweep), [ix0, iy0] = P(ri, s.a), [ix1, iy1] = P(ri, s.a + sweep);
    const band = `M${ix0} ${iy0}L${ox0} ${oy0}A${ro} ${ro} 0 ${large} 1 ${ox1} ${oy1}L${ix1} ${iy1}A${ri} ${ri} 0 ${large} 0 ${ix0} ${iy0}Z`;
    // the inner band follows the AM/PM line settings: a dashed half is hashed, a dotted half dotted, a solid half plain
    const half = s.m0 >= 720 ? state.display.pmLine : state.display.amLine, hatched = state.display.placeHatch !== false && half !== "solid", mul = STRENGTH[state.display.placeStrength] || 1;
    const gid = `plg${i}`, g = svgEl("g", { class: "place" + (p._draft ? " plGhost" : ""), style: `--pc:${pcol(p)}` });
    const grad = svgEl("radialGradient", { id: gid, cx: 50, cy: 50, r: ro, gradientUnits: "userSpaceOnUse" });
    [[ri / ro, hatched ? .03 : .07], [(ri + (ro - ri) * .55) / ro, hatched ? .05 : .1], [(ro - 1.5) / ro, hatched ? .08 : .14], [1, hatched ? .1 : .18]].forEach(([o, op]) => grad.append(svgEl("stop", { offset: f2(o), "stop-color": pcol(p), "stop-opacity": Math.min(.9, op * mul) })));
    defs.append(grad);
    const bandEl = svgEl("path", { class: "placeBand", d: band, stroke: pcol(p) });
    bandEl.style.fill = `url(#${gid})`;   // a style, because the dial's own CSS sets fill:none on every path
    bandEl.addEventListener("pointerdown", (e) => startGesture(e, p, "move"));   // the whole band is a handle
    // band, hatching and name sit in one group whose mask dims the part that has passed
    const vis = svgEl("g", { class: "placeVis", mask: `url(#plm${i})` });
    const mask = svgEl("mask", { id: `plm${i}`, maskUnits: "userSpaceOnUse", x: -50, y: -50, width: 200, height: 200 });
    const mPast = svgEl("path", { stroke: "none" }), mRest = svgEl("path", { stroke: "none" });
    mPast.style.fill = "#fff"; mPast.style.fillOpacity = String(DIM); mRest.style.fill = "#fff";
    mask.append(mPast, mRest); defs.append(mask);
    dimSegs.push({ past: mPast, rest: mRest, a: s.a, m0: s.m0, len: s.len, key: null });
    g.append(vis); vis.append(bandEl);
    // clean contour: a hairline along the far edge of the band and a brighter, rounded track along the rim, both fading in at the ends
    const farR = s.inside ? ri : ro;
    vis.append(svgEl("path", { class: "placeFar", d: arcAt(farR, s.a, sweep), stroke: pcol(p) }), svgEl("path", { class: "placeRim", d: arcAt(RIM, s.a, sweep), stroke: pcol(p) }));
    g.addEventListener("dblclick", (e) => { if (!editable(p)) return; e.preventDefault(); e.stopPropagation(); placeUi.settings(p, g._anchor || g); });   // double-click a place: the same pop-up as a new place, to change it
    if (hatched) {
      const pid = `plh${i}`, sz = half === "dotted" ? 1.6 : 1.7, pat = svgEl("pattern", { id: pid, width: sz, height: sz, patternUnits: "userSpaceOnUse" });
      if (half !== "dotted") pat.setAttribute("patternTransform", "rotate(45)");
      pat.append(half === "dotted" ? svgEl("circle", { cx: .8, cy: .8, r: .32, fill: pcol(p), opacity: .3 }) : svgEl("rect", { x: 0, y: 0, width: .55, height: sz, fill: pcol(p), opacity: .22 }));
      defs.append(pat);
      const hp = svgEl("path", { class: "placeHatch", d: band, stroke: "none" });
      hp.style.fill = `url(#${pid})`; vis.append(hp);
    }
    // the label: a pill outside the arc, like an event's, joined to the band by a short leader line
    const mid = ((s.a % 360) + 360) % 360;   // the label hangs off the START pillar, like an event's pill hangs off its start
    if (sweep > 6 && s.first && p.name && state.display.placeNames !== false) {
      // same time + AM / PM chip (sun or moon) that an event pill carries
      const hm = (m) => { const h = Math.floor(wrapDay(m) / 60), mm = Math.round(wrapDay(m) % 60) % 60; return { t: `${h % 12 || 12}:${String(mm).padStart(2, "0")}`, pm: h >= 12 }; };
      const runs = nameRuns(p.name, 14);
      const T0 = hm(p.start);   // one time, the start, like an event pill
      // the pill is sized in the same pixels as an event pill (font clamp(12px, 2.8% of the clock, 16px)), so the text matches exactly
      const clkW = clockEl.clientWidth || 530, F = Math.min(16, Math.max(12, clkW * .028)) / (clkW / 100), AF = .72 * F, TF = .9 * F;   // name, AM/PM chip and time font sizes in dial units
      const fam = '-apple-system, system-ui, "Segoe UI", sans-serif', apLbl = T0.pm ? "PM" : "AM";
      const meas = (txt, font) => { const c = (meas.c = meas.c || document.createElement("canvas").getContext("2d")); c.font = font; return c.measureText(txt).width / 10; };   // text width in dial units (measured at 10x)
      const NW = measureRuns(runs, F, fam) + .1, W0 = meas(T0.t, `500 ${TF * 10}px ${fam}`) + .1, AW = meas(apLbl, `700 ${AF * 10}px ${fam}`) + .1;
      const IS = .95 * AF, CHW = (.38 + .3 + .5) * AF + IS + AW, CHH = AF * 1.25 + .12 * AF + .3;   // the chip: icon, gap, letters, padding (as .ap on an event pill)
      const H = 2.09 * F, PAD = .78 * F, ICO = 1.2 * F, GAP = .55 * F, TG = .42 * TF;
      const w = PAD + ICO + GAP + NW + GAP + W0 + TG + CHW + PAD;
      const th = (mid * Math.PI) / 180, base = RIM + 5;
      const lr = base + (w / 2) * Math.abs(Math.sin(th)) + (H / 2) * Math.abs(Math.cos(th));   // upright pill, pushed out so it never overlaps the band
      let [lx, ly] = pt(lr, mid);
      {   // keep the pill on screen and clear of the readout / list / buttons, like the event pills
        const rc = clockEl.getBoundingClientRect(), sc = rc.width / 100, vb = pillBounds();
        if (sc > 0) {
          const cx = Math.min(Math.max(rc.left + lx * sc, vb.left + (w / 2) * sc), Math.max(vb.left + (w / 2) * sc, vb.right - (w / 2) * sc));
          const cy = Math.min(Math.max(rc.top + ly * sc, vb.top + (H / 2) * sc), Math.max(vb.top + (H / 2) * sc, vb.bottom - (H / 2) * sc));
          lx = (cx - rc.left) / sc; ly = (cy - rc.top) / sc;
        }
      }
      const [qx, qy] = pt(s.inside ? LANE_TOP : OUTER_R, mid), lbl = svgEl("g", { class: "placeLbl", transform: `translate(${f2(lx)} ${f2(ly)})` });
      // the pill and its line follow the AM / PM line style of events: solid, dashed (hashed) or dotted
      const ls = (s.m0 + s.len / 2) % 1440 >= 720 ? state.display.pmLine : state.display.amLine, hashed = ls === "dashed" || ls === "dotted";
      const leadEl = svgEl("line", { class: "plLead" + (hashed ? " ls-" + ls : ""), x1: f2(qx), y1: f2(qy), x2: f2(lx), y2: f2(ly), stroke: pcol(p) });
      g.append(leadEl);
      const bg = svgEl("rect", { class: "plLbBg", x: f2(-w / 2), y: -H / 2, width: f2(w), height: H, rx: H / 2 });
      bg.style.stroke = `color-mix(in srgb, ${pcol(p)} 72%, transparent)`;   // the event pill's outline and tinted body
      bg.style.fill = `color-mix(in srgb, ${pcol(p)} 22%, #111419)`;
      if (hashed) {
        const pid = `plb${i}`, pat = svgEl("pattern", { id: pid, width: 1.6, height: 1.6, patternUnits: "userSpaceOnUse", patternTransform: "rotate(45)" });
        const b0 = svgEl("rect", { x: 0, y: 0, width: 1.6, height: 1.6 }), b1 = svgEl("rect", { x: 0, y: 0, width: .8, height: 1.6 });
        b0.style.fill = `color-mix(in srgb, ${pcol(p)} 14%, #111419)`; b1.style.fill = `color-mix(in srgb, ${pcol(p)} 26%, #111419)`;
        pat.append(b0, b1); defs.append(pat); bg.style.fill = `url(#${pid})`;
      }
      lbl.append(bg);
      let x = -w / 2 + PAD;
      const pin = svgEl("g", { class: "plLbPin", transform: `translate(${f2(x)} ${f2(-ICO / 2)}) scale(${f2(ICO / 24)})`, stroke: pcol(p) });
      pin.style.color = pcol(p);
      pin.append(svgEl("path", { d: "M12 21s-6.5-5.7-6.5-11a6.5 6.5 0 0 1 13 0c0 5.3-6.5 11-6.5 11z" }), svgEl("circle", { cx: 12, cy: 10, r: 2.3 }));
      x += ICO + GAP;
      const t1 = svgEl("text", { class: "plLbName", x: f2(x), y: .05 }); t1.style.fontSize = F + "px"; t1.style.fontWeight = 600; paintRuns(t1, runs, pcol(p));
      x += NW + GAP;
      lbl.append(pin, t1);
      // time + the same sun / moon AM / PM chip as the event pills
      const SUN = "M12 2.2v2.6M12 19.2v2.6M2.2 12h2.6M19.2 12h2.6M5.1 5.1l1.8 1.8M17.1 17.1l1.8 1.8M5.1 18.9l1.8-1.8M17.1 6.9l1.8-1.8", MOON = "M20.5 14.6A8.6 8.6 0 1 1 9.4 3.5a7 7 0 0 0 11.1 11.1z";
      const timeChip = (T) => {
        const tx = svgEl("text", { class: "plLbTime", x: f2(x), y: .05 }); tx.style.fontSize = TF + "px"; tx.textContent = T.t; lbl.append(tx);
        x += W0 + TG;
        const ch = svgEl("g", { class: "plLbAp", transform: `translate(${f2(x)} 0)` });
        const cr = svgEl("rect", { class: "plLbApBg", x: 0, y: -CHH / 2, width: CHW, height: CHH, rx: CHH / 2 });
        cr.style.fill = `color-mix(in srgb, ${pcol(p)} 28%, rgba(200,204,214,.30))`; cr.style.stroke = `color-mix(in srgb, ${pcol(p)} 30%, rgba(200,204,214,.45))`;
        const ink = `color-mix(in srgb, ${pcol(p)} 22%, #e6e8ee)`;
        const ic = svgEl("g", { transform: `translate(${f2(.38 * AF)} ${f2(-IS / 2)}) scale(${f2(IS / 24)})` });
        if (T.pm) { const m = svgEl("path", { d: MOON }); m.style.fill = ink; ic.append(m); }
        else { const c = svgEl("circle", { cx: 12, cy: 12, r: 4.6 }), r = svgEl("path", { d: SUN, "stroke-width": 2.1, "stroke-linecap": "round" }); c.style.fill = ink; r.style.stroke = ink; r.style.fill = "none"; ic.append(c, r); }
        const ap = svgEl("text", { class: "plLbApTxt", x: f2(.38 * AF + IS + .3 * AF), y: .05 }); ap.style.fontSize = AF + "px"; ap.textContent = T.pm ? "PM" : "AM"; ap.style.fill = ink;
        ch.append(cr, ic, ap); lbl.append(ch);
        x += CHW;
      };
      timeChip(T0);
      lbl.addEventListener("dblclick", (e) => { if (e.target.closest(".plLbBtn")) return; e.preventDefault(); e.stopPropagation(); placeUi.editPill(p, lbl); });   // double-click the pill: edit its name in place, with the gear inside (like an event pill)
      if (editable(p)) {   // the same controls as an event pill: - (unschedule) and x (delete) on hover (the gear shows while editing)
        const GEAR = "M12.2 2h-.4a2 2 0 0 0-2 2v.2a2 2 0 0 1-1 1.7l-.4.3a2 2 0 0 1-2 0l-.2-.1a2 2 0 0 0-2.7.7l-.2.4a2 2 0 0 0 .7 2.7l.2.1a2 2 0 0 1 1 1.7v.5a2 2 0 0 1-1 1.7l-.2.1a2 2 0 0 0-.7 2.7l.2.4a2 2 0 0 0 2.7.7l.2-.1a2 2 0 0 1 2 0l.4.3a2 2 0 0 1 1 1.7V20a2 2 0 0 0 2 2h.4a2 2 0 0 0 2-2v-.2a2 2 0 0 1 1-1.7l.4-.3a2 2 0 0 1 2 0l.2.1a2 2 0 0 0 2.7-.7l.2-.4a2 2 0 0 0-.7-2.7l-.2-.1a2 2 0 0 1-1-1.7v-.5a2 2 0 0 1 1-1.7l.2-.1a2 2 0 0 0 .7-2.7l-.2-.4a2 2 0 0 0-2.7-.7l-.2.1a2 2 0 0 1-2 0l-.4-.3a2 2 0 0 1-1-1.7V4a2 2 0 0 0-2-2z";
        const mkBtn = (cls, title, cx, cy, r, icon, fn) => {
          const b = svgEl("g", { class: "plLbBtn " + cls, transform: `translate(${f2(cx)} ${f2(cy)})` }), t = svgEl("title"); t.textContent = title;
          const ic = svgEl("g", { class: "plLbBtnIc", transform: `translate(${f2(-r * .58)} ${f2(-r * .58)}) scale(${f2((r * 1.16) / 24)})` });
          icon.forEach((d) => ic.append(d));
          b.append(t, svgEl("circle", { class: "plLbBtnBg", r }), ic);
          ["pointerdown", "dblclick"].forEach((ev) => b.addEventListener(ev, (e) => e.stopPropagation()));
          b.addEventListener("click", (e) => { e.stopPropagation(); fn(); });
          lbl.append(b);
        };
        const sr = H * .21, sy = -H / 2 + sr * .2;
        mkBtn("plLbUn", "Unschedule: it floats here until you set a time", w / 2 - sr * 3.2, sy, sr, [svgEl("path", { d: PATH.minus })], () => emit("place-unschedule", { p }));
        mkBtn("plLbDel", "Delete", w / 2 - sr * .4, sy, sr, [svgEl("path", { d: PATH.cross })], () => placeUi.remove(p));
      }
      g.append(lbl); g._anchor = lbl;
      placeLabelItems.push({ p, lbl, lead: leadEl, w, H, a: mid });   // the dial's pill layout places it (same columns as event pills)
    }
    // grab the outer rim of the band to move it, the two ends to stretch it (same gestures as an event arc)
    const rim = ro - 0.9, [hx0, hy0] = P(rim, s.a), [hx1, hy1] = P(rim, s.a + sweep);
    const body = svgEl("path", { class: "placeHit", d: `M${hx0} ${hy0}A${rim} ${rim} 0 ${large} 1 ${hx1} ${hy1}` });
    body.addEventListener("pointerdown", (e) => startGesture(e, p, "move"));
    g.append(body);
    [[s.a, "start", s.first], [s.a + sweep, "end", s.last]].forEach(([a, kind, real]) => {
      const [x0, y0] = P(ri + 0.8, a), [x1, y1] = P(ro - 0.8, a);
      const eg = `ple${i}${kind}`, farEnd = s.inside ? [x0, y0, x1, y1] : [x1, y1, x0, y0];   // gradient runs from the far side of the band (faint) to the rim (bright)
      const lg = svgEl("linearGradient", { id: eg, gradientUnits: "userSpaceOnUse", x1: farEnd[0], y1: farEnd[1], x2: farEnd[2], y2: farEnd[3] });
      lg.append(svgEl("stop", { offset: 0, "stop-color": pcol(p), "stop-opacity": .08 }), svgEl("stop", { offset: 1, "stop-color": pcol(p), "stop-opacity": 1 }));
      defs.append(lg);
      g.append(svgEl("line", { class: "placeEdge" + (real ? "" : " cut"), x1: x0, y1: y0, x2: x1, y2: y1, stroke: real ? `url(#${eg})` : pcol(p) }));
      if (!real) return;
      // the pillar is the very same grip an event uses (buildGrip + setTail): same shape, same spot on the arc, same hover look.
      // Dragging it stretches the place from that end, exactly like an event's start / end head.
      const gp = buildGrip("place-" + kind, pcol(p), kind === "start" ? "Drag the start to stretch the place" : "Drag the end to stretch the place");
      setTail(gp, s.inside ? LANE_TOP : OUTER_R, a);   // on the same first ring an event's pillar uses: inside the clock for the inner half, outside for the other
      gp.hit.addEventListener("pointerdown", (e) => startGesture(e, p, kind));
      if (kind === "end") gp.c.style.opacity = "0";   // a place shows ONE pillar, at its start (like an event); the end stays draggable but unseen
      g.append(gp.c);
    });
    const tip = svgEl("title"); tip.textContent = `${p.name}: ${fmt12(p.start)} – ${fmt12(p.end)}. Drag to move, drag an end to stretch.`; g.append(tip);
    layer.append(g);
  });
  updatePlaceDim(clockNow());
  updateChip();
  renderGlows(); updateAgendaPlaces();
  if (!gesture) placeUi.drawList();
  if (!layoutFlag.busy) layoutLabels();   // place pills and event pills share one layout: they move for each other
}

export function updateChip() {
  if (!chip) return;
  chip.hidden = true; return;   // the "current place" card is gone: the places show on the dial only
  const p = currentPlace(clockNow());
  chip.hidden = !active().length || state.display.placeChip === false || !kindShown(state.display, "place");
  chip.style.setProperty("--pc", p ? pcol(p) : "#5d6472");
  const txt = chip.querySelector(".pcTxt");
  if (chip.hidden) return;
  if (p) { const m = clockNow(); const left = lenOf(p) - wrapDay(m.getHours() * 60 + m.getMinutes() - p.start); txt.innerHTML = `<b></b><small></small>`; txt.firstChild.textContent = `${p.name}`; txt.lastChild.textContent = `until ${fmt12(wrapDay(p.start + lenOf(p)))} · ${left >= 60 ? Math.floor(left / 60) + "h " : ""}${left % 60}m left`; }
  else { txt.innerHTML = `<b></b><small></small>`; txt.firstChild.textContent = "Between places"; txt.lastChild.textContent = "no place set for now"; }
}


/** the colour a place is drawn in: its own, or the one mono colour of the header's Place button */
export const pcol = (p) => (state.display.placeMono ? "#ffb454" : p.color);

/** start-up of the dial side: the "You are here" chip at the top of the events sidebar, and its refresh */
export function initDial() {
  chip = document.getElementById("placeChip");
  { const ag = document.querySelector(".agenda"), body = ag && ag.querySelector(".agendaBody"); if (chip && body) { chip.classList.add("inSide"); ag.insertBefore(chip, body); } }   // "You are here" lives at the top of the events sidebar
  subscribe("item-draft", (d) => {   // an add pop-up for a place: show where it will go while it is open
    if (d.kind !== "place") return;
    draft = d.off || (d.date && d.date !== dayKey(clockNow())) ? null : d; renderPlaces();
  });
  setInterval(updateChip, 1500);   // also follows the clock while a template is time-travelled
}
