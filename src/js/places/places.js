import { svgEl } from "../core/utils.js";
import { mountCatPicker } from "../events/category-picker.js";
import { toMin } from "../domain/time.js";
import { clockNow, editingTpl, tplForDate } from "../schedule/day-view.js";
import { state } from "../store/data.js";
import { save } from "../sync/persistence.js";
import { refreshUI } from "../settings/refresh-ui.js";
import { toast } from "../components/toast.js";
import { setPanel } from "../views/settings-panel-toggle.js";
import { arcsEl, clockEl, labelNodes, pt, f2, placeLabelItems, layoutFlag } from "../dial/face.js";
import { pillBounds, layoutLabels } from "../dial/leader-lines.js";
import { OUTER_R } from "../dial/lanes.js";
import { dialMin, dialAngle } from "../dial/angles.js";
import { dayKey } from "../domain/time.js";
import { setPlaceEnsurer } from "../store/events.js";
import { isPlaceMode } from "../ui/add-mode.js";
import { initT12 } from "../components/time-picker.js";
import { closeOnEscape, closeOnOutside } from "../ui/dismiss.js";
import { GEAR_ICON } from "../core/constants.js";
import { pushUndo } from "../components/undo-bar.js";
import { eventSettings, eventSettingsBody, eventSettingsTitle, eventSettingsId, setEventSettingsId, eventSettingsReturnFocus, setEventSettingsReturnFocus } from "../windows/window-state.js";
import { placeEventSettings, closeEventSettings } from "../events/event-settings.js";
import { paintName, joinPrefix, pfxRowHTML, startPrefix, rememberPrefix, fullName, splitPrefix, renameRow, autoGrow } from "../core/prefix.js";

/* Place arcs: where you are during a stretch of the day. A place is a coloured band on the rim that sits around the
   events of that period (soft wedge behind, solid rail with the name on top). Places repeat every day. */
export const PLACE_COLORS = ["#7b9cff", "#5fcf9f", "#ffb454", "#ff7a90", "#c08bff", "#4fd1e0", "#e6d36a", "#9aa6b8"];
const SVGNS = "http://www.w3.org/2000/svg";
let layer, glowLayer, pop, chip, pq, gq = 0;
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
const mod = (v) => ((v % 1440) + 1440) % 1440;
const hhmm = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const parse = (s) => { const [h, m] = String(s).split(":").map(Number); return (h * 60 + m) % 1440; };
const fmt = (m) => { const h = Math.floor(m / 60) % 24; return `${h % 12 || 12}:${String(m % 60).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`; };
const places = () => state.places || (state.places = []);
/* Places live in one of three scopes and never move between them:
   design  tpl = a template: only seen and edited while that template is designed; it shows on every day using the template.
   plan    date = one planned day: only seen and edited while planning that date (and on that day itself).
   A day shows its template's places and the day's own places. */
const scopeOf = (p) => (p.tpl ? "design" : p.date ? "plan" : "none");   // a place with neither is not shown anywhere
const ctxTpl = () => editingTpl || tplForDate(clockNow()) || "";
/* a place belongs to one date */
const occurs = (p, date) => !!p.date && dayKey(date) === p.date;
const applies = (p) => {
  if (editingTpl) return p.tpl === editingTpl;
  if (p.tpl) return p.tpl === ctxTpl();
  return occurs(p, clockNow());
};
/** can this place be dragged / edited in the current mode? only the places of the mode you are in */
const editable = (p) => (editingTpl ? p.tpl === editingTpl : !p.tpl && !!p.date);
/** the places of any date, as blocks of that day: [{p, from, to}] in minutes (used by the calendar page) */
export function placesForDate(date) {
  const key = dayKey(date), tpl = tplForDate(date) || "";
  const out = [];
  const hidP = state.display.hiddenPlaces || [];
  /* a day shows its picked template's places plus places added to that day itself; nothing repeats */
  places().filter((p) => p.enabled !== false && !hidP.includes(p.id)).forEach((p) => {
    const ok = p.tpl ? p.tpl === tpl : p.date === key;
    if (!ok) return;
    const s = mod(p.start), l = lenOf(p);
    out.push({ p, from: s, to: Math.min(1440, s + l) });
    if (s + l > 1440) out.push({ p, from: 0, to: s + l - 1440 });
  });
  return out;
}
const active = () => places().filter((p) => p.enabled !== false && applies(p));
export const activePlaces = () => active();
const tplName = (id) => { const t = (state.templates || []).find((x) => x.id === id); return t ? t.name : ""; };
const listed = () => places().filter((p) => (editingTpl ? p.tpl === editingTpl : applies(p)));
const lenOf = (p) => { const d = mod(p.end - p.start); return d === 0 ? 1440 : d; };

/* places never overlap: two places that can be active on the same day (same template, or one of them every-day) must not share time */
const ov = (s1, l1, s2, l2) => [-1440, 0, 1440].some((k) => s1 < s2 + k + l2 && s2 + k < s1 + l1);
const dayOf = (k) => { const [y, m, d] = String(k).split("-").map(Number); return new Date(y, m - 1, d); };
/* two places conflict when they can be active on the same day: same scope; or an every-day place with a template / day place (unless planned days replace the every-day ones); or a day place with the template its day uses */
const together = (a, b) => {
  const sa = scopeOf(a), sb = scopeOf(b);
  if (sa === sb) return (a.tpl || "") === (b.tpl || "") && (a.date || "") === (b.date || "");
  if (sa === "none" || sb === "none") return false;
  const d = sa === "plan" ? a : b, t = sa === "plan" ? b : a;
  return tplForDate(dayOf(d.date)) === t.tpl;
};
const clash = (p, start, len) => places().find((o) => o.id !== p.id && o.enabled !== false && together(p, o) && ov(mod(start), len, mod(o.start), lenOf(o)));
/** the first free stretch of at least `want` minutes for a new place (null when the day is full) */
function freeSlot(tpl, want, date = "") {
  const probe = { id: "_", tpl, date, enabled: true };
  for (let t = 0; t < 1440; t += 5) {
    for (let len = want; len >= 30; len -= 30) if (!clash(probe, t, len)) return { start: t, len };
  }
  return null;
}

/* cut a place at every dial turn so each piece fits one ring (12 h dial: at 12:00 / 24:00; 24 h dial: at midnight) */
function pieces(p) {
  const out = [];
  let s = mod(p.start), left = lenOf(p);
  while (left > 0) {
    const take = Math.min(left, 720 - (s % 720));
    out.push({ m0: s, len: take, pm: Math.floor(s / 720) % 2 === 1 });
    s = mod(s + take); left -= take;
  }
  return out;
}

export function currentPlace(now = new Date()) {
  const m = now.getHours() * 60 + now.getMinutes();
  return active().find((p) => mod(m - p.start) < lenOf(p)) || null;
}

