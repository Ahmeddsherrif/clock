import { $, MAX_NAME } from "../core/constants.js";
import { mkEl } from "../core/utils.js";
import { paintName, splitPrefix, renameRow, pfxRowHTML, startPrefix, rememberPrefix, fullName } from "../core/prefix.js";
import { fmt12, fmtHM } from "../domain/time.js";
import { eventColor } from "../state/load-and-backups.js";
import { save } from "../sync/persistence.js";
import { toast } from "../components/toast.js";
import { openEventSettings } from "../events/event-settings.js";
import { refreshUI } from "../settings/refresh-ui.js";
import { state } from "../store/data.js";
import { ensureEventPlace } from "../store/events.js";
import { openPlaceMenu } from "../places/place-picker.js";
import { placeColorOf, placeChoices } from "../places/places.js";
import { modeCards, addCard, removeCard, scheduleCard } from "./cards-model.js";
import { renderCards } from "./cards-view.js";
import { openTimePop, tpop } from "./popups.js";
import { openCalendar, calendarOpen, dropTargetAt, showDropGhost, hideDropGhost, dateEvent, showInboxPanel, showCalendarPane } from "../calendar/calendar-view.js";

/* Inbox: every unscheduled event (the same cards as the sidebar list) sorted by urgency, shown as the side panel of the calendar.
   Type it, flag it urgent / important, give it a size, then drag it onto the calendar, or arm it and click a time. Events dragged back here lose their time. */
const EST = [0, 5, 15, 30, 60, 120];
const GROUPS = [
  { key: "ui", title: "Urgent & important", hint: "do first", color: "#ff5d5d" },
  { key: "i", title: "Important", hint: "plan it", color: "#7b9cff" },
  { key: "u", title: "Urgent", hint: "get it out of the way", color: "#ffa94d" },
  { key: "", title: "Not urgent, not important", hint: "later / maybe", color: "#6b7280" },
];
let dumpEl, dumpBtn, win, listEl, input;
let showAllNow = false, dumpMode = false, pre, byName = false;
try { byName = localStorage.getItem("clock.inboxByName") === "1"; } catch {}
const NOW_CAP = 3;   // the "do first" group shows this many at once so the board never overwhelms
let dragged = false;   // a press that turned into a drag is not a click on the name
let armed = null, newUrg = false, newImp = false, newCat = "", groupBy = "urgency";   // (the grouping now follows state.display.labelOrder, the same group-by as Today)
const keyOf = (k) => (k.urg ? "u" : "") + (k.imp ? "i" : "") === "iu" ? "ui" : (k.urg ? "u" : "") + (k.imp ? "i" : "");
const fmtEst = (m) => (m ? (m >= 60 ? `${m / 60}h` : `${m}m`) : "–");
const cardById = (id) => modeCards().find((k) => k.id === id);
const changed = () => document.dispatchEvent(new Event("filter-changed"));   // the calendar and the inbox share the show / hide picks
function place(k, day, minute) {
  const len = k.est || (k.ev && k.ev.durationMinutes) || 30, at = Math.min(1435, minute);
  k.ev = { alarm: false, durationMinutes: len, reminder: false, windowMin: 60, chime: true, sound: "default" };
  if (armed === k.id) armed = null;
  const l = scheduleCard(k, fmtHM(at));
  if (!l) return;
  dateEvent(l, day); ensureEventPlace(l); toast(`${k.name} → ${fmt12(at)}`); render();
}
/** a click on the calendar while a card is armed puts it there */
export const armedCard = () => (armed ? cardById(armed) : null);
export function placeArmed(day, minute) { const k = armedCard(); if (k) place(k, day, minute); }


