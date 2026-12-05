import { eventsChanged, moveEvent } from "../store/events.js";
import { fmt12, toMin, fmtHM } from "../domain/time.js";
import { $ } from "../core/constants.js";
import { eventColor } from "../state/load-and-backups.js";
import { save } from "../sync/persistence.js";
import { marksEl, labelNodes, clockEl } from "../dial/face.js";
import { dialMin } from "../dial/angles.js";
import { clockNow } from "../schedule/day-view.js";
import { updatePastEventDim } from "../events/live-status.js";
import { layerPri, priOf, relaneLive } from "../dial/lanes.js";
import { buildFace } from "../dial/build-face.js";
import { layoutLabels } from "../dial/leader-lines.js";
import { setPillPos, applyPillPos, savePillPos } from "../dial/pill-layout.js";
import { arcTapReveal } from "./handle-buttons.js";
import { startPillRename } from "../events/inline-rename.js";
import { pushUndo } from "../components/undo-bar.js";
import { eventSettingsId, eventSettings, eventSettingsBody, lwBody } from "../windows/window-state.js";
import { renderLabelList } from "../windows/events-list.js";
import { deleteEvent, openEventSettings } from "../events/event-settings.js";
import { hideEventMenu, showEventMenu } from "../events/context-menu.js";
import { state } from "../store/data.js";
import { openEventTimePop, openEventCatPop } from "../unscheduled/popups.js";
import { detachEvent } from "../unscheduled/cards-model.js";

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
// start moving an event around the dial (grabbed by its pill, or by its arc: `fromArc`)
export function beginMoveDrag(n, e, captureEl, fromArc = false, pillMode = false) {
  const rc = clockEl.getBoundingClientRect();
  const cx = rc.left + rc.width / 2, cy = rc.top + rc.height / 2;
  const ang = (ev) => (Math.atan2(ev.clientX - cx, -(ev.clientY - cy)) * 180) / Math.PI;
  const rad = (ev) => (Math.hypot(ev.clientX - cx, ev.clientY - cy) / (rc.width / 2)) * 50;   // distance from the centre, in dial units
  drag = { tgt: e.target, n, ang, rad, rad0: rad(e), pri0: layerPri.get(n.l.id), layer: 0, prev: ang(e), acc: 0, startMin: toMin(n.l.time), before: n.l.time, moved: false, fromArc, hit: captureEl };
  if (pillMode) {   // a pill only moves itself: the event's time never changes
    const W = clockEl.clientWidth;
    drag.pillMode = { x0: e.clientX, y0: e.clientY, W, left0: (parseFloat(n.pill.style.left) / 100) * W || 0, top0: (parseFloat(n.pill.style.top) / 100) * W || 0 };
  }
  if (!fromArc && e.pointerType === "touch") drag.lp = setTimeout(() => {   // held without moving: the actions menu
    if (drag && drag.n === n && !drag.moved) { drag.longPressed = true; showEventMenu(e.clientX, e.clientY, n.l.id, () => startPillRename(n), n.pill, true); }
  }, 550);
  try { captureEl.setPointerCapture(e.pointerId); } catch {}
  n.pill.classList.add("drag");
  document.body.classList.add("dragging");
}
export const dragMove = (e) => {
  if (!drag) return;
  if (drag.pillMode) {
    const p = drag.pillMode, dx = e.clientX - p.x0, dy = e.clientY - p.y0;
    if (!drag.moved && Math.hypot(dx, dy) < 4) return;
    drag.moved = true; clearTimeout(drag.lp);
    const rc = clockEl.getBoundingClientRect(), pw = drag.n.pill.offsetWidth, ph = drag.n.pill.offsetHeight;
    const left = Math.max(8 - rc.left, Math.min(innerWidth - 8 - pw - rc.left, p.left0 + dx));
    const top = Math.max(8 - rc.top, Math.min(innerHeight - 8 - ph - rc.top, p.top0 + dy));
    setPillPos(drag.n.l.id, { x: Math.round((left / p.W) * 1e4) / 100, y: Math.round((top / p.W) * 1e4) / 100 });
    applyPillPos(drag.n);
    return;
  }
  const a = drag.ang(e);
  let d = a - drag.prev;
  if (d > 180) d -= 360;
  if (d < -180) d += 360;
  drag.prev = a;
  drag.acc += d;
  const snap = e.shiftKey ? 1 : 5;
  let m = Math.round((drag.startMin + (drag.acc / 360) * dialMin()) / snap) * snap;
  m = ((m % 1440) + 1440) % 1440;   // the turns add up, so dragging past 12 carries on from AM into PM (and back)
  const t = fmtHM(m);
  if (t !== drag.n.l.time) {
    drag.n.l.time = t;
    drag.moved = true;
    layoutLabels();
    updatePastEventDim(clockNow());
    syncTimeInput(drag.n.l);
  }
  if (drag.fromArc) {
    // pulled outward: in front of whatever it overlaps; pushed inward: behind it; back near where you grabbed it: as it was
    const dr = drag.rad(e) - drag.rad0, layer = dr > 2.4 ? 1 : dr < -2.4 ? -1 : 0;
    if (layer !== drag.layer) {
      drag.layer = layer;
      const others = labelNodes.filter((x) => x !== drag.n).map(priOf);
      if (layer > 0) layerPri.set(drag.n.l.id, Math.max(0, ...others) + 1);
      else if (layer < 0) layerPri.set(drag.n.l.id, Math.min(0, ...others) - 1);
      else if (drag.pri0 === undefined) layerPri.delete(drag.n.l.id); else layerPri.set(drag.n.l.id, drag.pri0);
      relaneLive();
    }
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
  const { n, before, moved, fromArc, hit, tgt, lp, longPressed, pillMode } = drag;
  clearTimeout(lp);
  n.pill.classList.remove("drag");
  document.body.classList.remove("dragging");
  dragTip.hidden = true;
  drag = null;
  if (pillMode && moved) { savePillPos(); return; }
  if (moved) {
    eventsChanged();   // the drag moved it already
    pushUndo(`Moved ${n.l.name || "event"} to ${fmt12(n.l.time)}`, () => {
      if (!state.labels.includes(n.l)) return;
      moveEvent(n.l.id, before); syncTimeInput(n.l);
    });
  } else if (e.type === "pointerup" && fromArc) {
    arcTapReveal(e, hit && hit.closest && hit.closest(".ctl"));
  } else if (e.type === "pointerup" && !fromArc && !longPressed) {
    // double-click / double-tap on a pill: on the name it renames, anywhere else it opens the event's settings
    const now = performance.now();
    if (lastTap.id === n.l.id && now - lastTap.t < 400) {
      lastTap.t = 0;
      if (tgt && tgt.closest && tgt.closest("span")) startPillRename(n); else openEventTimePop(n.l, n.pill);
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
    const pill = e.target.closest(".mark");
    const n = pill && labelNodes.find((x) => x.pill === pill);
    if (!n || e.button > 0 || e.target.closest(".ren, .renGear")) return;
    if (e.target.closest(".chipX, .fcAct")) { e.stopPropagation(); return; }   // the little x deletes: it never starts a drag
    e.preventDefault();
    beginMoveDrag(n, e, pill, false, true);
  });
  marksEl.addEventListener("click", (e) => {
    const b = e.target.closest(".fcAct .fcBtn");
    if (!b) return;
    const bar = b.closest(".fcAct"), l = state.labels.find((x) => x.id === bar.dataset.id);
    if (!l) return;
    e.stopPropagation();
    if (b.dataset.a === "time") openEventTimePop(l, b.closest(".mark"));
    else if (b.dataset.a === "cat") openEventCatPop(l, b.closest(".mark"));
    else detachEvent(l.id);
  });
  marksEl.addEventListener("click", (e) => { const x = e.target.closest(".chipX"); if (x && x.dataset.id) { e.stopPropagation(); hideEventMenu(); deleteEvent(x.dataset.id); } });
  marksEl.addEventListener("pointermove", dragMove);
  marksEl.addEventListener("pointerup", endDrag);
  marksEl.addEventListener("pointercancel", endDrag);
}
