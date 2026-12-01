import { $ } from "../core/constants.js";

let undoBar;
let undoFn = null, undoT = 0;
export function pushUndo(msg, fn) {
  undoFn = fn;
  $("#undoMsg").textContent = msg;
  undoBar.hidden = false;
  clearTimeout(undoT);
  undoT = setTimeout(() => { undoBar.hidden = true; undoFn = null; }, 6000);
}

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  /* ---- undo bar ---- */
  undoBar = $("#undo");
  $("#undoBtn").addEventListener("click", () => {
    if (undoFn) undoFn();
    undoFn = null; undoBar.hidden = true; clearTimeout(undoT);
  });
}
