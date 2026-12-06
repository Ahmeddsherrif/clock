import { paintName, renameRow, autoGrow } from "../core/prefix.js";
import { $, $$, MAX_NAME, GEAR_ICON } from "../core/constants.js";
import { mkEl, clamp } from "../core/utils.js";
import { eventColor } from "../state/load-and-backups.js";
import { save } from "../sync/persistence.js";
import { cardDrag } from "../interactions/drag-event.js";
import { state } from "../store/data.js";
import { PRI_GROUPS, priKey, priTags } from "../domain/priority.js";
import { placeChoices } from "../places/places.js";
import { subscribe } from "../store/bus.js";
import { typing, modeCards, floatersEl, CARD_ICON, lab, usList, catName, usCount, usEmpty, cardOf } from "./cards-model.js";

/* ---- drawing ---- */
export let renderAgain = false;
export function renderCards() {
  if (typing() || cardDrag) { renderAgain = true; return; }
  renderAgain = false;
  const hiddenCats = state.display.hiddenCats || [], allCards = modeCards(), po = state.display.priOnly || [], shown = allCards.filter((k) => !hiddenCats.includes(k.cat || "") && (!po.length || po.some((f) => (f === "u" ? k.urg : f === "i" ? k.imp : !k.urg && !k.imp)))), floating = shown.filter((k) => k.pos), parked = shown.filter((k) => !k.pos);
  floatersEl.textContent = "";
  floating.forEach((k) => {
    const el = mkEl("div", "fc", `<span class="fcBar" aria-hidden="true"></span><span class="fcName"></span><button type="button" class="chipX" data-a="del">${CARD_ICON.x}</button>`);
    el.dataset.id = k.id; el.tabIndex = 0; el.setAttribute("role", "group");
    el.style.setProperty("--c", eventColor(k));
    paintName($(".fcName", el), k.name);
    { const pt = priTags(k, true); if (pt) { $(".fcName", el).after(pt); el.dataset.pri = (k.urg ? "u" : "") + (k.imp ? "i" : ""); } }
    el.setAttribute("aria-label", `Unscheduled: ${k.name}. Drag onto the clock to set a time. Double-click to rename or open the gear. Press Enter to choose a time, arrow keys to move, Delete to remove.`);
    lab($('[data-a="del"]', el), "Delete");
    floatersEl.appendChild(el);
    placeCard(el, k);
  });
  usList.textContent = "";
  const order = state.display.labelOrder;
  const subHead = (text, n, color) => { const h = mkEl("li", "usSub"); if (color) h.style.setProperty("--g", color); h.textContent = `${text} · ${n}`; usList.appendChild(h); };
  const addRow = (k) => {
    const li = mkEl("li", "us" + (k.pos ? " floating" : ""), `<span class="usGrip" title="Drag onto the clock to set a time" aria-hidden="true">${CARD_ICON.grip}</span><span class="usDot" aria-hidden="true"></span><span class="usName" tabindex="0"></span><span class="usAct"><button type="button" class="eventAction" data-a="settings">${GEAR_ICON}</button><button type="button" class="eventAction deleteEventAction" data-a="del">×</button></span>`);
    li.dataset.id = k.id; li.style.setProperty("--c", eventColor(k));
    if (k.urg || k.imp) li.dataset.pri = (k.urg ? "u" : "") + (k.imp ? "i" : "");
    const nm = $(".usName", li); paintName(nm, k.name);
    if (order !== "priority") { const pt = priTags(k); if (pt) nm.append(pt); }
    nm.title = "Double-click to rename";
    const cn = catName(k); if (cn) li.title = cn;
    lab($('[data-a="settings"]', li), `Edit settings for ${k.name}`); lab($('[data-a="del"]', li), `Delete ${k.name}`);
    usList.appendChild(li);
  };
  // the same "group by" as the event list: by category, by priority, or by place
  if (order === "category") {
    const cats = [...state.categories.map((c) => ({ id: c.id, name: c.name, color: c.color })), { id: "", name: "No category", color: state.uncategorizedColor }];
    cats.forEach((c) => { const items = shown.filter((k) => (k.cat || "") === c.id); if (!items.length) return; subHead(c.name, items.length, c.color); items.forEach(addRow); });
  } else if (order === "priority") {
    PRI_GROUPS.forEach((g) => { const items = shown.filter((k) => priKey(k) === g.key); if (!items.length) return; subHead(g.title, items.length, g.color); items.forEach(addRow); });
  } else if (order === "time") {   // by time: the ones waiting in the list, then the ones floating on the screen
    if (floating.length && parked.length) subHead("In the list", parked.length);
    parked.forEach(addRow);
    if (floating.length) subHead("Floating on the screen", floating.length);
    floating.forEach(addRow);
  } else {   // by place: one group per place name, then the ones with none
    const seen = new Set();
    [...placeChoices().map((c) => ({ name: c.name, color: c.color, none: false })), { name: "No place", color: "#6b7280", none: true }].forEach((g) => {
      const key = g.name.toLowerCase(); if (seen.has(key)) return; seen.add(key);
      const items = shown.filter((k) => (g.none ? !(k.place || "").trim() : (k.place || "").trim().toLowerCase() === key)); if (!items.length) return;
      subHead(g.name, items.length, g.color); items.forEach(addRow);
    });
  }
  const n = shown.length;
  usCount.textContent = String(n); usCount.hidden = !n;
  usEmpty.hidden = n > 0;
  usEmpty.textContent = !n && allCards.length ? "Everything here is hidden by the category filter." : n ? `${n === 1 ? "It is" : "They are"} floating on the screen. Drag ${n === 1 ? "it" : "them"} onto the clock to set a time.` : "No time yet? Double-click empty space on the screen, or press +, and just write it. Drag it onto the clock to set the time.";
  const sub = $("#setUnschedSub"), cnt = $("#looseCount");
  if (sub) sub.textContent = n ? `${n} waiting for a time` : "Events waiting for a time";
  document.dispatchEvent(new CustomEvent("cards-rendered"));
  if (cnt) cnt.textContent = n ? `${floating.length} floating, ${parked.length} in the list.` : "Nothing is waiting.";
}
export function placeCard(el, k) {   // a card's position is the centre of the card, as a fraction of the window; it is kept on screen
  const w = el.offsetWidth, h = el.offsetHeight;
  el.style.left = `${Math.round(clamp(k.pos.x * innerWidth, w / 2 + 4, Math.max(w / 2 + 4, innerWidth - w / 2 - 4)))}px`;
  el.style.top = `${Math.round(clamp(k.pos.y * innerHeight, h / 2 + 4, Math.max(h / 2 + 4, innerHeight - h / 2 - 4)))}px`;
}

