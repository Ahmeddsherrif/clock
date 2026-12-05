import { svgEl } from "../core/utils.js";
import { toMin } from "../domain/time.js";
import { clockNow, editingTpl, tplForDate } from "../schedule/day-view.js";
import { state } from "../store/data.js";
import { save } from "../sync/persistence.js";
import { refreshUI } from "../settings/refresh-ui.js";
import { toast } from "../components/toast.js";
import { setPanel } from "../views/settings-panel-toggle.js";
import { arcsEl, labelNodes, pt, f2 } from "../dial/face.js";
import { OUTER_R } from "../dial/lanes.js";
import { dialMin, dialAngle } from "../dial/angles.js";
import { dayKey } from "../domain/time.js";
import { setPlaceEnsurer } from "../store/events.js";
import { isPlaceMode } from "../ui/add-mode.js";
import { initT12 } from "../components/time-picker.js";
import { closeOnEscape, closeOnOutside } from "../ui/dismiss.js";

/* Place arcs: where you are during a stretch of the day. A place is a coloured band on the rim that sits around the
   events of that period (soft wedge behind, solid rail with the name on top). Places repeat every day. */
export const PLACE_COLORS = ["#7b9cff", "#5fcf9f", "#ffb454", "#ff7a90", "#c08bff", "#4fd1e0", "#e6d36a", "#9aa6b8"];
const SVGNS = "http://www.w3.org/2000/svg";
let layer, glowLayer, pop, chip, pq, gq = 0;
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
  if (!editable(p) || !isPlaceMode()) return;   // places can only be moved in Place mode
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
    const c = el("span", "evPl"); c.style.setProperty("--pc", only.p.color); c.append(el("i"));
    c.append(document.createTextNode(only.p.name)); box.append(c); box.hidden = false; return;
  }
  const parts = placeParts(l), len = l.alarm ? 0 : Math.min(l.durationMinutes || 0, 1440);
  parts.forEach((pt2) => {
    const whole = parts.length === 1 && (len <= 0.001 || pt2.to - pt2.from >= len - 0.5);
    const c = el("span", "evPl"); c.style.setProperty("--pc", pt2.p.color);
    c.append(el("i"));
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
          glowLayer.append(svgEl("path", { class: "pgSoft", d, stroke: p.color }), svgEl("path", { class: "pgCore", d, stroke: p.color }));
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
  layer.textContent = "";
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
    const gid = `plg${i}`, g = svgEl("g", { class: "place", style: `--pc:${p.color}` });
    const grad = svgEl("radialGradient", { id: gid, cx: 50, cy: 50, r: ro, gradientUnits: "userSpaceOnUse" });
    [[ri / ro, hatched ? .03 : .07], [(ri + (ro - ri) * .55) / ro, hatched ? .05 : .1], [(ro - 1.5) / ro, hatched ? .08 : .14], [1, hatched ? .1 : .18]].forEach(([o, op]) => grad.append(svgEl("stop", { offset: f2(o), "stop-color": p.color, "stop-opacity": Math.min(.9, op * mul) })));
    defs.append(grad);
    const bandEl = svgEl("path", { class: "placeBand", d: band, stroke: p.color });
    bandEl.style.fill = `url(#${gid})`;   // a style, because the dial's own CSS sets fill:none on every path
    bandEl.addEventListener("pointerdown", (e) => startGesture(e, p, "move"));   // the whole band is a handle
    g.append(bandEl);
    if (hatched) {
      const pid = `plh${i}`, sz = half === "dotted" ? 1.6 : 1.7, pat = svgEl("pattern", { id: pid, width: sz, height: sz, patternUnits: "userSpaceOnUse" });
      if (half !== "dotted") pat.setAttribute("patternTransform", "rotate(45)");
      pat.append(half === "dotted" ? svgEl("circle", { cx: .8, cy: .8, r: .32, fill: p.color, opacity: .3 }) : svgEl("rect", { x: 0, y: 0, width: .55, height: sz, fill: p.color, opacity: .22 }));
      defs.append(pat);
      const hp = svgEl("path", { class: "placeHatch", d: band, stroke: "none" });
      hp.style.fill = `url(#${pid})`; g.append(hp);
    }
    // the name, along the middle of the band
    const mid = (s.a + sweep / 2) % 360;
    if (sweep > 20 && p.name && state.display.placeNames !== false) {
      const flip = mid > 90 && mid < 270, tid = `plp${i}`, rr = (s.inside ? Math.min(ri + 3.2, ro - 3.2) : ro - 3.2) + (flip ? 1.5 : 0);   // the inner (AM) half names sit on the band's inner side, clear of the event arcs
      const [a0, a1] = flip ? [s.a + sweep, s.a] : [s.a, s.a + sweep];
      const [tx0, ty0] = pt(rr, a0), [tx1, ty1] = pt(rr, a1);
      defs.append(svgEl("path", { id: tid, d: `M${f2(tx0)} ${f2(ty0)}A${f2(rr)} ${f2(rr)} 0 ${large} ${flip ? 0 : 1} ${f2(tx1)} ${f2(ty1)}` }));
      const t = svgEl("text", { class: "placeName", fill: "#fff" });
      const tp = document.createElementNS(SVGNS, "textPath");
      tp.setAttribute("href", `#${tid}`); tp.setAttribute("startOffset", "50%"); tp.setAttribute("text-anchor", "middle");
      tp.textContent = gesture && gesture.id === p.id ? `${fmt(p.start)} – ${fmt(p.end)}` : `${p.name}`;
      t.append(tp); g.append(t);
    }
    // grab the outer rim of the band to move it, the two ends to stretch it (same gestures as an event arc)
    const rim = ro - 0.9, [hx0, hy0] = P(rim, s.a), [hx1, hy1] = P(rim, s.a + sweep);
    const body = svgEl("path", { class: "placeHit", d: `M${hx0} ${hy0}A${rim} ${rim} 0 ${large} 1 ${hx1} ${hy1}` });
    body.addEventListener("pointerdown", (e) => startGesture(e, p, "move"));
    g.append(body);
    [[s.a, "start", s.first], [s.a + sweep, "end", s.last]].forEach(([a, kind, real]) => {
      const [x0, y0] = P(ri + 0.8, a), [x1, y1] = P(ro - 0.8, a);
      g.append(svgEl("line", { class: "placeEdge" + (real ? "" : " cut"), x1: x0, y1: y0, x2: x1, y2: y1, stroke: p.color }));
      if (!real) return;
      const h = svgEl("line", { class: "placeEdgeHit", x1: x0, y1: y0, x2: x1, y2: y1 });
      h.addEventListener("pointerdown", (e) => startGesture(e, p, kind));
      g.append(h);
    });
    const tip = svgEl("title"); tip.textContent = `${p.name}: ${fmt(p.start)} – ${fmt(p.end)}. Drag to move, drag an end to stretch.`; g.append(tip);
    layer.append(g);
  });
  updateChip();
  renderGlows(); updateAgendaPlaces();
  if (!gesture) drawList();
}

