import { $ } from "../core/constants.js";
import { soundOpts, pickSound } from "../state/schema.js";
import { subscribe } from "../store/bus.js";
import { state } from "../store/data.js";
import { setTimerSound, setTimerColor, setTimerMinutes } from "../store/timers.js";
import { deleteTimer } from "../timers/timers.js";
import { playChime } from "../audio/chime-player.js";

let timerList;
export function renderTimerList() {
  timerList.textContent = "";
  state.timers.forEach((t) => {
    const r = document.createElement("div");
    r.className = "trow";
    r.dataset.id = t.id;
    r.innerHTML = `<input type="number" min="1" max="180" aria-label="Minutes" /><span class="grow">min</span>
      <input type="color" aria-label="Timer color" /><select data-s aria-label="Timer sound">${soundOpts(true)}</select><button type="button" class="icon" data-del aria-label="Remove timer">✕</button>`;
    $("input[type=number]", r).value = t.minutes;
    $("input[type=color]", r).value = t.color;
    $("select", r).value = t.sound || "default";
    timerList.appendChild(r);
  });
  if (!state.timers.length) timerList.innerHTML = '<p class="note">No timers. Add one below.</p>';
}

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  // timers list (settings)
  timerList = $("#timerList");
  subscribe("timers", renderTimerList);   // not on edits: that would replace the field being typed in
  timerList.addEventListener("input", (e) => {
    const row = e.target.closest(".trow");
    if (!row) return;
    const id = row.dataset.id, { value } = e.target;
    if (e.target.tagName === "SELECT") { setTimerSound(id, value); playChime({ sound: pickSound(value, state.timerSound), silentFlash: true }); }
    else if (e.target.type === "color") setTimerColor(id, value);
    else setTimerMinutes(id, Math.round(Number(value)));
  });
  timerList.addEventListener("click", (e) => {
    const row = e.target.closest(".trow");
    if (row && e.target.closest("[data-del]")) deleteTimer(row.dataset.id);
  });
}
