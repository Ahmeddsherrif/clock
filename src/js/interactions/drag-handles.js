import { eventsChanged, updateEvent, ensureEventPlace } from "../store/events.js";
import { fmtHM, fmt12, toMin, wrapDay } from "../domain/time.js";
import { MAX_DUR, eventTimeText } from "../domain/events.js";
import { clamp } from "../core/utils.js";
import { eventColor } from "../state/load-and-backups.js";
import { save } from "../sync/persistence.js";
import { labelNodes, clockEl } from "../dial/face.js";
import { dialMin } from "../dial/angles.js";
import { clockNow } from "../schedule/day-view.js";
import { updatePastEventDim } from "../events/live-status.js";
import { tailDrag, setTailDrag } from "../dial/arc-handles.js";
import { renderGeom } from "../dial/arc-geometry.js";
import { relaneLive } from "../dial/lanes.js";
import { buildFace } from "../dial/build-face.js";
import { layoutLabels } from "../dial/leader-lines.js";
import { syncTimeInput, dragTip, syncNotifInput, drag } from "./drag-event.js";
import { onLayers, nodeOf } from "./focus-and-keyboard.js";
import { revealCtl } from "./handle-buttons.js";
import { pushUndo } from "../components/undo-bar.js";
import { fmtLeft } from "../timers/timers.js";
import { renderLabelList } from "../windows/events-list.js";
import { state } from "../store/data.js";
import { isActiveKind } from "../shared/kinds.js";

/* ---- drag the handles of an arc ----
   start         the event's start. Drag it back (anticlockwise) to make the event longer: the end stays where it is.
                 Dragging it forward shortens the event; all the way to the end makes it an alarm.
   end           the event's end. Drag it on (clockwise) to make the event longer: the start stays where it is.
                 All the way back to the start makes it an alarm; dragging an alarm's end on gives it a length again.
   notification  the far end of the countdown arc: how long before the start the countdown begins (5 min or more).
                 Drag it all the way in to 0 to remove the notification. The handle only exists while there is one;
                 switch the notification back on in the event settings.
   Values snap to 5 minutes (Shift = 1 minute). The pointer only sets a goal: what is drawn eases toward it every
   frame, so the arc glides instead of jumping. Each drag is one Undo step. */
export const MIN_WINDOW = 5, MAX_WINDOW = 719;
const dragNode = (t) => labelNodes.find((x) => x.l.id === t.id);

