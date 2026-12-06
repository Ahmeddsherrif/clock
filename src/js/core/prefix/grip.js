/* The grip between the two boxes: drag = resize the prefix box (all rows at once), click = fold / unfold it to the left, double-click = reset.
   The width and the fold are remembered on this device. Installed once, with document-level listeners. */
const PW_MIN = 56;
const store = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, String(v)); } catch {} };
const load = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
function setPfxWidth(w) {
  const r = document.documentElement;
  if (w == null) { r.classList.remove("pfxSized"); r.style.removeProperty("--pfx-w"); store("clock.pfxW", null); return; }
  w = Math.max(PW_MIN, Math.round(w)); r.classList.add("pfxSized"); r.style.setProperty("--pfx-w", w + "px"); store("clock.pfxW", w);
}
function setPfxFold(on) { document.documentElement.classList.toggle("pfxFolded", !!on); store("clock.pfxFold", on ? 1 : null); }
export function installPrefixGrip() {
  const w0 = Number(load("clock.pfxW")); if (w0 >= PW_MIN) setPfxWidth(w0);
  if (load("clock.pfxFold")) setPfxFold(true);
  let g = null;   // the drag in progress: { x, w, max, moved }
  document.addEventListener("pointerdown", (e) => {
    const grip = e.target.closest && e.target.closest(".pfxGrip"); if (!grip || (e.button || 0) !== 0) return;
    const row = grip.parentElement, pre = row.querySelector(".pfxIn");
    e.preventDefault(); e.stopPropagation(); grip.setPointerCapture(e.pointerId);   // stopPropagation: a pill under it must not start dragging round the clock
    const folded = document.documentElement.classList.contains("pfxFolded");
    g = { grip, x: e.clientX, w: folded ? 0 : pre.offsetWidth || 110, max: Math.max(PW_MIN, row.clientWidth - 60), moved: false };
  }, true);   // capture: runs before the pill's own handlers
  // pressing the grip must not take focus away from the box being edited (that would end an in-place rename)
  document.addEventListener("mousedown", (e) => { if (e.target.closest && e.target.closest(".pfxGrip")) { e.preventDefault(); e.stopPropagation(); } }, true);
  document.addEventListener("pointermove", (e) => {
    if (!g) return;
    const dx = e.clientX - g.x;
    if (!g.moved && Math.abs(dx) < 4) return;
    g.moved = true;
    const w = g.w + dx;   // dragged all the way left: the prefix box hides completely; dragged back out it returns
    if (w < PW_MIN / 2) { setPfxFold(true); return; }
    setPfxFold(false);
    setPfxWidth(Math.min(g.max, w));
  });
  const end = () => { if (!g) return; const { moved } = g; g = null; if (!moved) setPfxFold(!document.documentElement.classList.contains("pfxFolded")); };
  document.addEventListener("pointerup", end); document.addEventListener("pointercancel", () => { g = null; });
  document.addEventListener("dblclick", (e) => { if (e.target.closest && e.target.closest(".pfxGrip")) { setPfxFold(false); setPfxWidth(null); } });
  document.addEventListener("keydown", (e) => {
    const grip = e.target.closest && e.target.closest(".pfxGrip"); if (!grip) return;
    const pre = grip.parentElement.querySelector(".pfxIn"), k = e.key;
    if (k === "Enter" || k === " ") setPfxFold(!document.documentElement.classList.contains("pfxFolded"));
    else if (k === "ArrowLeft" || k === "ArrowRight") { setPfxFold(false); setPfxWidth((pre.offsetWidth || 110) + (k === "ArrowRight" ? 12 : -12)); }
    else return;
    e.preventDefault(); e.stopPropagation();
  });
}
