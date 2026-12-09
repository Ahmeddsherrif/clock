import { eventsChanged } from "../store/events.js";
import { dayKey, dateFromKey } from "../domain/time.js";
import { WEEK_START } from "../domain/templates.js";
import { $ } from "../core/constants.js";
import { save } from "../sync/persistence.js";
import { editingTpl, tplForDate } from "../schedule/day-view.js";
import { buildFace } from "../dial/build-face.js";
import { buildAgenda } from "../sidebar/agenda-list.js";
import { renderLabelList } from "../windows/events-list.js";
import { renderTemplates } from "./manager-views.js";
import { state } from "../store/data.js";
import { setPeeking } from "../sync/persistence.js";

export let tplToday;
export let tplListEl, tplNewName, tplBar, tplBarPick;
export let scrubTimeEl, scrubResetBtn;
export let wkListEl, wkNewName, wkDefault, plannerEl;
export const DAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export let WEEK_ORDER;
export const tplName = (id) => { const t = state.templates.find((x) => x.id === id); return t ? t.name : ""; };
export const wkName = (id) => { const w = state.weekPlans.find((x) => x.id === id); return w ? w.name : ""; };
export function fillSelect(sel, options, value) {
  const sig = JSON.stringify(options);
  if (sel._sig !== sig) { sel._sig = sig; sel.replaceChildren(...options.map(([v, t]) => new Option(t, v))); }
  sel.value = value;   // always: the custom dropdown must redraw its label even when the value did not change
}
const TPL_FIELDS = ["name", "time", "allDay", "alarm", "durationMinutes", "durationDays", "color", "cat", "sound", "reminder", "windowMin", "chime"];
export const sigOf = (list) => list.map((l) => JSON.stringify([...TPL_FIELDS.map((f) => l[f]), ...(l.urg || l.imp ? [!!l.urg, !!l.imp] : [])])).sort().join("|");
const tplSig = (id) => sigOf(state.labels.filter((l) => l.tpl === id));
const isDayCopy = (l, key) => !!l.from && !l.tpl && l.date === key;
export const dayCopies = (key) => state.labels.filter((l) => isDayCopy(l, key));
export const dayModified = (key) => { const r = state.plan.days[key]; return !!r && sigOf(dayCopies(key)) !== r.sig; };

/** a day is Custom once it has its own places, its own events (not copies of the template's) or edited template copies: templates never overwrite it */
export const dayIsCustom = (key) => (state.places || []).some((x) => x.date === key) || state.labels.some((l) => !l.tpl && !l.from && l.date === key) || dayModified(key);

/** the one "*" rule (yellow): the day differs from its template - edited on the day's side, or the plan / the template itself moved on since the day was laid down */
export function dayMisaligned(key, date) {
  if (dayIsCustom(key)) return true;
  const rec = state.plan.days[key]; if (!rec) return false;
  const want = tplForDate(date || dateFromKey(key));
  return rec.tpl !== want || (!!want && tplSig(want) !== rec.sig);
}

