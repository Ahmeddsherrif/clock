import { paintName, stickyName } from "../core/prefix.js";
import { setAddMode, onAddMode, mountAddSwitch } from "../ui/add-mode.js";
import { passesFilter, mountFilter } from "../views/view-controls.js";
import { evDot, evTime, fillTime } from "../components/ev-marks.js";
import { $ } from "../core/constants.js";
import { dayKey, dateFromKey, toMin, fmtHM } from "../domain/time.js";
import { eventStartsOn } from "../domain/events.js";
import { dayIsPlanned, tplForDate } from "../schedule/day-view.js";
import { tplColorOf } from "../domain/templates.js";
import { liveWanted } from "../events/live-status.js";
import { instantiateDay, tplName, dayIsCustom, dayMisaligned, peekStart, peekEnd } from "../templates/day-instances.js";
import { save } from "../sync/persistence.js";
import { refreshUI } from "../settings/refresh-ui.js";
import { eventColor as catEventColor } from "../state/load-and-backups.js";
/* "one colour for all events / places" (Settings): the header Event and Place button colours */
const eventColor = (e) => (state.display.eventMono ? "#7b9cff" : catEventColor(e));
const placeCol = (p) => (state.display.placeMono ? "#ffb454" : p.color);
import { openEventSettings } from "../events/event-settings.js";
import { placesForDate } from "../places/places.js";
import { createLabel } from "../events/create-event.js";
import { pushUndo } from "../components/undo-bar.js";
import { uid } from "../core/constants.js";
import { updateEvent, eventsChanged, addEvent, removeEvent, restoreEvent } from "../store/events.js";
import { subscribe } from "../store/bus.js";
import { onPinch } from "../ui/pinch.js";
import { pack } from "../domain/pack.js";
import { toast } from "../components/toast.js";
import { initT12 } from "../components/time-picker.js";
import { confirmDialog } from "../components/confirm-dialog.js";
import { lineStyle } from "../dial/leader-lines.js";
import { renderInbox, armedCard, placeArmed, inboxElement } from "../unscheduled/stressors.js";
import { detachEvent } from "../unscheduled/cards-model.js";
import { state } from "../store/data.js";

