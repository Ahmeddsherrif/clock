import { activeHabits } from "../habits/habits.js";
import { dayKey, toMin } from "../domain/time.js";
import { tplColorOf, WEEK_START } from "../domain/templates.js";
import { $, uid } from "../core/constants.js";
import { toast } from "../components/toast.js";
import { mkEl } from "../core/utils.js";
import { save } from "../sync/persistence.js";
import { tplForDate, editingTpl } from "../schedule/day-view.js";
import { setText } from "../sidebar/readout-and-panel.js";
import { twin, wwin } from "../windows/window-state.js";
import { confirmDialog } from "../components/confirm-dialog.js";
import { pushUndo } from "../components/undo-bar.js";
import { instantiateDay, todaySnap, restoreSnap, ensureDay, redrawToday, DAY_SHORT, dayIsCustom, dayMisaligned, tplToday, tplName, fillSelect, wkName, tplListEl, tplBar, tplBarPick } from "./day-instances.js";
import { renderWeekPlans, renderPlanner, planChanged, newWeekPlan } from "./week-planner.js";
import { startEditTpl, startBlankTpl, keepBlankTpl, copyTpl, deleteTpl, pickToday } from "./actions.js";
import { syncScrubUI } from "./time-travel.js";
import { state } from "../store/data.js";
import { subscribe } from "../store/bus.js";
import { eventsChanged } from "../store/events.js";
import { openEventSettings } from "../events/event-settings.js";
import { cardOf, removeCard, quotaCards, catName, addQuota } from "../unscheduled/cards-model.js";
import { paintName, pfxRowHTML, startPrefix, rememberPrefix, fullName, splitPrefix, stickyName } from "../core/prefix.js";
import { editQuota } from "../unscheduled/cards-view.js";
import { placeChoices } from "../places/places.js";
import { fmt12 } from "../domain/time.js";
import { PRI_GROUPS, priKey } from "../domain/priority.js";
import { eventColor, evMono } from "../state/load-and-backups.js";
import { GEAR_ICON } from "../core/constants.js";

