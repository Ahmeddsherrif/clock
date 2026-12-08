import { $, GEAR_ICON } from "../core/constants.js";
import { mkEl } from "../core/utils.js";
import { state } from "../store/data.js";
import { save } from "../sync/persistence.js";
import { toast } from "../components/toast.js";
import { pushUndo } from "../components/undo-bar.js";
import { clockNow } from "../schedule/day-view.js";
import { placeLabelItems } from "../dial/face.js";
import { isPlaceMode } from "../ui/add-mode.js";
import { CARD_ICON, freeSpot } from "../unscheduled/cards-model.js";
import { toMin } from "../domain/time.js";
import { floatingCardEl, placeFloating, posAt, PALETTE } from "../shared/floating.js";
import { startCardPress } from "../shared/card-drag.js";
import { registerFloaters } from "../shared/kinds.js";
import { priOk, catGroups, groupByCatOrPri } from "../shared/list-groups.js";
import { placeApi, renderPlaces } from "./places.js";
import { paintName, pfxRowHTML, splitPrefix, joinPrefix } from "../core/prefix.js";
import { mountCatPicker } from "../events/category-picker.js";
import { eventColor, floatColor } from "../state/load-and-backups.js";
import { PRI_GROUPS, priKey, priTags } from "../domain/priority.js";

/* Places sidebar. In Place mode (Today, Design and Plan) the left sidebar is all about places: Scheduled places (the arcs on the dial)
   and Unscheduled places (no time yet). Unscheduled ones are docked in the list or float on the screen, with − (dock) and × (delete),
   a category and a gear, exactly like unscheduled events. Drag one onto the clock to give it a time. */
const LS = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
const A = placeApi;
let side, schedUl, usUl, floaters, tab = "sched";
const cards = () => (state.placeCards || (state.placeCards = []));
const ctxMatch = (k) => { const c = A.ctx(); return c.tpl ? k.tpl === c.tpl : !k.tpl && (!k.date || k.date === c.date); };
const pools = () => (state.placePools || (state.placePools = []));
/** weekly pools of places (Design): "N sessions a week, M minutes each". A session is a place of the pool (place.quota) in one template; the pool waits in Unscheduled
    until every session is placed. The card is virtual: its fields read and write the pool itself. */
const poolUsed = (q) => new Set(A.places().filter((p) => p.tpl && p.quota === q.id).map((p) => p.tpl)).size;
const poolRemaining = (q, tpl) => Math.max(0, q.minutes - A.places().filter((p) => p.tpl === tpl && p.quota === q.id).reduce((a, p) => a + A.lenOf(p), 0));
function poolCards() {
  const c = A.ctx(); if (!c.tpl) return [];
  return pools().map((q) => {
    const here = A.places().some((p) => p.tpl === c.tpl && p.quota === q.id), rem = poolRemaining(q, c.tpl), left = Math.max(0, q.times - poolUsed(q));
    if (!(rem > 0 && (here || left > 0))) return null;
    const k = { id: "pool_" + q.id, pool: q.id, tpl: c.tpl, date: "", virtual: true, times: q.times, left, len: rem };
    for (const key of ["name", "color", "cat", "urg", "imp", "pos"]) Object.defineProperty(k, key, { get: () => q[key], set: (v) => { q[key] = v; }, enumerable: true });
    return k;
  }).filter(Boolean);
}
const mine = () => cards().filter(ctxMatch).concat(poolCards());
const catOf = (id) => state.categories.find((c) => c.id === id);
const done = () => { save(); render(); renderPlaces(); };

