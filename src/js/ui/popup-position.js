/* Where a pop-up goes: always fully inside the window (8px from the edges), so it is never half cut off. */
const MARGIN = 8;
/** x of a box `w` wide that should start at `x`, kept inside the window */
export const clampLeft = (x, w) => Math.max(MARGIN, Math.min(innerWidth - w - MARGIN, x));
/** y of a box `h` high that should start at `y`, kept inside the window */
export const clampTop = (y, h) => Math.max(MARGIN, Math.min(innerHeight - h - MARGIN, y));
/** put `el` (already visible, so it has a size) at x, y, inside the window */
export function placeAt(el, x, y) { el.style.left = `${clampLeft(x, el.offsetWidth)}px`; el.style.top = `${clampTop(y, el.offsetHeight)}px`; }
/** put `el` beside `anchor`: to its right when that fits, else to its left, centred on it vertically
    (no anchor, or one that is gone: the middle of the window) */
export function placeBeside(el, anchor, gap = 12) {
  const r = anchor && anchor.isConnected ? anchor.getBoundingClientRect() : { left: innerWidth / 2, right: innerWidth / 2, top: innerHeight / 2, height: 0 };
  const w = el.offsetWidth, h = el.offsetHeight;
  placeAt(el, r.right + gap + w <= innerWidth - MARGIN ? r.right + gap : r.left - gap - w, r.top + r.height / 2 - h / 2);
}
/** put `el` (visible) beside a point, e.g. the pointer: to its right when that fits, else its left, centred on it vertically, never under it */
export function placeBesidePoint(el, x, y, gap = 12) {
  const w = el.offsetWidth, h = el.offsetHeight;
  el.style.left = Math.max(MARGIN, x + gap + w > innerWidth - MARGIN ? x - gap - w : x + gap) + "px";
  el.style.top = Math.min(Math.max(MARGIN, y - h / 2), Math.max(MARGIN, innerHeight - h - MARGIN)) + "px";
}
