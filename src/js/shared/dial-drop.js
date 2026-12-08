/* Dropping a floating card on the dial: where the dial is, which tick a point is closest to (and which half of the day),
   and the wire + tip that follow the card. One copy for events and places. */
import { $, } from "../core/constants.js";
import { clamp } from "../core/utils.js";
import { clockEl } from "../dial/face.js";
import { fmtHM, fmt12 } from "../domain/time.js";
import { state } from "../store/data.js";

export const ZONE_OUT = 66;   // the drop zone around the dial, in dial units (the rim is 50): a little beyond the hour numbers
export const dialGeom = () => { const rc = clockEl.getBoundingClientRect(); return { cx: rc.left + rc.width / 2, cy: rc.top + rc.height / 2, W: rc.width }; };

/** the tick under a screen point: { time, half, a (angle), ex, ey (the dot on the rim) }, or null when the point is off the dial */
export function dialSpotAt(x, y) {
  const g = dialGeom(), dx = x - g.cx, dy = y - g.cy, r = Math.hypot(dx, dy) / g.W * 100;
  if (r > ZONE_OUT) return null;
  const dial24 = !!state.display.dial24, steps = dial24 ? 288 : 144;
  const deg = ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360;
  const k = Math.round((deg / 360) * steps) % steps, m = k * 5, a = (k / steps) * 360;
  let half, t;
  if (dial24) { t = m; half = m < 720 ? "am" : "pm"; }
  else {
    const outside = r >= 48.2;   // the ring of ticks: inside it is the half the dial keeps inside, outside it the other one
    half = outside ? (state.display.insideHalf === "am" ? "pm" : "am") : state.display.insideHalf;
    t = half === "am" ? m : m + 720;
  }
  return { time: fmtHM(t), half, a, ex: g.cx + Math.sin((a * Math.PI) / 180) * 0.482 * g.W, ey: g.cy - Math.cos((a * Math.PI) / 180) * 0.482 * g.W };
}

/** the wire from the card at (x, y) to the spot, the dot on the rim and a tip with the time */
export function drawWire(spot, x, y, color, { sub = "", bad = false } = {}) {
  const wireSvg = $("#wireSvg"), wirePath = $("#wirePath"), wireBack = $("#wireBack"), wireDot = $("#wireDot"), tip = $("#wireTip");
  const s = spot, sag = Math.min(70, Math.hypot(s.ex - x, s.ey - y) * 0.2);
  const path = `M${x},${y} C${x + (s.ex - x) * 0.25},${y + (s.ey - y) * 0.25 + sag} ${s.ex - (s.ex - x) * 0.25},${s.ey - (s.ey - y) * 0.25 + sag} ${s.ex},${s.ey}`;
  wirePath.setAttribute("d", path); wireBack.setAttribute("d", path);
  wireDot.setAttribute("cx", s.ex); wireDot.setAttribute("cy", s.ey);
  wireSvg.style.setProperty("--wc", color);
  tip.innerHTML = "<b></b><small></small>";
  $("b", tip).textContent = fmt12(s.time); $("small", tip).textContent = sub;
  tip.classList.toggle("bad", !!bad); tip.style.setProperty("--c", color);
  tip.hidden = false;
  const tw = tip.offsetWidth, th = tip.offsetHeight;
  tip.style.left = `${clamp(x + 18, 6, innerWidth - tw - 6)}px`; tip.style.top = `${clamp(y - th - 14, 6, innerHeight - th - 6)}px`;
  document.body.classList.add("wiring");
}
export function hideWire() { document.body.classList.remove("wiring"); const t = $("#wireTip"); if (t) t.hidden = true; }