/* ---- list rows ---- */
function row(k, scheduled) {
  const li = mkEl("li", "us plSideRow" + (k.pos ? " floating" : ""), `<span class="usGrip" aria-hidden="true">${CARD_ICON.grip}</span><span class="usDot" aria-hidden="true"></span><span class="usName" tabindex="0"></span><small class="plSideT"></small><span class="usAct"><button type="button" class="eventAction" data-a="settings">${GEAR_ICON}</button><button type="button" class="eventAction unschedEventAction" data-a="dock">−</button><button type="button" class="eventAction deleteEventAction" data-a="del">×</button></span>`);
  li.dataset.id = k.id; li.style.setProperty("--c", floatColor(k, true));
  const nm = $(".usName", li); paintName(nm, k.name); nm.title = "Double-click to rename";
  const cat = catOf(k.cat); if (cat) li.title = cat.name;
  if (k.tpl) { li.classList.add("isHabit", "usHabit"); const mins = k.len || A.lenOf(k), hb = mkEl("small", "usHabEst", k.pool ? ` · ${"●".repeat(Math.min(k.times - k.left, k.times))}${"○".repeat(k.left)} ${mins % 60 ? mins + "m" : mins / 60 + "h"} to place` : ` · routine${mins ? " · " + (mins % 60 ? mins + "m" : mins / 60 + "h") : ""}`); nm.append(hb); }   // everything made in Design (planning) is a routine, places too
  if (dsp().labelOrder !== "priority") { const pt = priTags(k); if (pt) $(".usName", li).after(pt); }
  if (scheduled) $(".plSideT", li).textContent = `${A.fmt(k.start)} – ${A.fmt(k.end)}`; else $(".plSideT", li).remove();   // unscheduled: one row, like an unscheduled event
  const set = $('[data-a="settings"]', li), dock = $('[data-a="dock"]', li), del = $('[data-a="del"]', li);
  set.setAttribute("aria-label", `Edit settings for ${k.name}`); del.setAttribute("aria-label", `Delete ${k.name}`);
  if (scheduled) {
    dock.title = "Unschedule: it floats here until you set a time"; dock.setAttribute("aria-label", `Unschedule ${k.name}`);
    if (!A.editable(k)) { li.classList.add("ro"); set.disabled = dock.disabled = del.disabled = true; }
    set.onclick = (e) => { e.stopPropagation(); A.openPlaceSettings(k, set); };
    dock.onclick = (e) => { e.stopPropagation(); unschedule(k); };
    del.onclick = (e) => { e.stopPropagation(); A.removePlace(k); };
    li.ondblclick = (e) => { if (!e.target.closest(".eventAction")) A.openPlaceSettings(k, set); };
  } else {
    dock.title = "Move to the Unscheduled list"; dock.setAttribute("aria-label", `Move ${k.name} to the list`);
    if (!k.pos) dock.hidden = true;
    set.onclick = (e) => { e.stopPropagation(); cardSettings(k, set); };
    dock.onclick = (e) => { e.stopPropagation(); k.pos = null; done(); };
    del.onclick = (e) => { e.stopPropagation(); removeCard(k); };
    li.ondblclick = (e) => { if (!e.target.closest(".eventAction")) cardSettings(k, set); };
    li.addEventListener("pointerdown", (e) => startCardPress(e, k, li, "list", HOOKS));
  }
  return li;
}
/* the same filters and group-by as the event list (they share state.display): category, place, time (now / upcoming / past) and priority */
const dsp = () => state.display;
function secOf(p) {
  const n = clockNow(), m = n.getHours() * 60 + n.getMinutes(), a = ((p.start % 1440) + 1440) % 1440, b = a + A.lenOf(p);
  if (b > 1440 ? (m >= a || m < b - 1440) : (m >= a && m < b)) return "now";
  return b <= m ? "past" : "upcoming";
}
const TIME_SECS = [["now", "Happening now", "#5fcf9f"], ["upcoming", "Upcoming", "#7b9cff"], ["past", "Past", "#9aa6b8"]];
const agHead = (ul, text, color, cls = "") => { const h = mkEl("li", "agGroup sectionCategoryGroup" + cls); if (color) h.style.setProperty("--g", color); h.textContent = text; ul.appendChild(h); };
function groupSched(ul, items) {
  const order = dsp().labelOrder || "category", add = (p) => ul.appendChild(row(p, true));
  if (order === "time") TIME_SECS.forEach(([k, title, color]) => { const g = items.filter((p) => secOf(p) === k); if (g.length) { agHead(ul, title, color, " priGroup"); g.forEach(add); } });
  else if (order === "priority") PRI_GROUPS.forEach((g) => { const it = items.filter((p) => priKey(p) === g.key); if (it.length) { agHead(ul, g.title, g.color, " priGroup"); it.forEach(add); } });
  else if (order === "place") items.forEach((p) => { agHead(ul, p.name || "Place", p.color, " priGroup"); add(p); });
  else catGroups().forEach((c) => { const g = items.filter((p) => (p.cat || "") === c.id); if (!g.length) return; agHead(ul, c.name); g.forEach(add); });
}
function groupUnsched(ul, items) {
  const order = dsp().labelOrder || "category", add = (k) => ul.appendChild(row(k, false));
  if (!groupByCatOrPri(ul, items, order, add)) items.forEach(add);
}
export function render() {
  if (!side) return;
  const hid = dsp().hiddenCats || [], hidP = dsp().hiddenPlaces || [], hidT = dsp().hiddenTimes || [];
  const sched = A.listed().filter((p) => priOk(p) && !hid.includes(p.cat || "") && !hidP.includes(p.id) && !hidT.includes(secOf(p))).sort((a, b) => a.start - b.start);
  const un = mine().filter((k) => priOk(k) && !hid.includes(k.cat || ""));
  schedUl.textContent = ""; usUl.textContent = ""; floaters.textContent = "";
  groupSched(schedUl, sched);
  groupUnsched(usUl, un);
  un.filter((k) => k.pos).forEach((k) => {
    const el = floatingCardEl(k, { kind: "place", color: floatColor(k, true), routine: !!k.tpl, dockLabel: "Move to the Unscheduled list" });
    el.setAttribute("aria-label", `Unscheduled place: ${k.name}. Drag onto the clock to set a time. Double-click for settings.`);
    floaters.appendChild(el); placeFloating(el, k);
  });
  cnt = { s: sched.length, u: un.length };
  $("#plSchedCount").textContent = String(cnt.s); $("#plUsCount").textContent = String(cnt.u);
  $("#plSchedEmpty").hidden = cnt.s > 0; $("#plUsEmpty").hidden = cnt.u > 0;
  paintTabs();
}
/* the Scheduled | Unscheduled tabs of the controls card follow the places while Place mode is on (and the events otherwise) */
let cnt = { s: 0, u: 0 };
function paintTabs() {
  const tabs = $("#agTabs"), sN = $("#tabSchedN"), uN = $("#tabUnschedN"); if (!tabs || !sN || !uN) return;
  const pm = isPlaceMode(), cur = pm ? tab : ($("#agendaBody") || {}).dataset?.tab;
  tabs.querySelectorAll("button[data-t]").forEach((b) => { const v = String(b.dataset.t === cur); if (b.getAttribute("aria-selected") !== v) b.setAttribute("aria-selected", v); });
  const sv = pm ? String(cnt.s) : ($("#schedCount") ? $("#schedCount").textContent : "0"), us = $("#usCount"), uv = pm ? String(cnt.u) : (us && !us.hidden ? us.textContent : "0");
  if (sN.textContent !== sv) sN.textContent = sv; if (uN.textContent !== uv) uN.textContent = uv;
}

