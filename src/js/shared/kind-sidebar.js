/**
 * The sidebar of a TIMED kind, for ANY kind: while that kind is the active one (the top switch) the left sidebar shows its
 * Scheduled items (arcs on the dial) and Unscheduled items (docked in the list or floating on the screen), with the same
 * settings window, drag onto the clock, undo, tabs and bulk buttons as events. Made once from KINDS[kind]; the kind passes in `api`:
 *
 *   api.listed()                 scheduled items of this day / template
 *   api.editable(item)           can the item be changed in the current mode
 *   api.lenOf(item)              minutes
 *   api.clash(probe, start, len) item it would overlap, or undefined
 *   api.freeSlot(tpl, len, date) { start, len } or null
 *   api.ctx()                    { tpl, date }
 *   api.commit()                 save + redraw after an item changed
 *   api.removeItem(item)         delete a scheduled item (with undo)
 *   api.openSettings(item, anchor)
 *   api.addItem(at, x, y)        open the add pop-up
 *   api.pillEl(item)             the item's label on the dial, or null (a card floats where its pill was)
 *   api.pillRect(item)           its on-screen box, or null
 *   api.hidden?(item)            true when the sidebar filter hides it
 *   api.redrawDial()             repaint the kind's dial layer
 *   api.subscriptions?           [[topic, fn]] extra bus topics
 *
 * DOM ids are derived from the kind: #<kind>Side, #<prefix>SchedList, #<prefix>UsList ... (prefix = KINDS[kind].ui.cssPrefix).
 * Returns { init, render }.
 */
import { $, GEAR_ICON, uid } from "../core/constants.js";
import { mkEl } from "../core/utils.js";
import { state } from "../store/data.js";
import { display } from "../store/selectors.js";
import { save } from "../sync/persistence.js";
import { toast } from "../components/toast.js";
import { pushUndo } from "../components/undo-bar.js";
import { clockNow } from "../schedule/day-view.js";
import { isKind, onAddMode } from "../ui/add-mode.js";
import { CARD_ICON, freeSpot, clearSpot } from "../unscheduled/cards-model.js";
import { toMin, dayKey, fmt12, wrapDay, rangeSection } from "../domain/time.js";
import { ITEM_COLORS } from "../domain/palette.js";
import { floatingCardEl, placeFloating, posAt } from "./floating.js";
import { startCardPress } from "./card-drag.js";
import { registerFloaters } from "./kinds.js";
import { priOk, groupBy, groupByCatOrPri } from "./list-groups.js";
import { floatColor } from "../state/load-and-backups.js";
import { PRI_GROUPS, priKey } from "../domain/priority.js";
import { subscribe } from "../store/bus.js";
import { poolSessions, poolMinutesLeft, poolHere } from "../domain/pools.js";
import { buildCardRow } from "./card-row.js";
import { addCardTo, removeCardFrom, moveCardTo, unscheduleItem, cardsOf, poolsOf } from "./card-store.js";
import { KINDS, registerKind, getStore, has } from "./item-kinds.js";
import { openItemSettings } from "./item-settings.js";
import { cardForm } from "./kind-forms.js";
import { eventSettingsId } from "../windows/window-state.js";
import { closeEventSettings } from "../events/event-settings.js";
import { renameInPlace } from "../components/rename-in-place.js";

const LS = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
const TIME_SECS = [["now", "Happening now", "#5fcf9f"], ["upcoming", "Upcoming", "#7b9cff"], ["past", "Past", "#9aa6b8"]];
const agHead = (ul, text, color, cls = "") => { const h = mkEl("li", "agGroup sectionCategoryGroup" + cls); if (color) h.style.setProperty("--g", color); h.textContent = text; ul.appendChild(h); };
const dsp = () => display();

