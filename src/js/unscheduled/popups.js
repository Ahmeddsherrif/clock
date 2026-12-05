import { closeOnEscape, closeOnOutside } from "../ui/dismiss.js";
import { fmtHM } from "../domain/time.js";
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
import { moveEvent, eventsChanged } from "../store/events.js";
import { subscribe } from "../store/bus.js";
import { catOf } from "../windows/window-state.js";

export let tpop;
let tpTime;
let tpCard = null, tpEvent = null;   // tpEvent: a scheduled event whose time is being changed (same pop-up as an unscheduled card)
function closeTimePop() { tpop.hidden = true; tpCard = null; tpEvent = null; }
export function closeCardPops() { closeTimePop(); closeNewCard(); closeCatPop(); }
export function openEventTimePop(l, anchor) {
  closeCardPops(); hideEventMenu();
  tpEvent = l;
  $(".ftTitle b", tpop).textContent = l.name || "Event";
  tpTime.value = l.time;
  $('[data-a="set"]', tpop).textContent = "Set time";
  placeNear(tpop, anchor);
  const first = $(".ddBtn, select", tpTime); if (first) first.focus();
}
function placeNear(pop, anchor) {
  pop.hidden = false;
  const r = anchor && anchor.isConnected ? anchor.getBoundingClientRect() : { left: innerWidth / 2, right: innerWidth / 2, top: innerHeight / 2, bottom: innerHeight / 2, width: 0, height: 0 };
  const w = pop.offsetWidth, h = pop.offsetHeight;
  const x = r.right + 12 + w <= innerWidth - 8 ? r.right + 12 : r.left - 12 - w;
  pop.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, x))}px`;
  pop.style.top = `${Math.max(8, Math.min(innerHeight - h - 8, r.top + r.height / 2 - h / 2))}px`;
}
export function openEventCatPop(l, anchor) {
  closeCardPops(); hideEventMenu();
  cpCard = l;
  $(".ftTitle b", cpop).textContent = l.name || "Event";
  cpPicker.render();
  placeNear(cpop, anchor);
}
export function openTimePop(k, anchor) {
  closeCardPops(); hideEventMenu();
  tpCard = k;
  $(".ftTitle b", tpop).textContent = k.name;
  tpTime.value = nextFive();
  const ev = k.ev ? (k.ev.alarm ? "alarm" : "event") : (state.display.looseWire === "event" ? "30 min event" : "alarm");
  $('[data-a="set"]', tpop).textContent = `Set ${ev === "alarm" ? "alarm" : "event"}`;
  placeNear(tpop, anchor);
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
  placeNear(cpop, anchor);
}
export let nc;
let ncInput;
let ncCat = "", ncAt = null, ncPicker;
function closeNewCard() { if (!nc.hidden) { nc.hidden = true; ncAt = null; } }
export function openNewCard(x, y, float) {
  closeCardPops(); hideEventMenu();
  ncAt = float ? { x, y } : null;
  if (ncCat && !state.categories.some((c) => c.id === ncCat)) ncCat = "";
  ncPicker.render();   // categories may have been made or removed since it was last open
  ncInput.value = "";
  nc.hidden = false;
  const w = nc.offsetWidth, h = nc.offsetHeight;
  nc.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, x + 14 + w > innerWidth - 8 ? x - 14 - w : x + 14))}px`;
  nc.style.top = `${Math.max(8, Math.min(innerHeight - h - 8, y - h / 2))}px`;
  ncInput.focus();
}
function commitNewCard() {
  const name = ncInput.value.trim();
  if (!name) { ncInput.focus(); return; }
  const at = ncAt, k = addCard({ name, cat: ncCat, pos: at ? { x: clamp(at.x / innerWidth, 0.02, 0.98), y: clamp(at.y / innerHeight, 0.03, 0.97) } : null });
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
  tpop.innerHTML = '<div class="evForm"><div class="ftTitle"><b></b></div><label class="evField"><span>Time</span><div class="t12" data-f="time" aria-label="Time"></div></label><div class="ftChips" role="group" aria-label="Quick times"><button type="button" class="qc" data-in="15">in 15 min</button><button type="button" class="qc" data-in="30">in 30 min</button><button type="button" class="qc" data-in="60">in 1 h</button><button type="button" class="qc" data-in="120">in 2 h</button></div></div><div class="qAct"><span class="evHint">Enter to set</span><button type="button" class="btn" data-a="cancel">Cancel</button><button type="button" class="btn pri" data-a="set">Set</button></div>';
  document.body.appendChild(tpop);
  tpTime = $('[data-f="time"]', tpop);
  initT12(tpTime);
  tpop.addEventListener("click", (e) => {
    const chip = e.target.closest("[data-in]"), b = e.target.closest("[data-a]");
    if (chip) { const d = new Date(); tpTime.value = fmtHM((Math.ceil((d.getHours() * 60 + d.getMinutes() + Number(chip.dataset.in)) / 5) * 5) % 1440); }
    else if (b && b.dataset.a === "cancel") closeTimePop();
    else if (b && b.dataset.a === "set" && tpEvent) { const l = tpEvent; moveEvent(l.id, tpTime.value || l.time); closeTimePop(); }
    else if (b && b.dataset.a === "set" && tpCard) { const k = tpCard; if (scheduleCard(k, tpTime.value || nextFive())) closeTimePop(); }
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
  cpPicker = mountCatPicker($(".qCats", cpop), { get: () => (cpCard ? cpCard.cat : ""), set: (id) => { if (!cpCard) return; cpCard.cat = id; if (cpCard.time !== undefined) { const k = catOf(cpCard); cpCard.color = k ? k.color : state.uncategorizedColor; eventsChanged(); } else save(); }, done: () => { setRenderAgain(false); renderCards(); if (cpCard && !cpop.hidden) cpPicker.render(); } });
  closeOnEscape(cpop, closeCatPop);
  closeOnOutside(cpop, closeCatPop, { keep: [".dd, .ddLayer, [data-a=cat]"] });

  /* ---- adding: double-click empty space, press N, or + in the sidebar ---- */
  nc = mkEl("div", "quick fcNew");
  nc.id = "fcNew";
  nc.hidden = true;
  nc.setAttribute("role", "dialog");
  nc.setAttribute("aria-label", "New unscheduled event");
  nc.innerHTML = '<div class="evForm"><label class="evField"><span>Needs a time later</span><input type="text" class="txt" maxlength="' + MAX_NAME + '" placeholder="What needs a time?" autocomplete="off" aria-label="Event name" /></label><div class="qCats" role="group" aria-label="Category"></div></div><div class="qAct"><span class="evHint">Enter to add</span><button type="button" class="btn" data-a="cancel">Cancel</button><button type="button" class="btn pri" data-a="add">Add</button></div>';
  document.body.appendChild(nc);
  ncInput = $("input", nc);
  ncPicker = mountCatPicker($(".qCats", nc), { get: () => ncCat, set: (id) => { ncCat = id; }, done: () => ncInput.focus() });
  nc.addEventListener("click", (e) => { const b = e.target.closest("[data-a]"); if (!b) return; if (b.dataset.a === "add") commitNewCard(); else closeNewCard(); });
  nc.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.target.closest("button, .qcNew")) { e.preventDefault(); commitNewCard(); }
  });
  // one source of truth: an unscheduled event whose category was removed has none, and every card redraws in the current colours
  const syncCardCats = () => {
    const gone = (id) => id && !state.categories.some((c) => c.id === id);
    let fixed = false;
    state.cards.forEach((k) => { if (gone(k.cat)) { k.cat = ""; fixed = true; } });
    if (gone(ncCat)) ncCat = "";
    if (fixed) save();
    setRenderAgain(false); renderCards();
  };
  subscribe("events", syncCardCats);
  subscribe("categories", syncCardCats);
  closeOnEscape(nc, closeNewCard);
  closeOnOutside(nc, closeNewCard, { keep: [".dd, .ddLayer"] });
}
