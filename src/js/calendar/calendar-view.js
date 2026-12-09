import { $ } from "../ui/setup.js";
import { statsView } from "./stats-view.js";
import { applyDayTemplate as applyDayTpl, resetDay as resetDayTpl, placeEventOnDay, ensurePlanned, restoreDaySnap } from "../templates/day-actions.js";
import { placeClash, rangeOf, WEEK_START, startOfDay, addDays, weekStart, same, dayDiff, h12, hm, itemsFor as modelItemsFor } from "./calendar-model.js";
import { paintName, stickyName } from "../core/prefix.js";
import { setAddMode, onAddMode, mountAddSwitch } from "../ui/add-mode.js";
import { mountFilter } from "../views/view-controls.js";
import { evDot, evTime, fillTime } from "../components/ev-marks.js";
import { mkText } from "../core/utils.js";
import { dayKey, dateFromKey, toMin, fmtHM, wrapDay, todayKey } from "../domain/time.js";
import { tplForDate, setViewDay, viewedDay } from "../schedule/day-view.js";
import { tplColorOf } from "../domain/templates.js";
import { createNowLine } from "./now-line.js";
import { createEventMenu } from "./event-menu.js";
import { tplName, dayMisaligned, peekStart, peekEnd, daySnap } from "../templates/day-instances.js";
import { eventColor as catEventColor } from "../state/load-and-backups.js";
import { trackPointer } from "../ui/pointer-track.js";
/* "one colour for all events / places" (Settings): the header Event and Place button colours */
const eventColor = (e) => (state.display.eventMono ? "#7b9cff" : catEventColor(e));
const placeCol = (p) => (state.display.placeMono ? "#ffb454" : p.color);
import { openEventSettings } from "../events/event-settings.js";
import { placesForDate, ownDayPlace } from "../places/places-model.js";
import { KINDS, has, toolbarKinds, kindShown } from "../shared/item-kinds.js";
import { createLabel } from "../events/create-event.js";
import { pushUndo } from "../components/undo-bar.js";
import { uid } from "../core/constants.js";
import { updateEvent, eventsChanged, addEvent, removeEvent, restoreEvent, ensureEventPlace } from "../store/events.js";
import { subscribe, emit } from "../store/bus.js";
import { registerDropTarget } from "../shared/drop-targets.js";
import { attachItemControls } from "../components/item-controls.js";
import { controlsFor } from "../shared/item-ops.js";
import { onPinch } from "../ui/pinch.js";
import { pack } from "../domain/pack.js";
import { toast } from "../components/toast.js";
import { lineStyle } from "../dial/leader-lines.js";
import { renderInbox, armedCard, placeArmed, inboxElement } from "../unscheduled/stressors.js";
import { detachEvent } from "../unscheduled/cards-model.js";
import { unscheduleItem } from "../shared/card-store.js";
import { state } from "../store/data.js";
import { closeWhenOutside } from "../ui/dismiss.js";
import { settingsChanged } from "../store/settings.js";

/* ---- places for ONE day: "+ Place" under a day's header, and ✎ on a day's own place blocks (every-day places are edited from the Places button) ---- */
let plDlg = null;
let plDraft = null;   // the not-yet-saved place, drawn on the grid while its dialog is open (like a new event)
function paintPlDraft() {
  document.querySelectorAll(".calPlDraft").forEach((x) => x.remove());
  if (!plDraft || typeof body === "undefined" || !body) return null;
  const col = body.querySelector(`.calCol[data-day="${plDraft.key}"]`); if (!col) return null;
  const a = plDraft.start, z = Math.min(1440, plDraft.start + plDraft.len), d = mkText("div", "calPlDraft" + (plDraft.bad ? " bad" : ""));
  d.style.setProperty("--pc", plDraft.color); d.style.top = (a / 60) * HOUR + "px"; d.style.height = Math.max(6, ((z - a) / 60) * HOUR) + "px";
  d.append(mkText("small", "", `${plDraft.name || "New place"} · ${h12(a)}`)); col.append(d); return d;
}
function closePlDlg() { plDraft = null; paintPlDraft(); if (plDlg) { plDlg.remove(); plDlg = null; document.removeEventListener("pointerdown", plOutside, true); } }
function plOutside(e) { if (plDlg && !plDlg.contains(e.target) && !(e.target.closest && e.target.closest(".ddLayer"))) closePlDlg(); }
const clashText = (x) => `Overlaps ${x.p.name || "another place"} · pick a free time`;
/** the add / edit pop-up of a band kind for ONE day: the shared form of that kind (registered by the kind as hooks.calendar.dialog) */
const placeDialog = (...a) => bandDialog(...a);

/* The calendar page: Day / Week / Month with a red "now" line, plus a Statistics page for the same period.
   Events can be dragged to another time or day, stretched from their bottom edge, and created by clicking or dragging on empty space.
   It lists dated events (the copies a template puts on planned days included); templates themselves never show. */
/* Zoom is continuous (like Google Calendar): HOUR is any value between HOUR_MIN and HOUR_MAX px per hour, and it glides to its goal
   a little each frame, keeping the minute under the pointer / pinch centre fixed on screen. The drag step follows the zoom. */
const HOUR_MIN = 28, HOUR_MAX = 360;
const snapFor = (h) => (h < 42 ? 30 : h < 84 ? 15 : h < 168 ? 10 : 5);
let HOUR = (() => { try { const v = Number(localStorage.getItem("clock.calHour")); if (v >= HOUR_MIN && v <= HOUR_MAX) return v; const old = [28, 56, 112, 224, 360][Number(localStorage.getItem("clock.calZoom"))]; if (old) return old; } catch {} return 56; })();
let SNAP = snapFor(HOUR), focusMin = null, focusY = null, hourGoal = HOUR, zoomRaf = 0, zoomAnchor = null;
function zoomBy(factor, atMin, y) {
  const sc = body.querySelector(".calScroll"); if (!sc) return;
  zoomAnchor = atMin != null && y != null ? { min: atMin, y: y - sc.getBoundingClientRect().top } : { min: ((sc.scrollTop + sc.clientHeight / 2) / HOUR) * 60, y: sc.clientHeight / 2 };
  hourGoal = Math.max(HOUR_MIN, Math.min(HOUR_MAX, hourGoal * factor));
  if (!zoomRaf) zoomRaf = requestAnimationFrame(zoomStep);
}
function zoomStep() {
  zoomRaf = 0;
  const r = hourGoal / HOUR, done = Math.abs(r - 1) < 0.004;
  HOUR = done ? hourGoal : HOUR * Math.pow(r, 0.3);
  SNAP = snapFor(HOUR); focusMin = zoomAnchor.min; focusY = zoomAnchor.y;
  render(!done);   // while gliding only the grid is redrawn; the last frame is a full render
  if (!done) zoomRaf = requestAnimationFrame(zoomStep);
  else { hourGoal = HOUR; try { localStorage.setItem("clock.calHour", String(HOUR)); } catch {} }
}
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
let addKind = "event"; // mirrors the shared add mode
/* kinds with `bands` are free-time bands (places): they need a gap, other items stay put. Each registers hooks.calendar = { occupied(dayKey), dialog(day, existing, anchor, from, to) } */
const bandMode = () => has(addKind, "bands");
const bandId = () => (bandMode() ? addKind : Object.keys(KINDS).find((k) => KINDS[k].features.bands));   // Shift + click always makes the band kind
const bandHooks = () => KINDS[bandId()].hooks.calendar;
const occupiedOn = (key) => bandHooks().occupied(key);
const bandDialog = (...a) => bandHooks().dialog(...a);   // what a click or drag on empty calendar space creates
function setAddKind(k) { setAddMode(k); }
onAddMode((k) => { addKind = k; closePlDlg(); const rf = KINDS[k].ui.revealFlag; if (rf && state.display[rf] === false) { state.display[rf] = true; settingsChanged(); } if (win && !win.hidden) render(); });
let calSide, todayHome, calCat = null, win, body, titleEl, view = "week", page = "calendar", cursor = new Date(), timer = 0, timerS = 0, busy = false;
let follow = (() => { try { return localStorage.getItem("clock.calFollow") === "1"; } catch { return false; } })(), followPause = 0;   // Follow: keep the red line in view; a manual scroll pauses it for 30 s
const itemsFor = (date) => modelItemsFor(date, calCat);   // the model is pure: the view hands it the category filter
/** AM / PM line style of a calendar block. A block that runs across 12:00 is split there: the AM part and the PM part each wear their own style (hashed or solid), like the arc on the dial. */
function halfStyle(b, from, len) {
  lineStyle(b, from >= 720);
  if (from < 720 && from + len > 720 && len > 0) {
    const solid = "color-mix(in srgb, var(--c) 22%, #111419)";
    const bg = (pm) => { const ls = state.display[pm ? "pmLine" : "amLine"]; return !ls || ls === "solid" ? `linear-gradient(${solid}, ${solid})` : "repeating-linear-gradient(135deg, color-mix(in srgb, var(--c) 26%, #111419) 0 4px, color-mix(in srgb, var(--c) 14%, #111419) 4px 8px)"; };
    const sp = (((720 - from) / len) * 100).toFixed(2) + "%";
    b.style.background = `${bg(false)} top / 100% ${sp} no-repeat, ${bg(true)} bottom / 100% calc(100% - ${sp}) no-repeat`;
  } else b.style.background = "";
}
function chip(it, cls) {
  const b = mkText("button", cls); b.type = "button"; b.style.setProperty("--c", eventColor(it.ev));
  if (it.ev.habit) b.classList.add("isHabit");
  b.dataset.id = it.ev.id; b.dataset.day = it.day; if (it.tail) b.dataset.tail = "1";
  if (cls.includes("calEv")) b.append(evDot());
  if (!it.ev.allDay) lineStyle(b, toMin(it.ev.time) >= 720); else b.classList.add("ls-solid");   // solid or hashed, as set for that half of the day
  { const nb = mkText("b", ""); paintName(nb, it.ev.name || "Event"); b.append(nb); }
  if (!it.ev.allDay) b.append(evTime(toMin(it.ev.time)));
  if (cls.includes("calEv") && !it.tail) attachItemControls(b, { noun: "event", name: it.ev.name, ...controlsFor("event", it.ev.id, { toList: true, after: () => { render(); renderInbox(); } }), settings: undefined });   // no gear here: click / double-click opens the settings
  b.title = `${it.ev.name || "Event"}${it.ev.allDay ? " · all day" : " · " + h12(toMin(it.ev.time))}`;
  return b;
}

