import { detachEvent } from "../unscheduled/cards-model.js";
import { isPlaceMode } from "../ui/add-mode.js";
import { eventsChanged, moveEvent, ensureEventPlace } from "../store/events.js";
import { fmt12, toMin, fmtHM } from "../domain/time.js";
import { $ } from "../core/constants.js";
import { eventColor } from "../state/load-and-backups.js";
import { save } from "../sync/persistence.js";
import { marksEl, labelNodes, clockEl } from "../dial/face.js";
import { dialMin } from "../dial/angles.js";
import { clockNow } from "../schedule/day-view.js";
import { updatePastEventDim } from "../events/live-status.js";
import { layerPri, LANE_TOP, OUTER_R } from "../dial/lanes.js";
import { buildFace } from "../dial/build-face.js";
import { layoutLabels } from "../dial/leader-lines.js";
import { arcTapReveal } from "./handle-buttons.js";
import { startPillRename } from "../events/inline-rename.js";
import { pushUndo } from "../components/undo-bar.js";
import { eventSettingsId, eventSettings, eventSettingsBody, lwBody } from "../windows/window-state.js";
import { renderLabelList } from "../windows/events-list.js";
import { deleteEvent, openEventSettings } from "../events/event-settings.js";
import { hideEventMenu, showEventMenu } from "../events/context-menu.js";
import { state } from "../store/data.js";

export const syncTimeInput = (l) => {
  if (eventSettingsId === l.id && !eventSettings.hidden) {
    const inp = $("[data-f=time]", eventSettingsBody);
    if (inp) inp.value = l.time;
  }
  const t = $(`.lrow[data-id="${l.id}"] .t`, lwBody); if (t) t.textContent = fmt12(l.time);
};

// keep the open event-settings form in step with a notification changed by dragging
export const syncNotifInput = (l) => {
  if (eventSettingsId !== l.id || eventSettings.hidden) return;
  const r = $("[data-f=reminder]", eventSettingsBody), w = $("[data-f=windowMin]", eventSettingsBody), row = $("[data-win]", eventSettingsBody);
  if (r) r.checked = l.reminder;
  if (w) w.value = l.windowMin;
  if (row) row.style.display = l.reminder ? "" : "none";
};
export let dragTip;
export let drag = null, cardDrag = null; // cardDrag: an unscheduled card being dragged (see "Unscheduled events")
/* Dragging an arc reads the pointer two ways at once:
     round the dial          - the time
     across the ring of ticks - AM <-> PM: inside it is the half kept inside the clock, outside it the other one
     in or out on one side    - the place in the stack, ring by ring
   The two edges differ, so a pointer resting on the ticks never flickers between the halves. */
