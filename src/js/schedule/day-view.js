import { eventStartsOn } from "../domain/events.js";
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
export const clockNow = () => {
  if (!editingTpl) return new Date();
  const d = new Date();
  d.setHours(Math.floor(scrubMin / 60) % 24, scrubMin % 60, 0, 0);
  return d;
};
export const tplForDate = (date, ignorePick) => templateForDate(state, date, ignorePick);
export const eventOccursOn = (event, date) => (event.tpl ? event.tpl === editingTpl : !editingTpl && eventStartsOn(event, date));
export const eventsForDate = (date = new Date()) =>
  state.labels.filter((event) => eventOccursOn(event, date));
export const catHidden = (cat) => state.display.hiddenCats.includes(cat || "");
// what the dial and the day list show: events of categories that were switched off are left out
export const shownEventsForDate = (date = new Date()) => eventsForDate(date).filter((event) => !catHidden(event.cat));
export function setEditingTpl(value) { return (editingTpl = value); }
export function setScrubMin(value) { return (scrubMin = value); }
export function setScrubDirty(value) { return (scrubDirty = value); }
export function setScrubDrag(value) { return (scrubDrag = value); }