// give one day its own copy of a template's events (replacing the day's earlier copy; events you added to the day yourself stay)
export function instantiateDay(key, tplId) {
  state.labels = state.labels.filter((l) => !isDayCopy(l, key));
  const stamp = key.replace(/-/g, "");
  const copies = (tplId ? state.labels.filter((l) => l.tpl === tplId) : [])
    .map((l) => Object.assign({}, l, { id: `${l.id}_${stamp}`, tpl: "", from: tplId, date: key }));
  state.labels.push(...copies);
  // what the template left unscheduled carries over to Today's Unscheduled list (once per day)
  state.cards = state.cards.filter((k) => !(k.from && !k.tpl && k.date === key));
  if (tplId) state.cards.push(...state.cards.filter((k) => k.tpl === tplId).map((k) => Object.assign({}, k, { id: `${k.id}_${stamp}`, tpl: "", from: tplId, date: key, pos: null })));
  state.plan.days[key] = { tpl: tplId || "", sig: sigOf(copies) };
}
// Called on load, at midnight and after any plan change. A day nobody has touched follows its template (and the plan);
// a day that has been edited is never overwritten here, only by an explicit reset.
export function ensureDay(date = new Date()) {
  if (editingTpl) return false;
  const key = dayKey(date), want = tplForDate(date), rec = state.plan.days[key];
  let changed = false;
  if (!rec || (!dayIsCustom(key) && (rec.tpl !== want || (want && tplSig(want) !== rec.sig)))) { instantiateDay(key, want); changed = true; }
  const oldest = dayKey(new Date(date.getTime() - 2 * 86400000));
  for (const k of Object.keys(state.plan.days)) if (k < oldest) { delete state.plan.days[k]; changed = true; }
  const n = state.labels.length;
  state.labels = state.labels.filter((l) => !(l.from && !l.tpl && l.date < oldest));
  return changed || n !== state.labels.length;
}
/* One snapshot for every undo of a day: the labels, places and the plan of the given days (no days = the whole plan). */
export const daySnap = (...keys) => {
  const all = !keys.length, ks = all ? [...new Set([...Object.keys(state.plan.days), ...Object.keys(state.plan.dates)])] : keys;
  return { all, places: (state.places || []).slice(), labels: state.labels.slice(), dates: ks.map((k) => [k, state.plan.dates[k]]), days: ks.map((k) => [k, state.plan.days[k] && JSON.parse(JSON.stringify(state.plan.days[k]))]) };
};
export function applyDaySnap(sn) {
  state.places = sn.places; state.labels = sn.labels;
  if (sn.all) { state.plan.dates = {}; state.plan.days = {}; }
  sn.dates.forEach(([k, v]) => { if (v === undefined) delete state.plan.dates[k]; else state.plan.dates[k] = v; });
  sn.days.forEach(([k, v]) => { if (v === undefined) delete state.plan.days[k]; else state.plan.days[k] = v; });
}
export const todaySnap = () => daySnap();
export const restoreSnap = (snap) => { applyDaySnap(snap); eventsChanged(); renderTemplates(); };
export function redrawToday() { eventsChanged(); renderTemplates(); }

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  /* ------------------------------------------------------------------ *
   *  day templates: design days once (a separate job), plan them by week, and every real day gets its own copy
   * ------------------------------------------------------------------ */
  tplToday = $("#tplToday");
  tplListEl = $("#tplList");
  tplNewName = $("#tplNewName");
  tplBar = $("#tplBar");
  tplBarPick = $("#tplBarPick");
  scrubTimeEl = $("#tplScrubTime");
  scrubResetBtn = $("#tplScrubReset");
  wkListEl = $("#wkList");
  wkNewName = $("#wkNewName");
  wkDefault = $("#wkDefault");
  plannerEl = $("#tplPlanner");
  WEEK_ORDER = [0, 1, 2, 3, 4, 5, 6].map((i) => (WEEK_START + i) % 7);
}

/** hold-to-compare: a day shows its plain template (nothing is saved); peekEnd puts the day back exactly as it was */
let peekSnap = null;
export const isPeeking = () => !!peekSnap;
export function peekStart(key, date, redraw) {
  if (peekSnap) return;
  const want = tplForDate(date), stamp = key.replace(/-/g, "");
  peekSnap = { labels: state.labels, places: state.places, redraw };
  const copies = (want ? state.labels.filter((l) => l.tpl === want) : []).map((l) => Object.assign({}, l, { id: `${l.id}_${stamp}`, tpl: "", from: want, date: key }));
  setPeeking(true);
  state.labels = state.labels.filter((l) => !(l.date === key && !l.tpl)).concat(copies);
  state.places = (state.places || []).filter((x) => x.date !== key);
  document.body.classList.add("peeking"); eventsChanged(); renderTemplates(); if (redraw) redraw();
}
export function peekEnd() {
  if (!peekSnap) return;
  const { labels, places, redraw } = peekSnap; peekSnap = null;
  state.labels = labels; state.places = places;
  setPeeking(false); document.body.classList.remove("peeking"); eventsChanged(); renderTemplates(); if (redraw) redraw();
}