/* ---- places for ONE day: "+ Place" under a day's header, and ✎ on a day's own place blocks (every-day places are edited from the Places button) ---- */
const PCOLS = ["#7b9cff", "#5fcf9f", "#ffb454", "#ff7a90", "#c08bff", "#4fd1e0", "#e6d36a", "#9aa6b8"];
const hhmm = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
let plDlg = null;
let plDraft = null;   // the not-yet-saved place, drawn on the grid while its dialog is open (like a new event)
function paintPlDraft() {
  document.querySelectorAll(".calPlDraft").forEach((x) => x.remove());
  if (!plDraft || typeof body === "undefined" || !body) return null;
  const col = body.querySelector(`.calCol[data-day="${plDraft.key}"]`); if (!col) return null;
  const a = plDraft.start, z = Math.min(1440, plDraft.start + plDraft.len), d = el("div", "calPlDraft" + (plDraft.bad ? " bad" : ""));
  d.style.setProperty("--pc", plDraft.color); d.style.top = (a / 60) * HOUR + "px"; d.style.height = Math.max(6, ((z - a) / 60) * HOUR) + "px";
  d.append(el("small", "", `${plDraft.name || "New place"} · ${h12(a)}`)); col.append(d); return d;
}
function closePlDlg() { plDraft = null; paintPlDraft(); if (plDlg) { plDlg.remove(); plDlg = null; document.removeEventListener("pointerdown", plOutside, true); } }
function plOutside(e) { if (plDlg && !plDlg.contains(e.target) && !(e.target.closest && e.target.closest(".ddLayer"))) closePlDlg(); }
/** the place already filling any part of [start, end) on that day (an end at or before the start runs into the next day) */
function placeClash(key, start, end, exceptId) {
  const z = end > start ? end : end + 1440;
  const hit = (k, a, b) => placesForDate(dateFromKey(k)).find((x) => x.p.id !== exceptId && a < x.to && x.from < b);
  const next = () => { const d = dateFromKey(key); return dayKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)); };
  return hit(key, start, Math.min(z, 1440)) || (z > 1440 ? hit(next(), 0, z - 1440) : undefined);
}
const clashText = (x) => `Overlaps ${x.p.name || "another place"} · pick a free time`;
function placeDialog(key, existing, anchor, startMin, endMin) {
  closePlDlg();
  const p = existing || { name: "", color: PCOLS[(state.places || []).filter((x) => x.date === key).length % PCOLS.length], start: startMin != null ? startMin : 540, end: endMin != null ? endMin % 1440 : startMin != null ? (startMin + 120) % 1440 : 1020 };
  const d = el("div", "calPlDlg"); d.setAttribute("role", "dialog"); d.setAttribute("aria-label", existing ? "Edit place" : "Add place");
  d.innerHTML = `<header class="plHead"><div><h4></h4><small></small></div><button type="button" class="plX" aria-label="Close">✕</button></header><div class="plBody"><label class="evField">Name<input type="text" class="plN" maxlength="24" placeholder="Name this place" aria-label="Place name" autocomplete="off"></label><div class="plRow"><label>Time<div class="plS" aria-label="From"></div></label><label>Minutes<input type="number" class="plM" min="1" max="1440" step="5" aria-label="Duration in minutes"></label></div><div class="plPre" role="group" aria-label="Length"></div><div class="plLen"></div><div class="plCols"></div></div><div class="plBtns"><button type="button" class="plDel btn danger">Delete place</button><span></span><button type="button" class="plCancel btn">Cancel</button><button type="button" class="plSave btn pri">Done</button></div>`;
  d.querySelector("h4").textContent = existing ? "Edit place" : "Add place";
  d.querySelector("header small").textContent = dateFromKey(key).toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });
  const nameIn = d.querySelector(".plN"), sIn = d.querySelector(".plS"), mIn = d.querySelector(".plM"), cols = d.querySelector(".plCols"); let color = p.color;
  initT12(sIn);
  let start = p.start, len = ((p.end - p.start) % 1440 + 1440) % 1440 || 1440;
  nameIn.value = p.name || ""; sIn.value = hhmm(start); mIn.value = len;
  const paint = () => {
    d.style.setProperty("--pc", color);
    cols.querySelectorAll(".plC").forEach((x) => x.setAttribute("aria-pressed", String(x.dataset.c === color)));
    d.querySelectorAll(".plPreB").forEach((x) => x.setAttribute("aria-pressed", String(Number(x.dataset.v) === len)));
    const end = (start + len) % 1440, clash = len >= 1 && len <= 1440 ? placeClash(key, start, end, existing && existing.id) : null;
    d.querySelector(".plSave").disabled = !!clash || !(len >= 1 && len <= 1440); d.querySelector(".plLen").classList.toggle("bad", !!clash);
    if (!existing) { plDraft = { key, start, len: len >= 1 && len <= 1440 ? len : 60, color, name: nameIn.value.trim(), bad: !!clash }; if (plDlg) paintPlDraft(); }
    d.querySelector(".plLen").textContent = clash ? clashText(clash) : `${hm(len)} · ${h12(start)} – ${h12(end)}${start + len > 1440 ? " · ends next day" : ""}`;
  };
  PCOLS.forEach((c) => { const b = el("button", "plC"); b.type = "button"; b.dataset.c = c; b.style.background = c; b.setAttribute("aria-label", `Colour ${c}`); b.addEventListener("click", () => { color = c; paint(); }); cols.append(b); });
  [["30m", 30], ["1h", 60], ["2h", 120], ["4h", 240], ["8h", 480]].forEach(([t, v]) => { const b = el("button", "plPreB", t); b.type = "button"; b.dataset.v = String(v); b.addEventListener("click", () => { len = v; mIn.value = v; paint(); }); d.querySelector(".plPre").append(b); });
  sIn.addEventListener("change", () => { const [h, m] = String(sIn.value).split(":").map(Number); start = ((h * 60 + m) % 1440 + 1440) % 1440; paint(); });
  mIn.addEventListener("input", () => { const v = Math.round(Number(mIn.value)); len = v >= 1 && v <= 1440 ? v : 0; paint(); });
  nameIn.addEventListener("input", paint);
  paint();
  d.querySelector(".plX").onclick = closePlDlg;
  if (!existing) d.querySelector(".plDel").hidden = true;
  d.querySelector(".plCancel").onclick = closePlDlg;
  d.querySelector(".plDel").onclick = () => { state.places = (state.places || []).filter((x) => x.id !== p.id); save(); refreshUI(); closePlDlg(); render(); };
  const commit = () => {
    if (!(len >= 1 && len <= 1440)) { mIn.focus(); return; }
    const s = start, e2 = (start + len) % 1440;
    if (placeClash(key, s, e2, existing && existing.id)) { paint(); return; }
    const name = nameIn.value.trim().slice(0, 24) || "Place";
    if (existing) Object.assign(existing, { name, color, start: s, end: e2 });
    else (state.places || (state.places = [])).push({ id: uid(), name, icon: "", color, enabled: true, tpl: "", date: key, start: s, end: e2 });
    save(); refreshUI(); closePlDlg(); render();
  };
  d.querySelector(".plSave").onclick = commit;
  d.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.tagName === "INPUT") { e.preventDefault(); commit(); } else if (e.key === "Escape") { e.stopPropagation(); closePlDlg(); } });
  ["pointerdown", "click"].forEach((t) => d.addEventListener(t, (e) => e.stopPropagation()));
  document.body.append(d); plDlg = d;
  const dEl = !existing ? paintPlDraft() : null, r = (dEl || anchor).getBoundingClientRect(), w = d.offsetWidth || 270, h = d.offsetHeight || 240;
  d.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, r.left))}px`; d.style.top = `${Math.max(8, Math.min(innerHeight - h - 8, r.bottom + 6))}px`;
  setTimeout(() => { document.addEventListener("pointerdown", plOutside, true); nameIn.focus(); nameIn.select(); }, 0);
}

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
let addKind = "event"; // mirrors the shared add mode   // what a click or drag on empty calendar space creates
function setAddKind(k) { setAddMode(k); }
onAddMode((k) => { addKind = k; closePlDlg(); if (k === "place" && state.display.showPlaces === false) { state.display.showPlaces = true; save(); refreshUI(); } if (win && !win.hidden) render(); });
let calCat = null, win, body, titleEl, view = "week", page = "calendar", cursor = new Date(), timer = 0, timerS = 0, busy = false;
let follow = (() => { try { return localStorage.getItem("clock.calFollow") === "1"; } catch { return false; } })(), followPause = 0;   // Follow: keep the red line in view; a manual scroll pauses it for 30 s
const WEEK_START = () => Number(state.display.weekStart) || 0;   // a setting; 0 = Sunday
const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const weekStart = (d) => addDays(startOfDay(d), -((d.getDay() - WEEK_START() + 7) % 7));
const same = (a, b) => dayKey(a) === dayKey(b);
const dayDiff = (a, b) => Math.round((startOfDay(a) - startOfDay(b)) / 86400000);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const h12 = (m) => { const h = Math.floor(m / 60) % 24, mm = m % 60; return `${h % 12 || 12}${mm ? ":" + String(mm).padStart(2, "0") : ""} ${h < 12 ? "AM" : "PM"}`; };
const hm = (m) => { const h = Math.floor(m / 60), mm = Math.round(m % 60); return h ? `${h}h${mm ? " " + mm + "m" : ""}` : `${mm}m`; };

/** dated events that start on this date (a template's own events are not dated and never listed) */
function startsOn(date) {
  const key = dayKey(date), replace = state.display.plannedDay === "replace" && dayIsPlanned(key);
  return state.labels.filter((l) => !l.tpl && (calCat === null || (l.cat || "") === calCat) && !state.display.hiddenCats.includes(l.cat || "") && passesFilter(l) && eventStartsOn(l, date)
    && !(replace && !l.from && l.date !== key));
}
/** what shows on a date: {ev, from, to, len, day, tail}. Minutes are of that day; all-day items have from = null. Overnight events carry into the next day. */
function itemsFor(date) {
  const out = [], day = dayKey(date);
  startsOn(date).forEach((ev) => {
    if (ev.allDay) { out.push({ ev, from: null, to: null, len: 0, day }); return; }
    const s = toMin(ev.time), len = ev.alarm ? 0 : ev.durationMinutes || 0;
    out.push({ ev, from: s, to: Math.min(1440, s + Math.max(len, 1)), len: Math.min(len, 1440 - s), day });
  });
  startsOn(addDays(date, -1)).forEach((ev) => {
    if (ev.allDay || ev.alarm) return;
    const t = toMin(ev.time) + (ev.durationMinutes || 0) - 1440;
    if (t > 0) out.push({ ev, from: 0, to: Math.min(1440, t), len: Math.min(1440, t), day, tail: true });
  });
  for (let k = 1; k < 14; k++) startsOn(addDays(date, -k)).forEach((ev) => { if (ev.allDay && (ev.durationDays || 1) > k) out.push({ ev, from: null, to: null, len: 0, day, tail: true }); });
  return out;
}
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
  const b = el("button", cls); b.type = "button"; b.style.setProperty("--c", eventColor(it.ev));
  if (it.ev.habit) b.classList.add("isHabit");
  b.dataset.id = it.ev.id; b.dataset.day = it.day; if (it.tail) b.dataset.tail = "1";
  if (cls.includes("calEv")) b.append(evDot());
  if (!it.ev.allDay) lineStyle(b, toMin(it.ev.time) >= 720); else b.classList.add("ls-solid");   // solid or hashed, as set for that half of the day
  { const nb = el("b", ""); paintName(nb, it.ev.name || "Event"); b.append(nb); }
  if (!it.ev.allDay) b.append(evTime(toMin(it.ev.time)));
  b.title = `${it.ev.name || "Event"}${it.ev.allDay ? " · all day" : " · " + h12(toMin(it.ev.time))}`;
  return b;
}

/* ---------------- planning from the calendar ---------------- */
const isFuture = (d) => dayKey(d) >= dayKey(new Date());
/** a day you schedule on becomes a planned day: it gets its template's events (once), the same as planning it in Plan mode */
function ensurePlanned(key) {
  const d = dateFromKey(key);
  if (!isFuture(d) || state.plan.days[key]) return;
  instantiateDay(key, tplForDate(d)); save();
}
const daySnap = (...keys) => ({ places: (state.places || []).slice(), labels: state.labels.slice(), dates: keys.map((k) => [k, state.plan.dates[k]]), days: keys.map((k) => [k, state.plan.days[k]]) });
function restoreDaySnap(sn) {
  state.places = sn.places; state.labels = sn.labels;
  sn.dates.forEach(([k, v]) => { if (v === undefined) delete state.plan.dates[k]; else state.plan.dates[k] = v; });
  sn.days.forEach(([k, v]) => { if (v === undefined) delete state.plan.days[k]; else state.plan.days[k] = v; });
  save(); eventsChanged(); refreshUI(); render();
}
function layTemplate(key, tplId) {
  state.places = (state.places || []).filter((x) => x.date !== key);
  state.labels = state.labels.filter((l) => l.tpl || l.date !== key);
  state.plan.dates[key] = tplId || "none";
  instantiateDay(key, tplId || "");
}
/** pick a template for one day: wipe the day (its own places + dated events), then lay the template on it; later additions stay on the day, never in the template */
async function applyDayTemplate(key, tplId, date) {
  // like Today's template picker: warn before replacing a day that has changes, and before blanking a day that has events
  const hasItems = date ? itemsFor(date).length > 0 : true;
  if (dayMisaligned(key, date) || (!tplId && hasItems)) {
    const go = await confirmDialog({
      title: tplId ? "Apply this day?" : "Clear this day?",
      body: tplId
        ? "This day has custom changes. Applying a day replaces its edited events with the day's. You can undo this right after."
        : "Blank removes this day's events and places. You can undo this right after.",
      ok: tplId ? "Apply day" : "Clear day",
    });
    if (!go) { render(); return; }
  }
  const sn = daySnap(key); layTemplate(key, tplId);
  save(); eventsChanged(); refreshUI(); render();
  pushUndo(tplId ? `Day reset to ${tplName(tplId)}` : "Day cleared", () => restoreDaySnap(sn));
}
/** back to the template the day was on (its pick, else the weekday's template) */
async function resetDay(key, date) {
  const isToday = key === dayKey(new Date()), nm = isToday ? "today" : "this day";
  const go = await confirmDialog({
    title: isToday ? "Reset today?" : "Reset this day?",
    body: `${isToday ? "Today" : "This day"} goes back exactly to its day. Your custom changes are cleared: edited events, events you added, and ${nm}'s places. A day becomes custom as soon as you change anything in it. You can undo this right after.`,
    ok: isToday ? "Reset today" : "Reset day",
  });
  if (!go) return;
  const cur = state.plan.dates[key], known = (id) => (state.templates || []).some((t) => t.id === id);
  const want = cur === "none" ? "" : known(cur) ? cur : tplForDate(date);
  const sn = daySnap(key); layTemplate(key, want);
  save(); eventsChanged(); refreshUI(); render();
  pushUndo(want ? `Day reset to ${tplName(want)}` : "Day cleared", () => restoreDaySnap(sn));
}
const PEEK_SVG = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 12V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2h6"/><path d="M20 12h-5a2 2 0 00-2 2v6z"/></svg>';
const RESET_SVG = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>';   // the one reset icon (also used in the sidebar)
/* ---------------- calendar page ---------------- */
function grid(days) {
  const wrap = el("div", "calGridWrap");
  const top = el("div", "calHead"); top.style.setProperty("--n", days.length); top.append(el("span", "calGutter"));
  days.forEach((d) => {
    const c = el("button", "calDayHead" + (same(d, new Date()) ? " today" : "")); c.type = "button";
    c.append(el("small", "", DAYS[d.getDay()]), el("b", "", String(d.getDate())));
    c.addEventListener("click", () => { cursor = d; view = "day"; render(); });
    const hd = el("div", "calHeadCell"); hd.append(c);
    { const k = dayKey(d), sel = el("select", "calTplSel" + (same(d, new Date()) ? " today" : "")); sel.setAttribute("aria-label", "Day for " + k); sel.title = "Day to use (choosing one clears this date)";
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
      const row = el("div", "calTplRow"); row.append(sel); if (tc) row.style.setProperty("--tc", tc);
      { const rec0 = state.plan.days[k], drift = !!rec0 && rec0.tpl !== tplForDate(d); if (custom) { const rb = el("button", "calTplBtn"); rb.innerHTML = RESET_SVG; rb.type = "button"; rb.title = "Reset this date to its day"; rb.setAttribute("aria-label", "Reset day to day"); rb.addEventListener("click", (e) => { e.stopPropagation(); resetDay(k, d); }); row.append(rb); } }
      { const pk = el("button", "calTplBtn calPeekBtn"); pk.type = "button"; pk.title = "Hold to see this date's plain day"; pk.setAttribute("aria-label", "Hold to compare with the day"); pk.innerHTML = PEEK_SVG;
        pk.addEventListener("click", (e) => e.stopPropagation());
        pk.addEventListener("pointerdown", (e) => { e.preventDefault(); e.stopPropagation(); peekStart(k, d, render); ["pointerup", "pointercancel"].forEach((t) => addEventListener(t, peekEnd, { once: true })); });   // listened on the window: the header redraws while held
        pk.addEventListener("keydown", (e) => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); peekStart(k, d, render); } });
        pk.addEventListener("keyup", (e) => { if (e.key === " " || e.key === "Enter") peekEnd(); });
        row.append(pk); }
      hd.append(row);
      // how full the day is: places faint behind, events on top
      const strip = el("div", "calStrip"); strip.setAttribute("aria-hidden", "true");
      if (state.display.showPlaces !== false) placesForDate(d).forEach((pb) => { const i = el("i", "pl"); i.style.cssText = `left:${(pb.from / 1440) * 100}%;width:${((pb.to - pb.from) / 1440) * 100}%;--c:${placeCol(pb.p)}`; strip.append(i); });
      itemsFor(d).filter((it) => it.from !== null && !it.tail).forEach((it) => { const i = el("i", "ev"); const w = it.ev.alarm ? 0.6 : Math.max(0.8, ((it.to - it.from) / 1440) * 100); i.style.cssText = `left:${(it.from / 1440) * 100}%;width:${w}%;--c:${eventColor(it.ev)}`; strip.append(i); });
      hd.append(strip); }
    top.append(hd);
  });
  const allDay = el("div", "calAllDay"); allDay.style.setProperty("--n", days.length); allDay.append(el("span", "calGutter", "all-day"));
  days.forEach((d) => { const c = el("div", "calAllCell"); c.dataset.day = dayKey(d); itemsFor(d).filter((i) => i.from === null).forEach((i) => c.append(chip(i, "calChip"))); allDay.append(c); });
  const scroll = el("div", "calScroll"), g = el("div", "calGrid"); g.style.setProperty("--n", days.length); g.style.height = HOUR * 24 + "px"; g.style.backgroundSize = `100% ${HOUR}px, 100% ${HOUR / 2}px`; g.style.setProperty("--hour", HOUR + "px");
  const gut = el("div", "calGutter calHours");
  const labelEvery = HOUR >= 224 ? 15 : HOUR >= 112 ? 30 : 60;   // zoomed in: quarter / half hour labels appear
  { const t0 = el("span", "calEdge calEdgeTop", h12(0)); t0.style.top = "0px"; gut.append(t0); const t1 = el("span", "calEdge calEdgeEnd", h12(0)); t1.style.top = HOUR * 24 + "px"; gut.append(t1); }
  for (let m = labelEvery; m < 1440; m += labelEvery) { const s = el("span", m % 60 ? "calMinor" : "", h12(m)); s.style.top = (m / 60) * HOUR + "px"; gut.append(s); }
  g.append(gut);
  days.forEach((d) => {
    const col = el("div", "calCol" + (same(d, new Date()) ? " today" : "") + (d.getDay() === 0 || d.getDay() === 6 ? " wk" : "")); col.dataset.day = dayKey(d);
    if (state.display.showPlaces !== false) placesForDate(d).forEach((pb) => {   // where you are: a soft block behind the events
      const r = el("div", "calPlace"); r.style.setProperty("--pc", placeCol(pb.p)); r.style.top = (pb.from / 60) * HOUR + "px"; r.style.height = ((pb.to - pb.from) / 60) * HOUR + "px";
      r.title = pb.p.name; r.append(el("small", "", pb.p.name)); r._pb = pb; { const gr = el("span", "calPlGrip"); { const pl = (((pb.p.end - pb.p.start) % 1440) + 1440) % 1440 || 1440, ii = el("i"), hs = h12(pb.p.start), k = hs.lastIndexOf(" "); ii.append(el("s", "plPin"), el("b", "", pb.p.name), el("span", "", k > 0 ? hs.slice(0, k) : hs), el("u", "evAp " + (pb.p.start % 1440 < 720 ? "am" : "pm"), k > 0 ? hs.slice(k + 1) : "")); { const ph = ((pb.to - pb.from) / 60) * HOUR; gr.classList.toggle("tiny", ph < 56); gr.classList.toggle("small", ph < 120); } gr.append(ii); } gr.title = "Drag to move " + pb.p.name; r.append(gr); }
      { const pl0 = (((pb.p.end - pb.p.start) % 1440) + 1440) % 1440 || 1440, s0 = ((pb.p.start % 1440) + 1440) % 1440, overnight = s0 + pl0 > 1440;
        if (pb.from === s0) { const h = el("span", "calPlHandle t"); h.dataset.h = "top"; r.append(h); }   // only the real start / end can be stretched
        if (overnight ? pb.from === 0 : true) { const h = el("span", "calPlHandle b"); h.dataset.h = "bot"; r.append(h); } }
      if (state.display.placeHatch !== false) [[0, 720, state.display.amLine], [720, 1440, state.display.pmLine]].forEach(([a, z, ls]) => {   // hashed like the dial: a dashed half is striped, a dotted half dotted, a solid half plain
        const lo = Math.max(pb.from, a), hi = Math.min(pb.to, z);
        if (hi <= lo || !ls || ls === "solid") return;
        const h = el("div", "calPlHatch ls-" + ls); h.style.top = ((lo - pb.from) / 60) * HOUR + "px"; h.style.height = ((hi - lo) / 60) * HOUR + "px"; r.append(h);
      });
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
      if (!i.tail && !i.ev.alarm) b.append(el("span", "calResize"));
      col.append(b);
    });
    g.append(col);
  });
  scroll.append(g); wrap.append(top, allDay, scroll);
  return { wrap, scroll };
}
function monthView() {
  const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1), start = weekStart(first), wrap = el("div", "calMonth");
  const head = el("div", "calMonthHead");
  for (let i = 0; i < 7; i++) head.append(el("span", "", DAYS[(WEEK_START() + i) % 7]));
  const g = el("div", "calMonthGrid");
  for (let i = 0; i < 42; i++) {
    const d = addDays(start, i), cell = el("div", "calCell" + (d.getMonth() !== cursor.getMonth() ? " dim" : "") + (same(d, new Date()) ? " today" : ""));
    cell.dataset.day = dayKey(d);
    const n = el("button", "calNum", String(d.getDate())); n.type = "button";
    n.addEventListener("click", () => { cursor = d; view = "day"; render(); });
    cell.append(n);
    { const t = state.plan.days[dayKey(d)]; if (t && t.tpl) { const tg = el("span", "calTplTag", tplName(t.tpl)); const c = tplColorOf(state.templates || [], t.tpl); if (c) tg.style.setProperty("--tc", c); cell.append(tg); } }
    const its = itemsFor(d).sort((a, b) => (a.from ?? -1) - (b.from ?? -1));
    its.slice(0, 3).forEach((it) => cell.append(chip(it, "calChip")));
    if (its.length > 3) { const m = el("button", "calMore", `${its.length - 3} more`); m.type = "button"; m.addEventListener("click", () => { cursor = d; view = "day"; render(); }); cell.append(m); }
    g.append(cell);
  }
  wrap.append(head, g);
  return wrap;
}

