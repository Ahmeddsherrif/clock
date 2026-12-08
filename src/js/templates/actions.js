import { dayKey } from "../domain/time.js";
import { uid, $ } from "../core/constants.js";
import { save } from "../sync/persistence.js";
import { peekStart as peekStartDay, peekEnd, isPeeking } from "./day-instances.js";
import { tplForDate, editingTpl, setEditingTpl, setScrubMin, setScrubDirty } from "../schedule/day-view.js";
import { pushUndo } from "../components/undo-bar.js";
import { panel, gear } from "../settings/panel-elements.js";
import { refreshUI } from "../settings/refresh-ui.js";
import { twin, closeToolWins, openTplWin, openWeekWin, closeTplWin, closeWeekWin, setWeekTab } from "../windows/window-state.js";
import { toast } from "../components/toast.js";
import { confirmDialog } from "../components/confirm-dialog.js";
import {
  todaySnap, dayIsCustom, instantiateDay, redrawToday, tplName, restoreSnap, sigOf, dayCopies, tplToday, wkDefault,
  wkNewName, ensureDay, tplNewName,
} from "./day-instances.js";
import { dayStatus, renderTemplates, setTplDeleting } from "./manager-views.js";
import { planChanged, newWeekPlan } from "./week-planner.js";
import { state } from "../store/data.js";
import { clockEl } from "../dial/face.js";

// what was added to a day by hand: its own events and its own places (the template's stay in the template)
function wipeOwn(key) {
  state.labels = state.labels.filter((l) => !(!l.tpl && !l.from && l.date === key));
  if (state.places) state.places = state.places.filter((x) => x.date !== key);
}
// Pick today's template: today's copy is rebuilt from it (events you added yourself stay). Undo brings the old day back.
function peekStart() {
  if (isPeeking()) return;
  document.documentElement.style.setProperty("--peekSize", clockEl.getBoundingClientRect().width + "px");   // the clock keeps today's size while the template is shown
  const st = dayStatus(); peekStartDay(st.key, new Date());
}
export async function pickToday(value) {
  if (dayIsCustom(dayKey(new Date()))) {
    const go = await confirmDialog({
      title: "Apply this day?",
      body: "Today has custom changes. Applying a day replaces today's edited events with the day's. A day becomes custom as soon as you change anything in it. You can undo this right after.",
      ok: "Apply day",
    });
    if (!go) { renderTemplates(); return; }
  }
  const snap = todaySnap(), key = dayKey(new Date());
  wipeOwn(key);   // the day takes the template as it is: its own events and places go, the template's places show through
  if (value) state.plan.dates[key] = value; else delete state.plan.dates[key];
  const want = tplForDate(new Date());
  instantiateDay(key, want);
  save(); refreshUI(); redrawToday();
  pushUndo(want ? `Today now uses ${tplName(want)}` : "Today uses no day", () => { restoreSnap(snap); save(); refreshUI(); });
}
async function resetToday() {
  const go = await confirmDialog({
    title: "Reset today?",
    body: "Today goes back exactly to its day. Your custom changes are cleared: edited events, events you added, and today's places. A day becomes custom as soon as you change anything in it. You can undo this right after.",
    ok: "Reset today",
  });
  if (!go) return;
  const snap = todaySnap(), key = dayKey(new Date()), want = tplForDate(new Date());
  // back to exactly the template: also drop what was added to today by hand (undo brings it back)
  wipeOwn(key);
  instantiateDay(key, want);
  save(); refreshUI(); redrawToday();
  pushUndo(want ? `Today reset to ${tplName(want)}` : "Today reset", () => { restoreSnap(snap); save(); refreshUI(); });
}
// what a day holds beyond the template: its copy, plus one-off events dated today
const dayAsEvents = () => state.labels.filter((l) => !l.tpl && l.date === dayKey() && true);
function templateFrom(events, t) {
  const copies = events.slice(0, 24).map((l) => Object.assign({}, l, { id: uid(), tpl: t.id, from: "", date: dayKey() }));
  state.labels.push(...copies);
}
function saveTodayAsTemplate() {
  if (state.templates.length >= 12) return toast("12 days is the max");
  const base = tplName(dayStatus().used) || "Day";
  const t = { id: uid(), name: `${base} (from today)`.slice(0, 40), color: "#7b9cff" };
  state.templates.push(t);
  templateFrom(dayAsEvents(), t);
  save(); renderTemplates();
  toast(`Saved as "${t.name}"`);
}
function updateTemplateFromToday() {
  const st = dayStatus(), t = state.templates.find((x) => x.id === st.used);
  if (!t) return;
  const snap = { labels: state.labels.slice() };
  state.labels = state.labels.filter((l) => l.tpl !== t.id);
  templateFrom(dayAsEvents(), t);
  if (state.plan.days[st.key]) state.plan.days[st.key].sig = sigOf(dayCopies(st.key));
  save(); renderTemplates();
  pushUndo(`"${t.name}" updated from today`, () => { state.labels = snap.labels; save(); renderTemplates(); });
}

