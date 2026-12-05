import { $ } from "../core/constants.js";
import { clamp } from "../core/utils.js";
import { save } from "../sync/persistence.js";
import { clockEl } from "../dial/face.js";
import { layoutLabels } from "../dial/leader-lines.js";
import { setLayoutHold } from "../dial/pill-layout.js";
import { chipHide } from "../interactions/add-from-dial.js";
import { toast } from "../components/toast.js";
import { state } from "../store/data.js";

export let sizeInput;
let sizeOut, sizeAuto;
const ZOOM_NOTCH = 7; // size units per wheel notch (about 7% of the way from Auto to the widest)
export let sizeNow = 0; // what is on screen: whole numbers from the slider, fractions while a zoom glides
export let zoomGoal = 0, zoomRaf = 0, zoomBase = null;
function paintClockSize(v) {
  sizeNow = clamp(v, -100, 100);
  const root = document.documentElement.style;
  root.setProperty("--shrink", String(sizeNow < 0 ? (-sizeNow / 100) * 0.4 : 0));   // down to 60% of automatic
  root.setProperty("--grow", String(sizeNow > 0 ? sizeNow / 100 : 0));              // up to the widest that fits
  sizeInput.value = String(Math.round(sizeNow));   // (the ResizeObserver on the clock re-lays the pills out)
}
// the clock's width now, at Auto and at its widest: some screens have no spare room beside the event pills, so say so
function measureZoom() {
  const root = document.documentElement.style, keep = [root.getPropertyValue("--shrink"), root.getPropertyValue("--grow")];
  const at = (shrink, grow) => { root.setProperty("--shrink", shrink); root.setProperty("--grow", grow); return clockEl.getBoundingClientRect().width; };
  const z = { now: at(...keep), auto: at("0", "0"), widest: at("0", "1") };
  root.setProperty("--shrink", keep[0]); root.setProperty("--grow", keep[1]);
  return z;
}
// the zoom is always shown on a 0% to 100% scale: the slider's -100..+100 is 0%..100%, and Auto (0) sits in the middle at 50%
const zoomPct = (v = sizeNow) => Math.round((clamp(v, -100, 100) + 100) / 2);
export function showClockSize() {
  const v = Math.round(sizeNow), z = measureZoom();
  sizeOut.textContent = v > 0 && z.widest - z.auto < 2 ? `${zoomPct(v)}% · widest that fits` : `${zoomPct(v)}%`;
  sizeInput.setAttribute("aria-valuetext", sizeOut.textContent);
  sizeAuto.disabled = v === 0;
}
export function setClockSize(value, store) {
  if (zoomRaf) { cancelAnimationFrame(zoomRaf); zoomRaf = 0; setLayoutHold(false); }
  paintClockSize(Math.round(Number(value) || 0));
  showClockSize();
  if (store) { state.display.clockSize = Math.round(sizeNow); save(); }   // saved with the rest of the settings, so it syncs everywhere
}
/* wheel / keys: the size glides to a goal, saves once when it arrives, and says where it is while it moves */
function zoomBy(d) {
  if (!zoomRaf) { zoomBase = measureZoom(); setLayoutHold(true); }
  zoomGoal = clamp((zoomRaf ? zoomGoal : sizeNow) + d, -100, 100);
  chipHide();
  if (!zoomRaf) zoomRaf = requestAnimationFrame(zoomStep);
}
function zoomStep() {
  const gap = zoomGoal - sizeNow, z = zoomBase;
  if (Math.abs(gap) < 0.2) { zoomRaf = 0; setLayoutHold(false); setClockSize(zoomGoal, true); layoutLabels(); }
  else { paintClockSize(sizeNow + gap * 0.35); zoomRaf = requestAnimationFrame(zoomStep); }
  const limit = zoomGoal >= 100 && z.widest - z.auto < 2 ? "Largest size that fits" : "";
  toast(limit ? `${limit} · 100%` : `Zoom ${zoomPct(zoomGoal)}%`);
}
const onCanvas = (t) => t === document.documentElement || t === document.body || !!(t.closest && t.closest("#clock, .stage")); // the clock and the empty space around it, never a panel

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  /* Clock size is the zoom. It is part of the synced settings (display.clockSize), so every device and tab follows it. The scale runs from 60% of Auto (-100) to the widest that fits (+100).
     Three ways to move it: the slider, the wheel / a pinch over the clock (up = closer), and the keys + - 0. */
  sizeInput = $("#clockSize");
  sizeOut = $("#clockSizeOut");
  sizeAuto = $("#clockSizeAuto");
  addEventListener("wheel", (e) => {
    if (e.defaultPrevented || !onCanvas(e.target) || document.body.classList.contains("sizing") || !e.deltaY) return;
    e.preventDefault();   // the page never scrolls, and a pinch must not zoom the whole browser
    const px = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? innerHeight : 1) * (e.ctrlKey ? 8 : 1);
    zoomBy((-clamp(px, -300, 300) / 100) * ZOOM_NOTCH);
  }, { passive: false });

  /* Pinch: two fingers on the clock (or the space around it) zoom exactly like the wheel does: same glide, same 0-100% scale,
     same saved size. Spreading the fingers by half of the screen's short side is the whole range. */
  (function pinchZoom() {
    let last = 0;
    const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    const both = (e) => e.touches.length === 2 && onCanvas(e.touches[0].target) && onCanvas(e.touches[1].target);
    addEventListener("touchstart", (e) => { if (both(e)) { last = dist(e.touches); chipHide(); } else last = 0; }, { passive: true, capture: true });
    addEventListener("touchmove", (e) => {
      if (!last || !both(e)) return;
      e.preventDefault();   // the browser must not zoom the whole page
      const d = dist(e.touches);
      zoomBy(((d - last) / (Math.min(innerWidth, innerHeight) / 2)) * 100);
      last = d;
    }, { passive: false, capture: true });
    ["touchend", "touchcancel"].forEach((t) => addEventListener(t, (e) => { if (e.touches.length < 2) last = 0; }, { passive: true, capture: true }));
    ["gesturestart", "gesturechange"].forEach((t) => addEventListener(t, (e) => e.preventDefault()));   // Safari's own pinch-zoom
  })();
  addEventListener("keydown", (e) => {
    if (!state.display.shortcuts || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented || /^(input|select|textarea)$/i.test(e.target.tagName || "") || e.target.isContentEditable) return;
    const by = { "+": 2, "=": 2, "-": -2, "_": -2 }[e.key];
    if (by) { e.preventDefault(); zoomBy(by * ZOOM_NOTCH); }
    else if (e.key === "0") { e.preventDefault(); setClockSize(0, true); toast("Zoom 50%"); }
  });
  sizeInput.addEventListener("input", () => setClockSize(sizeInput.value, true));
  sizeAuto.addEventListener("click", () => setClockSize(0, true));
  sizeInput.addEventListener("pointerdown", () => document.body.classList.add("sizing"));
  ["pointerup", "pointercancel", "blur", "change"].forEach((type) => sizeInput.addEventListener(type, () => document.body.classList.remove("sizing")));
  ["pointerup", "pointercancel"].forEach((type) => addEventListener(type, () => document.body.classList.remove("sizing")));
  setClockSize(state.display.clockSize, false);
}