/* ---- scheduled <-> unscheduled ---- */
/** where a place's pill is on the screen now, as a floating position (like an event, it floats right where it was) */
function pillPos(p) {
  const it = placeLabelItems.find((x) => x.p === p && x.lbl.isConnected), bg = it && it.lbl.querySelector(".plLbBg");
  if (bg) { const r = bg.getBoundingClientRect(); if (r.width) return posAt(r.left + r.width / 2, r.top + r.height / 2); }
  return freeSpot();
}
/** the card a scheduled place becomes when it is taken off the clock. A session of a weekly pool keeps its pool in `poolFrom`,
    so wiring it back is again a session of that pool. */
const cardFromPlace = (p) => ({ id: A.uid(), name: p.name, color: p.color, cat: p.cat || "", urg: !!p.urg, imp: !!p.imp, tpl: p.tpl || "", date: p.date || "", len: A.lenOf(p), poolFrom: p.quota || "", pos: pillPos(p) });
function unschedule(p) {
  const i = A.places().indexOf(p); if (i < 0) return;
  const k = cardFromPlace(p);   // it floats right where its pill was (also a session of a pool: it is not sent back to the pool)
  state.places = A.places().filter((x) => x !== p); cards().push(k);
  done();
  pushUndo(`Unscheduled place: ${p.name}`, () => { state.placeCards = cards().filter((x) => x !== k); A.places().splice(Math.min(i, A.places().length), 0, p); done(); });
}
/** every scheduled place of this day / template goes off the clock and floats where it was (one undo) */
function unscheduleAll() {
  const items = A.listed().filter(A.editable); if (!items.length) return toast("No scheduled places to unschedule");
  const before = A.places().slice(), made = items.map(cardFromPlace);   // read every pill's spot before any is removed
  state.places = A.places().filter((x) => !items.includes(x)); cards().push(...made); done();
  pushUndo(`Unscheduled ${items.length} place${items.length > 1 ? "s" : ""}`, () => { state.placeCards = cards().filter((x) => !made.includes(x)); state.places = before; done(); });
}
function clearScheduled() {
  const gone = A.listed().filter(A.editable); if (!gone.length) return toast("No scheduled places to delete");
  const before = A.places().slice(); state.places = A.places().filter((x) => !gone.includes(x)); done(); A.commit && A.commit();
  pushUndo(`Deleted ${gone.length} scheduled place${gone.length > 1 ? "s" : ""}`, () => { state.places = before; done(); A.commit && A.commit(); });
}
/** the weekly pool a card belongs to: the pool card itself, or a session that was unscheduled from one (if it still exists) */
const poolOf = (k) => k.pool || (k.poolFrom && pools().some((q) => q.id === k.poolFrom) ? k.poolFrom : "");
/** give an unscheduled place a time: at `at` minutes (from a drop on the clock) or the first free stretch */
function schedule(k, at) {
  const c = A.ctx(), tpl = k.tpl || c.tpl, date = tpl ? "" : k.date || c.date;
  let start = null, len = k.len;
  if (typeof at === "number") {
    const probe = { id: "_", tpl, date, enabled: true };
    for (const l of [k.len, 240, 180, 120, 90, 60, 30, 15, 5]) if (l <= k.len && start === null && !A.clash(probe, at, l)) { start = A.mod(at); len = l; }
    if (start === null) { const b = A.clash(probe, at, 5); toast(`${b ? b.name : "Another place"} is already there: drop it on a free time`, "error"); return false; }
  } else { const f = A.freeSlot(tpl, k.len, date); if (!f) { toast("The day is full: shorten a place to add another"); return false; } start = f.start; len = f.len; }
  const p = { id: A.uid(), name: k.name, icon: "", color: k.color, cat: k.cat || "", urg: !!k.urg, imp: !!k.imp, enabled: true, tpl, date, start, end: A.mod(start + len), ...(poolOf(k) ? { quota: poolOf(k) } : {}) };
  if (!k.pool) state.placeCards = cards().filter((x) => x !== k);
  A.places().push(p);
  if (state.display.showPlaces === false) state.display.showPlaces = true;
  done();
  pushUndo(`Scheduled place: ${k.name}`, () => { state.places = A.places().filter((x) => x !== p); if (!k.pool) cards().push(k); done(); });
  return true;
}
function removeCard(k) {
  if (k.pool) { const q = pools().find((x) => x.id === k.pool), i = pools().indexOf(q); if (!q) return; state.placePools = pools().filter((x) => x !== q); done(); pushUndo(`Removed pool: ${q.name}`, () => { pools().splice(Math.min(i, pools().length), 0, q); done(); }); return; }
  const i = cards().indexOf(k); if (i < 0) return;
  state.placeCards = cards().filter((x) => x !== k); done();
  pushUndo(`Removed: ${k.name}`, () => { cards().splice(Math.min(i, cards().length), 0, k); done(); });
}
/** a new unscheduled place: floating at `pos`, or docked in the list when pos is null */
function newPlaceCard(name, cat, pos) {
  const c = A.ctx(); if (cards().length >= 60) { toast("60 unscheduled places is the max"); return null; }
  const used = new Set(mine().map((x) => x.color));
  const k = { id: A.uid(), name: String(name).trim().slice(0, 60) || "New place", color: PALETTE.find((x) => !used.has(x)) || PALETTE[0], cat: cat || "", urg: false, imp: false, tpl: c.tpl, date: c.tpl ? "" : c.date, len: 120, pos };
  cards().push(k); if (!pos) setTab("unsched"); done();
  pushUndo(`Added: ${k.name}`, () => { state.placeCards = cards().filter((x) => x !== k); done(); });
  return k;
}
export function addUnscheduledPlace({ name, cat = "", pos = null }) { return newPlaceCard(name, cat, pos); }
export function addUnscheduled(name = "") {
  const k = newPlaceCard(name, "", null); if (!k) return;
  const nm = usUl.querySelector(`li[data-id="${k.id}"] .usName`); if (nm) rename(nm, k);
}
function rename(nameEl, k) {
  const inp = mkEl("input", "txt fcRen"); inp.value = k.name; inp.maxLength = 60; inp.setAttribute("aria-label", "Place name");
  nameEl.textContent = ""; nameEl.appendChild(inp); inp.focus(); inp.select();
  let fin = false; const end = (ok) => { if (fin) return; fin = true; const v = inp.value.trim(); if (ok && v) k.name = v.slice(0, 60); save(); render(); };
  inp.onkeydown = (e) => { e.stopPropagation(); if (e.key === "Enter") end(true); else if (e.key === "Escape") end(false); };
  inp.onblur = () => end(true); inp.onpointerdown = (e) => e.stopPropagation();
}
/* the gear of an unscheduled place: a small pop-up with name, length, category and colour (same look as the event form) */
let pop;
function cardSettings(k, anchor) {
  if (!pop) { pop = mkEl("div", "quick placeQuick"); pop.hidden = true; document.body.append(pop); document.addEventListener("pointerdown", (e) => { if (!pop.hidden && !pop.contains(e.target) && !e.target.closest('[data-a="settings"], .plFloat')) pop.hidden = true; }); document.addEventListener("keydown", (e) => { if (e.key === "Escape") pop.hidden = true; }); }
  pop.innerHTML = `<div class="evForm"><label class="evField"><span>Name</span>${pfxRowHTML({ max: 60, placeholder: "Place name", aria: "Place name", preAttrs: 'data-f="pre"', nmAttrs: 'data-f="name"' })}</label><div class="evGrid"><label class="evField eventDuration"><span>Minutes</span><input type="number" min="5" max="1440" step="5" data-f="len" aria-label="Duration in minutes"></label></div><div class="qCats" data-catpicker role="group" aria-label="Category"></div><div class="evPri" role="group" aria-label="Priority"><span>Priority</span><button type="button" class="evPriBtn u" data-pri="urg">Urgent</button><button type="button" class="evPriBtn i" data-pri="imp">Important</button></div><div class="plSw" role="radiogroup" aria-label="Colour"></div></div><div class="qAct"><button type="button" class="btn" data-a="del">Delete</button><button type="button" class="btn pri" data-a="ok">Done</button></div>`;
  const q = (s) => pop.querySelector(s), nm = q("[data-f=name]"), ln = q("[data-f=len]"), pre = q("[data-f=pre]"), sw = q(".plSw");
  { const sp = splitPrefix(k.name); pre.value = sp.pre; nm.value = sp.rest; } const pq = k.pool ? pools().find((x) => x.id === k.pool) : null;
  ln.value = pq ? pq.minutes : k.len;
  if (pq) { const w = mkEl("label", "evField", `<span>Sessions per week</span><input type="number" min="1" max="7" step="1" data-f="times" aria-label="Sessions per week">`), ti = w.querySelector("input"); ti.value = pq.times; ti.onchange = () => { const v = Math.round(Number(ti.value)); if (v >= 1 && v <= 7) pq.times = v; else ti.value = pq.times; save(); render(); }; q(".evGrid").after(w); }
  mountCatPicker(q("[data-catpicker]"), { get: () => k.cat || "", set: (id) => { k.cat = id; save(); render(); } });
  const paint = () => sw.querySelectorAll(".plDot").forEach((b) => b.classList.toggle("on", b.dataset.c === k.color));
  PALETTE.forEach((c) => { const b = mkEl("button", "plDot"); b.type = "button"; b.style.background = c; b.dataset.c = c; b.setAttribute("aria-label", c); b.onclick = () => { k.color = c; save(); paint(); render(); }; sw.append(b); }); paint();
  const pp = () => pop.querySelectorAll(".evPriBtn").forEach((b) => b.setAttribute("aria-pressed", String(!!k[b.dataset.pri]))); pp();
  pop.querySelector(".evPri").onclick = (e) => { const b = e.target.closest(".evPriBtn"); if (!b) return; k[b.dataset.pri] = !k[b.dataset.pri]; save(); pp(); render(); };
  nm.oninput = pre.oninput = () => { const v = nm.value.trim(); if (!v) return; k.name = joinPrefix(pre.value, v).slice(0, 60); save(); };
  ln.onchange = () => { const v = Math.round(Number(ln.value)); if (v >= 5 && v <= 1440) { if (pq) pq.minutes = v; else k.len = v; } else ln.value = pq ? pq.minutes : k.len; save(); render(); };
  q("[data-a=ok]").onclick = () => { pop.hidden = true; render(); };
  q("[data-a=del]").onclick = () => { pop.hidden = true; removeCard(k); };
  pop.hidden = false;
  const r = anchor.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight;
  pop.style.left = Math.max(8, Math.min(r.right + 10, innerWidth - w - 8)) + "px"; pop.style.top = Math.max(8, Math.min(r.top, innerHeight - h - 8)) + "px"; nm.focus();
}