export let tplDeleting = "", wkDeleting = "";
export let plannerOpen;
export function dayStatus() {
  const key = dayKey(new Date()), rec = state.plan.days[key], want = tplForDate(new Date());
  const modified = dayMisaligned(key, new Date()), drift = !!rec && rec.tpl !== want;
  return { key, rec, want, modified, drift, used: rec ? rec.tpl : want };
}
export function renderTemplates() {
  if (!tplToday) return;
  keepBlankTpl();
  const mode = editingTpl ? "design" : "normal";
  document.querySelectorAll("#modeDock .modeBtn").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.mode === mode)));
  document.body.dataset.mode = mode;
  const list = state.templates.map((t) => [t.id, t.name]);
  const key = dayKey(new Date()), picked = state.plan.dates[key] || "";
  const auto = tplForDate(new Date(), true);
  const cs = dayStatus(), tag = cs.modified ? "*" : "";
  const shown = picked || auto || "none";   // no "Automatic" entry: an unpicked day simply shows the template it uses (or Blank)
  const todayOpts = [["none", `Blank${shown === "none" ? tag : ""}`], ...state.templates.map((t) => [t.id, t.name + (shown === t.id ? tag : "")])];
  for (const s of [tplToday]) { s.classList.toggle("custom", cs.modified); s.classList.toggle("picked", !cs.modified && shown !== "none"); }   // same rule as the calendar header: yellow once the day is custom
  fillSelect(tplToday, todayOpts, shown);
  const st = dayStatus();
  const used = st.used ? `Today is based on "${tplName(st.used) || "a deleted day"}"` : "Today uses no day";
  $("#tplTodayHint").textContent = used + (st.modified ? " · edited today" : "");
  const needsReset = st.modified || st.drift;
   $("#tplResetBtn").disabled = !needsReset;
  $("#tplUpdateBtn").disabled = !st.used || !state.templates.some((t) => t.id === st.used);
  $("#tplUpdateBtn").textContent = st.used && tplName(st.used) ? `Update "${tplName(st.used)}" from today` : "Update day from today";
  // launcher subtitles and window summaries
  const nT = state.templates.length, nW = state.weekPlans.length;
  const tplSub = nT ? `${nT} day${nT === 1 ? "" : "s"}${st.used && tplName(st.used) ? ` · today: ${tplName(st.used)}` : ""}` : "Design your typical days";
  setText($("#setTplSub"), tplSub); setText($("#twSummary"), tplSub);
  const weekSub = nW ? `${nW} week${nW === 1 ? "" : "s"}${state.plan.defaultWeek ? ` · default: ${wkName(state.plan.defaultWeek)}` : ""}` : "Choose which day each weekday uses";
  setText($("#setWeekSub"), weekSub); setText($("#wwSummary"), weekSub);
  // the list of templates (only drawn while its window is open)
  if (!twin.hidden && !tplListEl.querySelector("input:focus")) {
    tplListEl.textContent = "";
    state.templates.forEach((t) => {
      const n = state.labels.filter((l) => l.tpl === t.id).length;
      const usedBy = [];
      state.weekPlans.forEach((w) => { if (w.days.includes(t.id)) usedBy.push(w.name); });
      const row = mkEl("div", "tplRow" + (editingTpl === t.id ? " editing" : ""));
      const name = mkEl("input", "txt"); name.type = "text"; name.value = t.name; name.maxLength = 100; name.setAttribute("aria-label", "Day name");
      name.addEventListener("change", () => { t.name = name.value.trim() || "Day"; save(); renderTemplates(); });
      const sw = dayColorBtn("tplSwatch", tplColorOf(state.templates, t.id), (c) => { t.color = c; save(); renderTemplates(); });
      const info = mkEl("small", "", `${n} event${n === 1 ? "" : "s"}${usedBy.length ? " · in " + usedBy.join(", ") : " · not in a week yet"}`);
      const prev = mkEl("div", "tplPrev"); prev.setAttribute("aria-hidden", "true");   // the day at a glance, midnight to midnight
      state.labels.filter((l) => l.tpl === t.id && !l.allDay).forEach((l) => {
        const a = toMin(l.time), len = Math.max(l.alarm ? 8 : l.durationMinutes, 8), seg = mkEl("i");
        seg.style.left = `${(a / 1440) * 100}%`; seg.style.width = `${(Math.min(len, 1440 - a) / 1440) * 100}%`; seg.style.background = l.color;
        prev.appendChild(seg);
        if (a + len > 1440) {   // past midnight: the rest continues from the start of the strip
          const more = mkEl("i");
          more.style.left = "0%"; more.style.width = `${(Math.min(a + len - 1440, 1440) / 1440) * 100}%`; more.style.background = l.color;
          prev.appendChild(more);
        }
      });
      const btn = (label, fn, cls) => { const b = mkEl("button", "btn" + (cls ? " " + cls : ""), label); b.type = "button"; b.addEventListener("click", fn); return b; };
      const acts = mkEl("div", "tplActs");
      acts.append(
        btn("Design", () => startEditTpl(t.id), "pri grow"),
        btn("Copy", () => copyTpl(t.id)),
        btn(tplDeleting === t.id ? "Sure?" : "Delete", () => {
          if (tplDeleting !== t.id) { tplDeleting = t.id; renderTemplates(); setTimeout(() => { if (tplDeleting === t.id) { tplDeleting = ""; renderTemplates(); } }, 3000); }
          else deleteTpl(t.id);
        }, tplDeleting === t.id ? "danger" : ""));
      const rep = mkEl("div", "tplRepeat"); rep.setAttribute("role", "group"); rep.setAttribute("aria-label", "Repeat on");
      rep.append(mkEl("small", "", "Repeat"));
      [1, 2, 3, 4, 5, 6, 0].forEach((dw) => {
        const on = (t.repeatDays || []).includes(dw), b = mkEl("button", "tplDow" + (on ? " on" : ""), DAY_SHORT[dw]); b.type = "button"; b.setAttribute("aria-pressed", String(on));
        b.addEventListener("click", () => {
          const set = new Set(t.repeatDays || []); if (set.has(dw)) set.delete(dw); else set.add(dw);
          t.repeatDays = [...set].sort();
          save(); ensureDay(); redrawToday(); renderTemplates();
        });
        rep.append(b);
      });
      row.append(name, sw, prev, info, rep, acts);
      tplListEl.appendChild(row);
    });
    if (!state.templates.length) tplListEl.appendChild(mkEl("p", "twEmpty", "No days yet. Name one below and press Create & design."));
  }
  if (!wwin.hidden) renderWeekdayPlanner();
  renderDesignSide();
  tplBar.hidden = !editingTpl;
  document.body.classList.toggle("tplEdit", !!editingTpl);
  syncScrubUI();
  if (editingTpl) fillSelect(tplBarPick, list, editingTpl);
}
/* ---- Design's right sidebar: the design bar as its header, then Templates (create, select, rename, copy, delete) and the Week ---- */
let side = null, dsTab = "days";
const ICON = (d) => `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const COPY_ICON = ICON('<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h8"/>');
const BIN_ICON = ICON('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>');
const button = (cls, text, onClick) => { const b = mkEl("button", cls, text); b.type = "button"; b.addEventListener("click", onClick); return b; };
const section = (note, title, count) => {
  const s = mkEl("section", "dsSec"), h = mkEl("div", "dsHead");
  if (title) { const t = tx("b", "", title); if (count !== undefined) t.append(tx("span", "dsCount", String(count))); h.append(t); }
  if (note) h.append(tx("small", "", note));
  s.append(h); return s;
};
const card = (cls, ...kids) => { const c = mkEl("div", "dsCard" + (cls ? " " + cls : "")); c.append(...kids); return c; };
const TAB_ICONS = {
  templates: ICON('<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M8 2v4M16 2v4"/>'),
  week: ICON('<path d="M4 6h16M4 12h16M4 18h10"/>'),
  habits: ICON('<path d="M17 2l4 4-4 4M3 11v-1a4 4 0 0 1 4-4h14M7 22l-4-4 4-4M21 13v1a4 4 0 0 1-4 4H3"/>'),
};

/* Day colours: ten basic colours in a small palette instead of the browser's free colour picker */
const DAY_COLORS = ["#7b9cff", "#5fcf9f", "#ffb454", "#ff7a90", "#c08bff", "#4fd1e0", "#e6d36a", "#9aa6b8", "#ff8a4c", "#e8e8ec"];
function dayColorBtn(cls, current, onPick) {
  const b = mkEl("button", cls + " dayColorBtn"); b.type = "button"; b.title = "Day colour"; b.setAttribute("aria-label", "Day colour"); b.style.setProperty("--tc", current);
  b.addEventListener("click", (e) => {
    e.stopPropagation();
    document.querySelectorAll(".dayPal").forEach((x) => x.remove());
    const pal = mkEl("div", "dayPal"); pal.setAttribute("role", "listbox");
    DAY_COLORS.forEach((c) => { const d = mkEl("button", "dayPalDot" + (c.toLowerCase() === String(current).toLowerCase() ? " on" : "")); d.type = "button"; d.style.background = c; d.setAttribute("aria-label", c); d.addEventListener("click", (ev) => { ev.stopPropagation(); pal.remove(); onPick(c); }); pal.append(d); });
    document.body.append(pal);
    const r = b.getBoundingClientRect(); pal.style.left = Math.max(8, Math.min(innerWidth - 190, r.left)) + "px"; pal.style.top = r.bottom + 6 + "px";
    const off = (ev) => { if (!pal.contains(ev.target)) { pal.remove(); document.removeEventListener("pointerdown", off, true); } };
    setTimeout(() => document.addEventListener("pointerdown", off, true));
  });
  return b;
}

function newTemplate() {
  if (state.templates.length >= 12) return toast("12 days is the max");
  let n = state.templates.length + 1; while (state.templates.some((t) => splitPrefix(t.name).rest === `Day ${n}`)) n++;
  const t = { id: uid(), name: stickyName(`Day ${n}`).slice(0, 100), color: "#7b9cff" };
  state.templates.push(t); save(); startEditTpl(t.id);
}
function duplicateTemplate(id) {
  const n = state.templates.length;
  copyTpl(id);
  if (state.templates.length > n) { eventsChanged(); startEditTpl(state.templates[state.templates.length - 1].id); }
}
async function removeTemplate(t) {
  const go = await confirmDialog({ title: `Delete "${t.name}"?`, body: "The day and its events are removed. Days already made from it keep their events. This cannot be undone.", ok: "Delete" });
  if (!go) return;
  const i = state.templates.findIndex((x) => x.id === t.id);
  deleteTpl(t.id); eventsChanged();
  const next = state.templates[Math.min(i, state.templates.length - 1)];
  if (next) startEditTpl(next.id);
  else startBlankTpl();
  toast(`Deleted "${t.name}"`);
}
let dsDragging = false, dsDragged = false, dsRenaming = "", dsLastClick = { id: "", at: 0 };
/* a day shows its painted name; double-click turns it into the prefix + name boxes */
function renameDay(id) {
  dsRenaming = id; renderDesignSide();
  const nm = side.querySelector(".dsRow.on .pfxNm"); if (nm) { nm.focus(); nm.select(); }
}
const GRIP_ICON = '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/></svg>';
function saveOrder(ids) {
  state.templates.forEach((t) => { t.color = tplColorOf(state.templates, t.id); });   // default colours go by position: pin them so a day keeps its colour when moved
  state.templates.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
  save(); renderTemplates();
}
/* drag a row to reorder: anywhere on it with a mouse, by the grip on touch (so the list can still scroll) */
function startDrag(e, row) {
  if (e.button || e.target.closest("input, .pfxGrip, .dsActs, .dsDone") || (e.pointerType !== "mouse" && !e.target.closest(".dsGrip"))) return;
  const list = row.parentNode, y0 = e.clientY;
  const move = (ev) => {
    if (!dsDragging) { if (Math.abs(ev.clientY - y0) < 5) return; dsDragging = true; row.classList.add("drag"); }
    ev.preventDefault();
    const next = [...list.children].find((c) => { if (c === row) return false; const r = c.getBoundingClientRect(); return ev.clientY < r.top + r.height / 2; });
    if (next) { if (row.nextElementSibling !== next) list.insertBefore(row, next); } else if (list.lastElementChild !== row) list.append(row);
  };
  const end = () => {
    removeEventListener("pointermove", move); removeEventListener("pointerup", end); removeEventListener("pointercancel", end);
    if (!dsDragging) return;
    dsDragging = false; dsDragged = true; setTimeout(() => { dsDragged = false; });   // the click that ends a drag does not select
    row.classList.remove("drag"); saveOrder([...list.children].map((c) => c.dataset.id));
  };
  addEventListener("pointermove", move); addEventListener("pointerup", end); addEventListener("pointercancel", end);
}
function dayRow(t) {
  const on = editingTpl === t.id, n = tplEvents(t.id).length, hue = tplColorOf(state.templates, t.id);
  const row = mkEl("div", "dsRow" + (on ? " on" : "")); row.dataset.id = t.id; row.style.setProperty("--tc", hue); row.style.setProperty("--c", hue);
  const grip = button("dsGrip", GRIP_ICON, () => {}); grip.title = "Drag to reorder (or use the arrow keys)"; grip.setAttribute("aria-label", `Reorder ${t.name}`);
  grip.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    e.preventDefault(); e.stopPropagation();
    const ids = state.templates.map((x) => x.id), i = ids.indexOf(t.id), j = i + (e.key === "ArrowUp" ? -1 : 1);
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]]; saveOrder(ids);
    const g = side.querySelector(`.dsRow[data-id="${CSS.escape(t.id)}"] .dsGrip`); if (g) g.focus();
  });
  row.addEventListener("pointerdown", (e) => startDrag(e, row));
  row.addEventListener("click", (e) => {
    if (dsDragged || e.target.closest("input, .pfxRow, .dsGrip, .dsActs, .dsDone")) return;
    const twice = dsLastClick.id === t.id && Date.now() - dsLastClick.at < 450;
    dsLastClick = { id: t.id, at: Date.now() };
    if (editingTpl !== t.id) startEditTpl(t.id);
    else if (twice) renameDay(t.id);
  });
  const label = tx("span", "dsLabel"); paintName(label, t.name);
  if (!on) {
    const pick = button("dsPick", "", () => {});
    pick.append(tx("i", "dsDot"), label, tx("small", "dsNum", `${n} event${n === 1 ? "" : "s"}`)); row.append(grip, pick);
    return row;
  }
  const color = dayColorBtn("dsColor", hue, (c) => { t.color = c; save(); renderTemplates(); });
  const acts = mkEl("div", "dsActs");
  const copy = button("dsIcon", COPY_ICON, () => duplicateTemplate(t.id)); copy.title = "Duplicate"; copy.setAttribute("aria-label", `Duplicate ${t.name}`);
  const del = button("dsIcon del", BIN_ICON, () => removeTemplate(t)); del.title = "Delete"; del.setAttribute("aria-label", `Delete ${t.name}`);
  acts.append(copy, del);
  if (dsRenaming !== t.id) {
    const name = button("dsPick", "", () => {}); name.title = "Double-click to rename"; name.append(label);
    name.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === "F2") { e.preventDefault(); e.stopPropagation(); renameDay(t.id); } });
    row.append(grip, color, name, acts); return row;
  }
  const box = mkEl("div", "dsNameBox", pfxRowHTML({ max: 40, placeholder: "Day name", aria: "Day name", preClass: "dsName", nmClass: "dsName" }));
  const pre = box.querySelector(".pfxIn"), nm = box.querySelector(".pfxNm"), sp = splitPrefix(t.name);
  pre.value = sp.pre; nm.value = sp.rest;
  let closed = false;
  const outside = (e) => { if (!row.contains(e.target) && box.contains(document.activeElement)) document.activeElement.blur(); };   // some areas (the clock) do not take focus
  const close = (keep, delay) => {
    if (closed) return;
    closed = true; dsRenaming = ""; document.removeEventListener("pointerdown", outside, true);
    const v = keep ? fullName(pre, nm, 100) : "";
    if (v && v !== t.name) { t.name = v; rememberPrefix(pre); save(); }
    if (box.contains(document.activeElement)) document.activeElement.blur();
    if (delay) setTimeout(renderTemplates, delay); else renderTemplates();
  };
  document.addEventListener("pointerdown", outside, true);
  [pre, nm].forEach((i) => i.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter") { e.preventDefault(); if (i === pre) nm.focus(); else close(true); }
    else if (e.key === "Escape") { e.preventDefault(); close(false); }
  }));
  box.addEventListener("focusout", (e) => { if (!box.contains(e.relatedTarget) && e.relatedTarget !== done) close(true, 200); });   // the delay lets the click that took the focus land
  const done = button("dsIcon dsDone", ICON('<path d="M5 12.5l4.5 4.5L19 7.5"/>'), () => close(true)); done.title = "Done"; done.setAttribute("aria-label", "Done");
  done.addEventListener("pointerdown", (e) => e.preventDefault());
  row.append(grip, color, box, done); return row;
}
function weekRow(dw) {
  const cur = state.templates.find((t) => (t.repeatDays || []).includes(dw)), isToday = dw === new Date().getDay();
  const row = mkEl("label", "dsDay" + (isToday ? " today" : "")); row.style.setProperty("--tc", cur ? tplColorOf(state.templates, cur.id) : "#4b5263");
  const sel = document.createElement("select"); sel.setAttribute("aria-label", `Day for ${FULL_DAY[dw]}`);
  sel._paint = (el, o) => { el.style.setProperty("--c", tplColorOf(state.templates, o.value) || "inherit"); paintName(el, o.text); };
  sel.append(new Option("Blank", ""), ...state.templates.map((t) => new Option(t.name, t.id)));
  sel.value = cur ? cur.id : "";
  sel.addEventListener("change", () => { const v = sel.value; sel.blur(); applyWeekdays([dw], v); });
  row.append(tx("i", "dsDot"), tx("span", "", FULL_DAY[dw]), sel); return row;
}
/* Habits tab: every weekly pool (name, days a week, minutes each), one row each, the same rows as the Unscheduled list but fixed in place (no dragging).
   They wait in the Unscheduled list of every template; a new one typed here appears there at once. */
const quotaRem = (k) => k.est;
let dsForce = false, dsFltOpen = false, dsFind = "", dsDumping = false;
const FLT_ICON = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 5h18l-7 8v6l-4-2v-4z"/></svg>';
const CARET = '<svg class="ddCaret" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
function habitsSection(mode = "unsched") {
  /* same shape as the left sidebar: a Filter dropdown on top, then a "Routines · n  +" header; + opens a name-only line for a quick brain dump (settings later via the gear or double-click) */
  const sec = mkEl("section", "ctlCard dsRout");
  const cards = quotaCards();
  const order = ["category", "time", "priority", "place"].includes(state.display.labelOrder) ? state.display.labelOrder : "category";
  const bar = mkEl("div", "agOrder dsOrder");
  const flt = button("catBtn fltBtn" + (dsFind ? " some" : ""), `${FLT_ICON}<span class="catLbl">Filter</span>${CARET}`, () => { dsFltOpen = !dsFltOpen; renderDesignSide(); });
  flt.setAttribute("aria-expanded", String(dsFltOpen)); flt.title = "Filter and group routines";
  bar.append(flt); sec.append(bar);
  /* same as the left sidebar: Filter pill on the left, the Category / Time / Priority / Place switch always visible under it */
  const segBox = mkEl("div", "agBar dsAgBar");
  const seg = mkEl("div", "agSeg"); seg.setAttribute("role", "group"); seg.setAttribute("aria-label", "Group routines by");
  [["category", "Category"], ["time", "Time"], ["priority", "Priority"], ["place", "Place"]].forEach(([o, t]) => {
    const bt = button("", t, () => { const sel = $("#labelOrder"); if (sel) { sel.value = o; sel.dispatchEvent(new Event("change", { bubbles: true })); } else state.display.labelOrder = o; renderDesignSide(); });
    bt.dataset.o = o; bt.setAttribute("aria-pressed", String(o === order)); seg.append(bt);
  });
  segBox.append(seg); sec.append(segBox);
  let find = null;
  if (dsFltOpen) {
    const pop = mkEl("div", "dsFltPop");
    find = mkEl("input", "dsHabFind"); find.type = "search"; find.placeholder = "Filter routines"; find.value = dsFind; find.setAttribute("aria-label", "Filter routines by name");
    find.addEventListener("keydown", (e) => e.stopPropagation());
    pop.append(find); sec.append(pop);
  }
  const head = mkEl("div", "usHead dsRoutHead", `<b>Routines</b>`);
  const plus = button("usAdd", "+", () => { dsDumping = true; renderDesignSide(); setTimeout(() => { const n = document.querySelector(".dsDump .usNm"); if (n) n.focus(); }, 0); });
  plus.title = "Jot a routine name (set days and minutes later)"; plus.setAttribute("aria-label", "Add a routine");
  head.append(plus); if (mode === "unsched") sec.append(head);
  if (dsDumping && mode === "unsched") {
    const row = mkEl("div", "dsDump usNew", pfxRowHTML({ max: 40, placeholder: "Routine name, Enter for the next", aria: "New routine name", preClass: "usPre", nmClass: "usNm" }));
    const inp = row.querySelector(".usNm"), pre = row.querySelector(".usPre"); startPrefix(pre);
    const focusNext = () => setTimeout(() => { const n = document.querySelector(".dsDump .usNm"); if (n) n.focus(); }, 0);
    const end = () => { dsDumping = false; renderDesignSide(); };
    pre.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") { e.preventDefault(); inp.focus(); } else if (e.key === "Escape") { e.preventDefault(); end(); } });
    inp.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Escape") { e.preventDefault(); end(); return; }
      if (e.key !== "Enter") return;
      e.preventDefault();
      const name = fullName(pre, inp, 40); if (!name) { end(); return; }
      rememberPrefix(pre); inp.value = "";
      if (!addQuota({ name, times: 3, minutes: 60 })) return;
      dsForce = true; renderDesignSide(); dsForce = false; focusNext();
    });
    row.addEventListener("focusout", () => setTimeout(() => { if (dsDumping && !row.contains(document.activeElement)) { const v = fullName(pre, inp, 40); if (v) addQuota({ name: v, times: 3, minutes: 60 }); end(); } }, 120));
    sec.append(row);
  }
  if (!cards.length) { if (!dsDumping && mode === "unsched") sec.append(tx("p", "dsHabEmpty", "No routines yet. Tap + and type names; set the details later.")); return sec; }
  const paint = (cards, title, dim) => {
    const sh = mkEl("div", "usHead dsRoutHead dsSplit" + (dim ? " dim" : ""), `<b>${title}</b>`); sec.append(sh);
    if (!cards.length) return;
  const tplLabel = (k) => state.labels.find((l) => l.tpl && l.quota === k.quota) || {};
  const slot = (k) => { const m = k.from ? toMin(k.from) : -1; return m < 0 ? 3 : m < 720 ? 0 : m < 1020 ? 1 : 2; };
  let groups;
  if (order === "time") groups = [["Morning", "#ffd166"], ["Afternoon", "#7b9cff"], ["Evening", "#b388ff"], ["Any time", "#6b7280"]].map(([name, color], i) => ({ name, color, items: cards.filter((k) => slot(k) === i) }));
  else if (order === "priority") groups = PRI_GROUPS.map((g) => ({ name: g.title, color: g.color, items: cards.filter((k) => priKey(tplLabel(k)) === g.key) }));
  else if (order === "place") { const pl = placeChoices(); groups = [...pl.map((c) => ({ name: c.name, color: c.color || "#6b7280", items: cards.filter((k) => k.rulePlace === c.name) })), { name: "No place", color: "#6b7280", items: cards.filter((k) => !k.rulePlace || !pl.some((c) => c.name === k.rulePlace)) }]; }
  else groups = [...state.categories.map((c) => ({ name: c.name, color: evMono(c.color), items: cards.filter((k) => (k.cat || "") === c.id) })), { name: "No category", color: evMono(state.uncategorizedColor), items: cards.filter((k) => !state.categories.some((c) => c.id === (k.cat || ""))) }];
  groups.forEach((g) => {
    const items = g.items; if (!items.length) return;
    const h = mkEl("div", "usSub dsHabSub", ""); h.style.setProperty("--g", g.color); h.textContent = `${g.name} · ${items.length}`; sec.append(h);
    const ul = mkEl("ul", "usList dsHabList");
    items.forEach((k) => {
      const li = mkEl("li", "us isHabit usHabit usQuota" + (k.left ? "" : " usSpent"), `<span class="usDot" aria-hidden="true"></span><span class="usName"></span><span class="usAct"><button type="button" class="eventAction" data-a="settings">${GEAR_ICON}</button><button type="button" class="eventAction deleteEventAction" data-a="del">×</button></span>`);
      li.style.setProperty("--c", eventColor(k)); li.dataset.id = k.id;
      const nm = li.querySelector(".usName"); paintName(nm, k.name);
      nm.append(tx("small", "usHabEst", ` · ${k.times}×/week · ${k.total % 60 ? k.total + "m" : k.total / 60 + "h"} · ${k.left ? k.left + " left" : "all placed"}`));
      if (k.noSplit || k.rulePlace || k.from) nm.append(tx("small", "usHabEst", ` · ${[k.noSplit ? "one piece" : "", k.rulePlace, k.from ? fmt12(k.from) + "–" + fmt12(k.to) : ""].filter(Boolean).join(" · ")}`));
      { const placed = Math.max(0, k.total - quotaRem(k)); const pct = Math.round(Math.min(1, placed / k.total) * 100); const bar = tx("span", "poolBar"); bar.append(tx("i")); bar.firstChild.style.width = pct + "%"; bar.title = `${pct}% of one session placed in the day you are designing`; li.append(bar); }
      nm.title = k.where.length ? `Placed in: ${k.where.join(", ")}` : "Not placed in any day yet";
      const open = () => openEventSettings(k.id);
      const g = li.querySelector('[data-a="settings"]'); g.title = g.ariaLabel = `Settings for ${k.name}`; g.addEventListener("click", open);
      nm.addEventListener("dblclick", () => editQuota(nm, k));
      const x = li.querySelector('[data-a="del"]'); x.title = x.ariaLabel = `Delete ${k.name}`; x.addEventListener("click", () => { const c = cardOf(k.id); if (c) removeCard(c, "Deleted"); renderDesignSide(); });
      ul.append(li);
    });
    sec.append(ul);
  });
  };
  if (mode === "unsched") paint(cards.filter((k) => k.left), "Unscheduled routines", false);
  else paint(cards.filter((k) => !k.left), "Scheduled routines", true);
  const applyFind = () => {
    const q = dsFind.trim().toLowerCase();
    sec.querySelectorAll(".dsHabList > li").forEach((li) => { const n = li.querySelector(".usName"); li.hidden = !!q && !(n && n.textContent.toLowerCase().includes(q)); });
    sec.querySelectorAll(".dsHabSub").forEach((h) => { const ul = h.nextElementSibling; h.hidden = !!q && !!ul && [...ul.children].every((li) => li.hidden); });
  };
  if (find) find.addEventListener("input", () => { dsFind = find.value; flt.classList.toggle("some", !!dsFind.trim()); applyFind(); });
  applyFind();
  return sec;
}
/* right sidebar: two tabs. Days = select, recolour, rename, reorder, copy, delete. Week = which day each weekday uses. */
function daysTabEl() {
  const box = mkEl("div", "dsTabBody");
  const list = mkEl("div", "dsList" + (state.templates.some((t) => t.id === editingTpl) ? " picking" : ""));
  list.append(...state.templates.map(dayRow));
  if (state.templates.length) box.append(list); else box.append(tx("p", "dsHabEmpty", "No days yet."));
  box.append(button("dsNew", "+ New day", () => newTemplate()));
  return box;
}
function weekTabEl() {
  const box = mkEl("div", "dsTabBody dsWeek");
  [0, 1, 2, 3, 4, 5, 6].forEach((i) => box.append(weekRow((WEEK_START + i) % 7)));
  return box;
}
/* left sidebar: the Routines tab (scheduled + unscheduled routines, filter, group, add) lives in #agRoutines */
function paintRoutinesLeft() {
  const host = $("#agRoutines"); if (!host) return;
  if (host.querySelector(".dsDump .usNm:focus, .dsHabFind:focus") && !dsForce) return;
  const un = habitsSection("unsched"), sc = habitsSection("sched");
  sc.querySelectorAll(".agOrder, .agBar, .dsFltPop").forEach((e) => e.remove());
  sc.classList.add("dsRoutSched");
  host.textContent = ""; host.append(un, sc);
}
function renderDesignSide() {
  if (!side) {
    side = mkEl("aside", "designSide", '<div class="dsBody"></div>'); side.id = "designSide"; side.setAttribute("aria-label", "Design");
    side.prepend(tplBar); document.body.append(side);
    const cur = mkEl("div", "dsCurrent", '<i class="dsDot"></i><b></b>'); cur.title = "The day you are editing"; tplBar.append(cur);
  }
  const body = side.lastElementChild;
  const cur = tplBar.querySelector(".dsCurrent"), t = state.templates.find((x) => x.id === editingTpl);
  cur.classList.toggle("none", !t); cur.style.setProperty("--tc", t ? tplColorOf(state.templates, t.id) : "#4b5263");
  cur.lastElementChild.textContent = t ? t.name : "No day";
  paintRoutinesLeft();
  if (!editingTpl || dsDragging || (!dsForce && body.querySelector(".dsName:focus, select:focus, .dsColor:focus"))) return;
  const keep = body.scrollTop;
  body.textContent = "";
  const tab = dsTab === "week" ? "week" : "days";
  const top = mkEl("div", "dsTop"), x = button("icon lwClose dsClose", "✕", () => { const d = $("#tplDone"); if (d) d.click(); });
  x.setAttribute("aria-label", "Close design"); x.title = "Close design (saves the day)"; top.append(x);
  const ctl = mkEl("div", "ctlCard dsCtl"), ctlBody = mkEl("div", "ctlBody");
  const tabs = mkEl("div", "agTabs"); tabs.setAttribute("role", "tablist");
  [["days", "Days", state.templates.length], ["week", "Week"]].forEach(([id, label, n]) => {
    const b = button("", `<span>${label}</span>${n === undefined ? "" : `<em>${n}</em>`}`, () => { dsTab = id; renderDesignSide(); }); b.setAttribute("role", "tab"); b.setAttribute("aria-selected", String(tab === id)); tabs.append(b);
  });
  ctlBody.append(tabs); ctl.append(ctlBody);
  body.append(top, ctl, card("dsData", tab === "week" ? weekTabEl() : daysTabEl()));
  body.scrollTop = keep;
}
export function setTplDeleting(value) { return (tplDeleting = value); }
export function setWkDeleting(value) { return (wkDeleting = value); }

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  plannerOpen = new Set(); paintRoutinesLeft();
  subscribe("events", () => renderTemplates());   // adding or editing an event can turn today custom
}

/* ---------------------------------------------------------------------------------------------------------------------------
 * The planner. Three parts, top to bottom:
 *   1. a weekly pattern: pick a template (the "brush"), then tap a weekday, or use Weekdays / Weekend / Every day, to paint it
 *      (stored as each template's repeat days, so the pattern repeats every week)
 *   2. the next two weeks: what each date will use, with a one-day override (a menu on each date) and the habit sessions on it
 *   3. what is waiting to be placed: habits and unscheduled events, with a way into the Habits window
 * ------------------------------------------------------------------------------------------------------------------------- */
const FULL_DAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const tx = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
let brush = null;   // the template id being painted ("" = a blank day)
const tplEvents = (id) => state.labels.filter((l) => l.tpl === id);
const tplHours = (id) => tplEvents(id).reduce((a, l) => a + (l.alarm || l.allDay ? 0 : l.durationMinutes || 0), 0) / 60;
const hoursText = (h) => (h >= 10 ? String(Math.round(h)) : String(Math.round(h * 10) / 10)) + " h";
function stripEl(id) {   // the day at a glance, midnight to midnight
  const prev = tx("div", "tplPrev"); prev.setAttribute("aria-hidden", "true");
  tplEvents(id).filter((l) => !l.allDay).forEach((l) => {
    const a = toMin(l.time), len = Math.max(l.alarm ? 8 : l.durationMinutes, 8), seg = mkEl("i");
    seg.style.left = `${(a / 1440) * 100}%`; seg.style.width = `${(Math.min(len, 1440 - a) / 1440) * 100}%`; seg.style.background = l.color; prev.appendChild(seg);
  });
  return prev;
}
/** make `days` (weekday numbers, 0 = Sunday) repeat `tplId` ("" = nothing). Today follows its weekday: if today has custom changes, ask first. */
async function applyWeekdays(days, tplId) {
  const todayKey = dayKey(new Date()), hitsToday = days.includes(new Date().getDay()) && dayIsCustom(todayKey);
  let replaceToday = false;
  if (hitsToday) {
    replaceToday = await confirmDialog({
      title: "Replace today's custom changes?",
      body: "Today has custom changes. Applying this day to the weekday replaces today's edited events with the day's. Choose Keep to change the weekday only and leave today as it is.",
      ok: "Replace today", cancel: "Keep today",
    });
  }
  const snap = replaceToday ? todaySnap() : null, before = state.templates.map((t) => [t, (t.repeatDays || []).slice()]);
  state.templates.forEach((t) => { t.repeatDays = (t.repeatDays || []).filter((x) => !days.includes(x)); });
  const t = state.templates.find((x) => x.id === tplId); if (t) t.repeatDays = [...new Set([...t.repeatDays, ...days])].sort();
  if (replaceToday) delete state.plan.dates[todayKey], instantiateDay(todayKey, tplForDate(new Date()));
  pushUndo(days.length > 1 ? "Weekly pattern changed" : `${FULL_DAY[days[0]]} changed`, () => { before.forEach(([x, r]) => { x.repeatDays = r; }); if (snap) restoreSnap(snap); save(); ensureDay(); eventsChanged(); renderTemplates(); });
  save(); ensureDay(); eventsChanged(); redrawToday(); renderTemplates();   // eventsChanged: the calendar's day dropdowns follow
}
function renderWeekdayPlanner() {
  const box = $("#wwDays"); if (!box || box.querySelector("select:focus")) return;
  box.textContent = "";
  const tpls = state.templates;
  if (!tpls.length) { box.append(tx("p", "twEmpty", "Create a day first (Settings > Days). Then paint it onto the weekdays here.")); return; }
  if (brush === null || (brush && !tpls.some((t) => t.id === brush))) brush = tpls[0].id;
  const brushName = brush ? tplName(brush) : "Blank", today = new Date(), order = [1, 2, 3, 4, 5, 6, 0];

  /* 1. weekly pattern */
  const head = tx("div", "pnHead"); head.append(tx("b", "", "Weekly pattern"), tx("small", "", "Pick a day, then tap the weekdays it repeats on"));
  const bar = tx("div", "pnBrush"); bar.setAttribute("role", "group"); bar.setAttribute("aria-label", "Day to paint");
  [["", "Blank day"], ...tpls.map((t) => [t.id, t.name])].forEach(([id, name]) => {
    const b = tx("button", "pnChip" + (brush === id ? " on" : "")); b.type = "button"; b.style.setProperty("--tc", id ? tplColorOf(tpls, id) : "#6b7280"); b.setAttribute("aria-pressed", String(brush === id));
    b.append(tx("i"), tx("span", "", name)); b.addEventListener("click", () => { brush = id; renderWeekdayPlanner(); }); bar.append(b);
  });
  const quick = tx("div", "pnQuick"); quick.append(tx("small", "", `Paint “${brushName}” on`));
  [["Weekdays", [1, 2, 3, 4, 5]], ["Weekend", [6, 0]], ["Every day", [0, 1, 2, 3, 4, 5, 6]]].forEach(([label, days]) => { const b = tx("button", "btn", label); b.type = "button"; b.addEventListener("click", () => applyWeekdays(days, brush)); quick.append(b); });
  const grid = tx("div", "pnWeek");
  order.forEach((dw) => {
    const cur = tpls.find((t) => (t.repeatDays || []).includes(dw)), n = cur ? tplEvents(cur.id).length : 0;
    const b = tx("button", "pnDay" + (cur ? " on" : "") + (dw === 0 || dw === 6 ? " wk" : "") + (dw === today.getDay() ? " today" : "")); b.type = "button";
    if (cur) b.style.setProperty("--tc", tplColorOf(tpls, cur.id));
    b.title = `${FULL_DAY[dw]}: ${cur ? cur.name : "blank"}. Click to paint “${brushName}”.`; b.setAttribute("aria-label", b.title);
    b.append(tx("small", "", DAY_SHORT[dw] + (dw === today.getDay() ? " · today" : "")), tx("b", "", cur ? cur.name : "Blank"), cur ? stripEl(cur.id) : tx("div", "tplPrev"), tx("em", "", cur ? `${n} event${n === 1 ? "" : "s"} · ${hoursText(tplHours(cur.id))}` : "Free day"));
    b.addEventListener("click", () => applyWeekdays([dw], brush)); grid.append(b);
  });

  /* 2. the next two weeks */
  const ahead = tx("div", "pnHead"); ahead.append(tx("b", "", "Next 14 days"), tx("small", "", "Follows the pattern. Tap a date to give just that date another day"));
  const strip = tx("div", "pnAhead"), fmt = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
  for (let i = 0; i < 14; i++) {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + i), k = dayKey(d), picked = state.plan.dates[k] || "", auto = tplForDate(d, true), eff = picked === "none" ? "" : picked || auto;
    const hab = state.labels.filter((l) => l.habit && !l.tpl && l.date === k).length;
    const cell = tx("label", "pnDate" + (picked ? " custom" : "") + (i === 0 ? " today" : "") + (d.getDay() === 0 || d.getDay() === 6 ? " wk" : "")); cell.style.setProperty("--tc", eff ? tplColorOf(tpls, eff) : "transparent");
    cell.append(tx("small", "", i === 0 ? "Today" : i === 1 ? "Tomorrow" : DAY_SHORT[d.getDay()]), tx("b", "", fmt.format(d)), tx("span", "pnTpl", eff ? tplName(eff) : "Blank"), tx("em", "", [picked ? "custom" : "", hab ? `${hab} routine${hab === 1 ? "" : "s"}` : ""].filter(Boolean).join(" · ")));
    const sel = document.createElement("select"); sel.className = "pnPick"; sel.setAttribute("aria-label", `Day for ${DAY_SHORT[d.getDay()]} ${fmt.format(d)}`);
    [["", `Follow pattern${auto ? ` (${tplName(auto)})` : ""}`], ["none", "Blank day"], ...tpls.map((t) => [t.id, t.name])].forEach(([v, n]) => sel.append(new Option(n, v)));
    sel.value = picked;
    sel.addEventListener("change", () => { if (i === 0) { pickToday(sel.value); return; } if (sel.value) state.plan.dates[k] = sel.value; else delete state.plan.dates[k]; planChanged(); });
    cell.append(sel); strip.append(cell);
  }

  /* 3. what is waiting */
  const loose = state.cards.filter((c) => !c.tpl), looseHab = loose.filter((c) => c.habit).length, hs = activeHabits();
  const next7 = Array.from({ length: 7 }, (_, i) => dayKey(new Date(today.getFullYear(), today.getMonth(), today.getDate() + i)));
  const placed7 = state.labels.filter((l) => l.habit && !l.tpl && next7.includes(l.date)).length;
  const wait = tx("div", "pnWait");
  const line = (t, sub) => { const r = tx("div", "pnLine"); r.append(tx("b", "", t), tx("small", "", sub)); return r; };
  wait.append(line(`${hs.length} active routine${hs.length === 1 ? "" : "s"}`, `${placed7} session${placed7 === 1 ? "" : "s"} placed in the next 7 days`), line(`${loose.length} unscheduled`, looseHab ? `${looseHab} of them routine sessions` : "Waiting for a day and a time"));
  box.append(head, bar, quick, grid, ahead, strip, wait);
}

document.addEventListener("cards-rendered", () => { if (side && editingTpl) renderDesignSide(); else paintRoutinesLeft(); });