export function createKindSidebar(kind, api) {
  const K = KINDS[kind], P = K.ui.cssPrefix, Noun = K.noun.charAt(0).toUpperCase() + K.noun.slice(1);
  const items = () => getStore(state, kind), cards = () => cardsOf(kind), pools = () => poolsOf(kind);
  const done = () => K.changed();   // saves, then the subscription in init() redraws the sidebar and the arcs
  let side, schedUl, usUl, floaters, tab = "sched", cnt = { s: 0, u: 0 };

  /* ---- which unscheduled cards belong here ---- */
  const ctxMatch = (k) => { const c = api.ctx(); return c.tpl ? k.tpl === c.tpl : !k.tpl; };   // an unscheduled card is never tied to a day: it stays in Today until it is scheduled or deleted
  /** weekly pools (Design): "N sessions a week, M minutes each". A session is an item of the pool in one template; the pool waits in Unscheduled
      until every session is placed. The card is virtual: its fields read and write the pool itself. */
  function poolCards() {
    const c = api.ctx(); if (!c.tpl) return [];
    return pools().map((q) => {
      const here = poolHere(items(), q.id, c.tpl), rem = poolMinutesLeft(q, items(), c.tpl, api.lenOf), left = Math.max(0, q.times - poolSessions(items(), q.id));
      if (!(rem > 0 && (here || left > 0))) return null;
      const k = { id: "pool_" + q.id, pool: q.id, tpl: c.tpl, date: "", virtual: true, times: q.times, left, len: rem };
      for (const key of ["name", "color", "cat", "urg", "imp", "pos"]) Object.defineProperty(k, key, { get: () => q[key], set: (v) => { q[key] = v; }, enumerable: true });
      return k;
    }).filter(Boolean);
  }
  const mine = () => cards().filter(ctxMatch).concat(poolCards());

  /* ---- time sections (now / upcoming / past) ---- */
  const secOf = (p) => {   // the day being listed decides first: a past day is all past, a future day all upcoming; only today is split by the clock
    const shown = dayKey(clockNow()), today = dayKey(new Date());
    return shown < today ? "past" : shown > today ? "upcoming" : rangeSection(p.start, api.lenOf(p), clockNow());
  };

  /* ---- list rows ---- */
  function row(k, scheduled) {
    const li = buildCardRow(kind, k, { color: floatColor(k, true), className: `kindSideRow ${P}SideRow`, time: scheduled, decorate: (li, nm) => {
      nm.title = "Double-click to rename";
      if (k.tpl) {   // everything made in Design (planning) is a routine
        li.classList.add("isHabit", "usHabit");
        const mins = k.len || api.lenOf(k), est = mins % 60 ? mins + "m" : mins / 60 + "h";
        nm.append(mkEl("small", "usHabEst", k.pool ? ` · ${"●".repeat(Math.min(k.times - k.left, k.times))}${"○".repeat(k.left)} ${est} to place` : ` · routine${mins ? " · " + est : ""}`));
      } } });
    if (scheduled) $(".kindSideT", li).textContent = `${fmt12(k.start)} – ${fmt12(k.end)}`;
    const set = $('[data-a="settings"]', li), dock = $('[data-a="dock"]', li), del = $('[data-a="del"]', li);
    if (scheduled) {
      dock.title = "Unschedule: it floats here until you set a time"; dock.setAttribute("aria-label", `Unschedule ${k.name}`);
      if (!api.editable(k)) { li.classList.add("ro"); set.disabled = dock.disabled = del.disabled = true; }
      set.onclick = (e) => { e.stopPropagation(); api.openSettings(k, set); };
      dock.onclick = (e) => { e.stopPropagation(); unschedule(k); };
      del.onclick = (e) => { e.stopPropagation(); api.removeItem(k); };
      li.ondblclick = (e) => { if (!e.target.closest(".eventAction")) api.openSettings(k, set); };
    } else {
      dock.title = "Move to the Unscheduled list"; dock.setAttribute("aria-label", `Move ${k.name} to the list`);
      if (!k.pos) dock.hidden = true;
      set.onclick = (e) => { e.stopPropagation(); cardSettings(k, set); };
      dock.onclick = (e) => { e.stopPropagation(); moveCardTo(kind, k, null); };
      del.onclick = (e) => { e.stopPropagation(); removeCard(k); };
      li.ondblclick = (e) => { if (!e.target.closest(".eventAction")) cardSettings(k, set); };
      li.addEventListener("pointerdown", (e) => startCardPress(e, k, li, "list", HOOKS));
    }
    return li;
  }
  /* the same filters and group-by as the event list (they share display()): category, the kind itself, time and priority */
  function groupSched(ul, list) {
    const order = dsp().labelOrder || "category", add = (p) => ul.appendChild(row(p, true));
    if (order === "time") TIME_SECS.forEach(([k, title, color]) => { const g = list.filter((p) => secOf(p) === k); if (g.length) { agHead(ul, title, color, " priGroup"); g.forEach(add); } });
    else if (order === K.ui.orderField) list.forEach((p) => { agHead(ul, p.name || Noun, p.color, " priGroup"); add(p); });   // grouped by this kind itself: one group per item
    else { const by = order === "priority" && has(K, "priority") ? "priority" : "category"; groupBy(by, list).forEach((g) => { agHead(ul, g.name, by === "priority" ? g.color : "", by === "priority" ? " priGroup" : ""); g.items.forEach(add); }); }
  }
  function groupUnsched(ul, list) {
    const order = dsp().labelOrder || "category", add = (k) => ul.appendChild(row(k, false));
    if (!groupByCatOrPri(ul, list, order, add)) list.forEach(add);
  }
  function render() {
    if (!side) return;
    side.classList.toggle("kindOn", isKind(kind));   // CSS shows the sidebar of the active kind only
    const hid = dsp().hiddenCats || [], hidT = dsp().hiddenTimes || [];
    const sched = api.listed().filter((p) => priOk(p, K) && !hid.includes(p.cat || "") && !(api.hidden && api.hidden(p)) && !hidT.includes(secOf(p))).sort((a, b) => a.start - b.start);
    const un = mine().filter((k) => priOk(k, K) && !hid.includes(k.cat || ""));
    schedUl.textContent = ""; usUl.textContent = ""; floaters.textContent = "";
    groupSched(schedUl, sched); groupUnsched(usUl, un);
    un.filter((k) => k.pos).forEach((k) => {
      const el = floatingCardEl(k, { kind, color: floatColor(k, true), routine: !!k.tpl, dockLabel: "Move to the Unscheduled list" });
      el.setAttribute("aria-label", `Unscheduled ${K.noun}: ${k.name}. Drag onto the clock to set a time. Double-click for settings.`);
      floaters.appendChild(el); placeFloating(el, k);
    });
    cnt = { s: sched.length, u: un.length };
    $(`#${P}SchedCount`).textContent = String(cnt.s); $(`#${P}UsCount`).textContent = String(cnt.u);
    $(`#${P}SchedEmpty`).hidden = cnt.s > 0; $(`#${P}UsEmpty`).hidden = cnt.u > 0;
    paintTabs();
  }
  /* the Scheduled | Unscheduled tabs of the controls card follow this kind while it is the active one (and the events otherwise) */
  function paintTabs() {
    const tabs = $("#agTabs"), sN = $("#tabSchedN"), uN = $("#tabUnschedN"); if (!tabs || !sN || !uN) return;
    const on = isKind(kind), cur = on ? tab : ($("#agendaBody") || {}).dataset?.tab;
    tabs.querySelectorAll("button[data-t]").forEach((b) => { const v = String(b.dataset.t === cur); if (b.getAttribute("aria-selected") !== v) b.setAttribute("aria-selected", v); });
    const sv = on ? String(cnt.s) : ($("#schedCount") ? $("#schedCount").textContent : "0"), us = $("#usCount"), uv = on ? String(cnt.u) : (us && !us.hidden ? us.textContent : "0");
    if (sN.textContent !== sv) sN.textContent = sv; if (uN.textContent !== uv) uN.textContent = uv;
  }

  /* ---- scheduled <-> unscheduled ---- */
  /** where an item's pill is on the screen now, as a floating position (like an event, it floats right where it was) */
  function pillPos(p) {
    const r = api.pillRect(p);
    return r && r.width ? clearSpot(posAt(r.left + r.width / 2, r.top + r.height / 2)) : freeSpot();
  }
  /** the card a scheduled item becomes when it is taken off the clock. A session of a weekly pool keeps its pool in `poolFrom`. */
  const cardFromItem = (p) => ({ id: uid(), name: p.name, color: p.color, cat: p.cat || "", urg: !!p.urg, imp: !!p.imp, tpl: p.tpl || "", date: "", len: api.lenOf(p), poolFrom: p[K.itemPoolField] || "", pos: pillPos(p) });
  const unschedule = (p) => unscheduleItem(kind, p);   // the shared store: card, save, redraw, undo
  registerKind(kind, {
    toggleShown: (id) => toggleShown(id),
    addCard: (d) => newCard(d.name, d.cat || "", d.pos || null),
    section: (p) => secOf(p),
    toCard: (p) => cardFromItem(p),
    detach(p) {
      const i = items().indexOf(p); if (i < 0) return null;
      state[K.stores.items] = items().filter((x) => x !== p);
      return () => items().splice(Math.min(i, items().length), 0, p);
    },
    undoLabel: (p) => `Unscheduled ${K.noun}: ${p.name}`,
  });
  /** every scheduled item of this day / template goes off the clock and floats where it was (one undo) */
  function unscheduleAll() {
    const list = api.listed().filter(api.editable); if (!list.length) return toast(`No scheduled ${K.nouns} to unschedule`);
    const before = items().slice(), made = [];
    list.forEach((p) => { const c = cardFromItem(p); cards().push(c); made.push(c); });   // each card is placed (and pushed) before the next one, so they do not pile up; every pill's spot is read before any is removed
    state[K.stores.items] = items().filter((x) => !list.includes(x)); done();
    pushUndo(`Unscheduled ${list.length} ${list.length > 1 ? K.nouns : K.noun}`, () => { state[K.stores.cards] = cards().filter((x) => !made.includes(x)); state[K.stores.items] = before; done(); });
  }
  function clearScheduled() {
    const gone = api.listed().filter(api.editable); if (!gone.length) return toast(`No scheduled ${K.nouns} to delete`);
    const before = items().slice(); state[K.stores.items] = items().filter((x) => !gone.includes(x)); done(); api.commit();
    pushUndo(`Deleted ${gone.length} scheduled ${gone.length > 1 ? K.nouns : K.noun}`, () => { state[K.stores.items] = before; done(); api.commit(); });
  }
  /** the weekly pool a card belongs to: the pool card itself, or a session that was unscheduled from one (if it still exists) */
  const poolOf = (k) => k.pool || (k.poolFrom && pools().some((q) => q.id === k.poolFrom) ? k.poolFrom : "");
  /** give an unscheduled card a time: at `at` minutes (from a drop on the clock) or the first free stretch */
  function schedule(k, at, day = "") {   // day: a calendar date it was dropped on (otherwise the day being shown)
    const c = api.ctx(), tpl = day ? "" : k.tpl || c.tpl, date = tpl ? "" : day || c.date;
    let start = null, len = k.len;
    if (typeof at === "number") {
      const probe = { id: "_", tpl, date, enabled: true };
      const room = day ? Math.max(5, 1440 - at) : Infinity;   // dropped on a calendar day: it ends at midnight like the ghost showed, it does not wrap round to the morning
      for (const l of [k.len, 240, 180, 120, 90, 60, 30, 15, 5].map((x) => Math.min(x, room))) if (l <= k.len && start === null && !api.clash(probe, at, l)) { start = wrapDay(at); len = l; }
      if (start === null) { const b = api.clash(probe, at, 5); toast(`${b ? b.name : `Another ${K.noun}`} is already there: drop it on a free time`, "error"); return false; }
    } else { const f = api.freeSlot(tpl, k.len, date); if (!f) { toast(`The day is full: shorten a ${K.noun} to add another`); return false; } start = f.start; len = f.len; }
    const p = { id: uid(), name: k.name, icon: "", color: k.color, cat: k.cat || "", urg: !!k.urg, imp: !!k.imp, enabled: true, tpl, date, start, end: wrapDay(start + len), ...(poolOf(k) ? { [K.itemPoolField]: poolOf(k) } : {}) };
    if (!k.pool) state[K.stores.cards] = cards().filter((x) => x !== k);
    items().push(p);
    if (K.ui.revealFlag && display()[K.ui.revealFlag] === false) display()[K.ui.revealFlag] = true;
    done();
    pushUndo(`Scheduled ${K.noun}: ${k.name}`, () => { state[K.stores.items] = items().filter((x) => x !== p); if (!k.pool) cards().push(k); done(); });
    return true;
  }
  const removeCard = (k) => removeCardFrom(kind, k, { onRemove: () => { if (eventSettingsId === k.id) closeEventSettings(); } });
  /** a new unscheduled card: floating at `pos`, or docked in the list when pos is null */
  function newCard(name, cat, pos) {
    const c = api.ctx(), used = new Set(mine().map((x) => x.color));
    const k = { id: uid(), name: String(name).trim().slice(0, K.limits.name) || `New ${K.noun}`, color: ITEM_COLORS.find((x) => !used.has(x)) || ITEM_COLORS[0], cat: cat || "", urg: false, imp: false, tpl: c.tpl, date: c.tpl ? "" : c.date, len: 120, pos };
    if (!addCardTo(kind, k)) return null;   // the shared store: cap, save, redraw, undo
    if (!pos) setTab("unsched");
    return k;
  }
  function addUnscheduled(name = "") {
    const k = newCard(name, "", null); if (!k) return;
    const nm = usUl.querySelector(`li[data-id="${k.id}"] .usName`); if (nm) renameCard(nm, k);
  }
  const renameCard = (nameEl, k) => renameInPlace(nameEl, k.name, { max: K.limits.name, cls: "fcRen", plain: true, aria: `${Noun} name`, onCommit: (v) => { k.name = v; }, onClose: () => { save(); render(); } });

  /* The settings of an unscheduled card open in the SAME window as an event card's (shared/item-settings.js); the form is shared/kind-forms.js */
  const cardApi = { touch: () => { save(); render(); }, save };
  function cardSettings(k, anchor) {
    openItemSettings(kind, { id: k.id, title: `${k.name || Noun} settings`, form: cardForm(kind, k, cardApi), deleteLabel: `Delete ${K.noun}`, anchor,
      detach: k.pool ? null : { label: "Schedule", title: "Put it on the clock in the first free time" } });
  }
  /** the footer button of the settings window: schedule a floating card, or take a scheduled item off the clock (it floats where it was, settings stay open beside it) */
  function toggleShown(id) {
    const k = cards().find((x) => x.id === id);
    if (k) {
      closeEventSettings();
      const n = items().length;
      if (schedule(k)) { const p = items()[n]; if (p) api.openSettings(p, api.pillEl(p) || $("#clock")); }
      return;
    }
    const p = items().find((x) => x.id === id); if (!p) return;
    closeEventSettings();
    const c = unschedule(p);
    if (c) { const el = floaters.querySelector(`.fc[data-id="${c.id}"]`); cardSettings(c, el || $("#clock")); }
  }

  /* ---- dragging an unscheduled card: the controller is shared with events (shared/card-drag.js) ---- */
  const HOOKS = {
    kind,
    color: (k) => floatColor(k, true), routine: (k) => !!k.tpl, alarm: () => false,
    tip: () => ({ sub: `Release to set the ${K.noun}`, bad: false }),
    isDock: (under) => under.closest(`#${kind}Side`),
    dockBox: () => $(`#${P}Unsched`),
    schedule: (k, spot) => schedule(k, toMin(spot.time), spot.day || ""),
    move: (k, pos) => { k.pos = pos ? clearSpot(pos, k) : pos; done(); },   // a card let go on top of another slides to the nearest free spot, like the pills on the dial
    rerender: () => render(),
  };
  const cardOfEl = (el) => (el && mine().find((x) => x.id === el.dataset.id)) || null;
  function setTab(t) { tab = t === "unsched" ? "unsched" : "sched"; if (side) side.dataset.tab = tab; LS.set(`clock.${P}Tab`, tab); paintTabs(); }

  function init() {
    subscribe(K.topics.changed, () => { render(); api.redrawDial(); });
    (api.subscriptions || []).forEach(([topic, fn]) => subscribe(topic, fn));
    const ag = document.querySelector(".agenda"), body = ag && ag.querySelector(".agendaBody"); if (!ag || !body) return;
    const bulk = (id, cls, title, label) => `<button type="button" class="btn${cls} usBulk" id="${id}" title="${title}">${label}</button>`;
    side = mkEl("div", `agendaBody kindSide ${P}AgendaBody`, `<div class="agCard schedCard kindSched" id="${P}SchedCard"><div class="usHead schedHead"><b id="${P}SchedTitle" class="kindSchedTitle">Scheduled</b><span class="usCount kindSchedCount" id="${P}SchedCount" hidden>0</span>${bulk(`${P}UnschedAll`, "", `Take every scheduled ${K.noun} of this day off the clock; they float where they were`, "Unschedule all")}${bulk(`${P}ClearSched`, " danger", `Delete every scheduled ${K.noun} of this day`, "Delete scheduled")}<button type="button" class="usAdd" id="${P}SchedAdd" title="Add ${K.ui.article} with a time" aria-label="Add ${K.ui.article}">+</button></div><ul class="usList kindSchedList" id="${P}SchedList"></ul><p class="agEmpty" id="${P}SchedEmpty" hidden>No ${K.nouns} on this day yet. Press + to add one.</p></div>
    <div class="unsched agCard kindUns" id="${P}Unsched" aria-label="Unscheduled ${K.nouns}"><div class="usHead"><b id="${P}UsTitle" class="kindUsTitle">Unscheduled</b><span class="usCount kindUsCount" id="${P}UsCount" hidden>0</span>${bulk(`${P}DockAll`, "", `Move every floating ${K.noun} back into the list`, "Dock all")}${bulk(`${P}ClearAll`, " danger", `Delete every unscheduled ${K.noun}`, "Delete unscheduled")}<button type="button" class="usAdd" id="${P}UsAdd" title="Jot ${K.ui.article} with no time yet" aria-label="Add an unscheduled ${K.noun}">+</button></div><ul class="usList kindUsList" id="${P}UsList" aria-labelledby="${P}UsTitle"></ul><p class="usEmpty" id="${P}UsEmpty">No time yet? Press + and name ${K.ui.article}. Drag it onto the clock to set its time, or onto the screen to leave it floating.</p></div>`);
    side.id = `${kind}Side`; body.after(side);
    schedUl = $(`#${P}SchedList`); usUl = $(`#${P}UsList`);
    floaters = mkEl("div", `floaters ${P}Floaters`); floaters.id = `${kind}Floaters`; floaters.setAttribute("aria-label", `Floating ${K.nouns}`); document.body.append(floaters); registerFloaters(kind, floaters);
    floaters.addEventListener("pointerdown", (e) => { const el = e.target.closest(".fc"), k = cardOfEl(el); if (k) startCardPress(e, k, el, "float", HOOKS); });
    floaters.addEventListener("click", (e) => { const b = e.target.closest("[data-a]"), el = e.target.closest(".fc"), k = cardOfEl(el); if (!b || !k) return; e.stopPropagation(); if (b.dataset.a === "dock") { k.pos = null; done(); } else if (b.dataset.a === "del") removeCard(k); });
    floaters.addEventListener("dblclick", (e) => { const el = e.target.closest(".fc"), k = cardOfEl(el); if (k && !e.target.closest("button, input")) cardSettings(k, el); });
    // the tabs of the controls card (shared with the events) pick this kind's list while it is the active kind
    const tabs = $("#agTabs");
    if (tabs) tabs.addEventListener("click", (e) => { const b = e.target.closest("button[data-t]"); if (!b || !isKind(kind)) return; e.stopPropagation(); setTab(b.dataset.t); }, true);
    [$("#tabSchedN"), $("#tabUnschedN")].forEach((n) => n && new MutationObserver(() => { if (isKind(kind)) paintTabs(); }).observe(n, { childList: true, characterData: true, subtree: true }));
    setTab(LS.get(`clock.${P}Tab`));
    $(`#${P}SchedAdd`).onclick = (e) => { setTab("sched"); const r = e.currentTarget.getBoundingClientRect(); api.addItem(undefined, r.right, r.top); };
    $(`#${P}UsAdd`).onclick = () => addUnscheduled();
    $(`#${P}UnschedAll`).onclick = unscheduleAll;
    $(`#${P}ClearSched`).onclick = clearScheduled;
    $(`#${P}DockAll`).onclick = () => { mine().forEach((k) => { k.pos = null; }); done(); };
    $(`#${P}ClearAll`).onclick = () => { const gone = mine().filter((k) => !k.pool); if (!gone.length) return; state[K.stores.cards] = cards().filter((k) => !gone.includes(k)); done(); pushUndo(`Deleted ${gone.length} unscheduled ${K.nouns}`, () => { cards().push(...gone); done(); }); };
    const again = () => { if (isKind(kind)) render(); else paintTabs(); };
    subscribe(K.topics.unschedule, (d) => unschedule(d.p));
    subscribe(K.topics.rendered, render);
    onAddMode(() => render());
    subscribe("filter-changed", again);
    subscribe("agenda-rebuild", again);
    document.addEventListener("change", (e) => { if (e.target.matches && e.target.matches("#labelOrder, #lwOrder")) again(); });
    document.addEventListener("click", (e) => { if (e.target.closest(".addModeSeg") || e.target.closest("[data-mode], .modeBtn")) setTimeout(render, 0); });
    addEventListener("resize", () => render());
    setInterval(() => { if (isKind(kind) && !side.querySelector("input") && (dsp().labelOrder === "time" || (dsp().hiddenTimes || []).length)) render(); }, 30000);
    render();
  }
  return { init, render };
}