/* planning from the calendar: see day-actions.js */
const applyDayTemplate = (key, tplId, date) => applyDayTpl({ itemsFor, render }, key, tplId, date);
const resetDay = (key, date) => resetDayTpl({ render }, key, date);
const PEEK_SVG = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 12V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2h6"/><path d="M20 12h-5a2 2 0 00-2 2v6z"/></svg>';
const RESET_SVG = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>';   // the one reset icon (also used in the sidebar)
/* ---------------- calendar page ---------------- */
function grid(days) {
  const wrap = mkText("div", "calGridWrap");
  const top = mkText("div", "calHead"); top.style.setProperty("--n", days.length); top.append(mkText("span", "calGutter"));
  days.forEach((d) => {
    const c = mkText("button", "calDayHead" + (same(d, new Date()) ? " today" : "")); c.type = "button";
    c.append(mkText("small", "", DAYS[d.getDay()]), mkText("b", "", String(d.getDate())));
    c.addEventListener("click", () => { cursor = d; view = "day"; render(); });
    const hd = mkText("div", "calHeadCell"); hd.append(c);
    { const k = dayKey(d), sel = mkText("select", "calTplSel" + (same(d, new Date()) ? " today" : "")); sel.setAttribute("aria-label", "Day for " + k); sel.title = "Day to use (choosing one clears this date)";
      const custom = dayMisaligned(k, d);   // anything added to or changed on the day after its template was laid down
      sel.append(new Option("Blank", ""), ...(state.templates || []).map((t) => new Option(t.name || "Day", t.id)));
      if (custom) { const rec = state.plan.days[k], base = rec ? rec.tpl : tplForDate(d), t = (state.templates || []).find((x) => x.id === base); sel.append(new Option((t ? t.name || "Day" : "Blank") + "*", "__custom")); }   // the day's template with * = edited
      const cur = state.plan.dates[k], known = (id) => !!id && id !== "none" && (state.templates || []).some((t) => t.id === id);
      const auto = !cur ? tplForDate(d) : "", pick = known(cur) ? cur : known(auto) ? auto : "";   // a day with no pick shows the template its weekday gives it
      sel.value = custom ? "__custom" : pick;
      { const shown = sel.options[sel.selectedIndex]; sel.title = (shown ? shown.text : "Blank") + " · day to use (choosing one clears this date)"; }   // long names are cut in the pill: the full one is in the tooltip
      const tc = tplColorOf(state.templates || [], pick || tplForDate(d)); if (tc) sel.style.setProperty("--tc", tc);
      sel.classList.toggle("custom", custom); sel.classList.toggle("picked", !custom && !!sel.value);
      sel.addEventListener("click", (e) => e.stopPropagation());
      sel.addEventListener("change", () => { if (sel.value === "__custom") return; applyDayTemplate(k, sel.value, d); });
      const row = mkText("div", "calTplRow"); row.append(sel); if (tc) row.style.setProperty("--tc", tc);
      { const rec0 = state.plan.days[k], drift = !!rec0 && rec0.tpl !== tplForDate(d); if (custom) { const rb = mkText("button", "calTplBtn"); rb.innerHTML = RESET_SVG; rb.type = "button"; rb.title = "Reset this date to its day"; rb.setAttribute("aria-label", "Reset day to day"); rb.addEventListener("click", (e) => { e.stopPropagation(); resetDay(k, d); }); row.append(rb); } }
      { const pk = mkText("button", "calTplBtn calPeekBtn"); pk.type = "button"; pk.title = "Hold to see this date's plain day"; pk.setAttribute("aria-label", "Hold to compare with the day"); pk.innerHTML = PEEK_SVG;
        pk.addEventListener("click", (e) => e.stopPropagation());
        pk.addEventListener("pointerdown", (e) => { e.preventDefault(); e.stopPropagation(); peekStart(k, d, render); ["pointerup", "pointercancel"].forEach((t) => addEventListener(t, peekEnd, { once: true })); });   // listened on the window: the header redraws while held
        pk.addEventListener("keydown", (e) => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); peekStart(k, d, render); } });
        pk.addEventListener("keyup", (e) => { if (e.key === " " || e.key === "Enter") peekEnd(); });
        row.append(pk); }
      hd.append(row);
      // how full the day is: places faint behind, events on top
      const strip = mkText("div", "calStrip"); strip.setAttribute("aria-hidden", "true");
      if (kindShown(state.display, "place")) placesForDate(d).forEach((pb) => { const i = mkText("i", "pl"); i.style.cssText = `left:${(pb.from / 1440) * 100}%;width:${((pb.to - pb.from) / 1440) * 100}%;--c:${placeCol(pb.p)}`; strip.append(i); });
      itemsFor(d).filter((it) => it.from !== null && !it.tail).forEach((it) => { const i = mkText("i", "ev"); const w = it.ev.alarm ? 0.6 : Math.max(0.8, ((it.to - it.from) / 1440) * 100); i.style.cssText = `left:${(it.from / 1440) * 100}%;width:${w}%;--c:${eventColor(it.ev)}`; strip.append(i); });
      hd.append(strip); }
    top.append(hd);
  });
  const allDay = mkText("div", "calAllDay"); allDay.style.setProperty("--n", days.length); allDay.append(mkText("span", "calGutter", "all-day"));
  days.forEach((d) => { const c = mkText("div", "calAllCell"); c.dataset.day = dayKey(d); itemsFor(d).filter((i) => i.from === null).forEach((i) => c.append(chip(i, "calChip"))); allDay.append(c); });
  const scroll = mkText("div", "calScroll"), g = mkText("div", "calGrid"); g.style.setProperty("--n", days.length); g.style.height = HOUR * 24 + "px"; g.style.backgroundSize = `100% ${HOUR}px, 100% ${HOUR / 2}px`; g.style.setProperty("--hour", HOUR + "px");
  const gut = mkText("div", "calGutter calHours");
  const labelEvery = HOUR >= 224 ? 15 : HOUR >= 112 ? 30 : 60;   // zoomed in: quarter / half hour labels appear
  { const t0 = mkText("span", "calEdge calEdgeTop", h12(0)); t0.style.top = "0px"; gut.append(t0); const t1 = mkText("span", "calEdge calEdgeEnd", h12(0)); t1.style.top = HOUR * 24 + "px"; gut.append(t1); }
  for (let m = labelEvery; m < 1440; m += labelEvery) { const s = mkText("span", m % 60 ? "calMinor" : "", h12(m)); s.style.top = (m / 60) * HOUR + "px"; gut.append(s); }
  g.append(gut);
  days.forEach((d) => {
    const col = mkText("div", "calCol" + (same(d, new Date()) ? " today" : "") + (d.getDay() === 0 || d.getDay() === 6 ? " wk" : "") + (days.length > 1 && dayKey(d) === dayKey(cursor) && !same(d, new Date()) ? " sel" : "")); col.dataset.day = dayKey(d);
    if (kindShown(state.display, "place")) placesForDate(d).forEach((pb) => {   // where you are: a soft block behind the events
      const r = mkText("div", "calPlace"); r.style.setProperty("--pc", placeCol(pb.p)); r.style.top = (pb.from / 60) * HOUR + "px"; r.style.height = ((pb.to - pb.from) / 60) * HOUR + "px";
      r.title = pb.p.name; r.append(mkText("small", "", pb.p.name)); r._pb = pb; { const gr = mkText("span", "calPlGrip"); { const pl = wrapDay((pb.p.end - pb.p.start)) || 1440, ii = mkText("i"), hs = h12(pb.p.start), k = hs.lastIndexOf(" "); ii.append(mkText("s", "plPin"), mkText("b", "", pb.p.name), mkText("span", "", k > 0 ? hs.slice(0, k) : hs), mkText("u", "evAp " + (pb.p.start % 1440 < 720 ? "am" : "pm"), k > 0 ? hs.slice(k + 1) : "")); { const ph = ((pb.to - pb.from) / 60) * HOUR; gr.classList.toggle("tiny", ph < 56); gr.classList.toggle("small", ph < 120); } gr.append(ii); } gr.title = "Drag to move " + pb.p.name; r.append(gr); }
      { const pl0 = wrapDay((pb.p.end - pb.p.start)) || 1440, s0 = wrapDay(pb.p.start), overnight = s0 + pl0 > 1440;
        if (pb.from === s0) { const h = mkText("span", "calPlHandle t"); h.dataset.h = "top"; r.append(h); }   // only the real start / end can be stretched
        if (overnight ? pb.from === 0 : true) { const h = mkText("span", "calPlHandle b"); h.dataset.h = "bot"; r.append(h); } }
      if (state.display.placeHatch !== false) [[0, 720, state.display.amLine], [720, 1440, state.display.pmLine]].forEach(([a, z, ls]) => {   // hashed like the dial: a dashed half is striped, a dotted half dotted, a solid half plain
        const lo = Math.max(pb.from, a), hi = Math.min(pb.to, z);
        if (hi <= lo || !ls || ls === "solid") return;
        const h = mkText("div", "calPlHatch ls-" + ls); h.style.top = ((lo - pb.from) / 60) * HOUR + "px"; h.style.height = ((hi - lo) / 60) * HOUR + "px"; r.append(h);
      });
      attachItemControls(r, { noun: "place", name: pb.p.name, ...controlsFor("place", pb.p.id, { toList: true, after: () => { render(); renderInbox(); } }), settings: undefined });
      if (pb.p.date) r.classList.add("own");   // a one-day place: double-click it to edit (same as events)
      col.append(r);
    });
    // alarms happen at one moment: a full-width bar at that time, never a block with a length
    { let last = -99;
      itemsFor(d).filter((i) => i.from !== null && i.ev.alarm && !i.tail).sort((x, y) => x.from - y.from).forEach((i) => {
        const b = chip(i, "calEv calAlarm"), y = (i.from / 60) * HOUR, nudge = y - last < 22 ? Math.ceil(22 - (y - last)) : 0;
        last = y + nudge;
        b.style.top = y + "px"; b.style.setProperty("--nudge", nudge + "px"); b.dataset.from = i.from; b.dataset.len = 0;
        b.title = `Alarm: ${i.ev.name || "Event"} at ${h12(toMin(i.ev.time))}`;
        col.append(b);
      }); }
    pack(itemsFor(d).filter((i) => i.from !== null && !(i.ev.alarm && !i.tail))).forEach((i) => {
      const b = chip(i, "calEv"); halfStyle(b, i.from, i.to - i.from); b.style.top = (i.from / 60) * HOUR + "px"; b.style.setProperty("--z", String(10 + 1440 - Math.min(1440, Math.max(0, i.to - i.from)))); { const h = Math.max(HOUR >= 224 ? 12 : 22, ((i.to - i.from) / 60) * HOUR - 2); b.style.height = h + "px"; if (h < 40) b.classList.add("short"); }   // shorter events stack on top of longer ones, so the small one is always reachable
      { const G = 8, R = 22; b.style.left = `calc(${G}px + (100% - ${G + R}px) * ${i.c / i.n} + 1px)`; b.style.width = `calc((100% - ${G + R}px) / ${i.n} - 3px)`; }   // events sit inset inside the place band, so the place always shows around them
      b.dataset.from = i.from; b.dataset.len = Math.max(i.len, i.to - i.from);
      if (!i.tail && !i.ev.alarm) b.append(mkText("span", "calResize"));
      col.append(b);
    });
    g.append(col);
  });
  scroll.append(g); wrap.append(top, allDay, scroll);
  return { wrap, scroll };
}
function monthView() {
  const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1), start = weekStart(first), wrap = mkText("div", "calMonth");
  const head = mkText("div", "calMonthHead");
  for (let i = 0; i < 7; i++) head.append(mkText("span", "", DAYS[(WEEK_START() + i) % 7]));
  const g = mkText("div", "calMonthGrid");
  for (let i = 0; i < 42; i++) {
    const d = addDays(start, i), cell = mkText("div", "calCell" + (d.getMonth() !== cursor.getMonth() ? " dim" : "") + (same(d, new Date()) ? " today" : ""));
    cell.dataset.day = dayKey(d);
    const n = mkText("button", "calNum", String(d.getDate())); n.type = "button";
    n.addEventListener("click", () => { cursor = d; view = "day"; render(); });
    cell.append(n);
    { const t = state.plan.days[dayKey(d)]; if (t && t.tpl) { const tg = mkText("span", "calTplTag", tplName(t.tpl)); const c = tplColorOf(state.templates || [], t.tpl); if (c) tg.style.setProperty("--tc", c); cell.append(tg); } }
    const its = itemsFor(d).sort((a, b) => (a.from ?? -1) - (b.from ?? -1));
    its.slice(0, 3).forEach((it) => cell.append(chip(it, "calChip")));
    if (its.length > 3) { const m = mkText("button", "calMore", `${its.length - 3} more`); m.type = "button"; m.addEventListener("click", () => { cursor = d; view = "day"; render(); }); cell.append(m); }
    g.append(cell);
  }
  wrap.append(head, g);
  return wrap;
}

