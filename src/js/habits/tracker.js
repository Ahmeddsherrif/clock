/**
 * Habit tracker: what you actually did. A grid of habits by day (a week, or a whole month). Click a day to tick it, double-click
 * (or right-click) to log your own minutes. A day counts for a habit once it holds the habit's daily time; a weekly goal needs that
 * many different days (see habits.js). Each habit also shows its streak of weeks in a row with the goal met.
 * Saved as state.habitLog { dayKey: { habitId: minutes } }.
 */
import { state } from "../store/data.js";
import { subscribe } from "../store/bus.js";
import { setHabitLog } from "./habit-actions.js";
import { dayKey, dateFromKey } from "../domain/time.js";
import { $ } from "../core/constants.js";
import { mkText } from "../core/utils.js";
import { toast } from "../components/toast.js";
import { analyse, dayNeed, needDays, hm, wkStart, weekKeys, placed, sum, catColor, activeHabits } from "./habits.js";
import { clampLeft } from "../ui/popup-position.js";
import { closeOnEscapeKey } from "../ui/dismiss.js";

let win, body, summary, titleEl, railBtn, launchSub, view = "week", ref = new Date(), pop = null, lastHit = "", pressT = 0, pressed = false;
const isOpen = () => !!win && !win.hidden;
const OTHERS = ["#lwin", "#twin", "#wwin", "#pwin", "#panel", "#hwin"];
const logOf = (k, id) => (state.habitLog && state.habitLog[k] && state.habitLog[k][id]) || 0;
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function setLog(k, id, min) {
  lastHit = k + "|" + id;
  setHabitLog(k, id, min);   // saves and emits "habits-changed", which redraws this window
}
const weekAnalysis = (h, d) => analyse(h, weekKeys(d).map((k) => logOf(k, h.id)));
/** weeks in a row with the goal met; this week does not break it while it is still in progress */
function streak(h) {
  let n = 0; const ws = wkStart(new Date());
  for (let i = 0; i < 60; i++) { if (weekAnalysis(h, addDays(ws, -7 * i)).met) n++; else if (i > 0) break; }
  return n;
}
function cellState(h, k) {
  const m = logOf(k, h.id), need = dayNeed(h), planned = sum(placed(h, [k])), t = dayKey();
  if (m >= need) return "done";
  if (m > 0) return "part";
  if (planned > 0) return k < t ? "miss" : "plan";
  return "";
}