/* ---- renaming in place ---- */
export function renameCard(nameEl, k, onGear) {   // onGear: given for a floating card, which gets the same gear as an event pill
  if (nameEl.querySelector("input")) return;
  const rr = renameRow(k.name, MAX_NAME, "fcRen"), input = rr.row;   // prefix box + name box, both white
  nameEl.textContent = ""; nameEl.appendChild(input);
  let gear = null;
  if (onGear) {
    gear = mkEl("button", "renGear", GEAR_ICON);
    gear.type = "button"; lab(gear, `Edit settings for ${k.name}`);
    nameEl.after(gear);
  }
  if (onGear) { const card = nameEl.closest(".fc"); autoGrow(rr, { onGrow: () => card && card.isConnected && placeCard(card, k) }); }   // a floating card grows with what is typed, like a pill
  rr.nm.focus(); rr.nm.select();
  let done = false;
  const finish = (save_) => {
    if (done) return; done = true;
    const v = rr.value().slice(0, MAX_NAME);
    if (save_ && v && v !== k.name) { k.name = v; save(); }
    renderAgain = false;
    input.remove(); if (gear) gear.remove(); renderCards();
  };
  input.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") { e.preventDefault(); finish(true); } else if (e.key === "Escape") { e.preventDefault(); finish(false); } });
  // moving between the name and its gear keeps the editor open; leaving both saves the name
  input.addEventListener("focusout", (e) => { if (!rr.inRow(e) && (!gear || e.relatedTarget !== gear)) finish(true); });
  input.addEventListener("pointerdown", (e) => e.stopPropagation());
  if (!gear) return;
  const keepFocus = (e) => { e.preventDefault(); e.stopPropagation(); };   // pressing the gear neither closes the editor nor drags the card
  gear.addEventListener("pointerdown", keepFocus);
  gear.addEventListener("mousedown", keepFocus);
  gear.addEventListener("blur", (e) => { if (!input.contains(e.relatedTarget)) finish(true); });
  gear.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Escape") { e.preventDefault(); finish(false); } });
  gear.addEventListener("click", (e) => { e.stopPropagation(); finish(true); onGear(); });
}
export function setRenderAgain(value) { return (renderAgain = value); }

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  subscribe("events", () => renderCards());   // hide / show a category
  document.addEventListener("change", (e) => { if (e.target.matches && e.target.matches("#labelOrder, #lwOrder")) renderCards(); });
  addEventListener("resize", () => { if (!cardDrag) $$(".fc", floatersEl).forEach((el) => { const k = cardOf(el.dataset.id); if (k && k.pos) placeCard(el, k); }); });
}
