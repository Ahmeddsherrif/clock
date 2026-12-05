import { uid } from "../core/constants.js";
import { editingTpl, setScrubMin, setScrubDirty } from "../schedule/day-view.js";
import { startEditTpl, stopEditTpl } from "./actions.js";
import { dayStatus } from "./manager-views.js";
import { refreshUI } from "../settings/refresh-ui.js";
import { save } from "../sync/persistence.js";
import { toast } from "../components/toast.js";
import { state } from "../store/data.js";

/* Two modes of the clock:
   Normal  the clock of today.
   Design  reusable templates, independent of any date (editingTpl). */
const MODES = [
  ["normal", "Normal", "Today's clock, live"],
  ["design", "Design", "Build reusable templates, not tied to any day"],
];
const ICON = {
  normal: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  design: '<rect x="4" y="4" width="12.5" height="12.5" rx="3"/><path d="M8 20h8.5a3.5 3.5 0 0 0 3.5-3.5V8"/>',
};

function leaveDesign() { if (editingTpl) stopEditTpl(); }
export function setMode(mode) {
  const cur = editingTpl ? "design" : "normal";
  if (mode === cur) return;
  if (mode === "normal") {
    if (cur === "design") stopEditTpl();
    return;
  }
  if (mode === "design") {
    const st = dayStatus();
    let id = st.used && state.templates.some((t) => t.id === st.used) ? st.used : (state.templates[0] || {}).id;
    if (!id) { const t = { id: uid(), name: "Day 1" }; state.templates.push(t); save(); id = t.id; }
    startEditTpl(id);
    return;
  }
}

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  document.querySelectorAll("#modeDock .modeBtn").forEach((b) => b.addEventListener("click", () => setMode(b.dataset.mode !== "normal" && b.getAttribute("aria-pressed") === "true" ? "normal" : b.dataset.mode)));   // one click enters Design; a click on the lit one leaves it

  document.getElementById("tplDone").addEventListener("click", () => { if (editingTpl) stopEditTpl(); });
}
