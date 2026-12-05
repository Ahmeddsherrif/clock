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
// AM and PM alike, every leader starts at a dot beyond the ticks (past the outermost ring) and curves to its pill.
function leaderD(a, px, py, rim) {
  const r0 = rim, r1 = Math.max(r0, Math.hypot(px - 50, py - 50));
  const end = (Math.atan2(px - 50, 50 - py) * 180) / Math.PI;
  const turn = ((((end - a) % 360) + 540) % 360) - 180;
  let d = "";
  for (let i = 0; i <= 60; i++) {
    const t = i / 60, ease = t * t * (3 - 2 * t);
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
// draw an event's leader to its pill (`n.lead`), again whenever its ring or its time moves.
// It touches the start head itself, AM and PM alike: on the head's outer end for a pill further out than the head,
// on its inner end for a pill placed closer to the centre. Going outward it runs straight past the ticks, then curves.
export function drawLead(n) {
  if (!n.lead || n.conn.style.display === "none") return;
  const a = dialAngle(n.gStart ?? toMin(n.l.time)), { px, py } = n.lead;
  const half = (HEAD_LEN / 2) * (n.k || 1) - 0.4;
  const inward = Math.hypot(px - 50, py - 50) < n.r;
  const tip = inward ? n.r - half : n.r + half;
  const [x, y] = pt(tip, a);
  let d = `M${f2(x)} ${f2(y)}`;
  if (inward) {
    const [bx, by] = pt(Math.max(0, tip - 0.5 * Math.hypot(px - x, py - y)), a);
    d += `Q${f2(bx)} ${f2(by)} ${f2(px)} ${f2(py)}`;
  } else {
    // one smooth arc from the point of contact itself: it leaves the head straight out, then sweeps round to the pill
    d += bendTo(a, tip, px, py);
  }
  n.conn.setAttribute("d", d);
  n.node.setAttribute("cx", f2(x)); n.node.setAttribute("cy", f2(y));
  n.node.setAttribute("r", 0.65);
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
