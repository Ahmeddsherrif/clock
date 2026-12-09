import { fmtHM, toMin, fmt12 } from "../domain/time.js";
import { clamp } from "../core/utils.js";
import { clockEl, pt, f2 } from "../dial/face.js";
import { tailDrag } from "../dial/arc-handles.js";
import { drag, cardDrag, lastTap, setLastTap } from "./drag-event.js";
import { timeAt } from "../events/create-event.js";
import { quick } from "../events/category-picker.js";
import { openQuick as openEvent } from "../events/quick-add.js";
import { activeKind } from "../shared/kinds.js";
import { KINDS } from "../shared/item-kinds.js";
import { addPlaceAt } from "../places/places.js";
import { placeDragJustEnded } from "../places/drag-state.js";
import { setText } from "../sidebar/readout-and-panel.js";
import { state } from "../store/data.js";

/** the dial adds whatever the shared header mode says: an event (quick form) or a place (a band starting at that time) */
const openQuick = (time, x, y) => KINDS[activeKind()].hooks.addAt(time, x, y);   // an event dialog or a place, whichever kind is on
let chipDot;
const chips = {}, chipBtn = {}; // am: inside the ticks, pm: outside
let chipAt = null; // { a: where on the ring (degrees), times: { am: "03:15", pm: "15:15" }, next }, stored 24 h, shown as 3:15 AM / 3:15 PM
let chipT = 0;
export const chipHide = () => {
  clearTimeout(chipT); chipT = 0;
  for (const p in chips) chips[p].classList.remove("show");
  chipDot.classList.remove("show"); clockEl.classList.remove("adding");
  chipAt = null;
};
// a short grace period keeps the label from flickering when the pointer slips off the ring for a moment
const chipHideSoon = () => { if (!chipT) chipT = setTimeout(chipHide, 180); };
const chipKeep = () => { clearTimeout(chipT); chipT = 0; };
const EDGE_IN = 45, EDGE_OUT = 51.4; // the edge ring (dial units from the centre); the label starts just beyond it
const TRACK_OUT = 50.2; // past the ticks the pointer is heading for the label: the spot stays put, so the time does not drift on the way
const DOT_R = 48.2; // the "+" sits on the middle of the ticks
const STICKY = 0.8; // the tick only changes once the pointer is this many ticks away from it (0.5 would be "nearest"), so it does not flicker
const EVENT_PARTS = ".mark, .ctl, .durHit, .cbtn";
// the tick under the pointer: null when the pointer is not on the edge ring. `prev` is the spot shown now (for the stickiness).
function edgeSpot(e, prev) {
  const rc = clockEl.getBoundingClientRect(), W = rc.width;
  const dx = e.clientX - (rc.left + W / 2), dy = e.clientY - (rc.top + W / 2);
  const r = (Math.hypot(dx, dy) / W) * 100;           // dial units
  if (r < EDGE_IN || r > EDGE_OUT) return null;
  const dial24 = !!state.display.dial24, steps = dial24 ? 288 : 144;
  const raw = ((((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360) / 360) * steps;   // fractional tick, counted from 12 o'clock
  let k = Math.round(raw) % steps;                                                     // which 5-minute tick
  if (prev && prev.steps === steps) {
    const off = ((((raw - prev.k + steps / 2) % steps) + steps) % steps) - steps / 2;
    if (Math.abs(off) < STICKY) k = prev.k;
  }
  const m = k * 5;                                    // 12 h dial: 0..715 = the AM time; 24 h dial: 0..1435
  const times = dial24 ? { [m < 720 ? "am" : "pm"]: fmtHM(m) } : { am: fmtHM(m), pm: fmtHM(m + 720) };
  const d = new Date(), nowM = d.getHours() * 60 + d.getMinutes(), wait = (p) => (toMin(times[p]) - nowM + 1440) % 1440;
  const next = dial24 ? Object.keys(times)[0] : wait("am") <= wait("pm") ? "am" : "pm";   // the half of the day the hour hand reaches first
  return { k, steps, r, a: (k / steps) * 360, m, dial24, times, next };
}
// Each chip sits on the spoke through the "+", centred on it, with its nearest edge just clear of the ticks: the inner half's chip just inside
// (its farthest corner stays within the ring), the other just outside (past the hour numbers when they are shown). Distance to the
// rectangle is monotonic along the spoke, so a bisection finds the spot. The outer chip stays on screen (a clock hard against the edge
// of the window slides it along the edge).
function chipPlace(el, p, a) {
  const W = clockEl.clientWidth, rc = clockEl.getBoundingClientRect();
  const rad = (a * Math.PI) / 180, sn = Math.sin(rad), cs = Math.cos(rad);
  const w = el.offsetWidth, h = el.offsetHeight;
  let r;
  if (p === state.display.insideHalf) {
    const R_IN = 0.443 * W;
    const fits = (q) => Math.hypot(Math.abs(q * sn) + w / 2, Math.abs(q * cs) + h / 2) <= R_IN;
    let lo = 0, hi = W;
    for (let i = 0; i < 22; i++) { const mid = (lo + hi) / 2; if (fits(mid)) lo = mid; else hi = mid; }
    r = lo;
  } else {
    const R0 = ((document.body.classList.contains("hasNums") ? 59.4 : 51.9) / 100) * W;
    const clear = (q) => Math.hypot(Math.max(Math.abs(q * sn) - w / 2, 0), Math.max(Math.abs(q * cs) - h / 2, 0)) >= R0;
    let lo = 0, hi = W;
    for (let i = 0; i < 22; i++) { const mid = (lo + hi) / 2; if (clear(mid)) hi = mid; else lo = mid; }
    r = hi;
  }
  let x = W / 2 + r * sn, y = W / 2 - r * cs;
  x = clamp(x, 2 - rc.left + w / 2, innerWidth - 2 - rc.left - w / 2);
  y = clamp(y, 2 - rc.top + h / 2, innerHeight - 2 - rc.top - h / 2);
  el.style.left = `${(x / W) * 100}%`;
  el.style.top = `${(y / W) * 100}%`;
}

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  /* Hover the very edge of the clock (the ring of ticks) to add an event.
     - A round "+" sits ON the ring, on the 5-minute tick nearest the pointer, and follows it along the ring. It never takes the pointer
       (pointer-events: none), so the pointer can keep sliding along the ring to the exact time it wants, and the "+" is always right under it.
     - Click anywhere on the ring to add an event at that time. It goes on the half of the day (AM or PM) that the hour hand reaches first.
     - Two chips sit on the spoke through the "+", one on each side of the ring, following the arc logic: each half on its own side (as set in Settings).
         12 h dial:  12:30 AM inside / 12:30 PM outside (the one the hour hand reaches first is marked)
         24 h dial:  2:30 PM              one spot on that dial is one time, so one chip, on the side of its half of the day
     - Nothing else triggers it, and it never covers the hands. The event pills step back while it shows. */
  chipDot = document.createElement("div");
  chipDot.className = "addDot";
  chipDot.setAttribute("aria-hidden", "true");
  clockEl.appendChild(chipDot);
  for (const p of ["am", "pm"]) {
    const c = document.createElement("div");
    c.className = "addChip"; c.dataset.p = p; c.setAttribute("role", "group"); c.setAttribute("aria-label", `Add ${KINDS[activeKind()].ui.article}, ${p === "am" ? "AM" : "PM"}`);
    c.innerHTML = `<button type="button" data-p="${p}"></button>`;
    clockEl.appendChild(c);
    chips[p] = c; chipBtn[p] = c.firstChild;
  }
  document.addEventListener("pointermove", (e) => {
    if (e.pointerType === "touch" || drag || tailDrag || cardDrag || state.simpleView || document.body.classList.contains("clockOnly") || !state.showLabels || !quick.hidden) return chipHide();
    const t = e.target;
    if (t.closest && t.closest(".addChip")) return chipKeep();   // pointer is on the label itself: leave it be
    if (t.closest && t.closest(".panel, .lwin, .controls, .side, .quick, .undo")) return chipHide();
    const spot = edgeSpot(e, chipAt);
    if (!spot) return chipHideSoon();
    if (t.closest && t.closest(EVENT_PARTS)) return chipHideSoon();   // on an event: it owns the pointer
    chipKeep();
    if (spot.r > TRACK_OUT) return;   // leaving the ticks toward the label (or never on them): nothing changes
    const { a, dial24, times, next } = spot;
    chipAt = spot;
    // chips: on the 12 h dial both halves of the day (one inside the ticks, one outside, as set); on the 24 h dial the one time
    for (const p of ["am", "pm"]) {
      const b = chipBtn[p], t12 = times[p];
      chips[p].classList.toggle("show", !!t12);
      if (!t12) continue;
      setText(b, fmt12(t12));
      b.setAttribute("aria-label", `Add ${KINDS[activeKind()].ui.article} at ${fmt12(t12)}`);
      b.classList.toggle("next", !dial24 && p === next);
    }
    // the "+" on the ring
    const [dx, dy] = pt(DOT_R, a);
    chipDot.style.left = `${f2(dx)}%`; chipDot.style.top = `${f2(dy)}%`;
    chipDot.classList.add("show"); clockEl.classList.add("adding");
    for (const p of ["am", "pm"]) if (times[p]) chipPlace(chips[p], p, a);
  });
  document.documentElement.addEventListener("pointerleave", chipHide);
  // choosing AM or PM on its chip
  clockEl.addEventListener("click", (e) => {
    const b = e.target.closest(".addChip button[data-p]");
    if (!b || !chipAt) return;
    const rb = b.getBoundingClientRect();
    openQuick(chipAt.times[b.dataset.p], rb.right, rb.top + rb.height / 2);
    chipHide();
  });
  // clicking the ring itself (where the "+" is) adds at that time, on the half of the day that comes next
  clockEl.addEventListener("click", (e) => {
    if (e.button > 0 || e.pointerType === "touch" || !chipAt || drag || tailDrag || !quick.hidden) return;
    if (state.simpleView || document.body.classList.contains("clockOnly") || !state.showLabels) return;
    if (e.target.closest(".addChip, .place") || e.target.closest(EVENT_PARTS) || document.body.classList.contains("placeDragging") || placeDragJustEnded()) return;
    const spot = edgeSpot(e, chipAt);   // look again: the pointer must still be on the ring
    if (!spot) return;
    const use = spot.r > TRACK_OUT ? chipAt : spot;   // just past the ticks it is the spot that is shown
    openQuick(use.times[use.next], e.clientX, e.clientY);
    chipHide();
  });

  // double-click / double-tap the dial (for touch screens)
  clockEl.addEventListener("pointerup", (e) => {
    if (e.target.closest(".mark, .addChip, .place") || state.simpleView || document.body.classList.contains("clockOnly") || !state.showLabels || e.button > 0) return;
    const now = performance.now();
    const near = Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 30;
    if (lastTap.id === "dial" && near && now - lastTap.t < 400) {
      lastTap.t = 0;
      const rc = clockEl.getBoundingClientRect();
      const deg = (Math.atan2(e.clientX - rc.left - rc.width / 2, -(e.clientY - rc.top - rc.height / 2)) * 180) / Math.PI;
      openQuick(timeAt(deg), e.clientX, e.clientY);
    } else setLastTap({ t: now, x: e.clientX, y: e.clientY, id: "dial" });
  });
}
