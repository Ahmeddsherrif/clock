/* Dragging a card (floating, or a row of the Unscheduled list): onto the dial = wire it to a time, onto the list = dock it,
   anywhere else = leave it floating there. ONE controller for events and places; what is different between them is passed in as hooks:

   hooks = {
     kind,                         "event" | "place"
     color(k), routine(k), alarm(k),   how the ghost looks
     tip(k, spot) -> { sub, bad }  the line under the time in the wire's tip, and whether the drop would be refused
     isDock(under, d) -> bool      is the element under the pointer the list (docks) ?
     dockBox()                     the element that glows while a drop would dock
     begin(d), end(d)              extras when a drag really starts / ends (close pop-ups, show allowed slots, ...)
     schedule(k, spot, drop) -> bool   give it a time; false = refused (the cards are drawn again)
     move(k, pos | null)           float at pos / dock
     rerender()
   } */
import { $ } from "../core/constants.js";
import { cardDrag, setCardDrag, drag } from "../interactions/drag-event.js";
import { tailDrag } from "../dial/arc-handles.js";
import { dialSpotAt, drawWire, hideWire } from "./dial-drop.js";
import { ghostEl, posAt } from "./floating.js";
import { outerSpotAt, hideOuterGhosts } from "./drop-targets.js";
import { fmtHM } from "../domain/time.js";
import { trackPointer } from "../ui/pointer-track.js";

export let lastCardDrag = 0;

export function startCardPress(e, k, el, from, hooks) {
  if (e.button > 0 || cardDrag || drag || tailDrag || !e.isPrimary) return;
  if (e.target.closest("button, input, .fcRen")) return;
  if (from === "list" && e.pointerType === "touch" && !e.target.closest(".usGrip")) return;   // on a touch screen only the grip drags, so the list can still scroll
  const rc = el.getBoundingClientRect();
  setCardDrag({ k, el, from, H: hooks, x0: e.clientX, y0: e.clientY, ox: from === "float" ? e.clientX - (rc.left + rc.width / 2) : 0, oy: from === "float" ? e.clientY - (rc.top + rc.height / 2) : 0, started: false, mv: null, spot: null, dock: false, touch: e.pointerType === "touch" });
  cardDrag.stop = trackPointer(cardMove, (e) => cardEnd(e));
  addEventListener("keydown", cardKey, true);
}

