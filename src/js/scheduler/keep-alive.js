import { ctx, ensureCtx } from "../audio/chime-player.js";
import { tick } from "./minute-events.js";
import { state } from "../store/data.js";

export let lastResumeTry = 0;
/* Sound is on by default and nothing asks you to tap first. Audio is started the moment the browser permits it:
   right away on load, again every couple of seconds (see tick), whenever the tab is shown or focused, and on the
   first touch, click or key press if the browser only allows it after one. No prompt, no button to find. */
const UNLOCK_EVENTS = ["pointerdown", "pointerup", "mousedown", "touchstart", "touchend", "click", "keydown"];
function unlock() {
  if (!ctx || ctx.state !== "running") ensureCtx();
  if (ctx && ctx.state === "running") {
    UNLOCK_EVENTS.forEach((t) => removeEventListener(t, unlock, true));
    tick();
  }
}

/* ------------------------------------------------------------------ *
 *  wake lock
 * ------------------------------------------------------------------ */
let wl = null;
export async function syncWake() {
  try {
    if (state.display.keepAwake && "wakeLock" in navigator) {
      if (!wl) { wl = await navigator.wakeLock.request("screen"); wl.addEventListener("release", () => { wl = null; }); }
    } else if (wl) { await wl.release(); wl = null; }
  } catch {}
}
export function setLastResumeTry(value) { return (lastResumeTry = value); }

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  /* Keep running when the window is out of focus, hidden, or used as a live wallpaper (Lively and similar). Browsers
     slow ordinary timers in a page nobody is looking at (down to one tick a minute), so the clock's heartbeat runs in a
     Web Worker, which is not slowed that way. If workers are unavailable it falls back to a normal timer; either way
     tick() also catches up on anything it missed. */
  (function startHeartbeat() {
    try {
      const src = "setInterval(function(){postMessage(0)},250)";
      const w = new Worker(URL.createObjectURL(new Blob([src], { type: "text/javascript" })));
      w.onmessage = () => tick();
      w.onerror = () => { w.terminate(); setInterval(tick, 500); };
    } catch { setInterval(tick, 500); }
  })();
  setInterval(tick, 2000); // a safety net next to the worker; tick() is cheap and safe to run twice
  UNLOCK_EVENTS.forEach((t) => addEventListener(t, unlock, true));
  try { ensureCtx(); } catch {}
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && (!ctx || ctx.state !== "running")) try { ensureCtx(); } catch {} });
  addEventListener("focus", () => { if (!ctx || ctx.state !== "running") try { ensureCtx(); } catch {} });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") syncWake(); });
}