const RIM_IN = 47, RIM_OUT = 50;   // dial units: back inside below the first, outside beyond the second
const RING_STEP = 4.2, DEAD = 2.4; // how far to pull for the next ring, and the wobble a plain time drag may have
function restack(r) {
  const same = drag.out === drag.out0, id = drag.n.l.id;
  let slot = "";
  if (!same || Math.abs(r - drag.rad0) > DEAD) {
    // rings count away from the ticks: outward outside the clock, toward the centre inside it
    const from = same ? drag.rad0 : drag.out ? OUTER_R : LANE_TOP;
    const pull = drag.out ? r - from : from - r;
    slot = `${drag.out}${Math.max(0, (same ? drag.lanes.get(id) : 0) + Math.round(pull / RING_STEP))}`;
  }
  if (slot === drag.slot) return false;
  drag.slot = slot; drag.restacked = true;
  layerPri.clear();
  if (!slot) drag.pris.forEach((v, k) => layerPri.set(k, v));
  else {
    drag.lanes.forEach((lane, k) => layerPri.set(k, -2 * lane));
    layerPri.set(id, 1 - 2 * Number(slot.replace(/\D/g, "")));
  }
  return true;
}
// start moving an event around the dial (grabbed by its pill, or by its arc: `fromArc`)
export function beginMoveDrag(n, e, captureEl, fromArc = false) {
  const rc = clockEl.getBoundingClientRect();
  const cx = rc.left + rc.width / 2, cy = rc.top + rc.height / 2;
  const ang = (ev) => (Math.atan2(ev.clientX - cx, -(ev.clientY - cy)) * 180) / Math.PI;
  const rad = (ev) => (Math.hypot(ev.clientX - cx, ev.clientY - cy) / (rc.width / 2)) * 50;   // distance from the centre, in dial units
  drag = { x0: e.clientX, y0: e.clientY, slop: e.pointerType === "touch" ? 8 : 4, started: fromArc, tgt: e.target, n, ang, rad, rad0: rad(e), out0: rad(e) > RIM_IN, out: rad(e) > RIM_IN, pris: new Map(layerPri), lanes: new Map(labelNodes.map((x) => [x.l.id, x.lane || 0])), slot: "", prev: ang(e), acc: 0, startMin: toMin(n.l.time), before: n.l.time, moved: false, fromArc, hit: captureEl };
  if (!fromArc && e.pointerType === "touch") drag.lp = setTimeout(() => {   // held without moving: the actions menu
    if (drag && drag.n === n && !drag.moved) { drag.longPressed = true; showEventMenu(e.clientX, e.clientY, n.l.id, () => startPillRename(n), n.pill, true); }
  }, 550);
  try { captureEl.setPointerCapture(e.pointerId); } catch {}
  n.pill.classList.add("drag");
  document.body.classList.add("dragging");
}
/* Dragging an event's pill or its arc changes the time. Pills are never placed by hand: they are laid out automatically. */
export const dragMove = (e) => {
  if (!drag) return;
  if (!drag.started) {
    if (Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < drag.slop) return;
    drag.started = true;
    clearTimeout(drag.lp);
  }
  const l = drag.n.l;
  const a = drag.ang(e);   // a pill and an arc are dragged the same way: round the dial
  let d = a - drag.prev;
  if (d > 180) d -= 360;
  if (d < -180) d += 360;
  drag.prev = a;
  drag.acc += d;
  const r = drag.rad(e), halves = !state.display.dial24;
  if (halves) drag.out = drag.out ? r >= RIM_IN : r > RIM_OUT;
  const snap = e.shiftKey ? 1 : 5;
  let m = Math.round((drag.startMin + (drag.acc / 360) * dialMin()) / snap) * snap;
  m = ((m % 1440) + 1440) % 1440;
  if (halves) {   // the side the pointer is on decides AM or PM, however far round it has been turned
    const pm = (drag.startMin >= 720) !== (drag.out !== drag.out0);
    m = (m % 720) + (pm ? 720 : 0);
  }
  const t = fmtHM(m), retimed = t !== l.time, bumped = false;   // free movement: an arc may be dragged anywhere round the clock, over other arcs too
  if (bumped) drag.moved = true;
  if (retimed) {
    drag.moved = true;
    l.time = t;
  }
  if (restack(r) || retimed || bumped) {
    layoutLabels();
    updatePastEventDim(clockNow());
    syncTimeInput(l);
  }
  dragTip.textContent = `${drag.n.l.name || "Event"}  ${fmt12(t)}`;
  dragTip.style.setProperty("--c", eventColor(drag.n.l));
  dragTip.style.left = e.clientX + "px";
  dragTip.style.top = e.clientY + "px";
  dragTip.hidden = false;
};
export let lastTap = { t: 0, x: 0, y: 0, id: "" };
const endDrag = (e) => {
  if (!drag) return;
  const { n, before, moved, restacked, fromArc, hit, tgt, lp, longPressed } = drag, pushed = drag.pushed || [];
  clearTimeout(lp);
  n.pill.classList.remove("drag");
  document.body.classList.remove("dragging");
  dragTip.hidden = true;
  drag = null;
  if (moved) {
    ensureEventPlace(n.l); eventsChanged();   // the drag moved it already
    const what = `Moved ${n.l.name || "event"} to ${fmt12(n.l.time)}${pushed.length ? ` (pushed ${new Set(pushed.map((x) => x[0])).size})` : ""}`;
    pushUndo(what, () => {
      if (!state.labels.includes(n.l)) return;
      pushed.slice().reverse().forEach(([q, t]) => { if (state.labels.includes(q)) moveEvent(q.id, t); });
      moveEvent(n.l.id, before); syncTimeInput(n.l);
    });
  } else if (e.type === "pointerup" && fromArc && !restacked) {
    arcTapReveal(e, hit && hit.closest && hit.closest(".ctl"));
  } else if (e.type === "pointerup" && !fromArc && !longPressed) {
    // double-click / double-tap on a pill: on the name it renames, anywhere else it opens the event's settings
    const now = performance.now();
    if (lastTap.id === n.l.id && now - lastTap.t < 400) {
      lastTap.t = 0;
      if (tgt && tgt.closest && tgt.closest("span")) startPillRename(n); else openEventSettings(n.l.id, n.pill);
    }
    else lastTap = { t: now, x: e.clientX, y: e.clientY, id: n.l.id };
  }
};
export const arcDragEnd = (e) => {
  removeEventListener("pointermove", dragMove);
  removeEventListener("pointerup", arcDragEnd);
  removeEventListener("pointercancel", arcDragEnd);
  endDrag(e);
};
export function setCardDrag(value) { return (cardDrag = value); }
export function setLastTap(value) { return (lastTap = value); }

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  /* ---- drag a label around the dial ---- */
  dragTip = $("#dragTip");
  marksEl.addEventListener("pointerdown", (e) => {
    if (isPlaceMode()) return;   // events can only be moved in Event mode
    const pill = e.target.closest(".mark");
    const n = pill && labelNodes.find((x) => x.pill === pill);
    if (!n || e.button > 0 || e.target.closest(".ren, .renGear")) return;
    if (e.target.closest(".chipX")) { e.stopPropagation(); return; }   // the little x deletes: it never starts a drag
    e.preventDefault();
    beginMoveDrag(n, e, pill);
  });
  marksEl.addEventListener("click", (e) => { const x = e.target.closest(".chipX"); if (x && x.dataset.id) { e.stopPropagation(); hideEventMenu(); if (x.classList.contains("chipU")) detachEvent(x.dataset.id); else deleteEvent(x.dataset.id); } });
  marksEl.addEventListener("pointermove", dragMove);
  marksEl.addEventListener("pointerup", endDrag);
  marksEl.addEventListener("pointercancel", endDrag);
}
