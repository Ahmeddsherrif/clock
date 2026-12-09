/* Dragging a scheduled item round the dial: ONE copy for every kind (events, places, any later kind).
   The pointer is read two ways at once:
     round the dial           - the time
     across the ring of ticks - AM <-> PM: inside it is the half kept inside the clock, outside it the other one
   The two rim edges differ, so a pointer resting on the ticks never flickers between the halves.
   A kind calls startTrack() on pointer-down and trackMove() on every move; what it does with the minute
   (set l.time, set p.start, clash rules, stacking rings) is its own business. */
import { clockEl } from "../dial/face.js";
import { dialMin } from "../dial/angles.js";
import { wrapDay } from "../domain/time.js";
import { display } from "../store/selectors.js";

export const RIM_IN = 47, RIM_OUT = 50;   // dial units: back inside below the first, outside beyond the second

/** begin a track at pointer event `e` for an item that starts at `startMin` (minutes since midnight) */
export function startTrack(e, startMin) {
  const rc = clockEl.getBoundingClientRect();
  const cx = rc.left + rc.width / 2, cy = rc.top + rc.height / 2;
  const ang = (ev) => (Math.atan2(ev.clientX - cx, -(ev.clientY - cy)) * 180) / Math.PI;
  const rad = (ev) => (Math.hypot(ev.clientX - cx, ev.clientY - cy) / (rc.width / 2)) * 50;   // distance from the centre, in dial units
  const r0 = rad(e);
  return { ang, rad, rad0: r0, out0: r0 > RIM_IN, out: r0 > RIM_IN, prev: ang(e), acc: 0, startMin };
}

/** feed a pointer move into the track: returns { r (radius), minute (0..1439, AM / PM decided by the side of the rim) } */
export function trackMove(t, e, snap = 5) {
  const a = t.ang(e);
  let d = a - t.prev;
  if (d > 180) d -= 360;
  if (d < -180) d += 360;
  t.prev = a; t.acc += d;
  const r = t.rad(e), halves = !display().dial24;
  if (halves) t.out = t.out ? r >= RIM_IN : r > RIM_OUT;
  let m = wrapDay(Math.round((t.startMin + (t.acc / 360) * dialMin()) / snap) * snap);
  if (halves) {   // the side the pointer is on decides AM or PM, however far round it has been turned
    const pm = (t.startMin >= 720) !== (t.out !== t.out0);
    m = (m % 720) + (pm ? 720 : 0);
  }
  return { r, minute: m };
}