const overlaps = (a0, al, b0, bl) => [-1440, 0, 1440].some((k) => a0 < b0 + bl + k && b0 + k < a0 + al + (al === 0 ? 0.01 : 0));
/* the radial extent of everything inside a stretch of the day: the band always wraps all the event arcs of that time */
const RIM = 50.4, MIN_W = 9;
/* how thick the band must be to wrap every event arc of that stretch, on the inside or the outside of the rim */
function need(m0, len, inside) {
  let w = MIN_W;
  labelNodes.forEach((n) => (n.segs || []).forEach((sg, i) => {
    const r = i === 0 ? (n.rT ?? n.r) : ((n.xrT || [])[i] ?? (n.xr || [])[i] ?? n.r);
    if (r === undefined || (r <= 50) !== inside || !overlaps(m0, len, mod(sg.m0), Math.max(0, sg.o1 - sg.o0))) return;
    w = Math.max(w, (inside ? RIM - r : r - RIM) + 3.4);
  }));
  return w;
}
let gesture = null;
/** True while a band is being dragged: incoming changes from other devices wait until you let go. */
export const placeBusy = () => !!gesture;
const snap = () => Number(state.display.placeSnap) || 5;
const STRENGTH = { soft: .45, medium: .7, vivid: 1.15 };
function angleAt(e) {
  const b = arcsEl.getBoundingClientRect();
  const a = (Math.atan2(e.clientX - (b.left + b.width / 2), -(e.clientY - (b.top + b.height / 2))) * 180) / Math.PI;
  return (a + 360) % 360;
}
function startGesture(e, p, kind) {
  if (!isPlaceMode() || !editable(p)) return;   // places can only be moved / stretched in Place mode (and only places of the current day / template)
  e.preventDefault(); e.stopPropagation();
  gesture = { id: p.id, kind, a: angleAt(e), acc: 0, s0: p.start, l0: lenOf(p) };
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
  if (kind === "move") { ns = mod(s0 + d); nl = l0; }
  else if (kind === "start") { nl = Math.min(1440, Math.max(snap(), l0 - d)); ns = mod(end0 - nl); }
  else { nl = Math.min(1440, Math.max(snap(), l0 + d)); ns = mod(s0); }
  if (kind !== "move") { while (nl > snap() && clash(p, ns, nl)) { nl -= snap(); if (kind === "start") ns = mod(end0 - nl); } }   // stretching stops at the neighbour
  if (clash(p, ns, nl)) return;   // moving into a neighbour: the band waits at the last free spot
  p.start = ns; p.end = mod(ns + nl);
  renderPlaces();
});
const endGesture = () => { if (!gesture) return; gesture = null; window.__placeDragEnd = performance.now(); document.body.classList.remove("placeDragging"); save(); renderPlaces(); };
document.addEventListener("pointerup", endGesture);
document.addEventListener("pointercancel", endGesture);