/* ---- categories in the Inbox: a filter bar (shared with the calendar's show / hide) and a per-item picker ---- */
let catBar, catMenu;
function renderCatBar(all) {
  if (!catBar) return;
  const hid = state.display.hiddenCats || [], cats = [...state.categories.map((c) => ({ id: c.id, name: c.name, color: c.color })), { id: "", name: "No category", color: state.uncategorizedColor }];
  catBar.textContent = "";
  cats.forEach((c) => {
    const n = all.filter((k) => (k.cat || "") === c.id).length, on = !hid.includes(c.id);
    const b = mkEl("button", "stCatChip"); b.type = "button"; b.style.setProperty("--cc", c.color); b.setAttribute("aria-pressed", String(on)); b.title = on ? "Hide " + c.name : "Show " + c.name;
    b.innerHTML = "<i></i><span></span><em></em>"; b.children[1].textContent = c.name; b.children[2].textContent = n ? String(n) : "";
    b.addEventListener("click", () => { const h = state.display.hiddenCats || (state.display.hiddenCats = []), j = h.indexOf(c.id); j < 0 ? h.push(c.id) : h.splice(j, 1); save(); refreshUI(); changed(); });
    catBar.append(b);
  });
}
function closeCatMenu() { if (catMenu) { catMenu.remove(); catMenu = null; } if (pickBtn) pickBtn.setAttribute("aria-expanded", "false"); }
function openCatMenu(anchor, k) {
  closeCatMenu();
  const m = mkEl("div", "stCatMenu"); m.setAttribute("role", "menu");
  const opt = (id, name, color) => { const b = mkEl("button", "stCatOpt" + ((k.cat || "") === id ? " on" : "")); b.type = "button"; b.style.setProperty("--cc", color); b.innerHTML = "<i></i><span></span>"; b.lastChild.textContent = name;
    b.addEventListener("click", () => { k.cat = id; if (id) state.display.hiddenCats = (state.display.hiddenCats || []).filter((x) => x !== id); closeCatMenu(); save(); refreshUI(); renderCards(); changed(); }); m.append(b); };
  state.categories.forEach((c) => opt(c.id, c.name, c.color)); opt("", "No category", state.uncategorizedColor);
  document.body.append(m); catMenu = m;
  const r = anchor.getBoundingClientRect(); m.style.left = Math.max(8, Math.min(innerWidth - m.offsetWidth - 8, r.left)) + "px"; m.style.top = Math.max(8, Math.min(innerHeight - m.offsetHeight - 8, r.bottom + 6)) + "px";
}
export const inboxElement = () => win;
export function renderInbox() { render(); }
function render() {
  if (!win || !calendarOpen()) return;
  const all = modeCards(), hid = state.display.hiddenCats || [];
  const po = state.display.priOnly || [], cards = all.filter((k) => !hid.includes(k.cat || "") && (!po.length || po.some((f) => (f === "u" ? k.urg : f === "i" ? k.imp : !k.urg && !k.imp))));   // same show / hide as the calendar sidebar
  renderNewCats();
  if (cards.length && !cards.some((k) => k.id === armed)) armed = null;
  listEl.textContent = "";
  if (!cards.length && all.length) listEl.append(mkEl("p", "stEmpty", "Every category with items is switched off above. Turn one on to see its items."));
  else if (!cards.length) listEl.append(mkEl("p", "stEmpty", "Get it out of your head: type it above and press Enter. Flag what is urgent or important, size it, and plan it later — nothing here is due until you put it on the calendar."));
  const row = (k) => {
    const li = mkEl("div", "stCard" + (armed === k.id ? " armed" : ""));
    li.dataset.id = k.id; li.style.setProperty("--c", eventColor(k));
    li.innerHTML = '<span class="stGrip" title="Drag onto the calendar" aria-hidden="true">⋮⋮</span><span class="stName"></span><span class="stAct"><button type="button" class="stBtn u" data-a="u" title="Urgent: has a deadline soon">Urgent</button><button type="button" class="stBtn i" data-a="i" title="Important: matters for your goals">Important</button><button type="button" class="stBtn" data-a="est" title="How long will it take? (click to change)"></button><button type="button" class="stBtn" data-a="time" title="Pick a time">🕒</button><button type="button" class="stBtn" data-a="gear" title="Settings" aria-label="Settings">⚙</button><button type="button" class="stBtn del" data-a="del" title="Delete">✕</button></span>';
    const nm = $(".stName", li);
    paintName(nm, k.name);
    $('[data-a="u"]', li).setAttribute("aria-pressed", String(!!k.urg)); $('[data-a="i"]', li).setAttribute("aria-pressed", String(!!k.imp));
    $('[data-a="est"]', li).textContent = fmtEst(k.est); $('[data-a="est"]', li).classList.toggle("none", !k.est);
    { const cat = state.categories.find((c) => c.id === k.cat), cb = mkEl("button", "stBtn stCatBtn"); cb.type = "button"; cb.dataset.a = "cat"; cb.title = "Set the category"; cb.style.setProperty("--cc", cat ? cat.color : state.uncategorizedColor);
      cb.innerHTML = "<i></i><span></span>"; cb.lastChild.textContent = cat ? cat.name : "Category"; $(".stAct", li).prepend(cb); }
    { const pn = (k.place || "").trim(), pb = mkEl("button", "stBtn stPlaceBtn" + (pn ? " has" : "")); pb.type = "button"; pb.dataset.a = "place"; pb.title = pn ? `Place: ${pn} (click to change)` : "Set the place"; pb.style.setProperty("--cc", pn ? placeColorOf(pn) : "transparent");
      pb.innerHTML = "<i></i><span></span>"; pb.lastChild.textContent = pn || "Place"; $(".stCatBtn", li).after(pb); }
    return li;
  };
  syncGroupChips();
  groupsFor(cards).forEach((g) => {   // one renderer for every grouping: a header (title, hint, count and total size), then the rows
    const mins = g.items.reduce((t, k) => t + (k.est || 0), 0);
    const h = mkEl("div", "stGroup"); h.style.setProperty("--g", g.color);
    h.innerHTML = "<b></b><small></small><em></em>"; h.children[0].textContent = g.title; h.children[1].textContent = g.hint || ""; h.children[2].textContent = `${g.items.length}${mins ? " · " + fmtEst(mins) : ""}`;
    listEl.append(h);
    const capped = g.cap && !showAllNow && g.items.length > g.cap;
    (capped ? g.items.slice(0, g.cap) : g.items).forEach((k) => listEl.append(row(k)));
    if (g.cap && g.items.length > g.cap) {
      const more = mkEl("button", "stMore", capped ? `+ ${g.items.length - g.cap} more urgent & important (hidden so it stays calm)` : "Show fewer"); more.type = "button";
      more.addEventListener("click", () => { showAllNow = !showAllNow; render(); }); listEl.append(more);
    }
  });
}
/** the groups of the chosen grouping, empty ones left out: [{ title, hint, color, items, cap? }] */
function groupsFor(cards) {
  const collator = (x, y) => x.localeCompare(y, undefined, { numeric: true, sensitivity: "base" });
  let groups;
  if (byName) {   // by prefix: groups A-Z, the ones without a prefix last, and A-Z inside each group
    const by = new Map(), none = [];
    cards.forEach((k) => { const { pre } = splitPrefix(k.name); if (!pre) none.push(k); else { const key = pre.toLowerCase(); if (!by.has(key)) by.set(key, { title: "[" + pre + "]", pre, items: [] }); by.get(key).items.push(k); } });
    groups = [...by.values()].sort((x, y) => collator(x.pre, y.pre)).map((g) => ({ ...g, color: eventColor(g.items[0]), items: g.items.sort((x, y) => collator(splitPrefix(x.name).rest, splitPrefix(y.name).rest)) }));
    groups.push({ title: "No prefix", color: "#6b7280", items: none.sort((x, y) => collator(x.name, y.name)) });
  } else if (state.display.labelOrder === "category") {
    groups = [...state.categories.map((c) => ({ id: c.id, title: c.name, color: c.color })), { id: "", title: "No category", color: state.uncategorizedColor }].map((c) => ({ ...c, items: cards.filter((k) => (k.cat || "") === c.id) }));
  } else if (state.display.labelOrder === "priority") {
    groups = GROUPS.map((g) => ({ ...g, cap: g.key === "ui" ? NOW_CAP : 0, items: cards.filter((k) => keyOf(k) === g.key) }));
  } else {   // by place: one group per place name, then the ones with none
    const seen = new Set();
    groups = [...placeChoices().map((c) => ({ title: c.name, color: placeColorOf(c.name), items: cards.filter((k) => (k.place || "").toLowerCase() === c.name.toLowerCase()) })), { title: "No place", color: "#6b7280", items: cards.filter((k) => !(k.place || "").trim()) }]
      .filter((g) => !seen.has(g.title.toLowerCase()) && seen.add(g.title.toLowerCase()));
  }
  return groups.filter((g) => g.items.length);
}
let grpSeg;
function syncGroupChips() { if (grpSeg) [...grpSeg.children].forEach((b) => b.setAttribute("aria-pressed", String(byName ? b.dataset.o === "name" : b.dataset.o === (state.display.labelOrder === "time" ? "place" : state.display.labelOrder)))); }
/* what the next new item gets: the flags and category picked in the composer (kept after each add) */
function applyNew(k) { k.urg = newUrg; k.imp = newImp; if (newCat && state.categories.some((c) => c.id === newCat)) k.cat = newCat; }
function resetNew() {
  // the picks stay until you change them: a list of similar items keeps its flags and category
  if (win) win.querySelectorAll(".stFlag.u, .stFlag.i").forEach((b) => b.setAttribute("aria-pressed", String(b.classList.contains("u") ? newUrg : newImp)));
  renderNewCats(); renderPreview();
}
let pickBtn;
function hiddenCount() { return (state.display.hiddenCats || []).length; }
function renderNewCats() {   // the one category button: shows the pick for the next item, and how many categories are hidden
  if (!pickBtn) return;
  const cat = state.categories.find((c) => c.id === newCat), hid = hiddenCount();
  pickBtn.style.setProperty("--cc", cat ? cat.color : "transparent");
  pickBtn.classList.toggle("has", !!cat);
  pickBtn.children[1].textContent = cat ? cat.name : "Category";
  pickBtn.children[2].textContent = hid ? `${hid} hidden` : "";
  if (catMenu && catMenu.dataset.src === "new") fillNewCatMenu(catMenu);
}
function renderPreview() {}
function fillNewCatMenu(m) {
  m.textContent = "";
  const hid = state.display.hiddenCats || [];
  const row = (id, name, color) => {
    const r = mkEl("div", "stCatRow" + (newCat === id && id ? " on" : "")); r.style.setProperty("--cc", color);
    const pick = mkEl("button", "stCatPick"); pick.type = "button"; pick.setAttribute("role", "menuitemradio"); pick.setAttribute("aria-checked", String(newCat === id));
    pick.innerHTML = "<i></i><span></span>"; pick.lastChild.textContent = name;
    pick.addEventListener("click", () => { newCat = newCat === id ? "" : id; if (id && hid.includes(id)) state.display.hiddenCats = hid.filter((x) => x !== id); closeCatMenu(); save(); refreshUI(); changed(); renderNewCats(); (dumpMode ? dumpEl : input).focus(); });
    const eye = mkEl("button", "stCatEye"); eye.type = "button"; const shown = !(state.display.hiddenCats || []).includes(id); eye.setAttribute("aria-pressed", String(shown)); eye.title = shown ? "Hide " + name : "Show " + name; eye.setAttribute("aria-label", eye.title);
    eye.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
    eye.addEventListener("click", () => { const h = state.display.hiddenCats || (state.display.hiddenCats = []), j = h.indexOf(id); j < 0 ? h.push(id) : h.splice(j, 1); save(); refreshUI(); changed(); renderNewCats(); });
    r.append(pick, eye); m.append(r);
  };
  state.categories.forEach((c) => row(c.id, c.name, c.color)); row("", "No category", state.uncategorizedColor);
}
function toggleNewCatMenu(anchor) {
  if (catMenu && catMenu.dataset.src === "new") { closeCatMenu(); return; }
  closeCatMenu();
  const m = mkEl("div", "stCatMenu stCatMenuNew"); m.setAttribute("role", "menu"); m.dataset.src = "new";
  fillNewCatMenu(m); document.body.append(m); catMenu = m; anchor.setAttribute("aria-expanded", "true");
  const r = anchor.getBoundingClientRect(); m.style.left = Math.max(8, Math.min(innerWidth - m.offsetWidth - 8, r.left)) + "px"; m.style.top = Math.max(8, Math.min(innerHeight - m.offsetHeight - 8, r.bottom + 6)) + "px";
}
function toggleDump(on) {
  dumpMode = on; dumpEl.hidden = !on; input.closest(".pfxRow").hidden = on; dumpBtn.textContent = on ? "Single line" : "Brain dump";
  if (on) dumpEl.focus(); else input.focus();
}
function dumpAll() {
  const lines = dumpEl.value.split(/\n+/).map((x) => x.trim()).filter(Boolean);
  let n = 0; lines.forEach((name) => { const k = addCard({ name: name.slice(0, MAX_NAME) }); if (k) { applyNew(k); n++; } });
  save(); resetNew(); dumpEl.value = ""; if (n) toast(`${n} item${n > 1 ? "s" : ""} added`); toggleDump(false); render();
}

