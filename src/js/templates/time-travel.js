import { fmt12, wrapDay } from "../domain/time.js";
import { hourEl, clockEl } from "../dial/face.js";
import { dialMin } from "../dial/angles.js";
import { setEditingTpl } from "./design-state.js";
import { editingTpl, previewing, scrubMin, setScrubMin, scrubDrag, setScrubDrag, setScrubDirty } from "../schedule/day-view.js";
import { refreshUI } from "../settings/refresh-ui.js";
import { scrubTimeEl, scrubResetBtn, tplBarPick } from "./day-instances.js";
import { state } from "../store/data.js";

/* ---- time travel while designing: drag the hour hand ---- */
export function syncScrubUI() {
  const on = previewing(), txt = fmt12(scrubMin);
  if (scrubTimeEl) scrubTimeEl.textContent = txt;
  if (scrubResetBtn) scrubResetBtn.disabled = scrubMin === 0;
  if (on) {
    hourEl.tabIndex = 0;
    hourEl.setAttribute("role", "slider");
    hourEl.setAttribute("aria-label", "Preview time of day: drag, or use the arrow keys");
    hourEl.setAttribute("aria-valuemin", "0"); hourEl.setAttribute("aria-valuemax", "1440");
    hourEl.setAttribute("aria-valuenow", String(scrubMin)); hourEl.setAttribute("aria-valuetext", txt);
  } else {
    ["tabindex", "role", "aria-label", "aria-valuemin", "aria-valuemax", "aria-valuenow", "aria-valuetext"].forEach((a) => hourEl.removeAttribute(a));
    setScrubDrag(null); document.body.classList.remove("scrubbing");
  }
}
function setScrub(m) {
  m = wrapDay(Math.round(m));   // no stop at midnight: the arm goes round and round
  if (m === scrubMin) return;
  setScrubMin(m); setScrubDirty(true);
  syncScrubUI();
}
const endScrub = (e) => {
  if (!scrubDrag) return;
  setScrubDrag(null);
  document.body.classList.remove("scrubbing");
  try { hourEl.releasePointerCapture(e.pointerId); } catch {}
  e.stopPropagation();
};

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  hourEl.addEventListener("pointerdown", (e) => {
    if (!previewing() || e.button > 0) return;
    e.preventDefault(); e.stopPropagation();
    const rc = clockEl.getBoundingClientRect();
    const cx = rc.left + rc.width / 2, cy = rc.top + rc.height / 2;
    const ang = (ev) => (Math.atan2(ev.clientX - cx, -(ev.clientY - cy)) * 180) / Math.PI;
    setScrubDrag({ ang, prev: ang(e), acc: 0, start: scrubMin });
    try { hourEl.setPointerCapture(e.pointerId); } catch {}
    document.body.classList.add("scrubbing");
  });
  hourEl.addEventListener("pointermove", (e) => {
    if (!scrubDrag) return;
    const a = scrubDrag.ang(e);
    let d = a - scrubDrag.prev;
    if (d > 180) d -= 360;
    if (d < -180) d += 360;
    scrubDrag.prev = a; scrubDrag.acc += d;   // turns add up, so the hand can pass 12 and carry on from AM into PM
    setScrub(scrubDrag.start + (scrubDrag.acc / 360) * dialMin());
  });
  hourEl.addEventListener("pointerup", endScrub);
  hourEl.addEventListener("pointercancel", endScrub);
  hourEl.addEventListener("keydown", (e) => {
    if (!previewing()) return;
    const step = e.shiftKey ? 1 : 5;
    const to = { ArrowRight: scrubMin + step, ArrowUp: scrubMin + step, ArrowLeft: scrubMin - step, ArrowDown: scrubMin - step,
      PageUp: scrubMin + 60, PageDown: scrubMin - 60, Home: 0, End: 1439 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    setScrub(to);
  });
  if (scrubResetBtn) scrubResetBtn.addEventListener("click", () => setScrub(0));
  tplBarPick.addEventListener("change", () => { if (state.templates.some((t) => t.id === tplBarPick.value)) { setEditingTpl(tplBarPick.value); refreshUI(); } });
}