function updateChip() {
  if (!chip) return;
  chip.hidden = true; return;   // the "current place" card is gone: the places show on the dial only
  const p = currentPlace(clockNow());
  chip.hidden = !active().length || state.display.placeChip === false || state.display.showPlaces === false;
  chip.style.setProperty("--pc", p ? p.color : "#5d6472");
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
    c.textContent = n ? `${on} of ${n} on` : "None yet";
  });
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
  shown.sort(cmp).forEach((p) => gbox.append(row(p)));
}
function row(p) {
  const open = openId === p.id, on = p.enabled !== false;
  const it = el("div", "plItem" + (open ? " open" : "") + (on ? "" : " off")); it.style.setProperty("--pc", p.color);
  const sum = el("div", "plSum"); sum.tabIndex = 0; sum.setAttribute("role", "button"); sum.setAttribute("aria-expanded", String(open));
  sum.append(el("i", "plDotS"), el("span", "plNm"), el("small", "plTm"));
  sum.querySelector(".plNm").textContent = `${p.name}`;
  sum.querySelector(".plTm").textContent = `${fmt(p.start)} – ${fmt(p.end)} · ${dur(p)}${p.tpl && tplName(p.tpl) ? " · " + tplName(p.tpl) : p.date ? " · this day only" : ""}`;
  if (p.tpl && !applies(p)) it.classList.add("idle");
  sum.append(sw(on, `Show ${p.name}`, (v) => { p.enabled = v; commit(); }));
  sum.insertAdjacentHTML("beforeend", '<svg class="plChev" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>');
  const toggle = () => { openId = open ? null : p.id; drawList(); };
  sum.onclick = toggle; sum.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(); } };
  it.append(sum);
  if (!editable(p)) { it.classList.add("ro"); sum.onclick = null; sum.onkeydown = null; sum.title = "Belongs to another mode: switch mode to edit it"; return it; }
  if (!open) return it;
  const ed = el("div", "plEdit", `<div class="plTop"><input class="plName" maxlength="24" aria-label="Place name" /></div>
    <div class="plTimes"><input type="time" class="plFrom" aria-label="From" /><span>→</span><input type="time" class="plTo" aria-label="To" /></div>
    <div class="plSw" role="radiogroup" aria-label="Colour"></div>
    <div class="plFoot"><span class="plFootGap"></span><button type="button" class="plDup" title="Duplicate">Duplicate</button><button type="button" class="plDel" title="Delete">Delete</button></div>`);
  const q = (x) => ed.querySelector(x);
  q(".plName").value = p.name; q(".plFrom").value = hhmm(p.start); q(".plTo").value = hhmm(p.end);
  q(".plName").onchange = (e) => { p.name = e.target.value.trim() || "Place"; commit(); };
  q(".plFrom").onchange = (e) => { if (!e.target.value) return; const s0 = parse(e.target.value), l = mod(p.end - s0) || 1440; if (clash(p, s0, l)) { toast(`That overlaps ${clash(p, s0, l).name}`); e.target.value = hhmm(p.start); return; } p.start = s0; commit(); };
  q(".plTo").onchange = (e) => { if (!e.target.value) return; const e0 = parse(e.target.value), l = mod(e0 - p.start) || 1440; if (clash(p, p.start, l)) { toast(`That overlaps ${clash(p, p.start, l).name}`); e.target.value = hhmm(p.end); return; } p.end = e0; commit(); };
  q(".plDup").onclick = () => { const f = freeSlot(p.tpl || "", lenOf(p), p.date || ""); if (!f) { toast("No free time left for another place"); return; } const c = { ...p, id: uid(), name: (p.name + " 2").slice(0, 24), start: f.start, end: mod(f.start + f.len) }; places().push(c); openId = c.id; commit(); };
  q(".plDel").onclick = () => { state.places = places().filter((x) => x.id !== p.id); if (openId === p.id) openId = null; commit(); };
  PLACE_COLORS.forEach((c) => {
    const b = el("button", "plDot" + (c === p.color ? " on" : "")); b.type = "button"; b.style.background = c; b.setAttribute("aria-label", c);
    b.onclick = () => { p.color = c; commit(); };
    q(".plSw").append(b);
  });
  { const ci = el("input", "plDotCustom"); ci.type = "color"; ci.value = p.color; ci.title = "Custom colour"; ci.setAttribute("aria-label", "Custom colour"); ci.onchange = () => { p.color = ci.value; commit(); }; q(".plSw").append(ci); }
  it.append(ed);
  return it;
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
  const addPlace = (at, x, y) => {
    const list = places(), tpl = editingTpl || "", date = editingTpl ? "" : dayKey(clockNow());
    let f = null;
    if (typeof at === "number") {
      const probe = { id: "_", tpl, date, enabled: true };
      for (const len of [240, 210, 180, 150, 120, 90, 60, 30, 15, 5]) if (!f && !clash(probe, at, len)) f = { start: mod(at), len };
      if (!f) { const b = clash(probe, at, 5); toast(`${b ? b.name : "Another place"} is already at ${fmt(mod(at))}: pick a free time`, "error"); return; }
    } else f = freeSlot(tpl, 240, date);
    if (!f) { toast("The day is full: shorten a place to add another"); return; }
    const used = new Set(list.filter((q) => (q.tpl || "") === tpl && (q.date || "") === date).map((q) => q.color));
    const m = { name: "", start: f.start, len: f.len, color: PLACE_COLORS.find((c) => !used.has(c)) || PLACE_COLORS[list.length % PLACE_COLORS.length] };
    if (!pq) {
      pq = el("div", "quick placeQuick"); pq.hidden = true; pq.setAttribute("role", "dialog"); pq.setAttribute("aria-label", "New place"); document.body.append(pq);
      closeOnEscape(pq, closePq); closeOnOutside(pq, closePq, { keep: [".addChip, #agAdd, .addModeSeg"] });
    }
    pq.innerHTML = `<div class="evForm">
      <label class="evField"><span>Name</span><input type="text" class="txt" data-f="name" maxlength="24" placeholder="Place name" autocomplete="off" aria-label="Place name" /></label>
      <div class="qCats plRecent" role="group" aria-label="Recent places"></div>
      <div class="evGrid"><label class="evField eventTime"><span>From</span><div class="t12" data-f="from" aria-label="From"></div></label><label class="evField eventDuration"><span>Minutes</span><input type="number" min="5" max="1440" step="5" data-f="len" aria-label="Duration in minutes" /></label></div>
      <div class="evPresets" role="group" aria-label="Length"></div>
      <div class="plSw" role="radiogroup" aria-label="Colour"></div></div>
      <div class="qAct"><span class="evHint">Enter to add</span><button type="button" class="btn" data-a="cancel">Cancel</button><button type="button" class="btn pri" data-a="add">Add</button></div>`;
    const q = (x2) => pq.querySelector(x2), fromEl = q('[data-f=from]'), lenEl = q('[data-f=len]'), nameEl = q("[data-f=name]");
    initT12(fromEl);
    const paint = () => {
      fromEl.value = hhmm(m.start); if (document.activeElement !== lenEl) lenEl.value = m.len;
      q(".evPresets").querySelectorAll(".qc").forEach((b) => b.setAttribute("aria-pressed", String(Number(b.dataset.v) === m.len)));
      q(".plSw").querySelectorAll(".plDot").forEach((b) => b.classList.toggle("on", b.dataset.c === m.color));
    };
    [["30m", 30], ["1h", 60], ["2h", 120], ["4h", 240], ["8h", 480]].forEach(([t, v]) => { const b = el("button", "qc"); b.type = "button"; b.textContent = t; b.dataset.v = String(v); b.onclick = () => { m.len = v; paint(); }; q(".evPresets").append(b); });
    PLACE_COLORS.forEach((c) => { const b = el("button", "plDot"); b.type = "button"; b.style.background = c; b.dataset.c = c; b.setAttribute("aria-label", c); b.onclick = () => { m.color = c; paint(); }; q(".plSw").append(b); });
    const seen = new Set(); placeChoices().slice(0, 6).forEach((c) => { const k = c.name.toLowerCase(); if (seen.has(k)) return; seen.add(k); const b = el("button", "qc"); b.type = "button"; b.textContent = c.name; b.style.setProperty("--c", c.color); b.onclick = () => { nameEl.value = c.name; m.color = c.color; paint(); }; q(".plRecent").append(b); });
    if (!seen.size) q(".plRecent").hidden = true;
    fromEl.addEventListener("change", () => { m.start = parse(fromEl.value); paint(); });
    lenEl.addEventListener("input", () => { const v = Math.round(Number(lenEl.value)); if (v >= 1 && v <= 1440) { m.len = v; paint(); } });
    lenEl.addEventListener("change", () => { lenEl.value = m.len; });
    const commitQ = () => {
      m.start = parse(fromEl.value);
      const hit = clash({ id: "_", tpl, date, enabled: true }, m.start, m.len);
      if (hit) { toast(`That overlaps ${hit.name}: pick a free time`, "error"); return; }
      const name = nameEl.value.trim().slice(0, 24) || [ "Home", "Office", "Gym", "Commute", "Cafe", "School" ][list.length % 6];
      list.push({ id: uid(), name, icon: "", color: m.color, enabled: true, tpl, date, start: m.start, end: mod(m.start + m.len) });
      if (state.display.showPlaces === false) { state.display.showPlaces = true; refreshUI(); }
      closePq(); commit();
    };
    q('[data-a=add]').onclick = commitQ; q('[data-a=cancel]').onclick = closePq;
    pq.onkeydown = (e) => { if (e.key === "Enter" && !e.target.closest("button, select")) { e.preventDefault(); commitQ(); } };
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
