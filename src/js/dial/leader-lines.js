import { toMin } from "../domain/time.js";
import { $ } from "../core/constants.js";
import { LINE_STYLES } from "../state/schema.js";
import { clockEl, pt, f2, labelNodes } from "./face.js";
import { dialAngle } from "./angles.js";
import { HEAD_LEN, hitW } from "./arc-handles.js";
import { pastRim } from "./lanes.js";
import { placePills } from "./pill-layout.js";
import { state } from "../store/data.js";

export let compactQuery;
export let morePill;
export let refitRename = null; // set while a pill is being renamed, so a new layout keeps it usable
// the free part of the screen (not covered by the clock readout, event list or buttons), in viewport pixels
export function pillBounds() {
  const box = (selector) => {
    const el = $(selector);
    const r = el && el.getBoundingClientRect();
    return r && r.width && r.height ? r : null;
  };
  const b = { left: 8, top: 8, right: innerWidth - 8, bottom: innerHeight - 8 };
  const controls = box("#controls"), readout = box("#readout");
  if (controls) b.right = controls.left - 8;
  if (!compactQuery.matches) {
    const list = state.display.agendaCollapsed ? null : box("#agenda");
    const leftEdge = list || box("#rdTime");
    if (leftEdge) b.left = leftEdge.right + 12;
  } else if (innerWidth > innerHeight) {
    // the list button and the time in the top-left corner stay uncovered
    const corner = [box("#agendaToggle"), readout].filter(Boolean);
    if (corner.length) {
      b.corner = { right: Math.max(...corner.map((r) => r.right)), bottom: Math.max(...corner.map((r) => r.bottom)) };
    }
  } else {
    // upright: buttons are in the top bar and timers along the bottom, so pills may use the full width
    const dock = box("#dock");
    b.right = innerWidth - 8;
    b.top = Math.max(64, readout ? readout.bottom + 8 : 0);
    if (dock) b.bottom = dock.top - 8;
  }
  return b;
}

// leader from its start to the pill: radius and angle are interpolated, so it can never cut across the dial.
// An outer leader starts beyond the ticks (past its outer ring). An inner leader starts at the edge of its event nearest the
// centre, turns and runs back out across the ticks to the pill, so where a line begins tells which side of the dial it belongs to.
const IN_RIM = 43.6;
export const rimOf = (n) => (n.rT > 50 ? pastRim : IN_RIM);
function leaderD(a, px, py, rim = 51.4) {
  const r0 = rim, r1 = Math.max(r0, Math.hypot(px - 50, py - 50));
  const end = (Math.atan2(px - 50, 50 - py) * 180) / Math.PI;
  const turn = ((((end - a) % 360) + 540) % 360) - 180;
  let d = "";
  for (let i = 0; i <= 20; i++) {
    const t = i / 20, ease = t * t * (3 - 2 * t);
    const [x, y] = pt(r0 + (r1 - r0) * t, a + turn * ease);
    d += `${i ? "L" : "M"}${f2(x)} ${f2(y)}`;
  }
  return d;
}

