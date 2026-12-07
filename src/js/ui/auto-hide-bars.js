import { state } from "../store/data.js";

/* Auto-hide bars (like the Windows taskbar): the top switch, the bottom bar and the right controls slide out of the way
   and come back when the pointer goes near their screen edge. On touch screens (no hover) the bars stay where they are.
   The look is in styles/layout/auto-hide-bars.css; this module only sets body.nearTop / nearBottom / nearRight. */
const EDGE = 56;        // how close to the screen edge (px) the pointer must get to bring a bar back
const LINGER = 450;     // how long a bar stays after the pointer leaves it (ms)
const BARS = [
  { cls: "nearTop", sel: "#addModeDock", zone: (x, y) => y <= EDGE },
  { cls: "nearBottom", sel: "#modeRail", zone: (x, y) => y >= innerHeight - EDGE },
  { cls: "nearRight", sel: "#controls", zone: (x, y) => x >= innerWidth - EDGE },
];
const timers = {};
const TAP_EDGE = 40;     // touch: a tap this close to the edge brings the bar back
const TAP_STAY = 6000;   // touch: the bar hides again this long after the last tap on it (ms), or at once on a tap anywhere else
const PEEKS = { nearTop: "top", nearBottom: "bottom", nearRight: "right" };
let swallow = 0;

function onBar(b, x, y) {
  const e = document.querySelector(b.sel);
  if (!e) return false;
  const r = e.getBoundingClientRect(), pad = 14;
  return x >= r.left - pad && x <= r.right + pad && y >= r.top - pad && y <= r.bottom + pad;
}
function show(b) { clearTimeout(timers[b.cls]); timers[b.cls] = 0; document.body.classList.add(b.cls); }
function hideSoon(b) {
  if (timers[b.cls] || !document.body.classList.contains(b.cls)) return;
  timers[b.cls] = setTimeout(() => { timers[b.cls] = 0; document.body.classList.remove(b.cls); }, LINGER);
}

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  initTouch();
  if (!window.matchMedia || !matchMedia("(hover: hover)").matches) return;   // touch only (iPad, phone): the bars use the tap handling below
  document.addEventListener("pointermove", (e) => {
    if (e.pointerType === "touch" || state.display.autoHideBars === false) return;
    BARS.forEach((b) => {
      const shown = document.body.classList.contains(b.cls);
      if (b.zone(e.clientX, e.clientY) || (shown && onBar(b, e.clientX, e.clientY))) show(b); else hideSoon(b);
    });
  }, { passive: true });
  document.documentElement.addEventListener("pointerleave", () => BARS.forEach(hideSoon));
}

/* Touch screens have no hover: the bars start hidden, a tap on their edge slides one in, and a tap anywhere else (or a pause) hides it again.
   A faint pill on each edge shows where to tap. The tap that opens a bar does nothing else. */
function initTouch() {
  Object.entries(PEEKS).forEach(([cls, side]) => { const p = document.createElement("i"); p.className = "barPeek " + side; p.dataset.for = cls; document.body.append(p); });
  const zoneTap = { nearTop: (x, y) => y <= TAP_EDGE, nearBottom: (x, y) => y >= innerHeight - TAP_EDGE, nearRight: (x, y) => x >= innerWidth - TAP_EDGE };
  const hide = (b) => { clearTimeout(timers[b.cls]); timers[b.cls] = 0; document.body.classList.remove(b.cls); };
  const stay = (b) => { clearTimeout(timers[b.cls]); timers[b.cls] = setTimeout(() => hide(b), TAP_STAY); };
  document.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse" || state.display.autoHideBars === false) return;
    BARS.forEach((b) => {
      const shown = document.body.classList.contains(b.cls);
      if (shown) { if (onBar(b, e.clientX, e.clientY)) stay(b); else hide(b); return; }
      if (zoneTap[b.cls](e.clientX, e.clientY)) { e.preventDefault(); e.stopPropagation(); swallow = performance.now() + 500; show(b); stay(b); }
    });
  }, true);
  document.addEventListener("click", (e) => { if (performance.now() < swallow) { e.preventDefault(); e.stopPropagation(); } }, true);
}