function addFromInput() {
  const name = input.value.trim(); if (!name) return;
  rememberPrefix(pre);
  const k = addCard({ name: fullName(pre, input, MAX_NAME) });
  if (!k) return;
  applyNew(k); save(); resetNew();
  input.value = ""; render(); input.focus();
}
export function openStressors() { openCalendar("calendar"); showInboxPanel(); render(); input.focus(); }

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  win = mkEl("section", "stDock");
  win.id = "stDock"; win.setAttribute("aria-label", "Unscheduled");
  win.innerHTML = `<div class="stLeft"><div class="stAdd"><div class="stAddRow">${pfxRowHTML({ max: MAX_NAME, placeholder: "What is on your mind? Type it, Enter", aria: "New inbox item", preClass: "stPre", nmClass: "stIn" })}<textarea class="stDump" rows="5" hidden placeholder="Dump everything on your mind, one per line. Sort it afterwards." aria-label="Brain dump"></textarea><div class="stAddOpts"><button type="button" class="stFlag u" aria-pressed="false" title="Has a deadline soon (Alt+U)">Urgent</button><button type="button" class="stFlag i" aria-pressed="false" title="Matters for your goals (Alt+I)">Important</button><button type="button" class="stPickBtn" aria-haspopup="menu" aria-expanded="false" title="Category for the new item, and which categories to show"><i></i><span>Category</span><em></em><svg class="stCaret" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button><button type="button" class="stFlag stDumpBtn" title="Add many items at once">Brain dump</button><button type="button" class="stFlag stDumpGo" hidden>Add all</button></div></div></div><div class="stList"></div></div>`;
  listEl = $(".stList", win); input = $(".stIn", win); pre = $(".stPre", win); startPrefix(pre);
  pre.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Escape") pre.blur(); });
  // group chips: the same Category / Priority / Place chips as Today (they share state.display.labelOrder)
  grpSeg = mkEl("div", "agSeg stGroupSeg"); grpSeg.setAttribute("role", "group"); grpSeg.setAttribute("aria-label", "Group unscheduled by");
  grpSeg.innerHTML = '<button type="button" data-o="category">Category</button><button type="button" data-o="priority">Priority</button><button type="button" data-o="place">Place</button><button type="button" data-o="name">Prefix</button>';
  grpSeg.style.gridTemplateColumns = "repeat(4, 1fr)";
  grpSeg.addEventListener("click", (e) => { const b = e.target.closest("button[data-o]"); if (!b) return; byName = b.dataset.o === "name"; try { localStorage.setItem("clock.inboxByName", byName ? "1" : "0"); } catch {} if (byName) { syncGroupChips(); render(); return; } const sel = $("#labelOrder"); sel.value = b.dataset.o; sel.dispatchEvent(new Event("change", { bubbles: true })); syncGroupChips(); render(); });
  $(".stLeft", win).insertBefore(mkEl("div", "agBar stGroupBar"), listEl); $(".stGroupBar", win).append(grpSeg); syncGroupChips();
  document.addEventListener("filter-changed", () => { renderCards(); render(); });
  document.addEventListener("pointerdown", (e) => { if (catMenu && !catMenu.contains(e.target) && !e.target.closest(".stCatBtn, .stPickBtn")) closeCatMenu(); }, true);
  dumpEl = $(".stDump", win); dumpBtn = $(".stDumpBtn", win);
  const dumpGo = $(".stDumpGo", win);
  dumpBtn.addEventListener("click", () => { toggleDump(!dumpMode); dumpGo.hidden = !dumpMode; });
  dumpGo.addEventListener("click", () => { dumpAll(); dumpGo.hidden = true; });
  dumpEl.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Escape") { toggleDump(false); dumpGo.hidden = true; } else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); dumpAll(); dumpGo.hidden = true; } });
  input.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.altKey && /^[ui]$/i.test(e.key)) { e.preventDefault(); $(".stFlag." + e.key.toLowerCase(), win).click(); return; } if (e.key === "Enter") { e.preventDefault(); addFromInput(); } else if (e.key === "Escape") { input.value ? (input.value = "") : input.blur(); } });
  pickBtn = $(".stPickBtn", win); pickBtn.addEventListener("click", () => toggleNewCatMenu(pickBtn)); renderNewCats();
  win.querySelectorAll(".stFlag.u, .stFlag.i").forEach((b) => b.addEventListener("click", () => { const urg = b.classList.contains("u"); if (urg) newUrg = !newUrg; else newImp = !newImp; b.setAttribute("aria-pressed", String(urg ? newUrg : newImp)); (dumpMode ? dumpEl : input).focus(); }));
  listEl.addEventListener("click", (e) => {
    const li = e.target.closest(".stCard"); if (!li) return;
    const k = cardById(li.dataset.id); if (!k || e.target.closest("input")) return;
    const b = e.target.closest("[data-a]");
    if (!b && dragged) return;
    if (!b && e.target.closest(".stName")) { rename(e.target.closest(".stName"), k); return; }
    if (!b) { armed = armed === k.id ? null : k.id; render(); if (armed) showCalendarPane(); return; }
    const a = b.dataset.a;
    if (a === "u") k.urg = !k.urg; else if (a === "i") k.imp = !k.imp;
    else if (a === "est") k.est = EST[(EST.indexOf(k.est || 0) + 1) % EST.length];
    else if (a === "del") { removeCard(k); return; }
    else if (a === "cat") { openCatMenu(b, k); return; }
    else if (a === "place") { openPlaceMenu(b, { get: () => k.place || "", set: (v) => { k.place = v; if (v && k.ev && k.ev.alarm) { k.ev.alarm = false; if (!(k.ev.durationMinutes > 0)) k.ev.durationMinutes = k.est || 30; } save(); renderCards(); render(); } }); return; }
    else if (a === "time") { openTimePop(k, b); return; }
    else if (a === "gear") { openEventSettings(k.id, b); return; }
    save(); renderCards(); render();
  });
  const rename = (nm, k) => {   // click the name: rename in place
    const rr = renameRow(k.name, MAX_NAME, "stRen"), inp = rr.row;
    nm.textContent = ""; nm.append(inp); rr.nm.focus(); rr.nm.select();
    let done = false; const fin = (ok) => { if (done) return; done = true; const v = rr.value().slice(0, MAX_NAME); if (ok && v) { k.name = v; save(); } renderCards(); render(); };
    inp.addEventListener("keydown", (ev) => { ev.stopPropagation(); if (ev.key === "Enter") fin(true); else if (ev.key === "Escape") fin(false); });
    inp.addEventListener("focusout", (ev) => { if (!rr.inRow(ev)) fin(true); });
  };
  // dragging works with a finger, a pen or a mouse: grab the handle (a mouse can grab the whole card), move over the timeline, let go
  listEl.addEventListener("pointerdown", (e) => {
    dragged = false;
    const li = e.target.closest(".stCard"); if (!li || e.target.closest("button, input") || (e.button || 0) !== 0) return;
    if (!e.target.closest(".stGrip") && e.pointerType !== "mouse") return;   // a finger on the rest of the card scrolls the list
    const k = cardById(li.dataset.id); if (!k) return;
    e.preventDefault();
    const fly = mkEl("div", "stFly"); fly.textContent = k.name; document.body.append(fly);
    li.classList.add("dragging");
    let last = e, raf = 0; dragged = false;
    const move = (ev) => { last = ev; if (Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) > 5) dragged = true; fly.style.left = `${ev.clientX}px`; fly.style.top = `${ev.clientY}px`; showDropGhost(dropTargetAt(ev.clientX, ev.clientY), k); };
    const scroll = () => {   // near the top or bottom of the day grid: scroll it
      const t = dropTargetAt(last.clientX, last.clientY);
      if (t && t.scroller) { const r = t.scroller.getBoundingClientRect(), d = last.clientY < r.top + 36 ? -8 : last.clientY > r.bottom - 36 ? 8 : 0; if (d) { t.scroller.scrollTop += d; showDropGhost(dropTargetAt(last.clientX, last.clientY), k); } }
      raf = requestAnimationFrame(scroll);
    };
    const done = (ev) => {
      removeEventListener("pointermove", move); removeEventListener("pointerup", done); removeEventListener("pointercancel", done); cancelAnimationFrame(raf);
      fly.remove(); hideDropGhost(); li.classList.remove("dragging");
      const t = ev.type === "pointerup" && dropTargetAt(ev.clientX, ev.clientY);
      if (t) place(k, t.day, t.minute);
    };
    addEventListener("pointermove", move); addEventListener("pointerup", done); addEventListener("pointercancel", done);
    move(e); raf = requestAnimationFrame(scroll);
  });
  document.addEventListener("cards-rendered", render);
  document.addEventListener("keydown", (e) => {   // Escape first lets go of an armed card, before the calendar closes
    if (e.key !== "Escape" || !armed || !calendarOpen() || (tpop && !tpop.hidden) || e.target.closest(".stRen, .stIn")) return;
    e.stopImmediatePropagation(); armed = null; render();
  }, true);
  // the entry point: a button next to "+" in the Unscheduled header
  const head = $("#unsched .usHead");
  if (head) {
    const b = mkEl("button", "usStress", "Plan"); b.type = "button"; b.id = "usStress"; b.title = "Open in the calendar: sort by urgency and plan"; b.setAttribute("aria-label", "Plan in the calendar");
    head.insertBefore(b, $("#usAdd")); b.addEventListener("click", () => openStressors());
  }
}