let tplReturn = false; // designing was started from the Manage templates window: come back to it afterwards
/* before a template is edited, every custom day that uses it keeps its own copy of the template's places, so the edit cannot reach it */
function freezeCustomDays(id) {
  const tp = (state.places || []).filter((p) => p.tpl === id);
  if (!tp.length) return;
  const keys = new Set([...Object.keys(state.plan.days), dayKey(new Date())]);
  keys.forEach((key) => {
    const [y, m, d] = key.split("-").map(Number);
    if (tplForDate(new Date(y, m - 1, d)) !== id || !dayIsCustom(key)) return;
    tp.forEach((p) => state.places.push({ id: uid(), name: p.name, icon: p.icon || "", color: p.color, enabled: p.enabled !== false, tpl: "", date: key, start: p.start, end: p.end }));
    state.plan.dates[key] = "none";   // the day now owns its places; the template no longer shows through
  });
}
/* The hidden default: Design always has a blank template to draw on, even with none of your own. It is not in state.templates,
   so no list shows it. Put something on it and it becomes a real template (keepBlankTpl), so nothing drawn is lost. */
export const startBlankTpl = () => startEditTpl(uid(), true);
export function keepBlankTpl() {
  const id = editingTpl;
  if (!id || state.templates.some((t) => t.id === id)) return false;
  if (![state.labels, state.places || [], state.cards].some((list) => list.some((x) => x.tpl === id))) return false;
  state.templates.push({ id, name: "New day", repeatDays: [], color: "#7b9cff" });
  save();
  return true;
}
export function startEditTpl(id, blank = false) {
  if (!blank && !state.templates.some((t) => t.id === id)) return;
  tplReturn = !twin.hidden;
  freezeCustomDays(id);
  setEditingTpl(id);
  setScrubMin(0); setScrubDirty(true);   // the clock waits on midnight to be moved
  closeToolWins();
  if (!panel.hidden) gear.click();   // close the settings so the clock is in view
  refreshUI();
  if (!blank) toast(`Designing "${tplName(id)}": add and move events as usual`);
}
export function stopEditTpl() {
  if (!editingTpl) return;
  keepBlankTpl();
  const real = state.templates.some((t) => t.id === editingTpl);
  setEditingTpl("");
  ensureDay();   // an untouched today picks up what was just designed
  save();
  refreshUI();
  if (real) toast("Day saved");
  if (tplReturn) { tplReturn = false; openTplWin(); }
}
function createTpl() {
  if (state.templates.length >= 12) return toast("12 days is the max");
  const t = { id: uid(), name: tplNewName.value.trim().slice(0, 40) || `Day ${state.templates.length + 1}`, color: "#7b9cff" };
  state.templates.push(t);
  tplNewName.value = "";
  save();
  startEditTpl(t.id);
}
export function copyTpl(id) {
  const src = state.templates.find((t) => t.id === id);
  if (!src) return;
  if (state.templates.length >= 12) return toast("12 days is the max");
  const t = { id: uid(), name: `${src.name} copy`.slice(0, 100), color: "#7b9cff" };
  state.templates.push(t);
  state.labels.filter((l) => l.tpl === id).forEach((l) => state.labels.push(Object.assign({}, l, { id: uid(), tpl: t.id, quota: "", minMinutes: 0 })));   // a copy never uses up a weekly pool
  state.cards.filter((k) => k.tpl === id).forEach((k) => state.cards.push(Object.assign({}, k, { id: uid(), tpl: t.id })));
  save(); renderTemplates();
  toast(`Copied to "${t.name}"`);
}
export function deleteTpl(id) {
  setTplDeleting("");
  if (editingTpl === id) setEditingTpl("");
  state.templates = state.templates.filter((t) => t.id !== id);
  state.cards = state.cards.filter((k) => k.tpl !== id);
  state.labels = state.labels.filter((l) => l.tpl !== id);   // days already built from it keep their own copies
  if (state.places) state.places = state.places.filter((x) => x.tpl !== id);   // left behind, they would apply to every day
  if (state.plan.fallback === id) state.plan.fallback = "";
  state.plan.weekdays = state.plan.weekdays.map((v) => (v === id ? "" : v));
  state.weekPlans.forEach((w) => { w.days = w.days.map((v) => (v === id ? "" : v)); });
  for (const k of Object.keys(state.plan.dates)) if (state.plan.dates[k] === id) delete state.plan.dates[k];
  ensureDay();
  save(); refreshUI();
}

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  tplToday.addEventListener("change", () => pickToday(tplToday.value));
  $("#tplResetBtn").addEventListener("click", resetToday);
  $("#tplSaveBtn").addEventListener("click", saveTodayAsTemplate);
  $("#tplUpdateBtn").addEventListener("click", updateTemplateFromToday);
  wkDefault.addEventListener("change", () => { state.plan.defaultWeek = wkDefault.value; planChanged(); });
  $("#wkNew").addEventListener("click", newWeekPlan);
  wkNewName.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); newWeekPlan(); } });
  $("#tplNew").addEventListener("click", createTpl);
  tplNewName.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); createTpl(); } });
  $("#tplDone").addEventListener("click", stopEditTpl);
  // places and unscheduled cards do not announce themselves as events do: look again after each action
  ["pointerup", "keyup"].forEach((type) => document.addEventListener(type, () => setTimeout(() => { if (keepBlankTpl()) renderTemplates(); }), true));
  $("#manageTemplates")?.addEventListener("click", openTplWin);
  $("#openWeekPlanner")?.addEventListener("click", openWeekWin);
  $("#plannerBtn").addEventListener("click", openWeekWin);
  $("#twClose").addEventListener("click", closeTplWin);
  $("#wwClose").addEventListener("click", closeWeekWin);
  $("#wwTabPlanner").addEventListener("click", () => { setWeekTab("planner"); renderTemplates(); });
  $("#wwTabPlans").addEventListener("click", () => { setWeekTab("plans"); renderTemplates(); });
}