/* ---- which place(s) an event is in; an event that crosses from one place into another is split ---- */
export function placeParts(l) {
  if (!l || l.allDay) return [];
  const s = mod(toMin(l.time)), len = l.alarm ? 0 : Math.min(l.durationMinutes || 0, 1440), out = [];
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
const fmtC = (m) => { const h = Math.floor(mod(m) / 60), mm = Math.round(mod(m) % 60); return `${h % 12 || 12}:${String(mm).padStart(2, "0")}${h < 12 ? "a" : "p"}`; };
/** compact "12:35p–4:00p" for one part of an event inside one place */
export const partTime = (pt2) => `${fmtC(pt2.from)}–${fmtC(pt2.to)}`;
function fillChips(box, l, only) {
  box.textContent = "";
  if (only) {   // a day-list row that shows just one place of an event that crosses several
    const c = el("span", "evPl"); c.style.setProperty("--pc", pcol(only.p)); c.append(el("i"));
    c.append(document.createTextNode(only.p.name)); box.append(c); box.hidden = false; return;
  }
  const parts = placeParts(l), len = l.alarm ? 0 : Math.min(l.durationMinutes || 0, 1440);
  parts.forEach((pt2) => {
    const whole = parts.length === 1 && (len <= 0.001 || pt2.to - pt2.from >= len - 0.5);
    const c = el("span", "evPl"); c.style.setProperty("--pc", pcol(pt2.p));
    c.append(el("i", "plIco"));
    c.append(document.createTextNode(`${pt2.p.name}${whole || len <= 0.001 ? "" : " " + fmtC(pt2.from) + "–" + fmtC(pt2.to)}`));
    box.append(c);
  });
  box.hidden = !parts.length;
}
export function placeChips(l, only) { const b = el("span", "evPlaces"); fillChips(b, l, only); return b; }
function updateAgendaPlaces() {
  let stale = false;
  document.querySelectorAll("li.ag").forEach((li) => {
    const n = labelNodes.find((x) => x.l.id === li.dataset.id), l = n ? n.l : (state.labels || []).find((x) => x.id === li.dataset.id);
    if (!l) return;
    let b = li.querySelector(".evPlaces");
    if (!b) { b = el("span", "evPlaces"); li.append(b); }
    const all = placeParts(l), rows = document.querySelectorAll(`li.ag[data-id="${CSS.escape(l.id)}"]`).length;
    if (Math.max(1, all.length) !== rows) { stale = true; return; }   // the places changed: the list must be rebuilt
    fillChips(b, l, li.dataset.part !== undefined ? all[+li.dataset.part] : undefined);
  });
  if (stale) document.dispatchEvent(new CustomEvent("agenda-rebuild"));
}
/* the glow: each event arc is lit, on its outside, in the colour of the place it is in (split where it crosses places) */
const arcAt = (r, a0, sweep) => { sweep = Math.min(Math.max(sweep, 0.4), 359.9); const [x0, y0] = pt(r, a0), [x1, y1] = pt(r, a0 + sweep); return `M${f2(x0)} ${f2(y0)}A${f2(r)} ${f2(r)} 0 ${sweep > 180 ? 1 : 0} 1 ${f2(x1)} ${f2(y1)}`; };
function renderGlows() {
  if (!glowLayer) return;
  glowLayer.textContent = "";
  return;   // event arcs keep their own colour inside a place (no place-coloured glow)
  if (state.display.placeGlow === false || state.display.showPlaces === false) return;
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
          const d = arcAt(sg.r, dialAngle(mod(lo)), ((hi - lo) / D) * 360);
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
  let changed = false;
  for (let guard = 0; guard < 40; guard++) {
    const list = places(); let hit = null;
    for (let i = 0; i < list.length && !hit; i++) for (let j = i + 1; j < list.length; j++) if (list[i].enabled !== false && list[j].enabled !== false && together(list[i], list[j]) && ov(mod(list[i].start), lenOf(list[i]), mod(list[j].start), lenOf(list[j]))) { hit = [list[i], list[j]]; break; }
    if (!hit) break;
    const [a, b] = hit, aEnd = mod(a.start + lenOf(a)), bEnd = mod(b.start + lenOf(b)), bLen = lenOf(b);
    const startsInA = mod(b.start - a.start) < lenOf(a), endsInA = mod(bEnd - 1 - a.start) < lenOf(a);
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
  const hid = state.display.hiddenPlaces || [], list = state.display.showPlaces === false ? [] : active().filter((p) => !hid.includes(p.id)), D = dialMin();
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
    const half = s.m0 >= 720 ? state.display.pmLine : state.display.amLine, hatched = state.display.placeHatch !== false && s.inside && half !== "solid", mul = STRENGTH[state.display.placeStrength] || 1;
    const gid = `plg${i}`, g = svgEl("g", { class: "place", style: `--pc:${pcol(p)}` });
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
    g.addEventListener("dblclick", (e) => { if (!editable(p)) return; e.preventDefault(); e.stopPropagation(); openPlaceSettings(p, g._anchor || g); });   // double-click a place: the same pop-up as a new place, to change it
    if (hatched) {
      const pid = `plh${i}`, sz = half === "dotted" ? 1.6 : 1.7, pat = svgEl("pattern", { id: pid, width: sz, height: sz, patternUnits: "userSpaceOnUse" });
      if (half !== "dotted") pat.setAttribute("patternTransform", "rotate(45)");
      pat.append(half === "dotted" ? svgEl("circle", { cx: .8, cy: .8, r: .32, fill: pcol(p), opacity: .3 }) : svgEl("rect", { x: 0, y: 0, width: .55, height: sz, fill: pcol(p), opacity: .22 }));
      defs.append(pat);
      const hp = svgEl("path", { class: "placeHatch", d: band, stroke: "none" });
      hp.style.fill = `url(#${pid})`; vis.append(hp);
    }
    // the label: a pill outside the arc, like an event's, joined to the band by a short leader line
    const mid = (s.a + sweep / 2) % 360;
    if (sweep > 6 && s.len === longest.get(p.id) && p.name && state.display.placeNames !== false) {
      // same time + AM / PM chip (sun or moon) that an event pill carries
      const hm = (m) => { const h = Math.floor(mod(m) / 60), mm = Math.round(mod(m) % 60) % 60; return { t: `${h % 12 || 12}:${String(mm).padStart(2, "0")}`, pm: h >= 12 }; };
      let nm = String(p.name); if (nm.length > 14) nm = nm.slice(0, 13) + "…";
      const T0 = hm(p.start);   // one time, the start, like an event pill
      // the pill is sized in the same pixels as an event pill (font clamp(12px, 2.8% of the clock, 16px)), so the text matches exactly
      const clkW = clockEl.clientWidth || 530, F = Math.min(16, Math.max(12, clkW * .028)) / (clkW / 100), AF = .72 * F, TF = .9 * F;   // name, AM/PM chip and time font sizes in dial units
      const fam = '-apple-system, system-ui, "Segoe UI", sans-serif', apLbl = T0.pm ? "PM" : "AM";
      const meas = (txt, font) => { const c = (meas.c = meas.c || document.createElement("canvas").getContext("2d")); c.font = font; return c.measureText(txt).width / 10; };   // text width in dial units (measured at 10x)
      const NW = meas(nm, `600 ${F * 10}px ${fam}`) + .1, W0 = meas(T0.t, `500 ${TF * 10}px ${fam}`) + .1, AW = meas(apLbl, `700 ${AF * 10}px ${fam}`) + .1;
      const IS = .95 * AF, CHW = (.38 + .3 + .5) * AF + IS + AW, CHH = AF * 1.25 + .12 * AF + .3;   // the chip: icon, gap, letters, padding (as .ap on an event pill)
      const H = 2.09 * F, PAD = .78 * F, ICO = 1.2 * F, GAP = .55 * F, TG = .42 * TF;
      const w = PAD + ICO + GAP + NW + GAP + W0 + TG + CHW + PAD;
      const th = (mid * Math.PI) / 180, base = (s.inside ? RIM : ro) + 5 + (s.inside ? W * 0 : 0);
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
      const [qx, qy] = pt(s.inside ? RIM : ro, mid), lbl = svgEl("g", { class: "placeLbl", transform: `translate(${f2(lx)} ${f2(ly)})` });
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
      const t1 = svgEl("text", { class: "plLbName", x: f2(x), y: .05 }); t1.style.fontSize = F + "px"; t1.style.fontWeight = 600; t1.textContent = nm;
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
      lbl.addEventListener("dblclick", (e) => { if (e.target.closest(".plLbBtn")) return; e.preventDefault(); e.stopPropagation(); editPlacePill(p, lbl); });   // double-click the pill: edit its name in place, with the gear inside (like an event pill)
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
        mkBtn("plLbUn", "Unschedule: it floats here until you set a time", w / 2 - sr * 3.2, sy, sr, [svgEl("path", { d: "M6 12h12" })], () => document.dispatchEvent(new CustomEvent("place-unschedule", { detail: { p } })));
        mkBtn("plLbDel", "Delete", w / 2 - sr * .4, sy, sr, [svgEl("path", { d: "M6 6l12 12M18 6L6 18" })], () => removePlace(p));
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
      const h = svgEl("line", { class: "placeEdgeHit", x1: x0, y1: y0, x2: x1, y2: y1 });
      h.addEventListener("pointerdown", (e) => startGesture(e, p, kind));
      g.append(h);
    });
    const tip = svgEl("title"); tip.textContent = `${p.name}: ${fmt(p.start)} – ${fmt(p.end)}. Drag to move, drag an end to stretch.`; g.append(tip);
    layer.append(g);
  });
  updatePlaceDim(clockNow());
  updateChip();
  renderGlows(); updateAgendaPlaces();
  if (!gesture) drawList();
  if (!layoutFlag.busy) layoutLabels();   // place pills and event pills share one layout: they move for each other
}

function updateChip() {
  if (!chip) return;
  chip.hidden = true; return;   // the "current place" card is gone: the places show on the dial only
  const p = currentPlace(clockNow());
  chip.hidden = !active().length || state.display.placeChip === false || state.display.showPlaces === false;
  chip.style.setProperty("--pc", p ? pcol(p) : "#5d6472");
  const txt = chip.querySelector(".pcTxt");
  if (chip.hidden) return;
  if (p) { const m = clockNow(); const left = lenOf(p) - mod(m.getHours() * 60 + m.getMinutes() - p.start); txt.innerHTML = `<b></b><small></small>`; txt.firstChild.textContent = `${p.name}`; txt.lastChild.textContent = `until ${fmt(mod(p.start + lenOf(p)))} · ${left >= 60 ? Math.floor(left / 60) + "h " : ""}${left % 60}m left`; }
  else { txt.innerHTML = `<b></b><small></small>`; txt.firstChild.textContent = "Between places"; txt.lastChild.textContent = "no place set for now"; }
}

