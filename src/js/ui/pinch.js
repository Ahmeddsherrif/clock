/* Two-finger pinch on a scrolling area: calls onStep(+1 | -1, centreY) each time the fingers have spread / closed enough.
   The page itself never zooms (touch.css), so each window handles its own pinch; one finger keeps scrolling normally. */
export function onPinch(el, onStep, ignore, onScale) {   // onScale(ratio, centreY), if given, replaces the steps: called continuously with the change since the last move   // ignore(): true while a pen is writing, so a resting hand never zooms
  let base = 0;
  const fingers = (e) => [...e.touches].filter((t) => t.touchType !== "stylus");   // the Apple Pencil also shows up as a touch: it is not a finger
  const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
  el.addEventListener("touchstart", (e) => { const f = fingers(e); base = f.length === 2 && !(ignore && ignore()) ? dist(f) : 0; }, { passive: true });
  el.addEventListener("touchmove", (e) => {
    const f = fingers(e);
    if (f.length !== 2 || (ignore && ignore())) { base = 0; return; }
    e.preventDefault();                       // two fingers zoom, they do not scroll
    if (!base) { base = dist(f); return; }
    const r = dist(f) / base;
    if (onScale) { base = dist(f); if (r !== 1) onScale(r, (f[0].clientY + f[1].clientY) / 2); return; }
    if (r > 1.3 || r < 0.77) { base = dist(f); onStep(r > 1 ? 1 : -1, (f[0].clientY + f[1].clientY) / 2); }
  }, { passive: false });
  ["touchend", "touchcancel"].forEach((t) => el.addEventListener(t, (e) => { if (fingers(e).length < 2) base = 0; }, { passive: true }));
}
