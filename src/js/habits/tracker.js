/**
 * Habit tracker: what you actually did. A grid of habits by day (a week, or a whole month). Click a day to tick it, double-click
 * (or right-click) to log your own minutes. A day counts for a habit once it holds the habit's daily time; a weekly goal needs that
 * many different days (see habits.js). Each habit also shows its streak of weeks in a row with the goal met.
 * Saved as state.habitLog { dayKey: { habitId: minutes } }.
 */
import { state } from "../store/data.js";
import { subscribe } from "../store/bus.js";
import { save } from "../sync/persistence.js";
import { dayKey, dateFromKey } from "../domain/time.js";
import { $ } from "../core/constants.js";
import { toast } from "../components/toast.js";
import { analyse, dayNeed, needDays, hm, wkStart, weekKeys, placed, sum, catColor, activeHabits } from "./habits.js";

let win, body, summary, titleEl, railBtn, launchSub, view = "week", ref = new Date(), pop = null, lastHit = "", pressT = 0, pressed = false;
const isOpen = () => !!win && !win.hidden;
const OTHERS = ["#lwin", "#twin", "#wwin", "#pwin", "#panel", "#hwin"];
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const logOf = (k, id) => (state.habitLog && state.habitLog[k] && state.habitLog[k][id]) || 0;
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function setLog(k, id, min) {
  lastHit = k + "|" + id;
  if (!state.habitLog) state.habitLog = {};
  const L = state.habitLog, m = Math.max(0, Math.min(1440, Math.round(Number(min) || 0)));
  if (m > 0) (L[k] || (L[k] = {}))[id] = m;
  else if (L[k]) { delete L[k][id]; if (!Object.keys(L[k]).length) delete L[k]; }
  save(); render();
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
  [[view === "week" ? "Goals met" : "Routines", view === "week" ? `${metWeek}/${habits.length}` : String(habits.length)], ["Days done", String(doneDays)], ["Best streak", best ? `${best} wk` : "–"]].forEach(([l, v]) => { const t = el("div", "htTile"); t.append(el("small", "", l), el("b", "", v)); win.querySelector("#htTiles").append(t); });
  summary.textContent = habits.length ? (view === "week" ? `${metWeek} of ${habits.length} goals met this week` : `${doneDays} routine days this month`) : "No routines yet";
  const keep = body.scrollTop; body.textContent = "";
  if (!habits.length) { const p = el("div", "htEmpty"); p.append(el("b", "", "No routines yet"), el("p", "", "In Design mode, add a routine under Routines or an event to a day, and it shows up here, ready to tick off.")); body.append(p); return; }
  const grid = el("div", "htGrid " + view); grid.style.setProperty("--n", String(keys.length));
  const head = el("div", "htRow htHead"); head.append(el("span", "htName"));
  keys.forEach((k) => { const d = dateFromKey(k), c = el("span", "htDay" + (k === dayKey() ? " today" : ""), view === "week" ? NAMES[d.getDay()] : String(d.getDate())); if (view === "week") c.append(el("i", "", String(d.getDate()))); head.append(c); });
  head.append(el("span", "htRes", view === "week" ? "Goal" : "Days")); grid.append(head);
  const groups = [...state.categories.map((c) => ({ id: c.id, name: c.name })), { id: "", name: "No category" }];
  groups.forEach((g) => {
    const rs = rows.filter((r) => (state.categories.some((c) => c.id === r.h.cat) ? r.h.cat : "") === g.id); if (!rs.length) return;
    const gh = el("div", "htCat"); gh.style.setProperty("--g", catColor(g.id)); gh.append(el("i"), el("b", "", g.name), el("small", "", String(rs.length))); grid.append(gh);
    rs.forEach(({ h, mins, a }) => {
      const r = el("div", "htRow"); r.style.setProperty("--g", catColor(h.cat));
      const nm = el("span", "htName"); nm.append(el("em", "", h.icon || "✨"), el("b", "", h.name));
      if (view === "week") nm.append(el("small", "", `${hm(dayNeed(h))} × ${needDays(h)} day${needDays(h) === 1 ? "" : "s"}`));
      r.append(nm);
      keys.forEach((k, i) => {
        const st = cellState(h, k), c = el("button", "htCell " + st + (k === dayKey() ? " today" : "")); c.type = "button"; c.dataset.day = k; c.dataset.id = h.id;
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
      const res = el("span", "htRes" + (a && a.met ? " met" : ""));
      if (view === "week") { res.append(el("b", "", `${a.qual}/${a.nd}`)); const bar = el("i", "htMeter"); bar.style.setProperty("--p", String(Math.min(100, Math.round((a.qual / a.nd) * 100)))); res.append(bar); const s = streak(h); if (s) res.append(el("small", "", `🔥 ${s}w`)); res.title = `${a.qual} of ${a.nd} days done${s ? ` · ${s} week${s === 1 ? "" : "s"} in a row` : ""}`; }
      else res.append(el("b", "", String(mins.filter((m) => m >= dayNeed(h)).length)));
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
  const need = dayNeed(h), cur = logOf(k, h.id), d = el("div", "htPop");
  d.innerHTML = `<b></b><small></small><div class="htPopRow"><input type="number" min="0" max="1440" step="5" aria-label="Minutes done"><span>min</span></div><div class="htPopQ"></div><div class="htPopBtns"><button type="button" class="btn htClear">Clear</button><button type="button" class="btn pri htSave">Save</button></div>`;
  d.querySelector("b").textContent = h.name; d.querySelector("small").textContent = `${new Intl.DateTimeFormat(undefined, { weekday: "long", month: "short", day: "numeric" }).format(dateFromKey(k))} · counts from ${hm(need)}`;
  const inp = d.querySelector("input"); inp.value = cur || need;
  [[need, "Full day"], [Math.max(5, Math.round(need / 2 / 5) * 5), "Half"], [10, "10m"], [30, "30m"]].forEach(([v, t]) => { const b = el("button", "htQ", t); b.type = "button"; b.addEventListener("click", () => { inp.value = v; }); d.querySelector(".htPopQ").append(b); });
  const save1 = () => { setLog(k, h.id, inp.value); closePop(); };
  d.querySelector(".htSave").addEventListener("click", save1); d.querySelector(".htClear").addEventListener("click", () => { setLog(k, h.id, 0); closePop(); });
  d.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") save1(); else if (e.key === "Escape") closePop(); });
  document.body.append(d); pop = d;
  const r = cell.getBoundingClientRect(), w = d.offsetWidth, ht = d.offsetHeight;
  d.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, r.left - w / 2 + r.width / 2))}px`; d.style.top = `${r.bottom + ht + 12 > innerHeight ? Math.max(8, r.top - ht - 8) : r.bottom + 8}px`;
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
  document.addEventListener("habits-changed", () => render());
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
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && isOpen() && !pop) closeTracker(); });
  subscribe("events", render);
  render(); sync();
  setInterval(() => { if (isOpen() && !pop) render(); }, 5000);   // sync, undo and other tabs
}