const uid = () => "pl" + Math.random().toString(36).slice(2, 9);

/* ---- an event's place: a name on the event. Adding or moving an event makes sure a place of that name wraps it;
        where no place is there yet, one is added. Alarms are single moments (a place is at least 5 minutes), so they carry none. ---- */
/** every place name there is (from the arcs, and from events / unscheduled events that name one), with its colour */
export function placeChoices() {
  const m = new Map();
  const add = (name, color) => { const n = String(name || "").trim(), k = n.toLowerCase(); if (k && !m.has(k)) m.set(k, { name: n, color: color || PLACE_COLORS[m.size % PLACE_COLORS.length] }); };
  places().forEach((p) => add(p.name, p.color));
  [...(state.labels || []), ...(state.cards || [])].forEach((x) => add(x.place));
  return [...m.values()];
}
export const placeColorOf = (name) => { const k = String(name || "").trim().toLowerCase(), c = placeChoices().find((x) => x.name.toLowerCase() === k); return c ? c.color : "#6b7280"; };
/** the place an event belongs to: the one it names, else the arc it sits in on the clock */
export function placeNameOf(l) {
  if (l && l.place) return l.place;
  const pp = l ? placeParts(l)[0] : null;
  return pp ? pp.p.name : "";
}
export function ensurePlaceFor(l) {
  const name = l ? String(l.place || "").trim().slice(0, 24) : "";
  if (!name || l.alarm || l.allDay || !l.time) return false;
  const tpl = l.tpl || "", date = tpl ? "" : l.date || dayKey(new Date());   // an event belongs to one day: its place is for that day (a template event: for the template)
  const probe = { id: "_", tpl, date, enabled: true }, dd = date ? dayOf(date) : null;
  const rel = places().filter((o) => o.enabled !== false && together(probe, o) && (o.tpl || !dd || occurs(o, dd)));
  const key = name.toLowerCase(), same = (o) => String(o.name).trim().toLowerCase() === key;
  const start = mod(toMin(l.time)), n = Math.min(288, Math.max(1, Math.ceil((l.durationMinutes || 5) / 5))), c0 = Math.floor(start / 5);
  const runs = []; let blocked = null;
  for (let i = 0; i < n; i++) {
    const m = ((c0 + i) * 5) % 1440, o = rel.find((q) => mod(m - q.start) < lenOf(q));
    if (!o) { const r = runs[runs.length - 1]; if (r && r[1] === i - 1) r[1] = i; else runs.push([i, i]); }
    else if (!same(o)) blocked = o;
  }
  let made = false;
  const color = (places().find(same) || {}).color || PLACE_COLORS[new Set(places().map((q) => String(q.name).trim().toLowerCase())).size % PLACE_COLORS.length];
  runs.forEach(([a, b]) => {
    const s = ((c0 + a) * 5) % 1440, e = ((c0 + b + 1) * 5) % 1440, sc = scopeOf(probe);
    const before = rel.find((q) => same(q) && scopeOf(q) === sc && mod(q.start + lenOf(q)) === s);
    const after = rel.find((q) => same(q) && scopeOf(q) === sc && mod(q.start) === e);
    if (before) before.end = e; else if (after) after.start = s;
    else { const np = { id: uid(), name, icon: "", color, enabled: true, tpl, date, start: s, end: e }; places().push(np); rel.push(np); }
    made = true;
  });
  if (blocked && !made) toast(`${blocked.name} is already there, so ${name} was not added`);
  if (made) { save(); renderPlaces(); }
  return made;
}
function commit() { save(); renderPlaces(); }

