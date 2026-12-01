import { svgEl } from "../core/utils.js";
import { clockEl, pt, f2 } from "./face.js";

/* Draggable handles on an event's arcs. All three share one grip ("slicer"):
     start        - the event's start: dragging it back makes the event longer, its end stays where it is
     end          - the event's end: dragging it on makes the event longer, its start stays where it is
     notification - the countdown arc's far end: sets how long before the start the countdown begins
   (see "drag the handles of an arc" below). */
export let tailDrag = null; // the handle drag in progress (see "drag the handles of an arc")
// width of a head's grab area in dial units: never under ~18 px on screen, so heads stay easy to hit on a small clock or a phone
export const hitW = () => Math.max(2.6, Math.min(5.5, 18 / ((clockEl.clientWidth || 600) / 100)));
const GRIP_LEN = 1.7; // how much room one grip takes along the arc (dial units): handles are kept this far apart
export const HEAD_LEN = 4.6; // how far a head reaches across the arc (dial units, radially) at full size
export const gripDeg = (r, k = 1) => ((GRIP_LEN * k) / r) * (180 / Math.PI);
export const wrap1440 = (m) => ((m % 1440) + 1440) % 1440;
export const showTail = (t, on) => { if (t) t.c.style.display = on ? "" : "none"; };
// the head sits across the arc (its long side runs from the centre outwards): its centre line is the exact time it sets.
// `k` is the head's size: 1 normally, smaller when many rings are stacked (see computeLanes) so neighbouring heads never touch
export const setTail = (t, r, a, k = 1) => {
  if (!t) return;
  const [x, y] = pt(r, a);
  t.g.setAttribute("transform", `translate(${f2(x)} ${f2(y)}) rotate(${f2(a)})${k < 0.999 ? ` scale(${f2(k)})` : ""}`);
};
/* Little round buttons that grow out of a head on hover (or on tap, for touch screens). They live beside the head,
   joined to it by a hairline stem, and sit at a fixed radius just outside the rim so they never cover an arc. */
const BTN_R = 48.6; // radius their centres sit on
export const BTN_ICONS = {
  notif: "M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0",   // bell
  dur:   "M4 12h13M13 7l5 5-5 5M21 6v12",                                              // arrow to a stop: give it a length
  off:   "M6 6l12 12M18 6L6 18",                                                       // x
};
export const BTN_TIPS = {
  notif: "Add a notification", dur: "Add a duration",
  toalarm: "Remove the duration (make it an alarm)", rmnotif: "Remove the notification",
};
export const BTN_ICON_OF = { notif: "notif", dur: "dur", toalarm: "off", rmnotif: "off" };
// a button's centre: `side` is a sideways nudge (dial units, clockwise positive) so neighbouring buttons never overlap
const btnPos = (r, a, side) => {
  const [x, y] = pt(r > 50 ? r + 4.4 : Math.min(BTN_R, r + 6.4), a), t = (a * Math.PI) / 180;
  return [x + side * Math.cos(t), y + side * Math.sin(t)];
};
// moves a head's buttons: `show` lists which of its buttons exist right now (the others are hidden)
export function setCtl(t, r, a, show) {
  if (!t) return;
  const [hx, hy] = pt(r, a);
  t.btns.forEach((b) => {
    const on = show.includes(b.act);
    b.g.style.display = b.stem.style.display = b.bridge.style.display = on ? "" : "none";
    if (!on) return;
    const [x, y] = btnPos(r, a, b.side);
    b.g.setAttribute("transform", `translate(${f2(x)} ${f2(y)})`);
    for (const el of [b.stem, b.bridge]) {
      el.setAttribute("x1", f2(hx)); el.setAttribute("y1", f2(hy));
      el.setAttribute("x2", f2(x)); el.setAttribute("y2", f2(y));
    }
  });
}

/* Draws one event's arcs and handles. While one of its handles is being dragged it uses the smoothed values of
   that drag (`tailDrag.cur`, in fractional minutes) instead of the saved ones, so the arc glides under the pointer.
     alarm        one slicer. Hover it: "add notification" and "add duration".
     event        a head at each end. Hover the start: "add notification" (if it has none); hover the end: "x" = make it an alarm.
     notification a hollow head at the far end of its countdown arc. Hover it: "x" = remove. */
// the ring radius of piece i of an event (piece 0 is the one the start head and the label sit on)
export const ringOf = (n, i) => (i === 0 ? n.r : n.xr && n.xr[i] !== undefined ? n.xr[i] : n.xrT && n.xrT[i] !== undefined ? n.xrT[i] : n.r);
// the SVG paths of piece i (piece 0 is made with the event; the others the first time they are needed)
export function segEls(n, i) {
  if (i === 0) return { hit: n.durHit, past: n.durPast, dur: n.dur, far: n.durFar };
  n.xs = n.xs || [];
  if (!n.xs[i]) {
    const hit = svgEl("path", { class: "durHit", stroke: "transparent", "stroke-width": 2.6, "data-move": "1" });
    const ht = svgEl("title"); ht.textContent = "Drag to move this event"; hit.append(ht);
    const past = svgEl("path", { class: "durPast", stroke: n.color }); past.style.display = "none";
    const dur = svgEl("path", { class: "dur", stroke: n.color });
    const far = svgEl("path", { class: "durFar", stroke: n.color }); far.style.display = "none";
    dur._n = past._n = far._n = n;
    n.g.insertBefore(far, n.durEnd); n.g.insertBefore(dur, far); n.g.insertBefore(past, dur); n.g.insertBefore(hit, past);
    n.xs[i] = { hit, past, dur, far };
  }
  return n.xs[i];
}
export function setTailDrag(value) { return (tailDrag = value); }
