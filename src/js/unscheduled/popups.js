import { closeOnEscape, closeOnOutside } from "../ui/dismiss.js";
import { fmtHM, dayKey, dateFromKey } from "../domain/time.js";
import { editingTpl } from "../schedule/day-view.js";
import { $, MAX_NAME } from "../core/constants.js";
import { mkEl, clamp } from "../core/utils.js";
import { save } from "../sync/persistence.js";
import { initT12 } from "../components/time-picker.js";
import { mountCatPicker } from "../events/category-picker.js";
import { nextFive } from "../windows/window-state.js";
import { hideEventMenu } from "../events/context-menu.js";
import { scheduleCard, addCard } from "./cards-model.js";
import { setRenderAgain, renderCards } from "./cards-view.js";
import { state } from "../store/data.js";
import { isPlaceMode } from "../ui/add-mode.js";
import { pfxRowHTML, startPrefix, rememberPrefix, fullName } from "../core/prefix.js";

export let tpop;
let tpTime, tpDays, tpDay = "";
let tpCard = null;
const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
function pickDay(key) {
  tpDay = key;
  tpDays.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.day === key)));
}
function fillDays(start) {   // today and the six days after it (a habit can start on another day, e.g. the one chosen in the Habits window)
  tpDays.textContent = "";
  const now = new Date();
  for (let i = 0; i < 7; i++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i), key = dayKey(d);
    const b = mkEl("button", "qc", i === 0 ? "Today" : i === 1 ? "Tomorrow" : `${WD[d.getDay()]} ${d.getDate()}`); b.type = "button"; b.dataset.day = key; tpDays.append(b);
  }
  pickDay(start && tpDays.querySelector(`[data-day="${start}"]`) ? start : dayKey(now));
}
function closeTimePop() { tpop.hidden = true; tpCard = null; }
export function closeCardPops() { closeTimePop(); closeNewCard(); closeCatPop(); }
export function openTimePop(k, anchor) {
  closeCardPops(); hideEventMenu();
  tpCard = k;
  $(".ftTitle b", tpop).textContent = k.name;
  tpTime.value = k.at || nextFive();
  const dayRow = $(".ftDay", tpop); dayRow.hidden = !!editingTpl; fillDays(k.day);
  const ev = k.ev ? (k.ev.alarm ? "alarm" : "event") : (state.display.looseWire === "event" ? "30 min event" : "alarm");
  $('[data-a="set"]', tpop).textContent = k.habit ? "Schedule" : `Set ${ev === "alarm" ? "alarm" : "event"}`;
  $(".ftTitle b", tpop).textContent = k.habit ? `${k.name} · ${k.est || 30} min` : k.name;
  tpop.hidden = false;
  const r = anchor && anchor.isConnected ? anchor.getBoundingClientRect() : { left: innerWidth / 2, right: innerWidth / 2, top: innerHeight / 2, bottom: innerHeight / 2, width: 0, height: 0 };
  const w = tpop.offsetWidth, h = tpop.offsetHeight;
  let x = r.right + 12 + w <= innerWidth - 8 ? r.right + 12 : r.left - 12 - w;
  tpop.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, x))}px`;
  tpop.style.top = `${Math.max(8, Math.min(innerHeight - h - 8, r.top + r.height / 2 - h / 2))}px`;
  const first = $(".ddBtn, select", tpTime); if (first) first.focus();
}
export let cpop;
let cpCard = null;
let cpPicker;
function closeCatPop() { cpop.hidden = true; cpCard = null; }
export function openCatPop(k, anchor) {
  closeCardPops(); hideEventMenu();
  cpCard = k;
  $(".ftTitle b", cpop).textContent = k.name;
  cpPicker.render();
  cpop.hidden = false;
  const r = anchor && anchor.isConnected ? anchor.getBoundingClientRect() : { left: innerWidth / 2, right: innerWidth / 2, top: innerHeight / 2, bottom: innerHeight / 2, width: 0, height: 0 };
  const w = cpop.offsetWidth, h = cpop.offsetHeight;
  const x = r.right + 12 + w <= innerWidth - 8 ? r.right + 12 : r.left - 12 - w;
  cpop.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, x))}px`;
  cpop.style.top = `${Math.max(8, Math.min(innerHeight - h - 8, r.top + r.height / 2 - h / 2))}px`;
}
export let nc;
let ncInput, ncPre;
let ncCat = "", ncAt = null;
function closeNewCard() { if (!nc.hidden) { nc.hidden = true; ncAt = null; } }
export function openNewCard(x, y, float) {
  closeCardPops(); hideEventMenu();
  ncAt = float ? { x, y } : null;
  ncInput.value = ""; startPrefix(ncPre);
  const pm = isPlaceMode();   // Place mode: the same pop-up adds an unscheduled place
  nc.setAttribute("aria-label", pm ? "New unscheduled place" : "New unscheduled event");
  ncInput.placeholder = pm ? "Which place needs a time?" : "What needs a time?"; ncInput.setAttribute("aria-label", pm ? "Place name" : "Event name");
  nc.hidden = false;
  const w = nc.offsetWidth, h = nc.offsetHeight;
  nc.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, x + 14 + w > innerWidth - 8 ? x - 14 - w : x + 14))}px`;
  nc.style.top = `${Math.max(8, Math.min(innerHeight - h - 8, y - h / 2))}px`;
  ncInput.focus();
}
function commitNewCard() {
  const name = fullName(ncPre, ncInput, MAX_NAME);
  if (!name) { ncInput.focus(); return; }
  rememberPrefix(ncPre);
  const at = ncAt, pos = at ? { x: clamp(at.x / innerWidth, 0.02, 0.98), y: clamp(at.y / innerHeight, 0.03, 0.97) } : null;
  let k;
  if (isPlaceMode()) { const d = { name, cat: ncCat, pos, k: null }; document.dispatchEvent(new CustomEvent("place-card-add", { detail: d })); k = d.k; }   // places-sidebar answers (no import: it would be circular)
  else k = addCard({ name, cat: ncCat, pos });
  if (k) closeNewCard();
}

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  /* ---- the "set a time" pop-up: for precise times, keyboards, and anyone who would rather not drag ---- */
  tpop = mkEl("div", "quick fcTime");
  tpop.id = "fcTime";
  tpop.hidden = true;
  tpop.setAttribute("role", "dialog");
  tpop.setAttribute("aria-label", "Set a time");
  tpop.innerHTML = '<div class="evForm"><div class="ftTitle"><b></b></div><label class="evField"><span>Time</span><div class="t12" data-f="time" aria-label="Time"></div></label><div class="evField ftDay"><span>Day</span><div class="ftChips ftDays" role="group" aria-label="Day"></div></div><div class="ftChips" role="group" aria-label="Quick times"><button type="button" class="qc" data-in="15">in 15 min</button><button type="button" class="qc" data-in="30">in 30 min</button><button type="button" class="qc" data-in="60">in 1 h</button><button type="button" class="qc" data-in="120">in 2 h</button></div></div><div class="qAct"><span class="evHint">Enter to set</span><button type="button" class="btn" data-a="cancel">Cancel</button><button type="button" class="btn pri" data-a="set">Set</button></div>';
  document.body.appendChild(tpop);
  tpTime = $('[data-f="time"]', tpop); tpDays = $(".ftDays", tpop);
  tpDays.addEventListener("click", (e) => { const b = e.target.closest("[data-day]"); if (b) pickDay(b.dataset.day); });
  initT12(tpTime);
  tpop.addEventListener("click", (e) => {
    const chip = e.target.closest("[data-in]"), b = e.target.closest("[data-a]");
    if (chip) { const d = new Date(); tpTime.value = fmtHM((Math.ceil((d.getHours() * 60 + d.getMinutes() + Number(chip.dataset.in)) / 5) * 5) % 1440); }
    else if (b && b.dataset.a === "cancel") closeTimePop();
    else if (b && b.dataset.a === "set" && tpCard) { const k = tpCard; if (scheduleCard(k, tpTime.value || nextFive(), undefined, editingTpl ? "" : tpDay)) closeTimePop(); }
  });
  tpop.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.target.closest("button")) { e.preventDefault(); $('[data-a="set"]', tpop).click(); }
  });
  closeOnEscape(tpop, closeTimePop);
  closeOnOutside(tpop, closeTimePop, { keep: [".dd, .ddLayer, [data-a=time]"] });

  /* ---- change the category of an unscheduled event ---- */
  cpop = mkEl("div", "quick fcCat");
  cpop.id = "fcCat";
  cpop.hidden = true;
  cpop.setAttribute("role", "dialog");
  cpop.setAttribute("aria-label", "Change category");
  cpop.innerHTML = '<div class="evForm"><div class="ftTitle"><b></b></div><div class="qCats" role="group" aria-label="Category"></div></div>';
  document.body.appendChild(cpop);
  cpPicker = mountCatPicker($(".qCats", cpop), { get: () => (cpCard ? cpCard.cat : ""), set: (id) => { if (cpCard) { cpCard.cat = id; const q = cpCard.quota && state.quotas.find((x) => x.id === cpCard.quota); if (q) q.cat = id; save(); } }, done: () => { setRenderAgain(false); renderCards(); if (cpCard && !cpop.hidden) cpPicker.render(); } });
  closeOnEscape(cpop, closeCatPop);
  closeOnOutside(cpop, closeCatPop, { keep: [".dd, .ddLayer, [data-a=cat]"] });

  /* ---- adding: double-click empty space, press N, or + in the sidebar ---- */
  nc = mkEl("div", "quick fcNew");
  nc.id = "fcNew";
  nc.hidden = true;
  nc.setAttribute("role", "dialog");
  nc.setAttribute("aria-label", "New unscheduled event");
  nc.innerHTML = '<div class="evForm"><label class="evField"><span>Needs a time later</span>' + pfxRowHTML({ max: MAX_NAME, placeholder: "What needs a time?", aria: "Event name", preAttrs: "data-pre", nmAttrs: "data-nm" }) + '</label><div class="qCats" role="group" aria-label="Category"></div></div><div class="qAct"><span class="evHint">Enter to add</span><button type="button" class="btn" data-a="cancel">Cancel</button><button type="button" class="btn pri" data-a="add">Add</button></div>';
  document.body.appendChild(nc);
  ncInput = $("[data-nm]", nc); ncPre = $("[data-pre]", nc); startPrefix(ncPre, ncInput);
  mountCatPicker($(".qCats", nc), { get: () => ncCat, set: (id) => { ncCat = id; }, done: () => ncInput.focus() });
  nc.addEventListener("click", (e) => { const b = e.target.closest("[data-a]"); if (!b) return; if (b.dataset.a === "add") commitNewCard(); else closeNewCard(); });
  nc.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.target.closest("button, .qcNew")) { e.preventDefault(); commitNewCard(); }
  });
  closeOnEscape(nc, closeNewCard);
  closeOnOutside(nc, closeNewCard, { keep: [".dd, .ddLayer"] });
}