/* ---- the places window: one row per place, tap a row to edit it ---- */
let openId = null, query = "", order = "time", addPlaceFn = null;
/** add a place starting at `startMin` (minutes since midnight) in the current mode (today / design / plan); places always have a time */
export function addPlaceAt(startMin, x, y) { if (addPlaceFn) addPlaceFn(typeof startMin === "number" ? mod(startMin) : undefined, x, y); }
const shut = new Set();   // collapsed category headings (this session)
const dur = (p) => { const l = lenOf(p), h = Math.floor(l / 60), m = l % 60; return `${h ? h + "h" : ""}${h && m ? " " : ""}${m ? m + "m" : ""}`; };
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; };
function sw(checked, label, onChange) {
  const l = el("label", "plSwitch"); l.title = label;
  const i = el("input"); i.type = "checkbox"; i.checked = checked; i.setAttribute("aria-label", label);
  i.addEventListener("click", (e) => e.stopPropagation()); l.addEventListener("click", (e) => e.stopPropagation());
  i.addEventListener("change", () => onChange(i.checked));
  l.append(i, el("i")); return l;
}
function drawList() {
  document.querySelectorAll('#pwin [data-pick="display.plannedDay"] button').forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.v === (state.display.plannedDay || "keep"))));
  document.querySelectorAll(".plList").forEach(drawInto);
  document.querySelectorAll(".plCount").forEach((c) => {
    const n = listed().length, on = listed().filter((p) => p.enabled !== false).length;
    c.textContent = n ? `${on} of ${n} on${c.closest(".lwin") ? " · double-click a name to rename, a row for settings" : ""}` : "None yet";
  });
  document.dispatchEvent(new CustomEvent("places-rendered"));
}
function drawInto(box) {
  if (!box._built) {
    box._built = true; box.textContent = "";
    const bar = el("div", "plBar", '<input type="search" class="plFind" placeholder="Find a place" aria-label="Find a place" autocomplete="off" spellcheck="false" />');
    bar.firstChild.addEventListener("input", (e) => { query = e.target.value.trim().toLowerCase(); drawList(); });
    box.append(bar, el("div", "plGroups"));
  }
  const list = listed(), bar = box.firstChild, gbox = box.lastChild, find = bar.firstChild;
  bar.hidden = list.length < 5;
  if (find.value.trim().toLowerCase() !== query) find.value = query;
  gbox.textContent = "";
  if (!list.length) { gbox.append(el("p", "plEmpty", "Where are you during the day? Add a place like Home or Office: its colour wraps around the events inside that time.")); return; }
  const shown = list.filter((p) => !query || `${p.name}`.toLowerCase().includes(query));
  if (!shown.length) { gbox.append(el("p", "plEmpty", "No place matches.")); return; }
  const cmp = { time: (p, q) => p.start - q.start, name: (p, q) => String(p.name).localeCompare(String(q.name)), length: (p, q) => lenOf(q) - lenOf(p), color: (p, q) => String(p.color).localeCompare(String(q.color)) }[order] || ((p, q) => p.start - q.start);
  /* one group card, the same as the events window: "All places", a count, a + button, then one row per place */
  const closed = shut.has("all"), sec = el("section", "lg0"), head = el("div", "lgh"), items = el("div", "lgItems");
  sec.style.setProperty("--c", "#959cab"); items.hidden = closed;
  const tg = el("button", "lgh-toggle" + (closed ? " closed" : ""), '<i class="dot"></i><span class="n">All places</span><span class="cnt"></span><span class="chev" aria-hidden="true">›</span>');
  tg.type = "button"; tg.setAttribute("aria-expanded", String(!closed)); tg.querySelector(".cnt").textContent = String(shown.length);
  tg.onclick = () => { if (shut.has("all")) shut.delete("all"); else shut.add("all"); drawList(); };
  const add = el("button", "icon lgh-add", "+"); add.type = "button"; add.setAttribute("aria-label", "Add place"); add.onclick = () => addPlaceFn && addPlaceFn();
  head.append(tg, add); sec.append(head);
  shown.sort(cmp).forEach((p) => items.append(row(p)));
  sec.append(items); gbox.append(sec);
}
/** the colour a place is drawn in: its own, or the one mono colour of the header's Place button */
export const pcol = (p) => (state.display.placeMono ? "#ffb454" : p.color);
const catColor = (p) => { const c = state.categories.find((x) => x.id === p.cat); return c ? c.color : p.color; };
/* a place row is an event row: pin, name, time, gear (settings) and × (delete); double-click the name to rename, the row for settings */
function row(p) {
  const on = p.enabled !== false, ok = editable(p);
  const r = el("div", "lrow plRow" + (on ? "" : " off") + (ok ? "" : " ro") + (p.tpl && !applies(p) ? " idle" : "") + (p.tpl ? " isHabit" : ""));
  r.dataset.id = p.id; r.style.setProperty("--c", catColor(p)); r.style.setProperty("--pc", pcol(p));
  r.innerHTML = `<i class="plIco"></i><span class="rowLabel"><span class="category"></span><button type="button" class="eventName"></button></span><span class="t"></span><span class="eventRowActions"><button type="button" class="eventAction" data-pl-settings>${GEAR_ICON}</button><button type="button" class="eventAction deleteEventAction" data-pl-delete>×</button></span>`;
  const nm = r.querySelector(".eventName"), g = r.querySelector("[data-pl-settings]"), x = r.querySelector("[data-pl-delete]");
  r.querySelector(".category").textContent = p.tpl && tplName(p.tpl) ? tplName(p.tpl) : p.date ? "this day" : "";
  paintName(nm, p.name); nm.setAttribute("aria-label", `${p.name}, press Enter to rename`); nm.title = "Double-click to rename, or press Enter";
  r.querySelector(".t").textContent = `${fmt(p.start)} – ${fmt(p.end)}`; r.querySelector(".t").title = dur(p);
  g.setAttribute("aria-label", `Edit settings for ${p.name}`); x.setAttribute("aria-label", `Delete ${p.name}`);
  if (!ok) { r.title = "Belongs to another mode: switch mode to edit it"; g.disabled = x.disabled = true; return r; }
  const rename = () => {
    const inp = el("input", "txt plRen"); inp.value = p.name; inp.maxLength = 24; inp.setAttribute("aria-label", "Place name");
    nm.replaceWith(inp); inp.focus(); inp.select();
    let done = false;
    const fin = (save2) => { if (done) return; done = true; const v = inp.value.trim(); if (save2 && v && v !== p.name) { p.name = v.slice(0, 24); commit(); } else drawList(); };
    inp.onkeydown = (e) => { e.stopPropagation(); if (e.key === "Enter") fin(true); else if (e.key === "Escape") fin(false); };
    inp.onblur = () => fin(true);
  };
  nm.onclick = (e) => { if (e.detail === 0) rename(); };
  nm.ondblclick = (e) => { e.stopPropagation(); rename(); };
  g.onclick = (e) => { e.stopPropagation(); openPlaceSettings(p, g); };
  x.onclick = (e) => { e.stopPropagation(); removePlace(p); };
  r.ondblclick = (e) => { if (!e.target.closest(".eventName, .plRen, .eventAction")) openPlaceSettings(p, g); };
  return r;
}
/** double-click a place pill: the pill turns into prefix + name boxes with the gear inside it, like editing an event pill.
    Enter / click away saves, Escape cancels, the gear saves and opens the settings. */