function cardMove(e) {
  const d = cardDrag;
  if (!d) return;
  const H = d.H;
  if (!d.started) {
    if (Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < (d.touch ? 8 : 4)) return;
    d.started = true;
    if (d.from === "list" && document.body.classList.contains("drawerLeft")) $("#scrim").click();   // narrow screens: get the drawer out of the way so the clock is in view
    if (d.from === "float") { d.mv = d.el; d.el.classList.add("lifting"); }
    else { d.mv = ghostEl(d.k, { kind: H.kind, color: H.color(d.k), routine: H.routine(d.k), alarm: H.alarm(d.k) }); document.body.appendChild(d.mv); d.el.classList.add("dragging"); }
    document.body.classList.add("dragCard");
    H.begin && H.begin(d);
  }
  e.preventDefault();
  const x = e.clientX - d.ox, y = e.clientY - d.oy;
  d.mv.style.left = `${x}px`; d.mv.style.top = `${y}px`;
  d.last = e;
  d.mv.style.pointerEvents = "none";
  const calOpen = document.body.classList.contains("calOpen");
  d.out = outerSpotAt(e.clientX, e.clientY);   // the calendar grid (or any registered target) wins: it covers the dial, so a drop there is for the day under the pointer, never for today's hidden dial
  d.spot = d.out || calOpen ? null : dialSpotAt(e.clientX, e.clientY);
  d.mv.classList.toggle("overGrid", !!d.out);   // over the calendar the slot itself is the picture of the card: the pill steps aside so the two are not drawn on top of each other
  if (d.out) { hideWire(); wireTipAt(e.clientX, e.clientY, d.out.spot, d.k); d.out.t.show(d.out.spot, d.k); d.dock = false; const bx = H.dockBox && H.dockBox(); if (bx) bx.classList.remove("drop"); if (!d.raf) d.raf = requestAnimationFrame(() => edgeScroll(d)); return; }
  hideOuterGhosts();
  if (d.spot) {
    const t = H.tip(d.k, d.spot);
    drawWire(d.spot, x, y, H.color(d.k), t);
  } else {
    hideWire();
    d.mv.style.pointerEvents = "none";
    const under = document.elementFromPoint(e.clientX, e.clientY);
    d.dock = !!under && !!under.closest && !!H.isDock(under, d);
    const box = H.dockBox && H.dockBox(); if (box) box.classList.toggle("drop", d.dock);
  }
}
/** the same tip as on the dial (big time, a line under it) next to the pointer: the time and day the card gets if it is let go now */
function wireTipAt(x, y, spot, k) {
  const tip = $("#wireTip"); if (!tip || spot.minute == null) return;
  const dt = spot.day ? new Date(spot.day + "T00:00:00") : null;
  tip.innerHTML = "<b></b><small></small>"; tip.classList.remove("bad"); tip.style.setProperty("--c", (k && k.color) || "#fff");
  $("b", tip).textContent = fmtHM12(spot.minute);
  $("small", tip).textContent = `${dt && !isNaN(dt) ? new Intl.DateTimeFormat(undefined, { weekday: "short", day: "numeric", month: "short" }).format(dt) + " · " : ""}Release to schedule`;
  tip.hidden = false;
  const tw = tip.offsetWidth, th = tip.offsetHeight;
  tip.style.left = `${Math.max(6, Math.min(x + 18, innerWidth - tw - 6))}px`; tip.style.top = `${Math.max(6, Math.min(y - th - 14, innerHeight - th - 6))}px`;
}
const fmtHM12 = (m) => { const h = Math.floor(m / 60) % 24, mm = m % 60; return `${h % 12 || 12}:${String(mm).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`; };
/** over a scrolling target (the calendar day grid), a card held near its top or bottom edge scrolls it, frame by frame, so a far time is reachable in one drag */
function edgeScroll(d) {
  d.raf = 0;
  if (cardDrag !== d || !d.out || !d.last) return;
  const sc = d.out.spot.scroller;
  if (sc) {
    const r = sc.getBoundingClientRect(), y = d.last.clientY, dy = y < r.top + 48 ? -Math.ceil((r.top + 48 - y) / 6) : y > r.bottom - 48 ? Math.ceil((y - (r.bottom - 48)) / 6) : 0;
    if (dy) { sc.scrollTop += Math.max(-24, Math.min(24, dy)); const o = outerSpotAt(d.last.clientX, d.last.clientY); if (o) { d.out = o; o.t.show(o.spot, d.k); } }
  }
  d.raf = requestAnimationFrame(() => edgeScroll(d));
}
function cardKey(e) { if (e.key === "Escape" && cardDrag) { e.preventDefault(); e.stopPropagation(); cardEnd(e, true); } }

function cardEnd(e, cancelled) {
  const d = cardDrag;
  if (!d) return;
  const H = d.H;
  d.stop(); removeEventListener("keydown", cardKey, true);
  if (d.raf) { cancelAnimationFrame(d.raf); d.raf = 0; }
  hideOuterGhosts();
  setCardDrag(null);
  document.body.classList.remove("dragCard"); hideWire();
  const box = H.dockBox && H.dockBox(); if (box) box.classList.remove("drop");
  H.end && H.end(d);
  d.el.classList.remove("lifting", "dragging");
  if (d.mv && d.mv !== d.el) d.mv.remove();
  if (d.mv && d.mv === d.el) d.mv.style.pointerEvents = "";   // a floating card that was lifted is clickable again
  if (!d.started) { if (d.from === "float" && e.type === "pointerup") d.el.focus({ preventScroll: true }); return; }
  lastCardDrag = performance.now();
  if (cancelled === true || e.type === "pointercancel") { H.rerender(); return; }
  const at = posAt(e.clientX - d.ox, e.clientY - d.oy);   // where the card was let go
  if (d.out) {   // dropped on a registered target (the calendar): the kind schedules it on that day and time
    const { t, spot } = d.out, res = H.schedule(d.k, { time: fmtHM(spot.minute), day: spot.day }, at);
    if (t.done) t.done(res, d.k, spot);
    if (!res) H.rerender();
    return;
  }
  if (d.spot) { if (!H.schedule(d.k, d.spot, at)) H.rerender(); return; }
  H.move(d.k, d.dock ? null : at);
}
