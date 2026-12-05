/* Two-finger pinch on a scrolling area: calls onStep(+1 | -1, centreY) each time the fingers have spread / closed enough.
   The page itself never zooms (touch.css), so each window handles its own pinch; one finger keeps scrolling normally. */
export function onPinch(el, onStep) {
  let base = 0;
  const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  el.addEventListener("touchstart", (e) => { base = e.touches.length === 2 ? dist(e.touches) : 0; }, { passive: true });
  el.addEventListener("touchmove", (e) => {
    if (e.touches.length !== 2) return;
    e.preventDefault();                       // two fingers zoom, they do not scroll
    if (!base) { base = dist(e.touches); return; }
    const r = dist(e.touches) / base;
    if (r > 1.3 || r < 0.77) { base = dist(e.touches); onStep(r > 1 ? 1 : -1, (e.touches[0].clientY + e.touches[1].clientY) / 2); }
  }, { passive: false });
  ["touchend", "touchcancel"].forEach((t) => el.addEventListener(t, (e) => { if (e.touches.length < 2) base = 0; }, { passive: true }));
}