let editPill = null;
function editPlacePill(p, lbl) {
  if (!editable(p)) { toast("Belongs to another mode: switch mode to edit it"); return; }
  if (editPill) editPill.finish(true);
  const bg = lbl.querySelector(".plLbBg"); if (!bg) return;
  const r = bg.getBoundingClientRect(), tm = lbl.querySelector(".plLbTime"), ap = lbl.querySelector(".plLbApTxt");
  const pill = document.createElement("div"); pill.className = "plEditPill"; pill.style.setProperty("--c", pcol(p));
  pill.style.height = Math.round(r.height) + "px";
  pill.innerHTML = '<svg class="pepPin" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-6.5-5.7-6.5-11a6.5 6.5 0 0 1 13 0c0 5.3-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/></svg>';
  const rr = renameRow(p.name, 60, "plInlineRen"); pill.append(rr.row);
  const t = document.createElement("span"); t.className = "pepTime"; t.textContent = tm ? tm.textContent : "";
  const c = document.createElement("span"); c.className = "pepAp"; c.textContent = ap ? ap.textContent : "";
  const g = document.createElement("button"); g.type = "button"; g.className = "renGear pepGear"; g.innerHTML = GEAR_ICON; g.title = "Place settings"; g.setAttribute("aria-label", `Edit settings for ${p.name || "place"}`);
  pill.append(t, c, g);
  document.body.append(pill);
  lbl.style.opacity = "0"; lbl.style.pointerEvents = "none";
  const fit = () => { const w = pill.offsetWidth; pill.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left)) + "px"; pill.style.top = Math.max(8, Math.min(innerHeight - pill.offsetHeight - 8, r.top)) + "px"; };
  autoGrow(rr, { onGrow: fit }); fit(); rr.nm.focus(); rr.nm.select();
  let fin = false;
  const finish = (ok) => {
    if (fin) return; fin = true; editPill = null;
    const v = rr.value(); pill.remove(); lbl.style.opacity = ""; lbl.style.pointerEvents = "";
    if (ok && v && v !== p.name) { p.name = v; commit(); }
  };
  editPill = { finish };
  rr.row.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") { e.preventDefault(); finish(true); } else if (e.key === "Escape") { e.preventDefault(); finish(false); } });
  rr.row.addEventListener("focusout", (e) => { if (!rr.inRow(e) && e.relatedTarget !== g) finish(true); });
  const keep = (e) => e.preventDefault();   // pressing the gear must not close the editor first
  g.addEventListener("pointerdown", keep); g.addEventListener("mousedown", keep);
  g.addEventListener("blur", (e) => { if (!rr.row.contains(e.relatedTarget)) finish(true); });
  g.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Escape") { e.preventDefault(); finish(false); } });
  g.addEventListener("click", (e) => { e.stopPropagation(); finish(true); setTimeout(() => { const it = placeLabelItems.find((x) => x.p === p && x.lbl.isConnected); openPlaceSettings(p, it ? it.lbl : document.body); }, 0); });
  pill.addEventListener("pointerdown", (e) => e.stopPropagation());
}
function removePlace(p) {
  const i = places().indexOf(p); if (i < 0) return;
  if (eventSettingsId === p.id) closeEventSettings();
  state.places = places().filter((x) => x !== p); if (openId === p.id) openId = null; commit();
  pushUndo(`Removed place: ${p.name || "place"}`, () => { places().push(p); commit(); });
}
/* the settings of one place open in the same window as an event's settings: same header, form fields and footer */
function openPlaceSettings(p, anchor) {
  if (!editable(p)) { toast("Belongs to another mode: switch mode to edit it"); return; }
  eventSettings.dataset.kind = "place";
  setEventSettingsId(p.id); setEventSettingsReturnFocus(anchor || document.activeElement);
  eventSettingsTitle.textContent = `${p.name || "Place"} settings`;
  eventSettingsBody.textContent = ""; eventSettingsBody.append(placeForm(p));
  document.getElementById("eventSettingsDelete").textContent = "Delete place"; document.getElementById("eventSettingsDelete").hidden = false;
  eventSettings.hidden = false; placeEventSettings(anchor);
  const n = eventSettingsBody.querySelector("[data-f=name]"); if (n) n.focus();
}
function placeForm(p) {
  const f = el("div", "evForm");
  f.innerHTML = `<label class="evField"><span>Name</span>${pfxRowHTML({ max: 60, placeholder: "Place name", aria: "Place name", preAttrs: 'data-f="pre"', nmAttrs: 'data-f="name"' })}</label>
    <div class="evGrid"><label class="evField eventTime"><span>Time</span><div class="t12" data-f="from" aria-label="From"></div></label><label class="evField eventDuration"><span>Minutes</span><input type="number" min="5" max="1440" step="5" data-f="len" aria-label="Duration in minutes" /></label></div>
    <div class="evPresets" role="group" aria-label="Length"></div>
    <div class="qCats" data-catpicker role="group" aria-label="Category"></div>
    <div class="evPri" role="group" aria-label="Priority"><span>Priority</span><button type="button" class="evPriBtn u" data-pri="urg" aria-pressed="false">Urgent</button><button type="button" class="evPriBtn i" data-pri="imp" aria-pressed="false">Important</button></div>
    <div class="plSw" role="radiogroup" aria-label="Colour"></div>
    ${editingTpl ? POOL_FIELD : ""}
    <label class="row inCard plShowRow"><span><b>Show on the clock</b><small>Switch off to hide this place everywhere</small></span><span class="plSwHost"></span></label>
    <div class="evFormFoot"><button type="button" class="btn" data-a="dup">Duplicate</button></div>`;
  const q = (s) => f.querySelector(s), nameEl = q("[data-f=name]"), fromEl = q("[data-f=from]"), lenEl = q("[data-f=len]");
  initT12(fromEl);
  const paint = () => {
    fromEl.value = hhmm(p.start); if (document.activeElement !== lenEl) lenEl.value = lenOf(p);
    q(".evPresets").querySelectorAll(".qc").forEach((b) => b.setAttribute("aria-pressed", String(Number(b.dataset.v) === lenOf(p))));
    q(".plSw").querySelectorAll(".plDot").forEach((b) => b.classList.toggle("on", b.dataset.c === p.color));
    q(".evPri").querySelectorAll(".evPriBtn").forEach((b) => b.setAttribute("aria-pressed", String(!!p[b.dataset.pri])));
  };
  q(".evPri").addEventListener("click", (e) => { const b = e.target.closest(".evPriBtn"); if (!b) return; p[b.dataset.pri] = !p[b.dataset.pri]; commit(); paint(); });
  const apply = (s, l) => { const hit = clash(p, s, l); if (hit) { toast(`That overlaps ${hit.name}: pick a free time`, "error"); paint(); return false; } p.start = mod(s); p.end = mod(s + l); commit(); paint(); return true; };
  mountCatPicker(q("[data-catpicker]"), { get: () => p.cat || "", set: (id) => { p.cat = id; commit(); paint(); } });
  { const sp = splitPrefix(p.name); q("[data-f=pre]").value = sp.pre; nameEl.value = sp.rest; }
  const nameIn = () => { const v = nameEl.value.trim(); if (!v) return; p.name = joinPrefix(q("[data-f=pre]").value, v).slice(0, 60); eventSettingsTitle.textContent = `${p.name} settings`; commit(); };
  nameEl.addEventListener("input", nameIn); q("[data-f=pre]").addEventListener("input", nameIn);
  fromEl.addEventListener("change", () => apply(parse(fromEl.value), lenOf(p)));
  lenEl.addEventListener("change", () => { const v = Math.round(Number(lenEl.value)); if (v >= 1 && v <= 1440) apply(p.start, v); else paint(); });
  [["15m", 15], ["30m", 30], ["1h", 60], ["2h", 120], ["4h", 240]].forEach(([t, v]) => { const b = el("button", "qc"); b.type = "button"; b.textContent = t; b.dataset.v = String(v); b.onclick = () => apply(p.start, v); q(".evPresets").append(b); });
  PLACE_COLORS.forEach((c) => { const b = el("button", "plDot"); b.type = "button"; b.style.background = c; b.dataset.c = c; b.setAttribute("aria-label", c); b.onclick = () => { p.color = c; commit(); paint(); }; q(".plSw").append(b); });
  { const ci = el("input", "plDotCustom"); ci.type = "color"; ci.value = p.color; ci.title = "Custom colour"; ci.setAttribute("aria-label", "Custom colour"); ci.onchange = () => { p.color = ci.value; commit(); paint(); }; q(".plSw").append(ci); }
  { const pe = q("[data-f=pool]"), pm = q("[data-f=poolMin]"); if (pe) { const pl0 = poolOf(p); pe.value = pl0 ? pl0.times : ""; pm.value = pl0 ? pl0.minutes : lenOf(p); const go = () => { applyPool(p, pe.value, pm.value); commit(); }; pe.addEventListener("change", go); pm.addEventListener("change", () => { if (poolOf(p)) go(); }); } }
  q(".plSwHost").append(sw(p.enabled !== false, `Show ${p.name}`, (v) => { p.enabled = v; commit(); }));
  q("[data-a=dup]").onclick = () => { const s = freeSlot(p.tpl || "", lenOf(p), p.date || ""); if (!s) { toast("No free time left for another place"); return; } const c = { ...p, id: uid(), name: (p.name + " 2").slice(0, 24), start: s.start, end: mod(s.start + s.len) }; places().push(c); commit(); openPlaceSettings(c, eventSettingsReturnFocus); };
  paint();
  return f;
}

