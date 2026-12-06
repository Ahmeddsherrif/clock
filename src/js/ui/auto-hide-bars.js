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
  if (!window.matchMedia || !matchMedia("(hover: hover)").matches) { document.body.classList.add("noHoverBars"); return; }
  document.addEventListener("pointermove", (e) => {
    if (e.pointerType === "touch" || state.display.autoHideBars === false) return;
    BARS.forEach((b) => {
      const shown = document.body.classList.contains(b.cls);
      if (b.zone(e.clientX, e.clientY) || (shown && onBar(b, e.clientX, e.clientY))) show(b); else hideSoon(b);
    });
  }, { passive: true });
  document.documentElement.addEventListener("pointerleave", () => BARS.forEach(hideSoon));
}
