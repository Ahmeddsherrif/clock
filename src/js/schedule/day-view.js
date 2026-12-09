import { catHidden, filteredOut } from "./filters.js";
import { eventStartsOn } from "../domain/events.js";
import { dayKey } from "../domain/time.js";
import { templateForDate } from "../domain/templates.js";
import { state } from "../store/data.js";

/* Day templates. A template is designed on its own: its events are labels carrying tpl = its id, and they never show on the clock
   except while that template is being designed (editingTpl). A real day gets its OWN copy of its template's events (ordinary
   once-events dated that day, marked from = the template), so editing the day never touches the template, and the day can be
   reset to it again. Which template a day uses: that day's own pick, else its week's plan (or the default week), else none. */
export let editingTpl = "";
/* While a template is being designed the clock can travel through the day: drag the hour hand (or use the arrow keys)
   to see how every event looks at that time (past, happening now, upcoming). It rests on midnight until it is moved,
   turns freely round the day (past midnight it simply carries on), and exists only while designing: a real day always follows the real time. */
export let scrubMin = 0, scrubDirty = false, scrubDrag = null;
export const previewing = () => !!editingTpl;
/* The day the home lists show. Normally today; the calendar points it at the day it is looking at, so the sidebar (which is the home
   panel) lists THAT day's events and places, and "+" adds to it. Every list and form already asks clockNow(), so nothing else changes. */
let viewDay = null;
export const setViewDay = (date) => { viewDay = date ? new Date(date.getFullYear(), date.getMonth(), date.getDate()) : null; };
export const viewedDay = () => viewDay;
export const clockNow = () => {
  if (!editingTpl && viewDay) { const n = new Date(); return new Date(viewDay.getFullYear(), viewDay.getMonth(), viewDay.getDate(), n.getHours(), n.getMinutes(), n.getSeconds()); }
  if (!editingTpl) return new Date();
  const d = new Date();
  d.setHours(Math.floor(scrubMin / 60) % 24, scrubMin % 60, 0, 0);
  return d;
};
export const tplForDate = (date, ignorePick) => templateForDate(state, date, ignorePick);
/* A day is planned when it has (or follows) a template. Setting display.plannedDay: "keep" shows the normal events next to the template's,
   "replace" hides the normal (recurring) events on planned days. Events made for that one date, and the template's copies, always stay. */
export const dayIsPlanned = (key) => { const r = state.plan.days[key]; return !!(r && r.tpl); };
export const eventOccursOn = (event, date) => {
  if (event.tpl) return event.tpl === editingTpl;
  if (editingTpl || !eventStartsOn(event, date)) return false;
  if (state.display.plannedDay === "replace" && !event.from) {
    const key = dayKey(date);
    if (dayIsPlanned(key) && event.date !== key) return false;
  }
  return true;
};
export const eventsForDate = (date = new Date()) =>
  state.labels.filter((event) => eventOccursOn(event, date));
export { catHidden };
// what the dial and the day list show: events of categories that were switched off are left out
/* ONE rule for "which events show on this day", used by Today (dial, agenda, chimes) and by the Calendar (grid, month, stats):
   the day's events, minus hidden categories and minus what the filters (time, priority) leave out. Only the drawing differs.
   `cat` narrows to one category (the calendar's category tabs); `now` is the time of day the time filter measures against. */
export const shownEventsForDate = (date = new Date(), cat = null, now = clockNow()) =>
  eventsForDate(date).filter((event) => (cat === null || (event.cat || "") === cat) && !catHidden(event.cat) && !filteredOut(event, date, now));
export function setEditingTpl(value) { return (editingTpl = value); }
export function setScrubMin(value) { return (scrubMin = value); }
export function setScrubDirty(value) { return (scrubDirty = value); }
export function setScrubDrag(value) { return (scrubDrag = value); }