// The last stretch of a leader, from radius `rim` at angle `a` to the pill: one single bend that sets off straight out from the centre.
// A pill far round the dial, where one bend would cut back across it, gets the curve that follows the dial instead.
function bendTo(a, rim, px, py) {
  const rad = (a * Math.PI) / 180, sn = Math.sin(rad), cs = Math.cos(rad);
  const [x, y] = pt(rim, a);
  const reach = Math.max(1.5, 0.6 * ((px - x) * sn - (py - y) * cs));
  const bx = x + sn * reach, by = y - cs * reach;
  for (let t = 0.1; t < 1; t += 0.1) {
    const u = 1 - t;
    if (Math.hypot(u * u * x + 2 * u * t * bx + t * t * px - 50, u * u * y + 2 * u * t * by + t * t * py - 50) < rim - 0.5)
      return leaderD(a, px, py, rim).replace(/^M[^L]*/, "");
  }
  return `Q${f2(bx)} ${f2(by)} ${f2(px)} ${f2(py)}`;
}
// an inner line's ring sits just inside the inner end of the event's start head
const RING_R = 0.85;
const ringAt = (r, k) => r - (HEAD_LEN / 2) * k - RING_R;
// The inner leader leaves the inner side of its ring, sweeps once round the head and bends to the pill. It turns anticlockwise,
// away from the event's own arc; deeper rings turn wider, so events that share a start time keep separate lines.
function leaderIn(a, px, py, r, k, lane, off0) {
  const w = 4 + 1.8 * Math.min(lane || 0, 3), r0 = ringAt(r, k) - RING_R, low = r0 - 2.6;
  const rad = (a * Math.PI) / 180, sn = Math.sin(rad), cs = Math.cos(rad);
  // a point `s` out from the centre along the start time's spoke, shifted `off` clockwise from it
  const at = (s, off) => `${f2(50 + s * sn + off * cs)} ${f2(50 - s * cs + off * sn)}`;
  const phi = Math.asin(w / IN_RIM);   // the sweep reaches the ticks `w` to the side
  return `M${at(r0, off0)}C${at(low, off0)} ${at(low, -w)} ${at(IN_RIM * Math.cos(phi), -w)}${bendTo(a - (phi * 180) / Math.PI, IN_RIM, px, py)}`;
}
// Events starting together on a deeper ring: their head is where this ring would go, so the ring steps aside (dial units)
const ringOff = (n, a) => labelNodes.some((o) => o !== n && o.rT <= 50 && o.rT < n.rT && n.rT - o.rT < 7
  && Math.abs(((dialAngle(o.gStart ?? toMin(o.l.time)) - a + 540) % 360) - 180) < 4) ? -1.9 : 0;
const leaderOut = (a, px, py) => { const [x, y] = pt(pastRim, a); return `M${f2(x)} ${f2(y)}${bendTo(a, pastRim, px, py)}`; };
// draw an event's leader to its pill (`n.lead`), again whenever its ring or its time moves
export function drawLead(n) {
  if (!n.lead || n.conn.style.display === "none") return;
  const a = dialAngle(n.gStart ?? toMin(n.l.time)), inner = n.rT <= 50, k = n.k || 1;
  const { px, py } = n.lead;
  const off = inner ? ringOff(n, a) : 0;
  n.conn.setAttribute("d", inner ? leaderIn(a, px, py, n.r, k, n.lane, off) : leaderOut(a, px, py));
  const s = inner ? ringAt(n.r, k) : pastRim;
  const [x, y] = pt(Math.hypot(s, off), a + (Math.atan2(off, s) * 180) / Math.PI);
  n.node.setAttribute("cx", f2(x)); n.node.setAttribute("cy", f2(y));
  n.node.setAttribute("r", inner ? RING_R : 0.65);
  if (inner) n.endLine.style.display = "none";   // the leader itself ties the event to its pill
}

export function applyHitW() {
  const w = hitW();
  labelNodes.forEach((n) => [n.startTail, n.durTail, n.remTail, n.alarmTail].forEach((t) => {
    if (t) { t.hit.setAttribute("x", f2(-w / 2)); t.hit.setAttribute("width", f2(w)); t.hit.setAttribute("rx", f2(Math.min(1.3, w / 2))); }
  }));
}
export function layoutLabels() {
  placePills();
  if (refitRename) refitRename();
}

// line and pill style by half of the day, as chosen in Settings (a pill is striped when its line is not solid)
export const lineStyle = (el, pm) => {
  const style = pm ? state.display.pmLine : state.display.amLine;
  LINE_STYLES.forEach((x) => el.classList.toggle("ls-" + x, x === style));
};
export function setRefitRename(value) { return (refitRename = value); }

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  /* Pills live strictly OUTSIDE the dial, with a clear gap.
     Wide screens: one column on each side that follows the curve of the clock, joined to its time by a leader.
     Narrow screens: tidy rows above and below the clock. A pill that cannot fit is counted in "+N more"
     (it stays in the event list) - it is never pushed onto the clock. */
  compactQuery = window.matchMedia("(max-width: 1199px), (max-aspect-ratio: 1/1)");
  morePill = document.createElement("div");
  morePill.className = "moreMarks";
  morePill.hidden = true;
  clockEl.appendChild(morePill);
}