/* statistics page: see stats-view.js */
const range = () => rangeOf(view, cursor);
const show = ({ cat, page: p, cursor: c, view: v }) => { if (cat !== undefined) calCat = cat; if (p) page = p; if (c) cursor = c; if (v) view = v; render(); };

let filterBtn;
/* ---- the side panel is the Inbox; the menu button hides or shows it ---- */
const NARROW = window.matchMedia("(max-width: 1099px)");
const narrow = () => NARROW.matches;
export const calendarOpen = () => !!win && !win.hidden;
export function showInboxPanel() {
  if (narrow()) win.classList.add("sideOpen");
  else { win.classList.remove("sideHidden"); try { localStorage.setItem("clock.calSide", "1"); } catch {} }
  syncSideBtn();
}
function syncSideBtn() {
  const b = win.querySelector(".calSideBtn"), on = narrow() ? win.classList.contains("sideOpen") : !win.classList.contains("sideHidden");
  b.setAttribute("aria-pressed", String(on)); b.title = on ? "Hide today's list" : "Show today's list"; b.setAttribute("aria-label", b.title);
}
function toggleSide() {
  if (narrow()) win.classList.toggle("sideOpen");
  else { win.classList.toggle("sideHidden"); try { localStorage.setItem("clock.calSide", win.classList.contains("sideHidden") ? "0" : "1"); } catch {} }
  syncSideBtn(); renderInbox();
}
export function showCalendarPane() { if (narrow() && win.classList.contains("sideOpen")) { win.classList.remove("sideOpen"); render(); } }
/* ---- inbox cards dropped on the calendar ---- */
export function dropTargetAt(x, y) {
  if (!calendarOpen() || page !== "calendar") return null;
  const hit = document.elementFromPoint(x, y); if (!hit || !body.contains(hit)) return null;
  const col = hit.closest(".calCol"); if (col) return { day: col.dataset.day, minute: Math.min(1435, Math.round(minuteAt(col, y) / SNAP) * SNAP), el: col, scroller: col.closest(".calScroll") };
  const cell = hit.closest(".calCell"); return cell ? { day: cell.dataset.day, minute: 540, el: cell } : null;
}
/** how long a dragged card will be once scheduled: places carry `len`, events `ev.durationMinutes`, habits `est` (the one place that knows) */
export const cardMinutes = (k) => +k.len || +k.est || (k.ev && +k.ev.durationMinutes) || 30;
let dropGhost = null;
export function hideDropGhost() { if (dropGhost) { dropGhost.remove(); dropGhost = null; } if (body) body.querySelectorAll(".calCell.drop").forEach((n) => n.classList.remove("drop")); }
export function showDropGhost(t, k) {
  hideDropGhost(); if (!t) return;
  if (t.el.classList.contains("calCell")) { t.el.classList.add("drop"); return; }
  const len = cardMinutes(k);
  const end = Math.min(1440, t.minute + len), tall = ((end - t.minute) / 60) * HOUR >= 44;
  dropGhost = mkText("div", "calGhost calDropGhost", ""); dropGhost.append(mkText("b", "", k.name || "New"), mkText("span", "", tall ? `${h12(t.minute)} – ${h12(end)}` : h12(t.minute)));
  try { const c = k.color || (k.ev && eventColor(k.ev)); if (c) dropGhost.style.setProperty("--ghc", c); } catch {}
  dropGhost.style.top = (t.minute / 60) * HOUR + "px"; dropGhost.style.height = Math.max(HOUR >= 224 ? 8 : 18, ((end - t.minute) / 60) * HOUR) + "px";
  body.querySelectorAll(".calHover").forEach((h) => h.remove());
  t.el.append(dropGhost);
}
/** a card that just became an event gets the day it was dropped on */
export function dateEvent(l, day) { placeEventOnDay(l, day); render(); }
/* ---- calendar events dragged back to the inbox: they lose their time ---- */
function inboxAt(x, y) {
  const hit = document.elementFromPoint(x, y);
  return hit ? hit.closest("#calWin .calSide, #calWin .calSideBtn") : null;
}
function inboxDrag(ev, drop = () => { detachEvent(ev.id, true); render(); renderInbox(); }) {   // follows one drag of an event or place; returns {move(e) -> over?, end(e) -> dropped?}; drop() unschedules it
  let fly = null, over = null;
  const clear = () => { if (over) over.classList.remove("drop"); over = null; if (fly) { fly.remove(); fly = null; } };
  return {
    move(e) {
      const t = inboxAt(e.clientX, e.clientY);
      if (!t) { clear(); return false; }
      over = t; t.classList.add("drop");
      if (!fly) { fly = mkText("div", "stFly", `Unschedule: ${ev.name || "Event"}`); document.body.append(fly); }
      fly.style.left = `${e.clientX}px`; fly.style.top = `${e.clientY}px`;
      return true;
    },
    end(e) { const hit = e.type === "pointerup" && !!inboxAt(e.clientX, e.clientY); clear(); if (hit) drop(); return hit; },
  };
}