/* ---- dragging an unscheduled place: the controller is shared with events (shared/card-drag.js) ---- */
const HOOKS = {
  kind: "place",
  color: (k) => floatColor(k, true), routine: (k) => !!k.tpl, alarm: () => false,
  tip: () => ({ sub: "Release to set the place", bad: false }),
  isDock: (under) => under.closest("#placeSide"),
  dockBox: () => $("#plUnsched"),
  schedule: (k, spot) => schedule(k, toMin(spot.time)),
  move: (k, pos) => { k.pos = pos; done(); },
  rerender: () => render(),
};
const cardOfEl = (el) => { const k = el && mine().find((x) => x.id === el.dataset.id); return k || null; };
/* ---- tabs and start-up ---- */
function setTab(t) {
  tab = t === "unsched" ? "unsched" : "sched"; side.dataset.tab = tab; LS.set("clock.plTab", tab); paintTabs();
}
export function init() {
  document.addEventListener("place-mono", () => { if (side) render(); });
  const ag = document.querySelector(".agenda"), body = ag && ag.querySelector(".agendaBody"); if (!ag || !body) return;
  const bulk = (id, cls, title, label) => `<button type="button" class="btn${cls} usBulk" id="${id}" title="${title}">${label}</button>`;
  side = mkEl("div", "agendaBody plAgendaBody", `<div class="agCard schedCard" id="plSchedCard"><div class="usHead schedHead"><b id="plSchedTitle">Scheduled</b><span class="usCount" id="plSchedCount" hidden>0</span>${bulk("plUnschedAll", "", "Take every scheduled place of this day off the clock; they float where they were", "Unschedule all")}${bulk("plClearSched", " danger", "Delete every scheduled place of this day", "Delete scheduled")}<button type="button" class="usAdd" id="plSchedAdd" title="Add a place with a time" aria-label="Add a place">+</button></div><ul class="usList" id="plSchedList"></ul><p class="agEmpty" id="plSchedEmpty" hidden>No places on this day yet. Press + to add one.</p></div>
    <div class="unsched agCard" id="plUnsched" aria-label="Unscheduled places"><div class="usHead"><b id="plUsTitle">Unscheduled</b><span class="usCount" id="plUsCount" hidden>0</span>${bulk("plDockAll", "", "Move every floating place back into the list", "Dock all")}${bulk("plClearAll", " danger", "Delete every unscheduled place", "Delete unscheduled")}<button type="button" class="usAdd" id="plUsAdd" title="Jot a place with no time yet" aria-label="Add an unscheduled place">+</button></div><ul class="usList" id="plUsList" aria-labelledby="plUsTitle"></ul><p class="usEmpty" id="plUsEmpty">No time yet? Press + and name a place. Drag it onto the clock to set its time, or onto the screen to leave it floating.</p></div>`);
  side.id = "placeSide"; body.after(side);
  schedUl = $("#plSchedList"); usUl = $("#plUsList");
  floaters = mkEl("div", "floaters plFloaters"); floaters.id = "placeFloaters"; floaters.setAttribute("aria-label", "Floating places"); document.body.append(floaters); registerFloaters("place", floaters);
  floaters.addEventListener("pointerdown", (e) => { const el = e.target.closest(".fc"), k = cardOfEl(el); if (k) startCardPress(e, k, el, "float", HOOKS); });
  floaters.addEventListener("click", (e) => { const b = e.target.closest("[data-a]"), el = e.target.closest(".fc"), k = cardOfEl(el); if (!b || !k) return; e.stopPropagation(); if (b.dataset.a === "dock") { k.pos = null; done(); } else if (b.dataset.a === "del") removeCard(k); });
  floaters.addEventListener("dblclick", (e) => { const el = e.target.closest(".fc"), k = cardOfEl(el); if (k && !e.target.closest("button, input")) cardSettings(k, el); });
  // the tabs of the controls card (shared with the events) pick the place list while Place mode is on
  const tabs = $("#agTabs");
  if (tabs) tabs.addEventListener("click", (e) => { const b = e.target.closest("button[data-t]"); if (!b || !isPlaceMode()) return; e.stopPropagation(); setTab(b.dataset.t); }, true);
  [$("#tabSchedN"), $("#tabUnschedN")].forEach((n) => n && new MutationObserver(() => { if (isPlaceMode()) paintTabs(); }).observe(n, { childList: true, characterData: true, subtree: true }));
  setTab(LS.get("clock.plTab"));
  $("#plSchedAdd").onclick = (e) => { setTab("sched"); const r = e.currentTarget.getBoundingClientRect(); A.addPlace(undefined, r.right, r.top); };
  $("#plUsAdd").onclick = () => addUnscheduled();
  $("#plUnschedAll").onclick = unscheduleAll;
  $("#plClearSched").onclick = clearScheduled;
  $("#plDockAll").onclick = () => { mine().forEach((k) => { k.pos = null; }); done(); };
  $("#plClearAll").onclick = () => { const gone = mine().filter((k) => !k.pool); if (!gone.length) return; state.placeCards = cards().filter((k) => !gone.includes(k)); done(); pushUndo(`Deleted ${gone.length} unscheduled places`, () => { cards().push(...gone); done(); }); };
  const again = () => { if (isPlaceMode()) render(); else paintTabs(); };
  document.addEventListener("place-unschedule", (e) => unschedule(e.detail.p));
  document.addEventListener("place-card-add", (e) => { e.detail.k = addUnscheduledPlace(e.detail); });
  document.addEventListener("places-rendered", render);
  document.addEventListener("add-mode-changed", () => { render(); });
  document.addEventListener("filter-changed", again);
  document.addEventListener("agenda-rebuild", again);
  document.addEventListener("change", (e) => { if (e.target.matches && e.target.matches("#labelOrder, #lwOrder")) again(); });
  document.addEventListener("click", (e) => { if (e.target.closest(".addModeSeg") || e.target.closest("[data-mode], .modeBtn")) setTimeout(render, 0); });
  addEventListener("resize", () => render());
  setInterval(() => { if (isPlaceMode() && !side.querySelector("input") && (dsp().labelOrder === "time" || (dsp().hiddenTimes || []).length)) render(); }, 30000);
  render();
}
