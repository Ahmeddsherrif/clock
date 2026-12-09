/**
 * Planning from the calendar: a day you schedule on becomes a planned day, and a day can take a template or be reset.
 * No view state: callers pass what is needed to redraw ({ render, itemsFor }).
 */
import { dayKey, dateFromKey } from "../domain/time.js";
import { instantiateDay, tplName, dayMisaligned, daySnap, applyDaySnap } from "./day-instances.js";
import { tplForDate } from "../schedule/day-view.js";
import { todayKey } from "../domain/time.js";
import { save } from "../sync/persistence.js";
import { refreshUI } from "../settings/refresh-ui.js";
import { eventsChanged } from "../store/events.js";
import { pushUndo } from "../components/undo-bar.js";
import { confirmDialog } from "../components/confirm-dialog.js";
import { state } from "../store/data.js";

export const isFuture = (d) => dayKey(d) >= todayKey();
/** a day you schedule on becomes a planned day: it gets its template's events (once), the same as planning it in Plan mode */
export function ensurePlanned(key) {
  const d = dateFromKey(key);
  if (!isFuture(d) || state.plan.days[key]) return;
  instantiateDay(key, tplForDate(d)); save();
}
export function restoreDaySnap(sn, render) {
  applyDaySnap(sn);
  save(); eventsChanged(); refreshUI(); render();
}
/** a new or moved event takes a date: it belongs to that day, which becomes a planned day */
export function placeEventOnDay(l, day) { l.tpl = ""; l.date = day; ensurePlanned(day); eventsChanged(); }
/** the plan of one day other than today: a template, "none" (blank) or "" (follow the plan) */
export function setDayPlan(key, value) { if (value) state.plan.dates[key] = value; else delete state.plan.dates[key]; }
export function layTemplate(key, tplId) {
  state.places = (state.places || []).filter((x) => x.date !== key);
  state.labels = state.labels.filter((l) => l.tpl || l.date !== key);
  state.plan.dates[key] = tplId || "none";
  instantiateDay(key, tplId || "");
}
/** pick a template for one day: wipe the day (its own places + dated events), then lay the template on it; later additions stay on the day, never in the template */
export async function applyDayTemplate({ itemsFor, render }, key, tplId, date) {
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
  pushUndo(tplId ? `Day reset to ${tplName(tplId)}` : "Day cleared", () => restoreDaySnap(sn, render));
}
/** back to the template the day was on (its pick, else the weekday's template) */
export async function resetDay({ render }, key, date) {
  const isToday = key === todayKey(), nm = isToday ? "today" : "this day";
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
  pushUndo(want ? `Day reset to ${tplName(want)}` : "Day cleared", () => restoreDaySnap(sn, render));
}
