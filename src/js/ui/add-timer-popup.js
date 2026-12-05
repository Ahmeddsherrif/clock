import { closeOnEscape, closeOnOutside } from "./dismiss.js";
import { $, body } from "./setup.js";

let addBtn, customMin, customAdd;
let pop;
let taIn, taAdd, taPre;
const popClose = (focus = true) => { pop.hidden = true; addBtn.setAttribute("aria-expanded", "false"); if (focus) addBtn.focus(); };
function popOpen() {
  pop.hidden = false; addBtn.setAttribute("aria-expanded", "true"); taIn.value = "";
  const r = addBtn.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight;
  const row = innerWidth <= innerHeight;          // upright: the timers run along the bottom, so open above
  const left = row ? r.left + r.width / 2 - w / 2 : r.left - w - 10;
  const top = row ? r.top - h - 10 : r.top + r.height / 2 - h / 2;
  pop.style.left = Math.max(8, Math.min(innerWidth - w - 8, left)) + "px";
  pop.style.top = Math.max(8, Math.min(innerHeight - h - 8, top)) + "px";
  taIn.focus();
}
function popSubmit(v) {
  const m = Math.round(Number(v));
  if (!(m >= 1 && m <= 180)) { taIn.focus(); taIn.select(); return; }
  customMin.value = String(m); customAdd.click(); popClose();
}

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  /* ------------------------------------------------------------------ *
   *  "+" button: add a countdown timer (reuses the settings panel's add-timer control)
   * ------------------------------------------------------------------ */
  addBtn = $("#addTimerBtn");
  customMin = $("#customMin");
  customAdd = $("#customAdd");
  pop = document.createElement("div");
  pop.className = "timerAdd";
  pop.hidden = true;
  pop.setAttribute("role", "dialog");
  pop.setAttribute("aria-label", "Add a timer");
  pop.innerHTML = '<b>New timer</b><div class="taRow"><input type="number" min="1" max="180" inputmode="numeric" placeholder="Minutes" aria-label="Timer minutes" /><button type="button" class="btn pri">Add</button></div><div class="taPre"></div>';
  body.appendChild(pop);
  taIn = $("input", pop);
  taAdd = $(".btn", pop);
  taPre = $(".taPre", pop);
  [15, 20, 30, 45, 60, 90].forEach((m) => { const b = document.createElement("button"); b.type = "button"; b.textContent = m + " min"; b.dataset.m = m; taPre.appendChild(b); });
  addBtn.addEventListener("click", () => (pop.hidden ? popOpen() : popClose()));
  taAdd.addEventListener("click", () => popSubmit(taIn.value));
  taPre.addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) popSubmit(b.dataset.m); });
  taIn.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); popSubmit(taIn.value); } });
  closeOnEscape(pop, () => popClose());
  closeOnOutside(pop, () => popClose(false), { keep: [addBtn] });
}