function render() {
  if (!state.habits) return;
  const habits = activeHabits(), wk = weekKeys(new Date()), metNow = habits.filter((h) => analyse(h, wk.map((k) => logOf(k, h.id))).met).length;
  if (launchSub) launchSub.textContent = habits.length ? `${metNow} of ${habits.length} goal${habits.length === 1 ? "" : "s"} met this week` : "Tick off what you did";
  if (!isOpen()) return;
  const keys = view === "week" ? weekKeys(ref) : Array.from({ length: new Date(ref.getFullYear(), ref.getMonth() + 1, 0).getDate() }, (_, i) => dayKey(new Date(ref.getFullYear(), ref.getMonth(), i + 1)));
  const f = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
  titleEl.textContent = view === "week" ? `${keys.includes(dayKey()) ? "This week · " : ""}${f.format(dateFromKey(keys[0]))} – ${f.format(dateFromKey(keys[6]))}` : new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" }).format(ref);
  win.querySelectorAll(".htSeg button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.v === view)));
  const rows = habits.map((h) => ({ h, mins: keys.map((k) => logOf(k, h.id)), a: view === "week" ? analyse(h, keys.map((k) => logOf(k, h.id))) : null }));
  const doneDays = rows.reduce((a, r) => a + r.mins.filter((m) => m >= dayNeed(r.h)).length, 0);
  const metWeek = view === "week" ? rows.filter((r) => r.a.met).length : null, best = Math.max(0, ...habits.map(streak));
  win.querySelector("#htTiles").innerHTML = "";
  [[view === "week" ? "Goals met" : "Routines", view === "week" ? `${metWeek}/${habits.length}` : String(habits.length)], ["Days done", String(doneDays)], ["Best streak", best ? `${best} wk` : "–"]].forEach(([l, v]) => { const t = mkText("div", "htTile"); t.append(mkText("small", "", l), mkText("b", "", v)); win.querySelector("#htTiles").append(t); });
  summary.textContent = habits.length ? (view === "week" ? `${metWeek} of ${habits.length} goals met this week` : `${doneDays} routine days this month`) : "No routines yet";
  const keep = body.scrollTop; body.textContent = "";
  if (!habits.length) { const p = mkText("div", "htEmpty"); p.append(mkText("b", "", "No routines yet"), mkText("p", "", "In Design mode, add a routine under Routines or an event to a day, and it shows up here, ready to tick off.")); body.append(p); return; }
  const grid = mkText("div", "htGrid " + view); grid.style.setProperty("--n", String(keys.length));
  const head = mkText("div", "htRow htHead"); head.append(mkText("span", "htName"));
  keys.forEach((k) => { const d = dateFromKey(k), c = mkText("span", "htDay" + (k === dayKey() ? " today" : ""), view === "week" ? NAMES[d.getDay()] : String(d.getDate())); if (view === "week") c.append(mkText("i", "", String(d.getDate()))); head.append(c); });
  head.append(mkText("span", "htRes", view === "week" ? "Goal" : "Days")); grid.append(head);
  const groups = [...state.categories.map((c) => ({ id: c.id, name: c.name })), { id: "", name: "No category" }];
  groups.forEach((g) => {
    const rs = rows.filter((r) => (state.categories.some((c) => c.id === r.h.cat) ? r.h.cat : "") === g.id); if (!rs.length) return;
    const gh = mkText("div", "htCat"); gh.style.setProperty("--g", catColor(g.id)); gh.append(mkText("i"), mkText("b", "", g.name), mkText("small", "", String(rs.length))); grid.append(gh);
    rs.forEach(({ h, mins, a }) => {
      const r = mkText("div", "htRow"); r.style.setProperty("--g", catColor(h.cat));
      const nm = mkText("span", "htName"); nm.append(mkText("em", "", h.icon || "✨"), mkText("b", "", h.name));
      if (view === "week") nm.append(mkText("small", "", `${hm(dayNeed(h))} × ${needDays(h)} day${needDays(h) === 1 ? "" : "s"}`));
      r.append(nm);
      keys.forEach((k, i) => {
        const st = cellState(h, k), c = mkText("button", "htCell " + st + (k === dayKey() ? " today" : "")); c.type = "button"; c.dataset.day = k; c.dataset.id = h.id;
        const future = k > dayKey(); c.disabled = future && !st;
        c.title = `${h.name} · ${f.format(dateFromKey(k))}: ${mins[i] ? hm(mins[i]) : "nothing logged"} of ${hm(dayNeed(h))}${st === "plan" ? " · planned" : st === "miss" ? " · planned, not done" : ""}\nClick to tick · double-click to log minutes`;
        if (view === "week" && mins[i]) c.textContent = st === "done" ? "✓" : hm(mins[i]);
        else if (st === "miss") c.textContent = view === "week" ? "!" : "";
        if (st === "done" && view === "month") c.textContent = "✓";
        if (lastHit === k + "|" + h.id) c.classList.add("pop");
        c.setAttribute("aria-pressed", String(st === "done"));
        c.setAttribute("aria-label", `${h.name}, ${f.format(dateFromKey(k))}: ${st === "done" ? "done" : mins[i] ? hm(mins[i]) + " logged" : st === "miss" ? "planned, not done" : st === "plan" ? "planned" : "not done"}`);
        r.append(c);
      });
      const res = mkText("span", "htRes" + (a && a.met ? " met" : ""));
      if (view === "week") { res.append(mkText("b", "", `${a.qual}/${a.nd}`)); const bar = mkText("i", "htMeter"); bar.style.setProperty("--p", String(Math.min(100, Math.round((a.qual / a.nd) * 100)))); res.append(bar); const s = streak(h); if (s) res.append(mkText("small", "", `🔥 ${s}w`)); res.title = `${a.qual} of ${a.nd} days done${s ? ` · ${s} week${s === 1 ? "" : "s"} in a row` : ""}`; }
      else res.append(mkText("b", "", String(mins.filter((m) => m >= dayNeed(h)).length)));
      r.append(res); grid.append(r);
    });
  });
  body.append(grid); body.scrollTop = keep; lastHit = "";
}

/* ---- logging ---- */
function closePop() { if (pop) { pop.remove(); pop = null; document.removeEventListener("pointerdown", outside, true); } }
function outside(e) { if (pop && !pop.contains(e.target)) closePop(); }
function minutesPop(cell) {
  closePop();
  const h = state.habits.find((x) => x.id === cell.dataset.id), k = cell.dataset.day; if (!h || k > dayKey()) return;
  const need = dayNeed(h), cur = logOf(k, h.id), d = mkText("div", "htPop");
  d.innerHTML = `<b></b><small></small><div class="htPopRow"><input type="number" min="0" max="1440" step="5" aria-label="Minutes done"><span>min</span></div><div class="htPopQ"></div><div class="htPopBtns"><button type="button" class="btn htClear">Clear</button><button type="button" class="btn pri htSave">Save</button></div>`;
  d.querySelector("b").textContent = h.name; d.querySelector("small").textContent = `${new Intl.DateTimeFormat(undefined, { weekday: "long", month: "short", day: "numeric" }).format(dateFromKey(k))} · counts from ${hm(need)}`;
  const inp = d.querySelector("input"); inp.value = cur || need;
  [[need, "Full day"], [Math.max(5, Math.round(need / 2 / 5) * 5), "Half"], [10, "10m"], [30, "30m"]].forEach(([v, t]) => { const b = mkText("button", "htQ", t); b.type = "button"; b.addEventListener("click", () => { inp.value = v; }); d.querySelector(".htPopQ").append(b); });
  const save1 = () => { setLog(k, h.id, inp.value); closePop(); };
  d.querySelector(".htSave").addEventListener("click", save1); d.querySelector(".htClear").addEventListener("click", () => { setLog(k, h.id, 0); closePop(); });
  d.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") save1(); else if (e.key === "Escape") closePop(); });
  document.body.append(d); pop = d;
  const r = cell.getBoundingClientRect(), w = d.offsetWidth, ht = d.offsetHeight;
  d.style.left = `${clampLeft(r.left - w / 2 + r.width / 2, w)}px`; d.style.top = `${r.bottom + ht + 12 > innerHeight ? Math.max(8, r.top - ht - 8) : r.bottom + 8}px`;
  setTimeout(() => { document.addEventListener("pointerdown", outside, true); inp.focus(); inp.select(); }, 0);
}
function tick(cell) {
  const h = state.habits.find((x) => x.id === cell.dataset.id), k = cell.dataset.day; if (!h || k > dayKey()) return;
  const need = dayNeed(h); setLog(k, h.id, logOf(k, h.id) >= need ? 0 : need);
}

/* ---- window ---- */
const sync = () => { if (railBtn) { railBtn.setAttribute("aria-pressed", String(isOpen())); railBtn.setAttribute("aria-expanded", String(isOpen())); } };
export function openTracker() {
  OTHERS.forEach((s) => { const e = $(s); if (e && !e.hidden) e.hidden = true; });
  const gear = $("#gear"); if (gear) gear.setAttribute("aria-expanded", "false");
  win.hidden = false; ref = new Date(); sync(); render();
}
export function closeTracker() { if (win.hidden) return; win.hidden = true; closePop(); sync(); }
const toggle = () => (isOpen() ? closeTracker() : openTracker());

export function init() {
  win = $("#htwin"); body = $("#htBody"); summary = $("#htSummary"); titleEl = $("#htTitle"); launchSub = $("#manageTrackerSub");
  if (!state.habitLog) state.habitLog = {};
  const mt = $("#manageTracker"); if (mt) mt.addEventListener("click", openTracker);
  subscribe("habits-changed", () => render());
  $("#htClose").addEventListener("click", closeTracker);
  win.querySelector(".htSeg").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { view = b.dataset.v === "month" ? "month" : "week"; render(); } });
  win.querySelector(".hwNav").addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return; const n = Number(b.dataset.d);
    if (!n) ref = new Date(); else if (view === "week") ref = addDays(wkStart(ref), 7 * n); else ref = new Date(ref.getFullYear(), ref.getMonth() + n, 1);
    render();
  });
  body.addEventListener("pointerdown", (e) => {
    const c = e.pointerType === "touch" ? e.target.closest(".htCell") : null; pressed = false; clearTimeout(pressT);
    if (c && !c.disabled) pressT = setTimeout(() => { pressed = true; if (navigator.vibrate) navigator.vibrate(12); minutesPop(c); }, 450);
  });
  ["pointerup", "pointercancel", "pointermove"].forEach((t) => body.addEventListener(t, () => clearTimeout(pressT)));
  body.addEventListener("click", (e) => { const c = e.target.closest(".htCell"); if (pressed) { pressed = false; return; } if (c && !c.disabled && e.detail < 2) tick(c); });
  body.addEventListener("dblclick", (e) => { const c = e.target.closest(".htCell"); if (c && !c.disabled) { closePop(); minutesPop(c); } });
  body.addEventListener("contextmenu", (e) => { const c = e.target.closest(".htCell"); if (c && !c.disabled) { e.preventDefault(); minutesPop(c); } });
  const mo = new MutationObserver(() => { if (isOpen() && OTHERS.some((s) => { const e = $(s); return e && !e.hidden; })) closeTracker(); });
  OTHERS.forEach((s) => { const e = $(s); if (e) mo.observe(e, { attributes: true, attributeFilter: ["hidden"] }); });
  closeOnEscapeKey(() => isOpen() && !pop, closeTracker);
  subscribe("events", render);
  render(); sync();
  setInterval(() => { if (isOpen() && !pop) render(); }, 5000);   // sync, undo and other tabs
}