/* weekly pool of a place (Design only): "N sessions a week". A place with a pool is one session of it; the pool waits in Unscheduled until every session is placed. */
const poolOf = (p) => (state.placePools || []).find((q) => q.id === p.quota);
const POOL_FIELD = '<div class="evPoolF"><div class="evPoolHead"><span>Weekly pool</span><small>sessions per week, blank = off</small></div><div class="evGrid"><label class="evField"><span>Sessions per week</span><input type="number" min="1" max="7" step="1" inputmode="numeric" placeholder="Off" data-f="pool" aria-label="Sessions per week" /></label><label class="evField"><span>Minutes per session</span><input type="number" min="5" max="1440" step="5" inputmode="numeric" data-f="poolMin" aria-label="Minutes per session" /></label></div></div>';
function applyPool(p, raw, rawMin) {
  const n = Math.round(Number(raw)), q = poolOf(p), mn = Math.round(Number(rawMin)), mins = mn >= 5 && mn <= 1440 ? mn : 0;
  if (!(n >= 1 && n <= 7)) { if (q) { p.quota = ""; delete p.quota; if (!places().some((x) => x.quota === q.id)) state.placePools = state.placePools.filter((x) => x !== q); } return; }
  if (q) { q.times = n; if (mins) q.minutes = mins; }
  else { const nq = { id: uid(), name: p.name, color: p.color, cat: p.cat || "", urg: !!p.urg, imp: !!p.imp, times: n, minutes: mins || lenOf(p), pos: null }; (state.placePools || (state.placePools = [])).push(nq); p.quota = nq.id; }
}
const OTHER_WINS = ["#lwin", "#twin", "#wwin"];
export function closePlacesWin(quiet) { if (!pop || pop.hidden) return; pop.hidden = true; const b = document.getElementById("placeBtn"); if (b) b.setAttribute("aria-expanded", "false"); if (quiet !== true) { const g = document.getElementById("gear"); if (g) g.focus(); } }
function togglePop(force) {
  const open = force !== undefined ? force : pop.hidden;
  if (open) { setPanel(false); OTHER_WINS.forEach((id) => { const w = document.querySelector(id); if (w) w.hidden = true; }); }
  pop.hidden = !open;
  document.getElementById("placeBtn").setAttribute("aria-expanded", String(open));
  if (open) { drawList(); document.getElementById("pwClose").focus(); }
}

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  setPlaceEnsurer(ensurePlaceFor);
  document.addEventListener("place-settings-delete", () => { const p = places().find((x) => x.id === eventSettingsId); if (p) removePlace(p); else closeEventSettings(); });
  const btn = document.getElementById("placeBtn");
  pop = document.getElementById("pwin"); chip = document.getElementById("placeChip");
  { const ag = document.querySelector(".agenda"), body = ag && ag.querySelector(".agendaBody"); if (chip && body) { chip.classList.add("inSide"); ag.insertBefore(chip, body); } }   // "You are here" lives at the top of the events sidebar
  btn.addEventListener("click", (e) => { e.stopPropagation(); togglePop(); });
  const mp = document.getElementById("managePlaces"); if (mp) mp.addEventListener("click", () => togglePop(true));
  document.getElementById("pwClose").onclick = () => closePlacesWin();
  { const o = document.getElementById("pwOrder"); if (o) o.addEventListener("change", () => { order = o.value; drawList(); }); }
  // opening events / templates / week planner closes this window (one window at a time)
  ["#manageLabels", "#manageTemplates"].forEach((id) => { const b = document.querySelector(id); if (b) b.addEventListener("click", () => closePlacesWin(true)); });
  /* the add pop-up: the same card as "new event" (name, time, length, colour), so adding a place never opens the manager */
  const closePq = () => { if (pq) pq.hidden = true; };
  const addPlace = (at, x, y, edit) => {   // `edit`: an existing place to change in the same pop-up (double-click a place)
    const list = places(), tpl = edit ? edit.tpl || "" : editingTpl || "", date = edit ? edit.date || "" : editingTpl ? "" : dayKey(clockNow());
    let f = null;
    if (edit) f = { start: mod(edit.start), len: lenOf(edit) };
    else if (typeof at === "number") {
      const probe = { id: "_", tpl, date, enabled: true };
      for (const len of [240, 210, 180, 150, 120, 90, 60, 30, 15, 5]) if (!f && !clash(probe, at, len)) f = { start: mod(at), len };
      if (!f) { const b = clash(probe, at, 5); toast(`${b ? b.name : "Another place"} is already at ${fmt(mod(at))}: pick a free time`, "error"); return; }
    } else f = freeSlot(tpl, 240, date);
    if (!f) { toast("The day is full: shorten a place to add another"); return; }
    const used = new Set(list.filter((q) => (q.tpl || "") === tpl && (q.date || "") === date).map((q) => q.color));
    const m = { name: "", start: f.start, len: f.len, cat: edit ? edit.cat || "" : "", urg: edit ? !!edit.urg : false, imp: edit ? !!edit.imp : false, color: edit ? edit.color : PLACE_COLORS.find((c) => !used.has(c)) || PLACE_COLORS[list.length % PLACE_COLORS.length] };
    if (!pq) {
      pq = el("div", "quick placeQuick"); pq.hidden = true; pq.setAttribute("role", "dialog"); pq.setAttribute("aria-label", "New place"); document.body.append(pq);
      closeOnEscape(pq, closePq); closeOnOutside(pq, closePq, { keep: [".addChip, #agAdd, .addModeSeg"] });
    }
    const q0 = (x2) => pq.querySelector(x2);
    pq.innerHTML = `<div class="evForm">
      <label class="evField"><span>Name</span>${pfxRowHTML({ max: 60, placeholder: "Place name", aria: "Place name", nmAttrs: 'data-f="name"' })}</label>
      <div class="evGrid"><label class="evField eventTime"><span>Time</span><div class="t12" data-f="from" aria-label="Place time"></div></label><label class="evField eventDuration"><span>Minutes</span><input type="number" min="5" max="1440" step="5" data-f="len" aria-label="Duration in minutes" /></label></div>
      <div class="evPresets" role="group" aria-label="Length"></div>
      <div class="qCats" data-catpicker role="group" aria-label="Category"></div>
      ${editingTpl ? POOL_FIELD : ""}
      </div>
      <div class="qAct"><span class="evHint">Enter to add</span><button type="button" class="btn" data-a="cancel">Cancel</button><button type="button" class="btn pri" data-a="add">Add</button></div>`;
    { const pe0 = pq.querySelector("[data-f=pool]"); if (pe0) { const pl0 = edit && poolOf(edit), pm0 = pq.querySelector("[data-f=poolMin]"); if (pl0) { pe0.value = pl0.times; pm0.value = pl0.minutes; } else pm0.value = m.len; } }
    if (edit) { pq.setAttribute("aria-label", "Edit place"); q0(".evHint").textContent = "Enter to save"; q0("[data-a=add]").textContent = "Save"; const del = el("button", "btn", "Delete"); del.type = "button"; del.dataset.a = "del"; q0("[data-a=cancel]").before(del); }
    const q = (x2) => pq.querySelector(x2), fromEl = q('[data-f=from]'), lenEl = q('[data-f=len]'), nameEl = q("[data-f=name]"), preEl = q(".pfxIn");
    startPrefix(preEl, nameEl);
    initT12(fromEl);
    const paint = () => {
      fromEl.value = hhmm(m.start); if (document.activeElement !== lenEl) lenEl.value = m.len;
      q(".evPresets").querySelectorAll(".qc").forEach((b) => b.setAttribute("aria-pressed", String(Number(b.dataset.v) === m.len)));
    };
    mountCatPicker(q("[data-catpicker]"), { get: () => m.cat, set: (id) => { m.cat = id; }, done: () => nameEl.focus() });
    [["30m", 30], ["1h", 60], ["2h", 120], ["4h", 240], ["8h", 480]].forEach(([t, v]) => { const b = el("button", "qc"); b.type = "button"; b.textContent = t; b.dataset.v = String(v); b.onclick = () => { m.len = v; paint(); }; q(".evPresets").append(b); });
    fromEl.addEventListener("change", () => { m.start = parse(fromEl.value); paint(); });
    lenEl.addEventListener("input", () => { const v = Math.round(Number(lenEl.value)); if (v >= 1 && v <= 1440) { m.len = v; paint(); } });
    lenEl.addEventListener("change", () => { lenEl.value = m.len; });
    const commitQ = () => {
      m.start = parse(fromEl.value);
      const hit = clash({ id: edit ? edit.id : "_", tpl, date, enabled: true }, m.start, m.len);
      if (hit) { toast(`That overlaps ${hit.name}: pick a free time`, "error"); return; }
      const name = fullName(preEl, nameEl, 60) || (edit ? edit.name : [ "Home", "Office", "Gym", "Commute", "Cafe", "School" ][list.length % 6]);
      rememberPrefix(preEl);
      const poolN = Math.round(Number((pq.querySelector("[data-f=pool]") || {}).value)), poolMin = () => { const v = Math.round(Number((pq.querySelector("[data-f=poolMin]") || {}).value)); return v >= 5 && v <= 1440 ? v : m.len; };
      if (!edit && editingTpl && poolN >= 1 && poolN <= 7) {   // a weekly pool: waits in Unscheduled until its sessions are placed
        (state.placePools || (state.placePools = [])).push({ id: uid(), name, color: m.color, cat: m.cat || "", urg: m.urg, imp: m.imp, times: poolN, minutes: poolMin(), pos: null });
        closePq(); commit(); toast(`${name}: ${poolN} sessions a week. Drag it from Unscheduled onto the clock.`); return;
      }
      if (edit) { edit.name = name; edit.color = m.color; edit.cat = m.cat || ""; edit.urg = m.urg; edit.imp = m.imp; edit.start = m.start; edit.end = mod(m.start + m.len); if (editingTpl) applyPool(edit, (pq.querySelector("[data-f=pool]") || {}).value, (pq.querySelector("[data-f=poolMin]") || {}).value); closePq(); commit(); return; }
      list.push({ id: uid(), name, icon: "", color: m.color, cat: m.cat || "", urg: m.urg, imp: m.imp, enabled: true, tpl, date, start: m.start, end: mod(m.start + m.len) });
      if (state.display.showPlaces === false) { state.display.showPlaces = true; refreshUI(); }
      closePq(); commit();
    };
    q('[data-a=add]').onclick = commitQ; q('[data-a=cancel]').onclick = closePq;
    pq.onkeydown = (e) => { if (e.key === "Enter" && !e.target.closest("button, select")) { e.preventDefault(); commitQ(); } };
    if (edit) { const sp = splitPrefix(edit.name); preEl.value = sp.pre; nameEl.value = sp.rest; q("[data-a=del]").onclick = () => { state.places = places().filter((x) => x.id !== edit.id); if (openId === edit.id) openId = null; closePq(); commit(); }; }
    paint(); pq.hidden = false;
    const cr = document.getElementById("clock") ? document.getElementById("clock").getBoundingClientRect() : null;
    const px = typeof x === "number" ? x : cr ? cr.right - 40 : innerWidth / 2, py = typeof y === "number" ? y : cr ? cr.top + cr.height / 2 : innerHeight / 2;
    const w = pq.offsetWidth, h = pq.offsetHeight;
    pq.style.left = Math.max(8, px + 12 + w > innerWidth - 8 ? px - 12 - w : px + 12) + "px";
    pq.style.top = Math.min(Math.max(8, py - h / 2), Math.max(8, innerHeight - h - 8)) + "px";
    nameEl.focus();
  };
  addPlaceFn = addPlace;
  document.addEventListener("click", (e) => {
    const b = e.target.closest('[data-pick="display.plannedDay"] button');
    if (!b) return;
    state.display.plannedDay = b.dataset.v === "replace" ? "replace" : "keep"; save(); refreshUI(); renderPlaces();
  });
  document.getElementById("plAddBtn").addEventListener("click", () => addPlace());
  const openSet = () => { closePlacesWin(true); setPanel(true); const d = document.getElementById("secPlaces"); if (d) { d.open = true; d.scrollIntoView({ block: "nearest" }); } };
  const os = document.getElementById("plOpenSettings"); if (os) os.addEventListener("click", openSet);
  const pm = document.getElementById("plManageBtn"); if (pm) pm.addEventListener("click", () => togglePop(true));
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !pop.hidden && !document.querySelector(".eventSettingsDialog:not([hidden])")) closePlacesWin(); });
  setInterval(updateChip, 1500);   // also follows the clock while a template is time-travelled
  renderPlaces();
}

/** the pieces the Places sidebar reuses (scheduled list rows, gear, delete, free-slot search, overlap check) */
export const placeApi = {
  listed, editable, applies, places, lenOf, fmt, dur, freeSlot, clash, commit, removePlace, openPlaceSettings, mod, uid, addPlace: (...a) => addPlaceFn && addPlaceFn(...a),
  ctx: () => ({ tpl: editingTpl || "", date: editingTpl ? "" : dayKey(clockNow()) }),
};
