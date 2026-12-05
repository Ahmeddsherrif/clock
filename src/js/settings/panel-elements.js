import { $ } from "../core/constants.js";

export let gear, panel, eye;
export let controlsToggle, controlBody;

export function fmtOut(path, v) {
  if (path === "chime.durationSec") return `${v} s`;
  if (path === "chime.volume") return `${Math.round(v * 100)}%`;
  if (path === "display.liveSecs") return `${v} s`;
  if (path === "display.liveSpeed") return `${(+v).toFixed(1)}×`;
  return String(v);
}

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  /* ------------------------------------------------------------------ *
   *  settings UI
   * ------------------------------------------------------------------ */
  gear = $("#gear");
  panel = $("#panel");
  eye = $("#eye");
  controlsToggle = $("#controlsToggle");
  controlBody = $("#controlBody");
}
