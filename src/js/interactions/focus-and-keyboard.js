import { isActiveKind } from "../shared/kinds.js";
import { subscribe } from "../store/bus.js";
import { nudgeEvent } from "../store/events.js";
import { toMin, fmtHM, wrapDay } from "../domain/time.js";
import { $$ } from "../core/constants.js";
import { save } from "../sync/persistence.js";
import { labelNodes, gLabels, gCtl, focusN, setFocusN, arcsEl, marksEl } from "../dial/face.js";
import { clockNow } from "../schedule/day-view.js";
import { updatePastEventDim } from "../events/live-status.js";
import { tailDrag } from "../dial/arc-handles.js";
import { layoutLabels } from "../dial/leader-lines.js";
import { drag, beginMoveDrag, dragMove, arcDragEnd, syncTimeInput } from "./drag-event.js";
import { openLabelEditor } from "./handle-buttons.js";
import { agList, agRefs } from "../sidebar/readout-and-panel.js";
import { buildAgenda } from "../sidebar/agenda-list.js";
import { renderLabelList } from "../windows/events-list.js";

// the arcs and the heads/buttons live in two layers; both are searched the same way
export const nodeOf = (el) => labelNodes.find((x) => x.g.contains(el) || x.c.contains(el));
export const onLayers = (type, fn) => { gLabels.addEventListener(type, fn); gCtl.addEventListener(type, fn); };

/* Hover focus: pointing at an event - its pill, arc, head, hover button or row in the list - lights that event up and steps the
   rest back, so a dial full of events stays readable. It follows the pointer and lets go as soon as it leaves. */
function setFocus(n) {
  if (n === focusN) return;
  if (focusN) {
    for (const x of [focusN.g, focusN.c, focusN.pill]) x.classList.remove("focus");
    // pills-on-hover: keep the pill up for a moment so the pointer can travel from the arc to it
    if (document.body.classList.contains("pillsHover") && focusN !== n) {
      const old = focusN, parts = [old.g, old.pill];
      parts.forEach((x) => x.classList.add("peek"));
      clearTimeout(old._peekT);
      old._peekT = setTimeout(() => parts.forEach((x) => x.classList.remove("peek")), 450);
    }
  }
  setFocusN(n || null);
  if (focusN) { clearTimeout(focusN._peekT); [focusN.g, focusN.pill].forEach((x) => x.classList.remove("peek")); }
  if (focusN) for (const x of [focusN.g, focusN.c, focusN.pill]) x.classList.add("focus");
  arcsEl.classList.toggle("focusing", !!focusN);
  marksEl.classList.toggle("focusing", !!focusN);
  $$(".ag", agList).forEach((li) => li.classList.toggle("focus", !!focusN && agRefs.some((r) => r.li === li && r.l.id === focusN.l.id)));
}

/** The dial is not rebuilt, so the nudged event keeps the keyboard focus. */
function showNudge() {
  layoutLabels(); updatePastEventDim(clockNow()); buildAgenda(); renderLabelList();
}

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  subscribe("event-nudged", showNudge);
  onLayers("pointerdown", (e) => {
    const hit = e.target.closest && e.target.closest("[data-move]");
    if (!hit || e.button > 0 || drag || tailDrag || !isActiveKind("event")) return;   // events can only be moved in Event mode
    const n = nodeOf(hit);
    if (!n) return;
    e.preventDefault(); e.stopPropagation();
    beginMoveDrag(n, e, hit, true);
    addEventListener("pointermove", dragMove);
    addEventListener("pointerup", arcDragEnd);
    addEventListener("pointercancel", arcDragEnd);
  });
  document.addEventListener("pointerover", (e) => {
    if (drag || tailDrag) return;   // while dragging, the event in hand stays the focus
    const t = e.target, q = t && t.closest ? t : null;
    let n = null;
    if (q) {
      const m = q.closest(".mark"), li = q.closest(".ag"), part = q.closest("[data-move], [data-tail], .ctl, .cbtn");
      if (m) n = labelNodes.find((x) => x.pill === m);
      else if (part) n = nodeOf(part);
      else if (li) { const r = agRefs.find((x) => x.li === li); n = r && labelNodes.find((x) => x.l.id === r.l.id); }
    }
    setFocus(n);
  });
  document.documentElement.addEventListener("pointerleave", () => setFocus(null));

  // keyboard: arrows nudge the focused label (Shift = 1 min)
  marksEl.addEventListener("keydown", (e) => {
    const pill = e.target.closest(".mark");
    const n = pill && labelNodes.find((x) => x.pill === pill);
    if (!n || e.target.closest(".ren, .renGear")) return;
    let dir = 0;
    if (e.key === "ArrowRight" || e.key === "ArrowUp") dir = 1;
    else if (e.key === "ArrowLeft" || e.key === "ArrowDown") dir = -1;
    else if (e.key === "Enter") { openLabelEditor(n.l.id); return; }
    else return;
    e.preventDefault();
    const before = n.l.time;
    const step = e.shiftKey ? 1 : 5, m = wrapDay(toMin(before) + dir * step);
    const reached = fmtHM(m);
    if (reached === before) return;
    nudgeEvent(n.l.id, reached);
    syncTimeInput(n.l);
  });
}