function tailMove(e) {
  const t = tailDrag;
  if (!t || e.pointerId !== t.pid) return;
  const l = state.labels.find((x) => x.id === t.id);
  if (!l) { tailEnd(); return; }
  const a = t.ang(e);
  let d = a - t.prev;
  if (d > 180) d -= 360;
  if (d < -180) d += 360;
  t.prev = a;
  t.acc += d;
  t.x = e.clientX; t.y = e.clientY;
  const snap = e.shiftKey ? 1 : 5, dm = (t.acc / 360) * dialMin(), g = t.goal, end0 = t.start0 + t.dur0, prev = { ...g };
  let changed = false;
  if (t.kind === "dur") {
    const v = clamp(Math.round((t.dur0 + dm) / snap) * snap, l.minMinutes || 0, MAX_DUR);   // a pool session never gets shorter than its minimum
    if (v !== g.dur) { g.dur = v; changed = true; }
  } else if (t.kind === "start") {
    const s0 = clamp(Math.round((t.start0 + dm) / snap) * snap, end0 - MAX_DUR, end0 - (l.minMinutes || 0));   // the end stays put
    if (s0 !== g.start) { g.start = s0; g.dur = end0 - s0; changed = true; t.relayout = true; }
  } else {
    const raw = t.win0 - dm;                                                                  // the arc is behind the event
    const v = raw < MIN_WINDOW / 2 ? 0 : clamp(Math.round(raw / snap) * snap, MIN_WINDOW, MAX_WINDOW);   // all the way in = off
    if (v !== g.win) { g.win = v; changed = true; }
  }
  if (changed) {
    // the saved values follow the goal at once; only what is drawn is eased
    if (g.dur <= 0) l.alarm = true; else { l.alarm = false; l.durationMinutes = g.dur; }
    l.time = fmtHM(wrapDay(Math.round(g.start)));
    if (t.kind === "rem") {   // only the notification handle touches the notification: dragging the event's start or end never adds one
      if (g.win <= 0) { l.reminder = false; l.windowMin = t.win0; }   // dragged to 0: it is removed; turning it back on restores its old length
      else { l.reminder = true; l.windowMin = g.win; }
    }
    t.moved = true;
    relaneLive();   // the rings re-sort while the handle is still in your hand
  }
  t.shown = false;   // the tip text is refreshed on the next frame
}
// one animation frame of an active drag: ease what is drawn toward the goal, then redraw only this event
function tailStep(now) {
  const t = tailDrag;
  if (!t) return;
  t.raf = requestAnimationFrame(tailStep);
  const l = state.labels.find((x) => x.id === t.id), n = dragNode(t);
  if (!l || !n) return;
  const k = 1 - Math.exp(-Math.max(0, Math.min(64, now - t.last)) / 50);   // ~50 ms to cover most of the distance, whatever the frame rate
  t.last = now;
  let moving = false;
  for (const key of ["start", "dur", "win"]) {
    const diff = t.goal[key] - t.cur[key];
    if (Math.abs(diff) < 0.02) t.cur[key] = t.goal[key];
    else { t.cur[key] += diff * k; moving = true; }
  }
  if (t.relayout) {   // the start moved, so the pill and the agenda follow (once per snapped step, not per pixel)
    t.relayout = false;
    layoutLabels(); updatePastEventDim(clockNow()); syncTimeInput(l);
  }
  if (moving || !t.shown) renderGeom(n);
  if (!t.shown) {
    const name = l.name || "Event";
    dragTip.textContent = t.kind === "rem" ? (l.reminder ? `${name}  notification ${fmtLeft(l.windowMin)} before` : `${name}  no notification`)
      : l.alarm ? `${name}  ${fmt12(l.time)} · alarm` : `${name}  ${eventTimeText(l)} · ${fmtLeft(l.durationMinutes)}`;
    dragTip.style.setProperty("--c", eventColor(l));
    dragTip.hidden = false;
    t.shown = true;
  }
  dragTip.style.left = t.x + "px";
  dragTip.style.top = t.y + "px";
}
function tailEnd(e) {
  const t = tailDrag;
  if (!t || (e && e.pointerId !== undefined && e.pointerId !== t.pid)) return;
  setTailDrag(null);
  cancelAnimationFrame(t.raf);
  if (t.el) t.el.classList.remove("active");
  removeEventListener("pointermove", tailMove);
  removeEventListener("pointerup", tailEnd);
  removeEventListener("pointercancel", tailEnd);
  document.body.classList.remove("dragging");
  dragTip.hidden = true;
  const l = state.labels.find((x) => x.id === t.id);
  if (!l || !t.moved) {
    const n = labelNodes.find((x) => x.l.id === t.id);
    if (n) { renderGeom(n); if (e && e.pointerType && e.pointerType !== "mouse") revealCtl(t.el && t.el.closest(".ctl")); }
    return;
  }
  ensureEventPlace(l); eventsChanged(); syncTimeInput(l); syncNotifInput(l);
  const what = t.kind === "rem" ? (l.reminder ? `notification ${fmtLeft(l.windowMin)}` : "no notification") : l.alarm ? "alarm" : `${fmtLeft(l.durationMinutes)} long`;
  pushUndo(`${l.name || "Event"}: ${what}`, () => {
    const c = state.labels.find((x) => x.id === t.id);
    if (!c) return;
    updateEvent(c.id, t.before);
    syncTimeInput(c); syncNotifInput(c);
  });
}

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  onLayers("pointerdown", (e) => {
    const hit = e.target.closest && e.target.closest("[data-tail]");
    if (!hit || e.button > 0 || tailDrag || drag || !isActiveKind("event")) return;   // events can only be moved in Event mode
    const n = nodeOf(hit);
    if (!n) return;
    const l = n.l, kind = hit.dataset.tail;
    if (kind === "rem" && !l.reminder) return;   // no notification, nothing to extend
    e.preventDefault(); e.stopPropagation();
    const rc = clockEl.getBoundingClientRect();
    const cx = rc.left + rc.width / 2, cy = rc.top + rc.height / 2;
    const ang = (ev) => (Math.atan2(ev.clientX - cx, -(ev.clientY - cy)) * 180) / Math.PI;
    const start0 = toMin(l.time), dur0 = l.alarm ? 0 : Math.min(l.durationMinutes, MAX_DUR), win0 = l.windowMin;
    setTailDrag({
      id: l.id, kind, ang, prev: ang(e), acc: 0, pid: e.pointerId, moved: false, relayout: false, shown: false,
      start0, dur0, win0,
      goal: { start: start0, dur: dur0, win: win0 },
      cur: { start: start0, dur: dur0, win: win0 },
      x: e.clientX, y: e.clientY, last: performance.now(), raf: 0,
      before: { time: l.time, durationMinutes: l.durationMinutes, alarm: l.alarm, windowMin: l.windowMin, reminder: l.reminder },
    });
    try { hit.setPointerCapture(e.pointerId); } catch {}
    tailDrag.el = hit.closest(".tail");
    if (tailDrag.el) tailDrag.el.classList.add("active");
    document.body.classList.add("dragging");
    addEventListener("pointermove", tailMove);
    addEventListener("pointerup", tailEnd);
    addEventListener("pointercancel", tailEnd);
    tailDrag.raf = requestAnimationFrame(tailStep);
  });
}