/* ---------------- statistics page ---------------- */
const range = () => {
  if (view === "day") return [startOfDay(cursor)];
  if (view === "week") return Array.from({ length: 7 }, (_, i) => addDays(weekStart(cursor), i));
  const n = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0).getDate();
  return Array.from({ length: n }, (_, i) => new Date(cursor.getFullYear(), cursor.getMonth(), i + 1));
};
function statsView() {
  const days = range(), perDay = days.map(() => 0), perHour = Array(24).fill(0), cat = new Map(), names = new Map();
  let count = 0, allDay = 0, total = 0;
  const plc = new Map(), PL = (p) => { let r = plc.get(p.id); if (!r) { r = { p, here: 0, busy: 0 }; plc.set(p.id, r); } return r; };
  let away = 0;   // event time that is in no place
  const hourEv = Array.from({ length: 24 }, () => new Map()), dayEv = days.map(() => new Map()), hourPl = Array.from({ length: 24 }, () => new Map()), dayPl = days.map(() => new Map());
  const bump = (mp, k, v) => mp.set(k, (mp.get(k) || 0) + v);
  days.forEach((d, di0) => {
    placesForDate(d).forEach((b) => { PL(b.p).here += b.to - b.from; bump(dayPl[di0], b.p.id, b.to - b.from); for (let m = Math.floor(b.from); m < b.to; m++) bump(hourPl[Math.floor(m / 60) % 24], b.p.id, 1); });
    itemsFor(d).forEach((it) => {
      if (it.from === null || !(it.len > 0)) return;
      let inPlace = 0;
      placesForDate(d).forEach((b) => { const o = Math.max(0, Math.min(it.from + it.len, b.to) - Math.max(it.from, b.from)); if (o > 0) { PL(b.p).busy += o; inPlace += o; } });
      away += Math.max(0, it.len - inPlace);
    });
  });
  const prevDays = days.map((d) => addDays(d, view === "month" ? -new Date(cursor.getFullYear(), cursor.getMonth(), 0).getDate() : -days.length));
  const prevTotal = prevDays.reduce((s, d) => s + itemsFor(d).reduce((a, it) => a + (it.from === null ? 0 : it.len), 0), 0);
  days.forEach((d, di) => itemsFor(d).forEach((it) => {
    if (!it.tail) count++;
    if (it.from === null) { if (!it.tail) allDay++; return; }
    const c = it.ev.cat || "", nm = (it.ev.name || "Event").trim();
    perDay[di] += it.len; total += it.len;
    cat.set(c, (cat.get(c) || 0) + it.len);
    const r = names.get(nm) || { n: 0, m: 0, color: eventColor(it.ev) }; r.n++; r.m += it.len; names.set(nm, r);
    bump(dayEv[di], c + "|" + (it.from >= 720 ? 1 : 0), it.len);
    for (let m = it.from; m < it.from + it.len; m += 1) { const hh = Math.floor(m / 60) % 24; perHour[hh] += 1; bump(hourEv[hh], c + "|" + (hh >= 12 ? 1 : 0), 1); }
  }));
  const plById = new Map([...plc.values()].map((r) => [r.p.id, r.p]));
  /* one column: a faint bar of the place(s) behind, and in front the events stacked by category, hashed like the pills (AM / PM line style) */
  const stackBars = (evMap, plMap, max, pmOf) => {
    const box = el("div", "sxBars");
    const pt = [...plMap.values()].reduce((a, b) => a + b, 0);
    if (pt > 0) {
      const pb = el("div", "sxPlBack"); pb.style.height = Math.min(100, (pt / max) * 100) + "%";
      [...plMap.entries()].forEach(([id, m]) => { const p = plById.get(id); if (!p) return; const sg = el("i", "sxPl"); sg.style.flex = String(m); sg.style.background = placeCol(p); sg.title = `${p.name}: ${hm(m)}`; pb.append(sg); });
      box.append(pb);
    }
    const et = [...evMap.values()].reduce((a, b) => a + b, 0);
    if (et > 0) {
      const eb = el("div", "sxEv"); eb.style.height = Math.min(100, (et / max) * 100) + "%";
      [...evMap.entries()].sort((a, b) => b[1] - a[1]).forEach(([key, m]) => {
        const [cid, half] = key.split("|"), k = state.categories.find((x) => x.id === cid), sg = el("i", "sxSeg");
        sg.style.setProperty("--c", k ? k.color : state.uncategorizedColor); sg.style.flex = String(m); sg.title = `${k ? k.name : "No category"}: ${hm(m)}`;
        lineStyle(sg, half === "1"); eb.append(sg);
      });
      box.append(eb);
    }
    return { box, et };
  };
  const wrap = el("div", "sxWrap"), tiles = el("div", "sxTiles");
  const busy = perDay.indexOf(Math.max(...perDay));
  const tile = (label, value, sub) => { const t = el("div", "sxTile"); t.append(el("small", "", label), el("b", "", value)); if (sub) t.append(el("span", "", sub)); tiles.append(t); };
  tile("Events", String(count), allDay ? `${allDay} all-day` : "");
  { const dl = prevTotal ? Math.round(((total - prevTotal) / prevTotal) * 100) : null;
    tile("Scheduled time", hm(total), `${Math.round((total / (days.length * 1440)) * 100)}% of the period${dl === null ? "" : ` · ${dl >= 0 ? "▲" : "▼"} ${Math.abs(dl)}% vs before`}`); }
  tile("Daily average", hm(total / days.length), "per day");
  tile("Busiest day", total ? new Intl.DateTimeFormat(undefined, { weekday: "short", day: "numeric", month: "short" }).format(days[busy]) : "–", total ? hm(perDay[busy]) : "");
  tile("Free time", hm(days.length * 1440 - total), "in the period");
  const sec = (title, sub) => { const h = el("div", "sxSecT"); h.append(el("h2", "", title), el("span", "", sub)); const g = el("div", "sxGrid"); return { h, g }; };
  const sOver = sec("Overview", "the numbers for this period"), sTime = sec("When", "how your time is spread"), sWhere = sec("Where it goes", "categories, places and your biggest events");
  const topCat = [...cat.entries()].sort((x, y) => y[1] - x[1])[0], tk = topCat && state.categories.find((x) => x.id === topCat[0]);
  if (topCat && total) { const ins = el("p", "sxInsight"); ins.textContent = `Most of your time goes to ${tk ? tk.name : "No category"}: ${hm(topCat[1])}, ${Math.round((topCat[1] / total) * 100)}% of what is scheduled.`; sOver.g.append(tiles, ins); } else sOver.g.append(tiles);
  wrap.append(sOver.h, sOver.g, sTime.h, sTime.g, sWhere.h, sWhere.g);
  let dest = sWhere.g;
  const card = (title) => { const c = el("section", "sxCard"); c.append(el("h3", "", title)); dest.append(c); return c; };
  // by category
  const cc = card("By category");
  const catRows = [...cat.entries()].sort((a, b) => b[1] - a[1]);
  if (catRows.length > 1) { const st = el("div", "sxStack"); catRows.forEach(([id, m]) => { const k = state.categories.find((x) => x.id === id), seg = el("i"); seg.style.flex = String(m); seg.style.background = k ? k.color : state.uncategorizedColor; seg.title = `${k ? k.name : "No category"}: ${hm(m)}`; st.append(seg); }); cc.append(st); }
  if (!catRows.length) cc.append(el("p", "sxEmpty", "No timed events in this period."));
  catRows.forEach(([id, m]) => {
    const k = state.categories.find((x) => x.id === id), r = el("div", "sxRow"), bar = el("span", "sxBar"), fill = el("i");
    fill.style.width = (m / catRows[0][1]) * 100 + "%"; fill.style.background = k ? k.color : state.uncategorizedColor; bar.append(fill);
    r.classList.add("sxLink"); r.title = "Show these events in the calendar"; r.addEventListener("click", () => { calCat = id; page = "calendar"; render(); });
    r.append(el("span", "sxName", k ? k.name : "No category"), bar, el("span", "sxVal", `${hm(m)} · ${Math.round((m / total) * 100)}%`)); cc.append(r);
  });
  // by place: how long you are at each place, and how much of it is filled with events
  const pc = card("By place");
  const prow = [...plc.values()].sort((a, b) => b.here - a.here);
  if (!prow.length) pc.append(el("p", "sxEmpty", "No places set. Add some from the Places button to see where your time goes."));
  prow.forEach((r) => {
    const row = el("div", "sxRow"), bar = el("span", "sxBar"), fill = el("i"), busyFill = el("i", "sxBusy");
    fill.style.width = (r.here / prow[0].here) * 100 + "%"; fill.style.background = placeCol(r.p); fill.style.opacity = ".4";
    busyFill.style.width = (r.busy / prow[0].here) * 100 + "%"; busyFill.style.background = placeCol(r.p);
    bar.style.position = "relative"; busyFill.style.position = "absolute"; busyFill.style.left = "0"; busyFill.style.top = "0"; bar.append(fill, busyFill);
    row.append(el("span", "sxName", r.p.name), bar, el("span", "sxVal", `${hm(r.here)} there · ${hm(r.busy)} busy`)); pc.append(row);
  });
  if (prow.length && away > 0) pc.append(el("p", "sxEmpty", `${hm(away)} of events fall outside any place.`));
  // over time
  dest = sTime.g;
  const oc = card(view === "day" ? "Through the day" : "Per day");
  const series = view === "day" ? perHour : perDay, evS = view === "day" ? hourEv : dayEv, plS = view === "day" ? hourPl : dayPl;
  const plTot = (mp) => [...mp.values()].reduce((a, b) => a + b, 0), max = Math.max(1, ...series, ...plS.map(plTot)), chart = el("div", "sxChart");
  series.forEach((v, i) => {
    const col = el("div", "sxCol"), lab = el("small", "", view === "day" ? (i % 3 === 0 ? String(i) : "") : view === "week" ? DAYS[days[i].getDay()] : String(days[i].getDate()));
    const { box } = stackBars(evS[i], plS[i], max);
    box.title = view === "day" ? `${h12(i * 60)}: ${hm(v)}` : `${new Intl.DateTimeFormat(undefined, { weekday: "short", day: "numeric", month: "short" }).format(days[i])}: ${hm(v)}`;
    if (view !== "day" && same(days[i], new Date())) col.classList.add("today");
    if (view !== "day") { col.classList.add("sxLink"); col.setAttribute("role", "button"); col.tabIndex = 0; const go = () => { cursor = days[i]; view = "day"; page = "calendar"; render(); }; col.addEventListener("click", go); col.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } }); }
    if (view !== "month" && v > 0) { const ev = box.querySelector(".sxEv"); if (ev) ev.append(el("em", "sxVal", hm(v))); }
    col.append(box, lab); chart.append(col);
  });
  oc.append(chart);
  // time of day: when your events cluster, over the whole period
  const hc = card("Time of day"), hmax = Math.max(1, ...perHour, ...hourPl.map(plTot)), hch = el("div", "sxChart");
  perHour.forEach((v, i) => { const col = el("div", "sxCol"), { box } = stackBars(hourEv[i], hourPl[i], hmax); box.title = `${h12(i * 60)}: ${hm(v)}`; col.append(box, el("small", "", i % 3 === 0 ? String(i) : "")); hch.append(col); });
  hc.append(hch);
  // top events
  dest = sWhere.g;
  const tc = card("Biggest events");
  const top = [...names.entries()].sort((a, b) => b[1].m - a[1].m).slice(0, 8);
  if (!top.length) tc.append(el("p", "sxEmpty", "Nothing yet."));
  top.forEach(([nm, r]) => {
    const row = el("div", "sxRow"), bar = el("span", "sxBar"), fill = el("i");
    fill.style.width = (r.m / top[0][1].m) * 100 + "%"; fill.style.background = r.color; bar.append(fill);
    row.append(el("span", "sxName", nm), bar, el("span", "sxVal", `${hm(r.m)} · ${r.n}×`)); tc.append(row);
  });
  return wrap;
}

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
  b.setAttribute("aria-pressed", String(on)); b.title = on ? "Hide unscheduled" : "Show unscheduled"; b.setAttribute("aria-label", b.title);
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
let dropGhost = null;
export function hideDropGhost() { if (dropGhost) { dropGhost.remove(); dropGhost = null; } if (body) body.querySelectorAll(".calCell.drop").forEach((n) => n.classList.remove("drop")); }
export function showDropGhost(t, k) {
  hideDropGhost(); if (!t) return;
  if (t.el.classList.contains("calCell")) { t.el.classList.add("drop"); return; }
  const len = k.est || (k.ev && k.ev.durationMinutes) || 30;
  dropGhost = el("div", "calGhost", `${k.name} · ${h12(t.minute)}`);
  dropGhost.style.top = (t.minute / 60) * HOUR + "px"; dropGhost.style.height = Math.max(HOUR >= 224 ? 8 : 18, (Math.min(len, 1440 - t.minute) / 60) * HOUR) + "px";
  t.el.append(dropGhost);
}
/** a card that just became an event gets the day it was dropped on */
export function dateEvent(l, day) { l.tpl = ""; l.date = day; ensurePlanned(day); eventsChanged(); render(); }
/* ---- calendar events dragged back to the inbox: they lose their time ---- */
function inboxAt(x, y) {
  const hit = document.elementFromPoint(x, y);
  return hit ? hit.closest("#calWin .calSide, #calWin .calSideBtn") : null;
}
function inboxDrag(ev) {   // follows one event drag; returns {move(e) -> over?, end(e) -> dropped?}
  let fly = null, over = null;
  const clear = () => { if (over) over.classList.remove("drop"); over = null; if (fly) { fly.remove(); fly = null; } };
  return {
    move(e) {
      const t = inboxAt(e.clientX, e.clientY);
      if (!t) { clear(); return false; }
      over = t; t.classList.add("drop");
      if (!fly) { fly = el("div", "stFly", `Unschedule: ${ev.name || "Event"}`); document.body.append(fly); }
      fly.style.left = `${e.clientX}px`; fly.style.top = `${e.clientY}px`;
      return true;
    },
    end(e) { const hit = e.type === "pointerup" && !!inboxAt(e.clientX, e.clientY); clear(); if (hit) { detachEvent(ev.id, true); render(); renderInbox(); } return hit; },
  };
}

