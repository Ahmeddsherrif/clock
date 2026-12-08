import { paintName, renameRow, autoGrow } from "../core/prefix.js";
import { $, $$, MAX_NAME, GEAR_ICON } from "../core/constants.js";
import { mkEl } from "../core/utils.js";
import { floatingCardEl, placeFloating } from "../shared/floating.js";
import { priOk, groupByCatOrPri, subHead as sharedSubHead } from "../shared/list-groups.js";
import { eventColor, floatColor, evMono } from "../state/load-and-backups.js";
import { save } from "../sync/persistence.js";
import { cardDrag } from "../interactions/drag-event.js";
import { state } from "../store/data.js";
import { priTags } from "../domain/priority.js";
import { placeChoices } from "../places/places.js";
import { subscribe } from "../store/bus.js";
import { toast } from "../components/toast.js";
import { updateQuota, typing, modeCards, floatersEl, CARD_ICON, lab, usList, catName, usCount, usEmpty, cardOf, listCards, isLocked } from "./cards-model.js";

/* ---- drawing ---- */
export let renderAgain = false;
export function renderCards() {
  if (typing() || cardDrag) { renderAgain = true; return; }
  renderAgain = false;
  const hiddenCats = state.display.hiddenCats || [], allCards = listCards(), shown = allCards.filter((k) => !hiddenCats.includes(k.cat || "") && priOk(k)), floating = shown.filter((k) => k.pos), parked = shown.filter((k) => !k.pos);
  floatersEl.textContent = "";
  floating.forEach((k) => {
    const el = floatingCardEl(k, { kind: "event", color: floatColor(k), routine: !!(k.habit || k.tpl || k.quota), alarm: !!(k.ev && k.ev.alarm), deletable: !isLocked(k), dockLabel: "Move to the Unscheduled list" });
    if (k.quota) { const tag = mkEl("small", "usHabEst", ` ${k.left}/${k.times}`); el.querySelector(".fcName").after(tag); el.title = k.where.length ? `Placed in: ${k.where.join(", ")}` : "Weekly pool"; }
    el.setAttribute("role", "group");
    { const pt = priTags(k, true); if (pt) { $(".fcName", el).after(pt); el.dataset.pri = (k.urg ? "u" : "") + (k.imp ? "i" : ""); } }
    el.setAttribute("aria-label", `Unscheduled: ${k.name}. Drag onto the clock to set a time. Double-click to rename or open the gear. Press Enter to choose a time, arrow keys to move, Delete to remove.`);
    floatersEl.appendChild(el);
    placeCard(el, k);
  });
  usList.textContent = "";
  const order = state.display.labelOrder;
  const subHead = (text, n, color) => sharedSubHead(usList, text, n, color);
  const addRow = (k) => {
    const li = mkEl("li", "us" + (k.pos ? " floating" : ""), `<span class="usGrip" title="Drag onto the clock to set a time" aria-hidden="true">${CARD_ICON.grip}</span><span class="usDot" aria-hidden="true"></span><span class="usName" tabindex="0"></span><span class="usAct"><button type="button" class="eventAction" data-a="settings">${GEAR_ICON}</button><button type="button" class="eventAction unschedEventAction" data-a="dock">−</button><button type="button" class="eventAction deleteEventAction" data-a="del">×</button></span>`);
    li.dataset.id = k.id; li.style.setProperty("--c", eventColor(k));
    if (k.urg || k.imp) li.dataset.pri = (k.urg ? "u" : "") + (k.imp ? "i" : "");
    const nm = $(".usName", li); paintName(nm, k.name);
    if (k.tpl) li.classList.add("isHabit");   // everything made in Design is a habit
    if (k.habit) { li.classList.add("usHabit"); const hb = mkEl("small", "usHabEst", ` · routine${k.est ? " · " + k.est + "m" : ""}`); nm.append(hb); }
    if (k.quota) {
      li.classList.add("usHabit", "usQuota"); li.classList.toggle("usSpent", !k.left);
      nm.append(mkEl("small", "usHabEst", ` · ${"●".repeat(Math.min(k.used, k.times))}${"○".repeat(Math.max(0, k.times - k.used))} ${k.est % 60 ? k.est + "m" : k.est / 60 + "h"} to place`));
      { const pct = Math.round(Math.min(1, Math.max(0, 1 - k.est / (k.total || k.est || 1))) * 100); const bar = mkEl("span", "poolBar", "<i></i>"); bar.firstChild.style.width = pct + "%"; bar.title = `${pct}% placed in this day`; li.append(bar); }
      if (!k.pos) $('[data-a="dock"]', li).remove();
      nm.title = (k.where.length ? `Placed in: ${k.where.join(", ")}. ` : "Not placed yet. ") + "Drag onto the clock to place one session here. Double-click to edit.";
    }
    if (isLocked(k)) $('[data-a="del"]', li).remove();
    if (k.habit) { if (k.virtual) { $('[data-a="dock"]', li).remove(); $('[data-a="settings"]', li).remove(); nm.title = "Press Enter or drag onto the clock to set a time"; } }
    if (order !== "priority") { const pt = priTags(k); if (pt) nm.append(pt); }
    if (!k.virtual) nm.title = "Double-click to rename";
    const cn = catName(k); if (cn) li.title = cn;
    if ($('[data-a="settings"]', li)) lab($('[data-a="settings"]', li), `Edit settings for ${k.name}`); if ($('[data-a="del"]', li)) lab($('[data-a="del"]', li), `Delete ${k.name}`); if ($('[data-a="dock"]', li)) lab($('[data-a="dock"]', li), `Move ${k.name} to the list`);
    usList.appendChild(li);
  };
  // the same "group by" as the event list: by category, by priority, or by place
  if (groupByCatOrPri(usList, shown, order, addRow, (c) => evMono(c))) { /* category / priority: done */ }
  else if (order === "time") {   // by time: the ones waiting in the list, then the ones floating on the screen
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
  if (cnt) cnt.textContent = "";
}
/* a weekly pool is edited in place with three fields: name, days a week, minutes each */
export function editQuota(nameEl, k) {
  if (nameEl.querySelector(".qEdit")) return;
  const q = state.quotas.find((x) => x.id === k.quota);
  if (!q) return;
  const f = mkEl("div", "qEdit", `<input type="text" class="txt fcRen qeName" maxlength="40" aria-label="Routine name"><select class="qeTimes" aria-label="Days a week">${[1, 2, 3, 4, 5, 6, 7].map((n) => `<option value="${n}">${n}</option>`).join("")}</select><span>d/wk</span><input type="number" class="qeMin" min="5" max="720" step="5" aria-label="Minutes each"><span>min</span>`);
  const [nm, tm, mn] = [f.querySelector(".qeName"), f.querySelector(".qeTimes"), f.querySelector(".qeMin")];
  nm.value = q.name; tm.value = String(q.times); mn.value = String(q.minutes);
  nameEl.textContent = ""; nameEl.appendChild(f); nm.focus(); nm.select();
  let done = false;
  const finish = (ok) => {
    if (done) return; done = true;
    renderAgain = false; f.remove();
    if (ok && nm.value.trim()) updateQuota(q.id, { name: nm.value, times: Number(tm.value), minutes: Number(mn.value) }); else renderCards();
  };
  f.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") { e.preventDefault(); finish(true); } else if (e.key === "Escape") { e.preventDefault(); finish(false); } });
  f.addEventListener("focusout", () => setTimeout(() => { if (!f.contains(document.activeElement)) finish(true); }, 0));
  f.addEventListener("pointerdown", (e) => e.stopPropagation());
}
export const placeCard = placeFloating;   // (shared with places)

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
  subscribe("events", () => renderCards());   // hide / show a category, and habits moving between Scheduled and Unscheduled
  document.addEventListener("habits-changed", () => renderCards());
  let day = new Date().getDate(); setInterval(() => { if (new Date().getDate() !== day) { day = new Date().getDate(); renderCards(); } }, 60000);
  document.addEventListener("change", (e) => { if (e.target.matches && e.target.matches("#labelOrder, #lwOrder")) renderCards(); });
  addEventListener("resize", () => { if (!cardDrag) $$(".fc", floatersEl).forEach((el) => { const k = cardOf(el.dataset.id); if (k && k.pos) placeCard(el, k); }); });
}