function render(light) {
  if (busy) return;
  if (!win.hidden) syncSideDay();
  const keepTop = body.querySelector(".calScroll")?.scrollTop;
  body.textContent = "";
  const fmtM = new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" });
  let scroller = null;
  const days = view === "month" ? null : view === "day" ? [startOfDay(cursor)] : view === "3day" ? Array.from({ length: 3 }, (_, i) => addDays(startOfDay(cursor), i)) : Array.from({ length: 7 }, (_, i) => addDays(weekStart(cursor), i));
  titleEl.textContent = view === "month" ? fmtM.format(cursor) : view === "day" ? new Intl.DateTimeFormat(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(cursor)
    : (() => { const a = days[0], b = days[days.length - 1], f = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }); return `${f.format(a)} – ${f.format(b)}, ${b.getFullYear()}`; })();
  win.classList.toggle("onStats", page === "stats");
  if (page === "stats") body.append(statsView({ view: view === "3day" ? "week" : view, cursor, calCat, DAYS, eventColor, placeCol, itemsFor, show }));
  else if (view === "month") body.append(monthView());
  else { const g = grid(days); body.append(g.wrap); scroller = g.scroll; pastShade(); }
  if (light) {   // zoom animation frame: only the grid changes
    if (scroller) { scroller.scrollTop = focusMin != null ? Math.max(0, (focusMin / 60) * HOUR - (focusY != null ? focusY : scroller.clientHeight / 2)) : keepTop != null ? keepTop : 0; focusMin = null; focusY = null; }
    paintPlDraft(); tick(); return;
  }
  win.querySelectorAll(".calView button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.v === view)));
  $("#calBtn").setAttribute("aria-pressed", String(!win.hidden && page === "calendar")); $("#statsBtn").setAttribute("aria-pressed", String(!win.hidden && page === "stats"));
  win.querySelector(".calJump").value = dayKey(cursor);
  { const f = win.querySelector(".calFilter"), k = calCat === null ? null : state.categories.find((x) => x.id === calCat); f.hidden = calCat === null; f.textContent = `${k ? k.name : "No category"} ✕`; f.title = "Clear the category filter"; }
  if (page === "calendar" && view !== "month" && days && !days.some((d) => itemsFor(d).length || (kindShown(state.display, "place") && placesForDate(d).length))) { const h = mkText("div", "calHint", `Nothing here yet. Click or drag on the grid to add ${KINDS[addKind].ui.article}.`); body.append(h); }
  syncSideBtn(); renderInbox();
  win.classList.toggle("addPlace", bandMode()); win.dataset.kind = addKind;
  win.querySelectorAll(".calAdd button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.add === addKind)));
  win.querySelector(".calAdd").hidden = page !== "calendar";
  win.querySelector(".calAddSel").hidden = page !== "calendar";
  win.querySelector(".calAddSel select").value = addKind; win.querySelector(".calViewSel select").value = view;
  if (narrow() && page === "calendar") titleEl.textContent = view === "month" ? new Intl.DateTimeFormat(undefined, { month: "short", year: "numeric" }).format(cursor) : view === "day" ? new Intl.DateTimeFormat(undefined, { weekday: "short", day: "numeric", month: "short" }).format(cursor) : titleEl.textContent.replace(/, \d{4}$/, "");
  win.querySelectorAll(".calPage button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.p === page)));
  if (scroller) {
    const nowPx = ((new Date().getHours() * 60 + new Date().getMinutes()) / 60) * HOUR;
    if (follow && focusMin == null && page === "calendar" && body.querySelector(`.calCol[data-day="${todayKey()}"]`)) scroller.scrollTop = Math.max(0, nowPx - scroller.clientHeight * 0.4);
    else scroller.scrollTop = focusMin != null ? Math.max(0, (focusMin / 60) * HOUR - (focusY != null ? focusY : scroller.clientHeight / 2)) : keepTop != null ? keepTop : Math.max(0, (new Date().getHours() - 1) * HOUR);
    focusMin = null; focusY = null;
  }
  paintPlDraft();
  { const fb = win.querySelector(".calFollow"); fb.hidden = page !== "calendar" || view === "month"; fb.setAttribute("aria-pressed", String(follow)); }
  tick();
}
const nowLine = createNowLine({ win: () => win, body: () => body, busy: () => busy, follow: () => follow, followPause: () => followPause, view: () => view, page: () => page, hour: () => HOUR, goToday: () => { cursor = new Date(); render(); } });
const { tick, nowMove, pastShade, liveGlow } = nowLine;
function step(dir) {
  cursor = view === "month" ? new Date(cursor.getFullYear(), cursor.getMonth() + dir, 1) : addDays(cursor, dir * (view === "week" ? 7 : view === "3day" ? 3 : 1));
  render();
}
/* The left side of the calendar IS the home "Today" panel (#agenda): filter, group-by, Scheduled / Unscheduled of today for whichever kind
   (event, place, ...) is active. It is moved in while the calendar is open and back when it closes, so there is one panel, not a copy. */
/** the sidebar lists the day the calendar is on (the cursor); null = back to today. Other lists redraw through "agenda-rebuild". */
function syncSideDay(on = true) {
  const before = viewedDay() ? dayKey(viewedDay()) : "", target = null;   // the left side always lists today, whichever day the calendar is on
  setViewDay(target);
  const lbl = win && win.querySelector(".calSideBtn span");
  if (lbl) lbl.textContent = target ? new Intl.DateTimeFormat(undefined, { weekday: "short", day: "numeric", month: "short" }).format(target) : "Today";
  if (before !== (target ? dayKey(target) : "")) { emit("agenda-rebuild"); if (!on) eventsChanged(); }
}
function mountToday(on) {
  const ag = document.getElementById("agenda"); if (!ag || !calSide) return;
  if (on) { if (!todayHome) { todayHome = document.createComment("today-panel"); ag.before(todayHome); } calSide.prepend(ag); }
  else if (todayHome && todayHome.parentNode) { todayHome.replaceWith(ag); todayHome = null; }
}
export function openCalendar(p) { mountToday(true); if (window.innerWidth < 760 && view === "week") view = "3day"; cursor = new Date(); if (p) page = p; win.hidden = false; document.body.classList.add("calOpen"); cursor = new Date(); body.textContent = ""; render(); clearInterval(timer); timer = setInterval(tick, 30000); clearInterval(timerS); timerS = setInterval(nowMove, 1000); $("#calBtn").setAttribute("aria-expanded", "true"); }
export function closeCalendar() { if (win.hidden) return; mountToday(false); syncSideDay(false); win.hidden = true; document.body.classList.remove("calOpen"); clearInterval(timer); clearInterval(timerS); $("#calBtn").setAttribute("aria-expanded", "false"); $("#calBtn").setAttribute("aria-pressed", "false"); $("#statsBtn").setAttribute("aria-pressed", "false"); }

/* ---------------- dragging: move, stretch, create ---------------- */
const snapMin = (m) => Math.round(m / SNAP) * SNAP;
const colAt = (x) => [...body.querySelectorAll(".calCol")].find((c) => { const r = c.getBoundingClientRect(); return x >= r.left && x < r.right; });
const minuteAt = (col, y) => Math.max(0, Math.min(1440, ((y - col.getBoundingClientRect().top) / HOUR) * 60));
function track(onMove, onUp) {
  busy = true;
  trackPointer(onMove, (e) => { busy = false; onUp(e); }, { target: document });
}
const shiftDate = (ev, days) => dayKey(addDays(dateFromKey(ev.date), days));
const create = (day, from, len, allDay) => {
  const l = createLabel({ time: fmtHM(Math.min(from, 1439)), name: stickyName("New event"), alarm: false, durationMinutes: len, reminder: false, chime: false });
  if (!l) return;
  l.allDay = !!allDay; placeEventOnDay(l, day); render();
  const b = body.querySelector(`[data-id="${l.id}"]`); openEventSettings(l.id, b || body);
};
/** which place gesture a press starts, whatever the mode: the grip (anywhere on its label) moves, an edge handle stretches; in Place mode the block itself moves too */
function placeGesture(e) {
  if (e.button !== 0 || !e.target.closest) return null;
  const row = e.target.closest(".calPlace"); if (!row || !row._pb || e.target.closest(".calEv, .chipX")) return null;
  const h = e.target.closest(".calPlHandle");
  if (h) return { row, kind: h.dataset.h === "top" ? "top" : "bot" };
  if (e.target.closest(".calPlGrip") || bandMode()) return { row, kind: "move" };
  return null;
}
/** Place mode: drag a place block to move it, drag its top / bottom edge to stretch it; it stops at its neighbours */
function startPlaceDrag(e, r, kind) {
  const pb = r._pb, p = pb.p, col0 = r.closest(".calCol"); if (!pb || !col0) return;
  const key = col0.dataset.day, f0 = pb.from, t0 = pb.to, y0 = e.clientY, x0 = e.clientX;
  e.preventDefault(); e.stopPropagation();
  const back = p.date ? inboxDrag({ name: p.name }, () => { unscheduleItem("place", p); render(); renderInbox(); }) : null;   // a day's own place can be dragged back to the Unscheduled panel
  let dm = 0, moved = false, cur = key;   // cur: the day the block is over (a day place can be dragged to another day)
  const range = () => (kind === "move" ? [-f0, 1440 - t0] : kind === "top" ? [-f0, t0 - f0 - SNAP] : [-(t0 - f0 - SNAP), 1440 - t0]);
  const shape = (d) => (kind === "move" ? [f0 + d, t0 + d] : kind === "top" ? [f0 + d, t0] : [f0, t0 + d]);
  track((m) => {
    if (!moved && Math.hypot(m.clientY - y0, m.clientX - x0) < 4) return;
    moved = true; r.classList.add("dragging");
    if (kind === "move" && back && back.move(m)) return;
    const [lo, hi] = range(), d = Math.max(lo, Math.min(hi, snapMin((kind === "bot" ? t0 : f0) + ((m.clientY - y0) / HOUR) * 60) - (kind === "bot" ? t0 : f0))), [a, z] = shape(d);
    if (kind === "move") {   // week view: drag sideways to another day
      const c = colAt(m.clientX);
      if (c && c.dataset.day !== cur && !placeClash(c.dataset.day, a, z, p.id)) { cur = c.dataset.day; c.append(r); }
    }
    if (placeClash(cur, a, z, p.id)) return;   // the block waits at the last free spot
    dm = d; r.style.top = (a / 60) * HOUR + "px"; r.style.height = ((z - a) / 60) * HOUR + "px";
  }, (u) => {
    r.classList.remove("dragging");
    if (moved && kind === "move" && back && back.end(u)) return;
    if (!moved) { if (p.date) placeDialog(p.date, p, r); else toast(`${p.name || "This place"} is the same every day: drag or stretch it to change just this day, or edit it from Places`); return; }
    if (!dm && cur === key) { render(); return; }
    const orig = { date: p.date, start: p.start, end: p.end }, sn = daySnap(key, cur);
    const q = p.tpl ? ownDayPlace(p, key) : p;   // a template's place: this day takes its own copy, and the copy moves
    if (!q) { render(); return; }
    if (cur !== key) { q.date = cur; ensurePlanned(cur); }
    const md = (v) => wrapDay(v);
    if (kind !== "bot") q.start = md(q.start + dm);
    if (kind !== "top") q.end = md(q.end + dm);
    pushUndo(`${kind === "move" ? "Moved" : "Resized"}: ${p.name || "place"}`, () => { restoreDaySnap(sn, render); Object.assign(p, orig); settingsChanged(); render(); });
    settingsChanged(); render();
  });
}

function startGridDrag(e) {
  if (e.target.closest && e.target.closest(".chipX")) return;   // the hover buttons are not a drag handle
  const b = e.target.closest(".calEv"), col0 = e.target.closest(".calCol");
  if (e.button !== 0 || !col0) return;
  if (!b) {   // empty space: click for a one-hour event, or drag out the time
    if (e.target !== col0 && !e.target.classList.contains("calPlace")) return;
    const asPlace = bandMode() || e.shiftKey, raw = minuteAt(col0, e.clientY);
    const taken = asPlace ? occupiedOn(col0.dataset.day) : [];
    const inside = taken.find((x) => raw >= x.from && raw < x.to);
    if (inside) { toast(`${inside.p.name || "A place"} is already there`); return; }
    const lo = Math.max(0, ...taken.filter((x) => x.to <= raw).map((x) => x.to)), hi = Math.min(1440, ...taken.filter((x) => x.from > raw).map((x) => x.from));   // the free gap around the pointer
    const fit = (m) => (asPlace ? Math.max(lo, Math.min(hi, m)) : m);
    if (e.pointerType === "touch") {   // phone / tablet: a double tap adds, a single tap or a scroll never does
      const t = performance.now(), x = e.clientX, y = e.clientY, last = startGridDrag.tap;
      if (last && t - last.t < 450 && Math.hypot(x - last.x, y - last.y) < 30 && last.day === col0.dataset.day) {
        startGridDrag.tap = null; const a = fit(snapMin(raw));
        if (asPlace) bandDialog(col0.dataset.day, null, col0, a, fit(a + 120)); else create(col0.dataset.day, a, 60, false);
      } else {
        const up = (u) => { document.removeEventListener("pointerup", up); document.removeEventListener("pointercancel", cancel); if (Math.hypot(u.clientX - x, u.clientY - y) < 10) startGridDrag.tap = { t: performance.now(), x, y, day: col0.dataset.day }; };
        const cancel = () => { document.removeEventListener("pointerup", up); document.removeEventListener("pointercancel", cancel); };   // the browser took it over to scroll
        document.addEventListener("pointerup", up); document.addEventListener("pointercancel", cancel);
      }
      return;
    }
    const m0 = fit(snapMin(raw)), box = mkText("div", "calGhost"); col0.append(box);
    const draw = (y) => { const m1 = fit(snapMin(minuteAt(col0, y))); let a = Math.min(m0, m1), z = fit(Math.max(m1, m0, a + SNAP)); if (z <= a) a = Math.max(lo, z - SNAP); box.style.top = (a / 60) * HOUR + "px"; box.style.height = ((z - a) / 60) * HOUR + "px"; box.textContent = `${h12(a)} – ${h12(z)}`; return [a, z]; };
    let moved = false; draw(e.clientY);
    track((ev) => { if (Math.abs(ev.clientY - e.clientY) > 4) moved = true; draw(ev.clientY); }, (ev) => {
      const [a, z] = draw(ev.clientY); box.remove();
      if (asPlace) { bandDialog(col0.dataset.day, null, col0, a, moved ? z : fit(a + 120)); return; }   // Shift + drag: a place for this day only
      create(col0.dataset.day, a, moved ? z - a : 60, false);
    });
    return;
  }
  if (b.dataset.tail) return;
  const ev = state.labels.find((x) => x.id === b.dataset.id); if (!ev) return;
  if (bandMode()) {   // Place mode: events stay where they are (a plain click still opens them)
    const x0 = e.clientX, y0 = e.clientY, up = (u) => { document.removeEventListener("pointerup", up); if (Math.hypot(u.clientX - x0, u.clientY - y0) < 5) openEventSettings(ev.id, b); };
    document.addEventListener("pointerup", up); return;
  }
  const resize = !!e.target.closest(".calResize"), from0 = +b.dataset.from, len0 = ev.alarm ? 0 : +b.dataset.len, full0 = ev.alarm ? 0 : (+ev.durationMinutes || len0), day0 = col0.dataset.day;   // len0 = the part on this day, full0 = the real length (an overnight event runs on into the next day)
  let from = from0, len = len0, day = day0, moved = false, grabX = null, snapG = null, h0 = null;
  e.preventDefault();
  b.classList.add("dragging");
  const small = b.querySelector("small.evTime, small");
  const back = inboxDrag(ev);
  track((m) => {
    const dy = m.clientY - e.clientY;
    if (!moved && Math.abs(dy) < 4 && Math.abs(m.clientX - e.clientX) < 4) return;
    moved = true;
    if (!resize && back.move(m)) return;
    const dm = resize ? snapMin((dy / HOUR) * 60) : snapMin(from0 + (dy / HOUR) * 60) - from0;   // a move snaps the new time itself, so it lands on the slot under the block, whatever the old time was
    if (resize) {
      len = Math.max(SNAP, Math.min(1440, full0 + dm));   // like the dial: it may run past midnight, up to a whole turn
      const minH = HOUR >= 224 ? 12 : 20, maxH = ((1440 - from0) / 60) * HOUR - 2, shown = Math.min(len, 1440 - from0);
      if (h0 == null) h0 = b.offsetHeight;
      b.style.height = Math.max(minH, Math.min(maxH, h0 + dy)) + "px";   // the edge follows the pointer exactly...
      if (!snapG) { snapG = mkText("div", "calGhost"); snapG.style.pointerEvents = "none"; b.parentNode.append(snapG); }   // ...the ghost shows where it will snap
      snapG.style.top = (from0 / 60) * HOUR + "px"; snapG.style.height = Math.max(minH, (shown / 60) * HOUR - 2) + "px";
    }
    else {
      from = Math.max(0, Math.min(1440 - Math.max(len0, SNAP), from0 + dm));
      const maxTop = ((1440 - Math.max(len0, SNAP)) / 60) * HOUR;
      b.style.top = Math.max(0, Math.min(maxTop, (from0 / 60) * HOUR + dy)) + "px";   // the block itself follows the pointer exactly...
      const c = colAt(m.clientX); if (c && c.dataset.day !== day) { day = c.dataset.day; c.append(b); }
      if (grabX == null) grabX = e.clientX - b.getBoundingClientRect().left;
      b.style.transform = "none"; b.style.transform = `translateX(${m.clientX - grabX - b.getBoundingClientRect().left}px)`;
      if (!snapG) { snapG = mkText("div", "calGhost"); snapG.style.pointerEvents = "none"; }   // ...and a ghost shows the slot it will snap to
      if (snapG.parentNode !== b.parentNode) b.parentNode.append(snapG);
      snapG.style.top = (from / 60) * HOUR + "px"; snapG.style.height = b.style.height || (b.offsetHeight + "px");
    }
    halfStyle(b, from, len);
    if (small) { if (resize) small.textContent = hm(len); else fillTime(small, from); }
  }, (u) => {
    b.classList.remove("dragging"); b.style.transform = ""; if (snapG) snapG.remove();
    if (moved && !resize && back.end(u)) return;
    if (!moved) { openEventSettings(ev.id, b); return; }
    const before = { time: ev.time, date: ev.date, durationMinutes: ev.durationMinutes };
    pushUndo(`${resize ? "Resized" : "Moved"}: ${ev.name || "event"}`, () => { updateEvent(ev.id, before); });
    if (resize) { ensurePlanned(day0); updateEvent(ev.id, { durationMinutes: len }); }   // same as a move: the day becomes a planned day
    else { const nd = shiftDate(ev, dayDiff(dateFromKey(day), dateFromKey(day0))); ensurePlanned(day); updateEvent(ev.id, { time: fmtHM(from), date: nd }); }
    render();
  });
}
function startChipDrag(e) {   // all-day strip and month cells: drag an event to another day
  const b = e.target.closest(".calChip");
  if (e.button !== 0 || !b || b.dataset.tail || bandMode()) return;
  const ev = state.labels.find((x) => x.id === b.dataset.id); if (!ev) return;
  let moved = false, target = null;
  const cells = () => body.querySelectorAll(".calCell, .calAllCell");
  const back = inboxDrag(ev);
  track((m) => {
    if (!moved && Math.abs(m.clientX - e.clientX) + Math.abs(m.clientY - e.clientY) < 6) return;
    moved = true; b.classList.add("dragging");
    back.move(m);
    const c = document.elementsFromPoint(m.clientX, m.clientY).find((n) => n.matches && n.matches(".calCell, .calAllCell"));
    cells().forEach((n) => n.classList.toggle("drop", n === c)); target = c || null;
  }, (u) => {
    cells().forEach((n) => n.classList.remove("drop")); b.classList.remove("dragging");
    if (moved && back.end(u)) return;
    if (!moved) { openEventSettings(ev.id, b); return; }
    if (target && target.dataset.day !== b.dataset.day) { const before = { date: ev.date }; pushUndo(`Moved: ${ev.name || "event"}`, () => { updateEvent(ev.id, before); }); ensurePlanned(target.dataset.day); }
    if (target && target.dataset.day !== b.dataset.day) updateEvent(ev.id, { date: shiftDate(ev, dayDiff(dateFromKey(target.dataset.day), dateFromKey(b.dataset.day))) });
    render();
  });
}

/* right-click menu: edit, duplicate, category, delete (calendar/event-menu.js) */
const evMenu = createEventMenu({ body: () => body, edit: (id) => openEventSettings(id, body) });
const openMenu = evMenu.open, closeMenu = evMenu.close;

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  win = document.createElement("section"); win.id = "calWin"; win.className = "calWin"; win.hidden = true; win.setAttribute("aria-label", "Calendar");
  win.innerHTML = `<div class="calBar"><div class="calGrp gSide"><button type="button" class="calSideBtn"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><path d="M6 15l6-6 6 6"/></svg><span>Today</span></button></div><div class="calGrp gNav"><div class="calNavGroup" role="group" aria-label="Move through time"><button type="button" class="calNav" data-d="-1" aria-label="Previous">‹</button><button type="button" class="calToday">Today</button><button type="button" class="calNav" data-d="1" aria-label="Next">›</button></div><h2 class="calTitle"></h2><input type="date" class="calJump" aria-label="Jump to a date" title="Jump to a date"><button type="button" class="calFilter" hidden></button></div><span class="calSpace"></span><div class="calGrp gTools"><div class="calAdd"></div><span class="calMenuSel calAddSel"><select aria-label="Add">${toolbarKinds().map((k) => `<option value="${k.id}">+ ${k.toolbar.label}</option>`).join("")}</select></span><button type="button" class="calFollow" aria-pressed="false" title="Follow: keep the red line in view (pauses 30 s after you scroll)">Follow</button></div><div class="calGrp gView"><span class="calMenuSel calViewSel"><select aria-label="View"><option value="day">Day</option><option value="3day">3 Days</option><option value="week">Week</option><option value="month">Month</option></select></span><div class="calView seg2" role="group" aria-label="View"><button type="button" data-v="day">Day</button><button type="button" data-v="3day">3 Days</button><button type="button" data-v="week">Week</button><button type="button" data-v="month">Month</button></div><button type="button" class="calClose" aria-label="Close calendar">✕</button></div></div><div class="calLayout"><aside class="calSide" aria-label="Unscheduled"></aside><div class="calBody"></div></div>`;
  document.body.append(win);
  mountAddSwitch(win.querySelector(".calAdd"));
  win.querySelectorAll(".calAdd button").forEach((b) => b.addEventListener("click", () => setAddKind(b.dataset.add)));
  win.querySelector(".calAddSel select").addEventListener("change", (e) => setAddKind(e.target.value));
  win.querySelector(".calViewSel select").addEventListener("change", (e) => { view = e.target.value; render(); });
  NARROW.addEventListener("change", () => { win.classList.remove("sideOpen"); if (!win.hidden) render(); });
  body = win.querySelector(".calBody"); titleEl = win.querySelector(".calTitle");
  win.querySelector(".calJump").addEventListener("change", (e) => { if (e.target.value) { cursor = dateFromKey(e.target.value); render(); } });
  win.querySelector(".calFilter").addEventListener("click", () => { calCat = null; render(); });
  [[".calToday", "Today (T)"], [".calNav[data-d='-1']", "Previous (←)"], [".calNav[data-d='1']", "Next (→)"], [".calClose", "Close (Esc)"]].forEach(([q, t]) => { const b = win.querySelector(q); b.title = t; });
  [["day", "Day (D)"], ["3day", "3 days (3)"], ["week", "Week (W)"], ["month", "Month (M)"]].forEach(([v, t]) => { win.querySelector(`.calView [data-v="${v}"]`).title = t; });
  win.querySelector(".calToday").addEventListener("click", () => { cursor = new Date(); render(); });
  win.querySelectorAll(".calNav").forEach((b) => b.addEventListener("click", () => step(+b.dataset.d)));
  win.querySelectorAll(".calView button").forEach((b) => b.addEventListener("click", () => { view = b.dataset.v; render(); }));
  win.querySelectorAll(".calPage button").forEach((b) => b.addEventListener("click", () => { page = b.dataset.p; render(); }));
  filterBtn = mkText("button", "catBtn fltBtn calSideFilter"); filterBtn.type = "button"; filterBtn.setAttribute("aria-haspopup", "dialog"); filterBtn.setAttribute("aria-expanded", "false"); filterBtn.setAttribute("aria-label", "Filter events"); filterBtn.title = "Filter by time, category, place and priority";
  filterBtn.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 5h18l-7 8v6l-4-2v-4z"/></svg><span class="catLbl">Filter</span><em class="fltN" hidden></em><svg class="ddCaret" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
  mountFilter(filterBtn);
  subscribe("filter-changed", () => { if (!win.hidden) render(); });
  calSide = win.querySelector(".calSide");   // the left side is the Today panel itself (see mountToday), the same for every kind
  win.querySelector(".calSideBtn").addEventListener("click", toggleSide);
  try { if (localStorage.getItem("clock.calSide") === "0") win.classList.add("sideHidden"); } catch {}
  win.querySelector(".calClose").addEventListener("click", closeCalendar);
  { const fb = win.querySelector(".calFollow");
    fb.addEventListener("click", () => {
      follow = !follow; followPause = 0; try { localStorage.setItem("clock.calFollow", follow ? "1" : "0"); } catch {} fb.setAttribute("aria-pressed", String(follow));
      if (follow) { if (view === "month") return; if (dayKey(cursor) !== todayKey() || !body.querySelector(".calNow")) { cursor = new Date(); render(); } else nowMove(); }
    });
    ["wheel", "touchstart", "pointerdown"].forEach((t) => body.addEventListener(t, () => { followPause = performance.now() + 30000; }, { passive: true })); }
  onPinch(body, () => {}, null, (ratio, y) => { const col = body.querySelector(".calCol"); if (page === "calendar" && view !== "month" && col) zoomBy(ratio, minuteAt(col, y), y); });   // two fingers on a phone / iPad
  // Ctrl + wheel (or pinch on a trackpad) zooms the grid around the pointer
  body.addEventListener("wheel", (e) => {
    const col = body.querySelector(".calCol");
    if (!(e.ctrlKey || e.metaKey) || page !== "calendar" || !col) return;
    e.preventDefault();
    const dy = Math.max(-50, Math.min(50, e.deltaY * (e.deltaMode === 1 ? 16 : 1)));
    zoomBy(Math.exp(-dy * 0.01), minuteAt(col, e.clientY), e.clientY);
  }, { passive: false });
  body.addEventListener("dblclick", (e) => { const pr = e.target.closest && e.target.closest(".calPlace"); if (pr && pr._pb && pr._pb.p.date) { e.preventDefault(); e.stopPropagation(); placeDialog(pr._pb.p.date, pr._pb.p, pr.querySelector(".calPlGrip") || pr); } });
  body.addEventListener("pointerdown", (e) => {
    if (page !== "calendar") return;
    if (armedCard() && e.button === 0 && !e.target.closest(".calEv, .calChip, button, select")) { const t = dropTargetAt(e.clientX, e.clientY); if (t) { e.preventDefault(); placeArmed(t.day, t.minute); return; } }
    const g = placeGesture(e); if (g) { startPlaceDrag(e, g.row, g.kind); return; }
    if (e.target.closest(".calGrid")) startGridDrag(e); else startChipDrag(e);
  });
  // pressing a day column makes it the day of the sidebar (week view); the grid itself is not redrawn
  body.addEventListener("pointerdown", (e) => {
    const col = e.target.closest && e.target.closest(".calCol"); if (!col || page !== "calendar" || col.dataset.day === dayKey(cursor)) return;
    cursor = dateFromKey(col.dataset.day); syncSideDay(); body.querySelectorAll(".calCol.sel").forEach((c) => c.classList.remove("sel")); col.classList.add("sel");
  }, true);
  // a faint guide under the pointer shows what a click on empty space will create
  body.addEventListener("pointermove", (e) => {
    if (busy || page !== "calendar") return;
    const col = e.target.classList && (e.target.classList.contains("calCol") || e.target.classList.contains("calPlace")) ? e.target.closest(".calCol") : null;
    const full = !!col && bandMode() && occupiedOn(col.dataset.day).some((x) => { const at = minuteAt(col, e.clientY); return at >= x.from && at < x.to; });
    body.querySelectorAll(".calHover").forEach((h) => { if (!col || full || h.parentNode !== col) h.remove(); });
    if (!col || full) return;
    let h = col.querySelector(".calHover"); if (!h) { h = mkText("div", "calHover"); col.append(h); }
    let m = Math.min(1380, snapMin(minuteAt(col, e.clientY) - 7)), hh = 56;
    if (bandMode()) {   // never wider than the free gap, so it cannot look like it overlaps a neighbour
      const tk = occupiedOn(col.dataset.day), at = minuteAt(col, e.clientY);
      m = Math.max(m, ...tk.filter((x) => x.to <= at).map((x) => x.to), 0);
      const nxt = Math.min(1440, ...tk.filter((x) => x.from > at).map((x) => x.from)); hh = Math.max(14, Math.min(56, ((nxt - m) / 60) * HOUR));
    }
    h.style.height = hh + "px"; h.style.top = (m / 60) * HOUR + "px"; h.textContent = `+ ${KINDS[addKind].ui.calHover}${h12(m)}`;
  });
  body.addEventListener("pointerleave", () => body.querySelectorAll(".calHover").forEach((h) => h.remove()));
  body.addEventListener("contextmenu", (e) => { const c = e.target.closest("[data-id]"); if (!c) return; e.preventDefault(); const ev = state.labels.find((x) => x.id === c.dataset.id); if (ev) openMenu(e, ev); });
  closeWhenOutside(evMenu.isOpen, evMenu.contains, closeMenu, { capture: true });
  body.addEventListener("dblclick", (e) => {
    if (e.altKey) { const col = e.target.closest(".calCol"); if (col) { bandDialog(col.dataset.day, null, e.target, Math.floor(minuteAt(col, e.clientY) / 15) * 15); return; } } const c = e.target.closest(".calCell"); if (c && !e.target.closest(".calChip, .calNum, .calMore")) { if (bandMode()) bandDialog(c.dataset.day, null, c, 540, 1020); else create(c.dataset.day, 540, 60, false); } });
  document.addEventListener("keydown", (e) => {
    if (win.hidden || e.target.closest("input, select, textarea, .eventSettingsDialog")) return;
    if (e.key === "Escape") closeCalendar();
    else if (e.key === "ArrowLeft") step(-1); else if (e.key === "ArrowRight") step(1);
    else if ((e.key === "+" || e.key === "=") && page === "calendar") zoomBy(1.6);
    else if ((e.key === "-" || e.key === "_") && page === "calendar") zoomBy(1 / 1.6);
    else if ((e.key === "e" || e.key === "p") && page === "calendar" && !e.ctrlKey && !e.metaKey && !e.altKey) setAddKind(e.key === "p" ? "place" : "event");
    else if (e.key === "t") { cursor = new Date(); render(); }
    else if (e.key === "d") { view = "day"; render(); } else if (e.key === "3") { view = "3day"; render(); } else if (e.key === "w") { view = "week"; render(); } else if (e.key === "m") { view = "month"; render(); }
  });
  $("#calBtn").addEventListener("click", (e) => { e.stopPropagation(); if (win.hidden) openCalendar("calendar"); else if (page !== "calendar") { page = "calendar"; render(); } else closeCalendar(); });
  $("#statsBtn").addEventListener("click", (e) => { e.stopPropagation(); if (win.hidden) openCalendar("stats"); else if (page !== "stats") { page = "stats"; render(); } else closeCalendar(); });
  subscribe("events", () => { if (!win.hidden) render(); });
  // places (and any other kind) are saved on their own topics: the grid has to follow them too, or a new place stays invisible until something else redraws
  [...new Set(Object.values(KINDS).map((k) => k.topics && k.topics.changed).filter(Boolean))].forEach((t) => subscribe(t, () => { if (!win.hidden) render(); }));
  subscribe("cards", () => { if (!win.hidden) render(); });
  // a card dragged out of the sidebar (any kind) can be dropped on the grid: shared/card-drag.js asks this target
  registerDropTarget({
    at: (x, y) => dropTargetAt(x, y),
    show: (spot, k) => showDropGhost(spot, k),
    hide: hideDropGhost,
    done: (res, k, spot) => { if (!res) return; if (typeof res === "object") { dateEvent(res, spot.day); ensureEventPlace(res); } else { ensurePlanned(spot.day); render(); }
      requestAnimationFrame(() => { if (!body) return; const el = typeof res === "object" ? body.querySelector(`.calEv[data-id="${res.id}"]`) : [...body.querySelectorAll(".calPlace")].find((r) => r._pb && r._pb.p.date === spot.day && Math.abs(r._pb.from - spot.minute) < 2); if (el) { el.classList.add("justDropped"); setTimeout(() => el.classList.remove("justDropped"), 700); } }); },
  });
  // any band kind's add pop-up (places today): its not-yet-saved item is drawn on the grid as a ghost (bus "item-draft")
  subscribe("item-draft", (d) => {
    if (!has(d.kind, "bands")) return;
    plDraft = d.off || !d.date ? null : { key: d.date, start: d.start, len: d.len, name: d.name, color: d.color, bad: !!placeClash(d.date, d.start, d.start + d.len) };
    paintPlDraft();
  });
}
