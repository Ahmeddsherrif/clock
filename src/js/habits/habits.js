/**
 * Every event made inside a template (Design) is a habit; an event made on a day (Today) is not.
 * state.habits keeps one record per habit (for the tracker); a habit is active while some template still holds an event of it.
 * Events of a habit carry `habit` = its id. A record no template uses is kept (with its history) but shown nowhere.
 */
import { state } from "../store/data.js";
import { subscribe } from "../store/bus.js";
import { eventsChanged } from "../store/events.js";
import { save } from "../sync/persistence.js";
import { uid } from "../core/constants.js";
import { dayKey } from "../domain/time.js";
import { templateForDate } from "../domain/templates.js";

export const catColor = (id) => { const c = state.categories.find((k) => k.id === id); return c ? c.color : state.uncategorizedColor; };
export const templateEventOf = (id) => state.labels.find((l) => l.tpl && l.habit === id);
export const activeHabits = () => (state.habits || []).filter((h) => templateEventOf(h.id));

/* ---------------------------------- numbers ---------------------------------- */
const clampN = (v, a, b, d) => { v = Math.round(Number(v)); return Number.isFinite(v) ? Math.max(a, Math.min(b, v)) : d; };
/* "3 times a week, 1 hour" = at least 1 hour on each of 3 DIFFERENT days. Extra time on one day never makes up for another day.
   A day counts once it holds `dayNeed` minutes; the week needs `needDays` such days. ("Every day" = 7 days.) */
export const needDays = (h) => (h.per === "day" ? 7 : Math.min(7, h.times));
export const dayNeed = (h) => (h.per === "day" ? h.times * h.minutes : h.minutes);
export const weekMinutes = (h) => needDays(h) * dayNeed(h);
/** `mins` = minutes on each of the 7 days. The best `needDays` days count, each capped at `dayNeed`. */
export function analyse(h, mins) {
  const need = dayNeed(h), nd = needDays(h), target = nd * need;
  const credit = mins.slice().sort((a, b) => b - a).slice(0, nd).reduce((a, m) => a + Math.min(m, need), 0), total = mins.reduce((a, m) => a + m, 0);
  const full = mins.map((m) => m >= need), qual = full.filter(Boolean).length;
  return { need, nd, target, credit, total, extra: total - credit, left: target - credit, qual, full, part: mins.map((m) => m > 0 && m < need), met: qual >= nd };
}
export const hm = (m) => { m = Math.max(0, Math.round(m)); const h = Math.floor(m / 60), r = m % 60; return h ? (r ? `${h}h ${r}m` : `${h}h`) : `${r}m`; };
export const wkStart = (d) => { const ws = Number(state.display.weekStart) || 0, x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() - ((x.getDay() - ws + 7) % 7)); return x; };
export const weekKeys = (d) => { const s = wkStart(d); return Array.from({ length: 7 }, (_, i) => dayKey(new Date(s.getFullYear(), s.getMonth(), s.getDate() + i))); };
export const placed = (h, keys) => state.labels.filter((l) => !l.tpl && l.habit === h.id && keys.includes(l.date));
export const sum = (ls) => ls.reduce((a, l) => a + (l.alarm ? 0 : l.durationMinutes || 0), 0);
const clampMin = (l) => Math.max(5, Math.min(720, Math.round(l.alarm ? 5 : l.durationMinutes || 30)));
/** the id for an event being marked as a habit: the habit of the same name if there is one, else a new one */
export function habitIdFor(name, except = "") {
  const n = String(name || "Routine").trim().slice(0, 40) || "Routine";
  let h = state.habits.find((x) => x.id !== except && x.name.toLowerCase() === n.toLowerCase());
  if (!h) {
    if (state.habits.length >= 500) { const i = state.habits.findIndex((x) => !templateEventOf(x.id)); if (i >= 0) state.habits.splice(i, 1); }
    h = { id: uid(), name: n, cat: "", icon: "", paused: false, at: "", times: 7, per: "week", minutes: 30 };
    state.habits.push(h);
  }
  h.paused = false;
  return h.id;
}

let sig = "";
/** keep the records, and the days already made from a template (today on), in step with the template events */
function syncHabits() {
  if (!Array.isArray(state.habits)) state.habits = [];
  const today = dayKey(), week = weekKeys(new Date());
  let dirty = false;
  const key = (l) => String(l.name || "Routine").trim().slice(0, 40).toLowerCase();
  const templated = state.labels.filter((t) => t.tpl);
  templated.forEach((t) => {   // all of them are habits, one per name
    if (!t.habit || !state.habits.some((x) => x.id === t.habit)) { t.habit = habitIdFor(t.name); dirty = true; return; }
    const first = templateEventOf(t.habit);
    if (first !== t && key(first) !== key(t)) { t.habit = habitIdFor(t.name, t.habit); dirty = true; }
  });
  templated.forEach((t) => {
    state.labels.forEach((l) => {
      if (!l.tpl && l.from === t.tpl && l.date >= today && l.id.startsWith(t.id + "_") && (l.habit || "") !== (t.habit || "")) { l.habit = t.habit || ""; dirty = true; }
    });
  });
  const active = new Set(activeHabits().map((x) => x.id));
  state.labels.forEach((l) => { if (!l.tpl && !l.from && l.habit && l.date >= today && !active.has(l.habit)) { l.habit = ""; dirty = true; } });
  activeHabits().forEach((h) => {
    const t = templateEventOf(h.id);
    // the goal: as many days a week as the planner gives a template holding this habit (every day if it is not planned yet)
    const days = week.filter((k) => { const tpl = templateForDate(state, new Date(k + "T12:00:00")); return tpl && state.labels.some((l) => l.tpl === tpl && l.habit === h.id); }).length;
    const q = (state.quotas || []).find((x) => x.id === t.quota);   // made from a weekly pool: the pool's numbers are the goal
    const next = { name: String(t.name || "Routine").slice(0, 40), cat: t.cat || "", at: t.time || "", minutes: q ? q.minutes : clampMin(t), times: q ? q.times : days || 7, per: "week", paused: false };
    if (Object.keys(next).some((k) => h[k] !== next[k])) { Object.assign(h, next); dirty = true; }
  });
  if (dirty) save();
  const now = JSON.stringify(activeHabits().map((h) => [h.id, h.name, h.cat, h.minutes, h.at]));
  if (now !== sig || dirty) { sig = now; document.dispatchEvent(new CustomEvent("habits-changed")); }
  return dirty;
}

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  subscribe("events", syncHabits);   // before the dial subscribes, so its pills are drawn with the right icon
}
/** once everything is up */
export function start() { if (syncHabits()) eventsChanged(); }
