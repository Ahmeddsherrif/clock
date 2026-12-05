import { $ } from "../core/constants.js";
import { save, setOnSaved } from "../sync/persistence.js";
import { compactQuery, layoutLabels } from "../dial/leader-lines.js";
import { touchGauge, GAUGE_CX, GAUGE_CY, GAUGE_R, gaugeGrid, gaugeOpen, gaugeAdd, gaugePop, gaugesEl } from "./model.js";
import { paintGauge, renderGauges, applyGaugesCollapsed } from "./view.js";
import { closeGaugePop, openGaugeEditor, openGaugePicker } from "./editor.js";
import { state } from "../store/data.js";

// drag the dial itself to change a gauge (a plain tap still opens the editor); arrow keys work too
const setGaugeValue = (g, el, v) => { g.value = Math.max(0, Math.min(100, Math.round(v))); touchGauge(g); paintGauge(el, g); save(); };
const dialRadius = (svg, x, y) => {   // 1 = on the arc, above 1 = outside it
  const r = svg.getBoundingClientRect(), s = r.width / 120;
  return Math.hypot(x - (r.left + GAUGE_CX * s), y - (r.top + GAUGE_CY * s)) / (GAUGE_R * s);
};
function dialValue(svg, x, y) {
  const r = svg.getBoundingClientRect(), s = r.width / 120;
  const dx = x - (r.left + GAUGE_CX * s), dy = y - (r.top + GAUGE_CY * s);
  if (dy > 0) return dx < 0 ? 0 : 100;                       // below the dial: snap to the nearer end
  return Math.round((1 - Math.atan2(-dy, dx) / Math.PI) * 20) * 5;   // left end = empty, right end = full, steps of 5
}
export let gDrag = null, gDragged = false;
const endGaugeDrag = (e) => {
  if (!gDrag || e.pointerId !== gDrag.id) return;
  const wasDragging = gDrag.on;
  if (wasDragging) { gDrag.el.classList.remove("dragging"); gDragged = true; setTimeout(() => { gDragged = false; }, 60); }
  gDrag = null;
  if (wasDragging) renderGauges();
};
let gaugeHome;
function placeGauges() {
  closeGaugePop();
  if (compactQuery.matches) $("#agenda").append(gaugesEl); else gaugeHome.after(gaugesEl);
}

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  gaugeGrid.addEventListener("pointerdown", (e) => {
    const svg = e.target.closest && e.target.closest(".gauge svg");
    if (!svg || (e.pointerType === "mouse" && e.button !== 0)) return;
    const el = svg.closest(".gauge"), g = state.gauges.find((x) => x.cat === el.dataset.cat);
    if (!g) return;
    // grab whichever ball is nearer to the pointer; if they sit together, the outer edge takes the light "enough" ball
    const pv = dialValue(svg, e.clientX, e.clientY), dv = Math.abs(pv - g.value), dt = Math.abs(pv - g.target);
    const knob = Math.abs(dv - dt) < 6 ? (dialRadius(svg, e.clientX, e.clientY) >= 1 ? "target" : "value") : dt < dv ? "target" : "value";
    gDrag = { el, g, svg, knob, id: e.pointerId, x: e.clientX, y: e.clientY, on: false };
  });
  addEventListener("pointermove", (e) => {
    if (!gDrag || e.pointerId !== gDrag.id) return;
    if (!gDrag.on) {
      if (Math.hypot(e.clientX - gDrag.x, e.clientY - gDrag.y) < 5) return;
      gDrag.on = true; closeGaugePop(); gDrag.el.classList.add("dragging");
      try { gDrag.svg.setPointerCapture(e.pointerId); } catch {}
    }
    e.preventDefault();
    const v = dialValue(gDrag.svg, e.clientX, e.clientY);
    if (gDrag.knob === "target") {
      if (v !== gDrag.g.target) { gDrag.g.target = v; paintGauge(gDrag.el, gDrag.g); save(); }
    } else if (v !== gDrag.g.value) setGaugeValue(gDrag.g, gDrag.el, v);
  });
  addEventListener("pointerup", endGaugeDrag);
  addEventListener("pointercancel", endGaugeDrag);
  gaugeGrid.addEventListener("keydown", (e) => {
    const el = e.target.closest && e.target.closest(".gauge");
    const step = { ArrowRight: 5, ArrowUp: 5, ArrowLeft: -5, ArrowDown: -5 }[e.key];
    if (!el || !step) return;
    const g = state.gauges.find((x) => x.cat === el.dataset.cat);
    if (!g) return;
    e.preventDefault(); e.stopPropagation();
    if (e.shiftKey) { g.target = Math.max(0, Math.min(100, g.target + step)); paintGauge(el, g); save(); }
    else setGaugeValue(g, el, g.value + step);
  });
  gaugeGrid.addEventListener("click", (e) => {
    const el = e.target.closest(".gauge");
    if (!el || gDragged) return;
    if (gaugeOpen && gaugeOpen.kind === "edit" && gaugeOpen.cat === el.dataset.cat) closeGaugePop();
    else openGaugeEditor(el.dataset.cat);
  });
  gaugeAdd.addEventListener("click", () => { if (gaugeOpen && gaugeOpen.kind === "add") closeGaugePop(); else openGaugePicker(); });
  addEventListener("pointerdown", (e) => {
    if (gaugePop.hidden || !e.target.closest) return;
    if (!e.target.closest("#gaugePop, .gauge, #gaugeAdd")) closeGaugePop();
  }, true);
  addEventListener("keydown", (e) => { if (e.key === "Escape" && !gaugePop.hidden) { e.stopPropagation(); closeGaugePop(); } }, true);
  // a phone keyboard opening only changes the height: keep the editor (and what is being typed) open
  /* Small screens: the dashboard lives in the menu drawer, under the event list, so nothing floats over the clock.
     Wide screens: it keeps its own place at the bottom left. */
  gaugeHome = document.createComment("gauges");
  gaugesEl.before(gaugeHome);
  compactQuery.addEventListener("change", placeGauges);
  placeGauges();
  let gaugeLastW = innerWidth;
  addEventListener("resize", () => { if (innerWidth !== gaugeLastW) { gaugeLastW = innerWidth; closeGaugePop(); } });
  new ResizeObserver(() => {
    document.documentElement.style.setProperty("--gaugeH", gaugesEl.offsetHeight ? `${gaugesEl.offsetHeight}px` : "0px");
    requestAnimationFrame(layoutLabels);   // event pills make room for the gauges
  }).observe(gaugesEl);
  setOnSaved(renderGauges);
  renderGauges();
  applyGaugesCollapsed();
}
