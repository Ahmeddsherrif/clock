import { $, $$, MAX_NAME } from "../core/constants.js";
import { mkEl, clamp } from "../core/utils.js";
import { eventColor } from "../state/load-and-backups.js";
import { save } from "../sync/persistence.js";
import { cardDrag } from "../interactions/drag-event.js";
import { typing, modeCards, floatersEl, CARD_ICON, lab, usList, catName, usCount, usEmpty, cardOf } from "./cards-model.js";

/* ---- drawing ---- */
export let renderAgain = false;
export function renderCards() {
  if (typing() || cardDrag) { renderAgain = true; return; }
  renderAgain = false;
  const shown = modeCards(), floating = shown.filter((k) => k.pos), parked = shown.filter((k) => !k.pos);
  floatersEl.textContent = "";
  floating.forEach((k) => {
    const el = mkEl("div", "fc", `<span class="fcBar" aria-hidden="true"></span><span class="fcName"></span><span class="fcAct"><button type="button" class="fcBtn" data-a="time">${CARD_ICON.time}</button><button type="button" class="fcBtn" data-a="cat">${CARD_ICON.cat}</button><button type="button" class="fcBtn" data-a="dock">${CARD_ICON.dock}</button></span><button type="button" class="chipX" data-a="del">${CARD_ICON.x}</button>`);
    el.dataset.id = k.id; el.tabIndex = 0; el.setAttribute("role", "group");
    el.style.setProperty("--c", eventColor(k));
    $(".fcName", el).textContent = k.name;
    el.setAttribute("aria-label", `Unscheduled: ${k.name}. Drag onto the clock to set a time. Press Enter to choose a time, arrow keys to move, Delete to remove.`);
    lab($('[data-a="time"]', el), "Set a time"); lab($('[data-a="cat"]', el), "Change category"); lab($('[data-a="dock"]', el), "Move to the list"); lab($('[data-a="del"]', el), "Delete");
    floatersEl.appendChild(el);
    placeCard(el, k);
  });
  usList.textContent = "";
  parked.forEach((k) => {
    const li = mkEl("li", "us", `<span class="usGrip" title="Drag onto the clock to set a time" aria-hidden="true">${CARD_ICON.grip}</span><span class="usDot" aria-hidden="true"></span><span class="usName" tabindex="0"></span><span class="usAct"><button type="button" class="fcBtn" data-a="time">${CARD_ICON.time}</button><button type="button" class="fcBtn" data-a="cat">${CARD_ICON.cat}</button><button type="button" class="fcBtn" data-a="float">${CARD_ICON.float}</button><button type="button" class="fcBtn" data-a="del">${CARD_ICON.del}</button></span>`);
    li.dataset.id = k.id; li.style.setProperty("--c", eventColor(k));
    const nm = $(".usName", li); nm.textContent = k.name;
    nm.title = "Double-click to rename";
    const cn = catName(k); if (cn) li.title = cn;
    lab($('[data-a="time"]', li), `Set a time for ${k.name}`); lab($('[data-a="cat"]', li), `Change category of ${k.name}`); lab($('[data-a="float"]', li), "Float it on the screen"); lab($('[data-a="del"]', li), `Delete ${k.name}`);
    usList.appendChild(li);
  });
  const n = shown.length;
  usCount.textContent = String(n); usCount.hidden = !n;
  usEmpty.hidden = parked.length > 0;
  usEmpty.textContent = n ? `${n === 1 ? "It is" : "They are"} floating on the screen. Drag ${n === 1 ? "it" : "them"} onto the clock to set a time.` : "No time yet? Double-click empty space on the screen, or press +, and just write it. Drag it onto the clock to set the time.";
  const sub = $("#setUnschedSub"), cnt = $("#looseCount");
  if (sub) sub.textContent = n ? `${n} waiting for a time` : "Events waiting for a time";
  if (cnt) cnt.textContent = n ? `${floating.length} floating, ${parked.length} in the list.` : "Nothing is waiting.";
}
export function placeCard(el, k) {   // a card's position is the centre of the card, as a fraction of the window; it is kept on screen
  const w = el.offsetWidth, h = el.offsetHeight;
  el.style.left = `${Math.round(clamp(k.pos.x * innerWidth, w / 2 + 4, Math.max(w / 2 + 4, innerWidth - w / 2 - 4)))}px`;
  el.style.top = `${Math.round(clamp(k.pos.y * innerHeight, h / 2 + 4, Math.max(h / 2 + 4, innerHeight - h / 2 - 4)))}px`;
}

/* ---- renaming in place ---- */
export function renameCard(nameEl, k) {
  if (nameEl.querySelector("input")) return;
  const input = mkEl("input", "fcRen"); input.type = "text"; input.maxLength = MAX_NAME; input.value = k.name; input.setAttribute("aria-label", "Event name");
  nameEl.textContent = ""; nameEl.appendChild(input);
  input.focus(); input.select();
  let done = false;
  const finish = (save_) => {
    if (done) return; done = true;
    const v = input.value.trim().slice(0, MAX_NAME);
    if (save_ && v && v !== k.name) { k.name = v; save(); }
    renderAgain = false;
    input.remove(); renderCards();
  };
  input.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") { e.preventDefault(); finish(true); } else if (e.key === "Escape") { e.preventDefault(); finish(false); } });
  input.addEventListener("blur", () => finish(true));
  input.addEventListener("pointerdown", (e) => e.stopPropagation());
}
export function setRenderAgain(value) { return (renderAgain = value); }

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  addEventListener("resize", () => { if (!cardDrag) $$(".fc", floatersEl).forEach((el) => { const k = cardOf(el.dataset.id); if (k && k.pos) placeCard(el, k); }); });
}