function render(light) {
  if (busy) return;
  const keepTop = body.querySelector(".calScroll")?.scrollTop;
  body.textContent = "";
  const fmtM = new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" });
  let scroller = null;
  const days = view === "month" ? null : view === "day" ? [startOfDay(cursor)] : Array.from({ length: 7 }, (_, i) => addDays(weekStart(cursor), i));
  titleEl.textContent = view === "month" ? fmtM.format(cursor) : view === "day" ? new Intl.DateTimeFormat(undefined, { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(cursor)
    : (() => { const a = days[0], b = days[6], f = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }); return `${f.format(a)} – ${f.format(b)}, ${b.getFullYear()}`; })();
  win.classList.toggle("onStats", page === "stats");
  if (page === "stats") body.append(statsView());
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
  if (page === "calendar" && view !== "month" && days && !days.some((d) => itemsFor(d).length)) { const h = el("div", "calHint", `Nothing here yet. Click or drag on the grid to add ${addKind === "place" ? "a place" : "an event"}.`); body.append(h); }
  syncSideBtn(); renderInbox();
  win.classList.toggle("addPlace", addKind === "place");
  win.querySelectorAll(".calAdd button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.add === addKind)));
  win.querySelector(".calAdd").hidden = page !== "calendar";
  win.querySelector(".calAddSel").hidden = page !== "calendar";
  win.querySelector(".calAddSel select").value = addKind; win.querySelector(".calViewSel select").value = view;
  if (narrow() && page === "calendar") titleEl.textContent = view === "month" ? new Intl.DateTimeFormat(undefined, { month: "short", year: "numeric" }).format(cursor) : view === "day" ? new Intl.DateTimeFormat(undefined, { weekday: "short", day: "numeric", month: "short" }).format(cursor) : titleEl.textContent.replace(/, \d{4}$/, "");
  win.querySelectorAll(".calPage button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.p === page)));
  if (scroller) {
    const nowPx = ((new Date().getHours() * 60 + new Date().getMinutes()) / 60) * HOUR;
    if (follow && focusMin == null && page === "calendar" && body.querySelector(`.calCol[data-day="${dayKey(new Date())}"]`)) scroller.scrollTop = Math.max(0, nowPx - scroller.clientHeight * 0.4);
    else scroller.scrollTop = focusMin != null ? Math.max(0, (focusMin / 60) * HOUR - (focusY != null ? focusY : scroller.clientHeight / 2)) : keepTop != null ? keepTop : Math.max(0, (new Date().getHours() - 1) * HOUR);
    focusMin = null; focusY = null;
  }
  paintPlDraft();
  { const fb = win.querySelector(".calFollow"); fb.hidden = page !== "calendar" || view === "month"; fb.setAttribute("aria-pressed", String(follow)); }
  tick();
}
function tick() {   // the red "now" line, in today's column
  if (win.hidden || busy) return;
  const now0 = new Date(), dd = state.display;
  body.querySelectorAll(".calEv").forEach((b) => {   // "happening now" glow follows the same settings as the clock
    const ev = state.labels.find((x) => x.id === b.dataset.id);
    b.classList.toggle("live", !!ev && !b.dataset.tail && b.dataset.day === dayKey(now0) && dd.liveArc !== false && liveWanted(ev, now0));
  });
  const col = body.querySelector(`.calCol[data-day="${dayKey(new Date())}"]`);
  body.querySelectorAll(".calNow").forEach((n) => { if (!col || n.parentNode !== col) n.remove(); });
  if (!col && follow && view !== "month" && page === "calendar" && performance.now() >= followPause) { cursor = new Date(); render(); return; }   // a new day began: follow it
  pastShade();
  if (!col) return;
  if (!col.querySelector(".calNow")) { const line = el("div", "calNow"); line.append(el("span", "calNowTime", "")); col.append(line); }
  nowMove();
}
/* every second: the red line glides (seconds included, no jumps per minute) and, with Follow on, the grid scrolls to keep it in view */
/* everything already past is dimmed, like the arcs on the dial: whole earlier days, and today up to the red line */
function pastShade() {
  const n = new Date(), today = dayKey(n), px = ((n.getHours() * 60 + n.getMinutes() + n.getSeconds() / 60) / 60) * HOUR;
  body.querySelectorAll(".calCol").forEach((c) => {
    const k = c.dataset.day, h = k < today ? HOUR * 24 : k === today ? px : 0;
    let sh = c.querySelector(":scope > .calPastShade");
    if (!h) { if (sh) sh.remove(); return; }
    if (!sh) { sh = el("div", "calPastShade"); c.append(sh); }
    sh.style.height = h + "px";
  });
}
/* the "happening now" glow belongs to the part of the event that is still ahead: an overlay clipped below the red line */
function liveGlow() {
  const nowPx = ((new Date().getHours() * 60 + new Date().getMinutes() + new Date().getSeconds() / 60) / 60) * HOUR, keep = new Set();
  body.querySelectorAll(".calEv.live").forEach((b) => {
    const col = b.parentNode; if (!col || !b.dataset.id) return;
    const key = b.dataset.id; keep.add(key);
    let g = col.querySelector(`:scope > .calLiveGlow[data-for="${key}"]`);
    if (!g) { g = el("div", "calLiveGlow"); g.dataset.for = key; col.append(g); }
    g.style.setProperty("--c", getComputedStyle(b).getPropertyValue("--c") || "#7b9cff");
    g.style.top = b.offsetTop + "px"; g.style.left = b.offsetLeft + "px"; g.style.width = b.offsetWidth + "px"; g.style.height = b.offsetHeight + "px";
    g.style.borderRadius = getComputedStyle(b).borderRadius;
    g.style.clipPath = `inset(${Math.max(0, Math.min(b.offsetHeight, nowPx - b.offsetTop))}px -40px -40px -40px)`;
  });
  body.querySelectorAll(".calLiveGlow").forEach((g) => { if (!keep.has(g.dataset.for)) g.remove(); });
}
function nowMove() {
  if (win.hidden || busy) return;
  pastShade(); liveGlow();
  const line = body.querySelector(".calNow"); if (!line) return;
  const n = new Date(), mins = n.getHours() * 60 + n.getMinutes() + n.getSeconds() / 60, px = (mins / 60) * HOUR;
  line.style.top = px + "px";
  const lbl = line.firstChild, t = h12(n.getHours() * 60 + n.getMinutes()); if (lbl && lbl.textContent !== t) lbl.textContent = t;
  if (!follow || page !== "calendar" || performance.now() < followPause) return;
  const sc = body.querySelector(".calScroll"); if (!sc) return;
  const want = Math.max(0, Math.min(sc.scrollHeight - sc.clientHeight, px - sc.clientHeight * 0.4));
  if (Math.abs(sc.scrollTop - want) > 1.5) sc.scrollTo({ top: want, behavior: Math.abs(sc.scrollTop - want) > 200 ? "smooth" : "auto" });
}
function step(dir) {
  cursor = view === "month" ? new Date(cursor.getFullYear(), cursor.getMonth() + dir, 1) : addDays(cursor, dir * (view === "week" ? 7 : 1));
  render();
}
export function openCalendar(p) { if (p) page = p; win.hidden = false; document.body.classList.add("calOpen"); cursor = new Date(); body.textContent = ""; render(); clearInterval(timer); timer = setInterval(tick, 30000); clearInterval(timerS); timerS = setInterval(nowMove, 1000); $("#calBtn").setAttribute("aria-expanded", "true"); }
export function closeCalendar() { if (win.hidden) return; win.hidden = true; document.body.classList.remove("calOpen"); clearInterval(timer); clearInterval(timerS); $("#calBtn").setAttribute("aria-expanded", "false"); $("#calBtn").setAttribute("aria-pressed", "false"); $("#statsBtn").setAttribute("aria-pressed", "false"); }

/* ---------------- dragging: move, stretch, create ---------------- */
const snapMin = (m) => Math.round(m / SNAP) * SNAP;
const colAt = (x) => [...body.querySelectorAll(".calCol")].find((c) => { const r = c.getBoundingClientRect(); return x >= r.left && x < r.right; });
const minuteAt = (col, y) => Math.max(0, Math.min(1440, ((y - col.getBoundingClientRect().top) / HOUR) * 60));
function track(onMove, onUp) {
  busy = true;
  const move = (e) => onMove(e), up = (e) => { document.removeEventListener("pointermove", move); document.removeEventListener("pointerup", up); document.removeEventListener("pointercancel", up); busy = false; onUp(e); };
  document.addEventListener("pointermove", move); document.addEventListener("pointerup", up); document.addEventListener("pointercancel", up);
}
const shiftDate = (ev, days) => dayKey(addDays(dateFromKey(ev.date), days));
const create = (day, from, len, allDay) => {
  const l = createLabel({ time: fmtHM(Math.min(from, 1439)), name: stickyName("New event"), alarm: false, durationMinutes: len, reminder: false, chime: false });
  if (!l) return;
  l.tpl = ""; l.date = day; l.allDay = !!allDay; ensurePlanned(day); eventsChanged(); render();
  const b = body.querySelector(`[data-id="${l.id}"]`); openEventSettings(l.id, b || body);
};
/** Place mode: drag a place block to move it, drag its top / bottom edge to stretch it; it stops at its neighbours */
function startPlaceDrag(e, r, kind) {
  const pb = r._pb, p = pb.p, col0 = r.closest(".calCol"); if (!pb || !col0) return;
  const key = col0.dataset.day, f0 = pb.from, t0 = pb.to, y0 = e.clientY, x0 = e.clientX;
  e.preventDefault(); e.stopPropagation();
  let dm = 0, moved = false, cur = key;   // cur: the day the block is over (a day place can be dragged to another day)
  const range = () => (kind === "move" ? [-f0, 1440 - t0] : kind === "top" ? [-f0, t0 - f0 - SNAP] : [-(t0 - f0 - SNAP), 1440 - t0]);
  const shape = (d) => (kind === "move" ? [f0 + d, t0 + d] : kind === "top" ? [f0 + d, t0] : [f0, t0 + d]);
  track((m) => {
    if (!moved && Math.hypot(m.clientY - y0, m.clientX - x0) < 4) return;
    moved = true; r.classList.add("dragging");
    const [lo, hi] = range(), d = Math.max(lo, Math.min(hi, snapMin(((m.clientY - y0) / HOUR) * 60))), [a, z] = shape(d);
    if (kind === "move" && p.date) {   // week view: drag sideways to another day
      const c = colAt(m.clientX);
      if (c && c.dataset.day !== cur && !placeClash(c.dataset.day, a, z, p.id)) { cur = c.dataset.day; c.append(r); }
    }
    if (placeClash(cur, a, z, p.id)) return;   // the block waits at the last free spot
    dm = d; r.style.top = (a / 60) * HOUR + "px"; r.style.height = ((z - a) / 60) * HOUR + "px";
  }, () => {
    r.classList.remove("dragging");
    if (!moved) { if (p.date) placeDialog(p.date, p, r); else toast(`${p.name || "This place"} is the same every day: edit it from Places`); return; }
    if (!dm && cur === key) { render(); return; }
    if (cur !== key && p.date) { p.date = cur; ensurePlanned(cur); }
    const md = (v) => ((v % 1440) + 1440) % 1440;
    if (kind !== "bot") p.start = md(p.start + dm);
    if (kind !== "top") p.end = md(p.end + dm);
    save(); refreshUI(); render();
  });
}

function startGridDrag(e) {
  const b = e.target.closest(".calEv"), col0 = e.target.closest(".calCol");
  if (e.button !== 0 || !col0) return;
  if (!b) {   // empty space: click for a one-hour event, or drag out the time
    if (e.target !== col0 && !e.target.classList.contains("calPlace")) return;
    const asPlace = addKind === "place" || e.shiftKey, raw = minuteAt(col0, e.clientY);
    const taken = asPlace ? placesForDate(dateFromKey(col0.dataset.day)) : [];
    const inside = taken.find((x) => raw >= x.from && raw < x.to);
    if (inside) { toast(`${inside.p.name || "A place"} is already there`); return; }
    const lo = Math.max(0, ...taken.filter((x) => x.to <= raw).map((x) => x.to)), hi = Math.min(1440, ...taken.filter((x) => x.from > raw).map((x) => x.from));   // the free gap around the pointer
    const fit = (m) => (asPlace ? Math.max(lo, Math.min(hi, m)) : m);
    if (e.pointerType === "touch") {   // phone / tablet: a double tap adds, a single tap or a scroll never does
      const t = performance.now(), x = e.clientX, y = e.clientY, last = startGridDrag.tap;
      if (last && t - last.t < 450 && Math.hypot(x - last.x, y - last.y) < 30 && last.day === col0.dataset.day) {
        startGridDrag.tap = null; const a = fit(snapMin(raw));
        if (asPlace) placeDialog(col0.dataset.day, null, col0, a, fit(a + 120)); else create(col0.dataset.day, a, 60, false);
      } else {
        const up = (u) => { document.removeEventListener("pointerup", up); document.removeEventListener("pointercancel", cancel); if (Math.hypot(u.clientX - x, u.clientY - y) < 10) startGridDrag.tap = { t: performance.now(), x, y, day: col0.dataset.day }; };
        const cancel = () => { document.removeEventListener("pointerup", up); document.removeEventListener("pointercancel", cancel); };   // the browser took it over to scroll
        document.addEventListener("pointerup", up); document.addEventListener("pointercancel", cancel);
      }
      return;
    }
    const m0 = fit(snapMin(raw)), box = el("div", "calGhost"); col0.append(box);
    const draw = (y) => { const m1 = fit(snapMin(minuteAt(col0, y))); let a = Math.min(m0, m1), z = fit(Math.max(m1, m0, a + SNAP)); if (z <= a) a = Math.max(lo, z - SNAP); box.style.top = (a / 60) * HOUR + "px"; box.style.height = ((z - a) / 60) * HOUR + "px"; box.textContent = `${h12(a)} – ${h12(z)}`; return [a, z]; };
    let moved = false; draw(e.clientY);
    track((ev) => { if (Math.abs(ev.clientY - e.clientY) > 4) moved = true; draw(ev.clientY); }, (ev) => {
      const [a, z] = draw(ev.clientY); box.remove();
      if (asPlace) { placeDialog(col0.dataset.day, null, col0, a, moved ? z : fit(a + 120)); return; }   // Shift + drag: a place for this day only
      create(col0.dataset.day, a, moved ? z - a : 60, false);
    });
    return;
  }
  if (b.dataset.tail) return;
  const ev = state.labels.find((x) => x.id === b.dataset.id); if (!ev) return;
  if (addKind === "place") {   // Place mode: events stay where they are (a plain click still opens them)
    const x0 = e.clientX, y0 = e.clientY, up = (u) => { document.removeEventListener("pointerup", up); if (Math.hypot(u.clientX - x0, u.clientY - y0) < 5) openEventSettings(ev.id, b); };
    document.addEventListener("pointerup", up); return;
  }
  const resize = !!e.target.closest(".calResize"), from0 = +b.dataset.from, len0 = ev.alarm ? 0 : +b.dataset.len, day0 = col0.dataset.day;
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
    const dm = snapMin((dy / HOUR) * 60);
    if (resize) {
      len = Math.max(SNAP, Math.min(1440 - from0, len0 + dm));
      const minH = HOUR >= 224 ? 12 : 20, maxH = ((1440 - from0) / 60) * HOUR - 2;
      if (h0 == null) h0 = b.offsetHeight;
      b.style.height = Math.max(minH, Math.min(maxH, h0 + dy)) + "px";   // the edge follows the pointer exactly...
      if (!snapG) { snapG = el("div", "calGhost"); snapG.style.pointerEvents = "none"; b.parentNode.append(snapG); }   // ...the ghost shows where it will snap
      snapG.style.top = (from0 / 60) * HOUR + "px"; snapG.style.height = Math.max(minH, (len / 60) * HOUR - 2) + "px";
    }
    else {
      from = Math.max(0, Math.min(1440 - Math.max(len0, SNAP), from0 + dm));
      const maxTop = ((1440 - Math.max(len0, SNAP)) / 60) * HOUR;
      b.style.top = Math.max(0, Math.min(maxTop, (from0 / 60) * HOUR + dy)) + "px";   // the block itself follows the pointer exactly...
      const c = colAt(m.clientX); if (c && c.dataset.day !== day) { day = c.dataset.day; c.append(b); }
      if (grabX == null) grabX = e.clientX - b.getBoundingClientRect().left;
      b.style.transform = "none"; b.style.transform = `translateX(${m.clientX - grabX - b.getBoundingClientRect().left}px)`;
      if (!snapG) { snapG = el("div", "calGhost"); snapG.style.pointerEvents = "none"; }   // ...and a ghost shows the slot it will snap to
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
    if (resize) updateEvent(ev.id, { durationMinutes: len });
    else { const nd = shiftDate(ev, dayDiff(dateFromKey(day), dateFromKey(day0))); ensurePlanned(day); updateEvent(ev.id, { time: fmtHM(from), date: nd }); }
    render();
  });
}
function startChipDrag(e) {   // all-day strip and month cells: drag an event to another day
  const b = e.target.closest(".calChip");
  if (e.button !== 0 || !b || b.dataset.tail || addKind === "place") return;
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

/* right-click menu: edit, duplicate, category, delete */
let menu = null;
const closeMenu = () => { if (menu) { menu.remove(); menu = null; } };
function openMenu(e, ev) {
  closeMenu();
  menu = el("div", "calMenu"); menu.style.left = Math.min(e.clientX, innerWidth - 210) + "px"; menu.style.top = Math.min(e.clientY, innerHeight - 260) + "px";
  const item = (label, fn, cls) => { const b = el("button", cls || "", label); b.type = "button"; b.addEventListener("click", () => { closeMenu(); fn(); }); menu.append(b); };
  item("Edit…", () => openEventSettings(ev.id, body));
  item("Duplicate", () => { const c = Object.assign({}, ev, { id: uid(), name: `${ev.name || "Event"} copy` }); delete c.from; addEvent(c); pushUndo(`Duplicated: ${ev.name || "event"}`, () => { state.labels = state.labels.filter((x) => x.id !== c.id); eventsChanged(); }); });
  const cats = el("div", "calMenuCats");
  state.categories.forEach((k) => { const d = el("button", "calMenuDot" + (ev.cat === k.id ? " on" : "")); d.type = "button"; d.title = k.name; d.style.background = k.color; d.addEventListener("click", () => { closeMenu(); updateEvent(ev.id, { cat: k.id, color: k.color }); }); cats.append(d); });
  menu.append(cats);
  item("Delete", () => { const r = removeEvent(ev.id); if (r) pushUndo(`Deleted: ${ev.name || "event"}`, () => restoreEvent(r)); }, "danger");
  document.body.append(menu);
}

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  win = document.createElement("section"); win.id = "calWin"; win.className = "calWin"; win.hidden = true; win.setAttribute("aria-label", "Calendar");
  win.innerHTML = `<div class="calBar"><div class="calGrp gSide"><button type="button" class="calSideBtn"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg><span>Unscheduled</span></button></div><div class="calGrp gNav"><div class="calNavGroup" role="group" aria-label="Move through time"><button type="button" class="calNav" data-d="-1" aria-label="Previous">‹</button><button type="button" class="calToday">Today</button><button type="button" class="calNav" data-d="1" aria-label="Next">›</button></div><h2 class="calTitle"></h2><input type="date" class="calJump" aria-label="Jump to a date" title="Jump to a date"><button type="button" class="calFilter" hidden></button></div><span class="calSpace"></span><div class="calGrp gTools"><div class="calAdd"></div><span class="calMenuSel calAddSel"><select aria-label="Add"><option value="event">+ Event</option><option value="place">+ Place</option></select></span><button type="button" class="calFollow" aria-pressed="false" title="Follow: keep the red line in view (pauses 30 s after you scroll)">Follow</button></div><div class="calGrp gView"><span class="calMenuSel calViewSel"><select aria-label="View"><option value="day">Day</option><option value="week">Week</option><option value="month">Month</option></select></span><div class="calView seg2" role="group" aria-label="View"><button type="button" data-v="day">Day</button><button type="button" data-v="week">Week</button><button type="button" data-v="month">Month</button></div><button type="button" class="calClose" aria-label="Close calendar">✕</button></div></div><div class="calLayout"><aside class="calSide" aria-label="Unscheduled"></aside><div class="calBody"></div></div>`;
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
  [["day", "Day (D)"], ["week", "Week (W)"], ["month", "Month (M)"]].forEach(([v, t]) => { win.querySelector(`.calView [data-v="${v}"]`).title = t; });
  win.querySelector(".calToday").addEventListener("click", () => { cursor = new Date(); render(); });
  win.querySelectorAll(".calNav").forEach((b) => b.addEventListener("click", () => step(+b.dataset.d)));
  win.querySelectorAll(".calView button").forEach((b) => b.addEventListener("click", () => { view = b.dataset.v; render(); }));
  win.querySelectorAll(".calPage button").forEach((b) => b.addEventListener("click", () => { page = b.dataset.p; render(); }));
  filterBtn = el("button", "catBtn fltBtn calSideFilter"); filterBtn.type = "button"; filterBtn.setAttribute("aria-haspopup", "dialog"); filterBtn.setAttribute("aria-expanded", "false"); filterBtn.setAttribute("aria-label", "Filter events"); filterBtn.title = "Filter by time, category, place and priority";
  filterBtn.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 5h18l-7 8v6l-4-2v-4z"/></svg><span class="catLbl">Filter</span><em class="fltN" hidden></em><svg class="ddCaret" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
  mountFilter(filterBtn);
  document.addEventListener("filter-changed", () => { if (!win.hidden) render(); });
  win.querySelector(".calSide").append(filterBtn, inboxElement());
  win.querySelector(".calSideBtn").addEventListener("click", toggleSide);
  try { if (localStorage.getItem("clock.calSide") === "0") win.classList.add("sideHidden"); } catch {}
  win.querySelector(".calClose").addEventListener("click", closeCalendar);
  { const fb = win.querySelector(".calFollow");
    fb.addEventListener("click", () => {
      follow = !follow; followPause = 0; try { localStorage.setItem("clock.calFollow", follow ? "1" : "0"); } catch {} fb.setAttribute("aria-pressed", String(follow));
      if (follow) { if (view === "month") return; if (dayKey(cursor) !== dayKey(new Date()) || !body.querySelector(".calNow")) { cursor = new Date(); render(); } else nowMove(); }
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
  body.addEventListener("pointerdown", (e) => { if (page !== "calendar") return; if (armedCard() && e.button === 0 && !e.target.closest(".calEv, .calChip, button, select")) { const t = dropTargetAt(e.clientX, e.clientY); if (t) { e.preventDefault(); placeArmed(t.day, t.minute); return; } } if (e.button === 0 && e.target.classList && e.target.classList.contains("calPlGrip")) { const pr = e.target.closest(".calPlace"); if (pr && pr._pb) { startPlaceDrag(e, pr, "move"); return; } } if (addKind === "place" && e.button === 0) { const pr = e.target.closest(".calPlace"); if (pr && pr._pb && !e.target.closest(".calEv")) { const h = e.target.dataset && e.target.dataset.h; startPlaceDrag(e, pr, h === "top" ? "top" : h === "bot" ? "bot" : "move"); return; } } if (e.target.closest(".calGrid")) startGridDrag(e); else startChipDrag(e); });
  // a faint guide under the pointer shows what a click on empty space will create
  body.addEventListener("pointermove", (e) => {
    if (busy || page !== "calendar") return;
    const col = e.target.classList && (e.target.classList.contains("calCol") || e.target.classList.contains("calPlace")) ? e.target.closest(".calCol") : null;
    const full = !!col && addKind === "place" && placesForDate(dateFromKey(col.dataset.day)).some((x) => { const at = minuteAt(col, e.clientY); return at >= x.from && at < x.to; });
    body.querySelectorAll(".calHover").forEach((h) => { if (!col || full || h.parentNode !== col) h.remove(); });
    if (!col || full) return;
    let h = col.querySelector(".calHover"); if (!h) { h = el("div", "calHover"); col.append(h); }
    let m = Math.min(1380, snapMin(minuteAt(col, e.clientY) - 7)), hh = 56;
    if (addKind === "place") {   // never wider than the free gap, so it cannot look like it overlaps a neighbour
      const tk = placesForDate(dateFromKey(col.dataset.day)), at = minuteAt(col, e.clientY);
      m = Math.max(m, ...tk.filter((x) => x.to <= at).map((x) => x.to), 0);
      const nxt = Math.min(1440, ...tk.filter((x) => x.from > at).map((x) => x.from)); hh = Math.max(14, Math.min(56, ((nxt - m) / 60) * HOUR));
    }
    h.style.height = hh + "px"; h.style.top = (m / 60) * HOUR + "px"; h.textContent = `+ ${addKind === "place" ? "Place · " : ""}${h12(m)}`;
  });
  body.addEventListener("pointerleave", () => body.querySelectorAll(".calHover").forEach((h) => h.remove()));
  body.addEventListener("contextmenu", (e) => { const c = e.target.closest("[data-id]"); if (!c) return; e.preventDefault(); const ev = state.labels.find((x) => x.id === c.dataset.id); if (ev) openMenu(e, ev); });
  document.addEventListener("pointerdown", (e) => { if (menu && !menu.contains(e.target)) closeMenu(); }, true);
  body.addEventListener("dblclick", (e) => {
    if (e.altKey) { const col = e.target.closest(".calCol"); if (col) { placeDialog(col.dataset.day, null, e.target, Math.floor(minuteAt(col, e.clientY) / 15) * 15); return; } } const c = e.target.closest(".calCell"); if (c && !e.target.closest(".calChip, .calNum, .calMore")) { if (addKind === "place") placeDialog(c.dataset.day, null, c, 540, 1020); else create(c.dataset.day, 540, 60, false); } });
  document.addEventListener("keydown", (e) => {
    if (win.hidden || e.target.closest("input, select, textarea, .eventSettingsDialog")) return;
    if (e.key === "Escape") closeCalendar();
    else if (e.key === "ArrowLeft") step(-1); else if (e.key === "ArrowRight") step(1);
    else if ((e.key === "+" || e.key === "=") && page === "calendar") zoomBy(1.6);
    else if ((e.key === "-" || e.key === "_") && page === "calendar") zoomBy(1 / 1.6);
    else if ((e.key === "e" || e.key === "p") && page === "calendar" && !e.ctrlKey && !e.metaKey && !e.altKey) setAddKind(e.key === "p" ? "place" : "event");
    else if (e.key === "t") { cursor = new Date(); render(); }
    else if (e.key === "d") { view = "day"; render(); } else if (e.key === "w") { view = "week"; render(); } else if (e.key === "m") { view = "month"; render(); }
  });
  $("#calBtn").addEventListener("click", (e) => { e.stopPropagation(); if (win.hidden) openCalendar("calendar"); else if (page !== "calendar") { page = "calendar"; render(); } else closeCalendar(); });
  $("#statsBtn").addEventListener("click", (e) => { e.stopPropagation(); if (win.hidden) openCalendar("stats"); else if (page !== "stats") { page = "stats"; render(); } else closeCalendar(); });
  subscribe("events", () => { if (!win.hidden) render(); });
}
