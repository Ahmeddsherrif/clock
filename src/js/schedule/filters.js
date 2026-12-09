import { state } from "../store/data.js";
import { eventSection } from "../domain/events.js";
import { dayKey, todayKey } from "../domain/time.js";

/* The visibility rules of events, in ONE place and free of any UI: hidden categories, the priority filter and the time filter.
   The filter menu (views/view-controls.js) only edits these settings; every list, the dial and the calendar read them from here. */
export const hiddenCats = () => state.display.hiddenCats || (state.display.hiddenCats = []);
export const catHidden = (cat) => hiddenCats().includes(cat || "");
export const setHiddenCats = (list) => { state.display.hiddenCats = [...new Set(list)]; };
export const showCat = (id) => setHiddenCats(hiddenCats().filter((x) => x !== id));
export const hideCat = (id) => setHiddenCats([...hiddenCats(), id]);
export const toggleCat = (id) => (catHidden(id) ? showCat(id) : hideCat(id));
export const priOnly = () => state.display.priOnly || (state.display.priOnly = []);
export const hiddenTimes = () => state.display.hiddenTimes || (state.display.hiddenTimes = []);

/** priority filter: u = urgent, i = important, anything else = neither */
export const passesPriority = (l) => !priOnly().length || priOnly().some((f) => (f === "u" ? l.urg : f === "i" ? l.imp : !l.urg && !l.imp));
/** the time section of an event on a given day: past days are all past, future days all upcoming, today follows `now` */
export const sectionOn = (l, date, now) => {
  const k = dayKey(date), t = todayKey();
  return k < t ? "past" : k > t ? "upcoming" : eventSection(l, now);
};
/** true = this filter leaves the event out on that day (the place filter only hides place bands: the events inside stay) */
export const filteredOut = (l, date, now) => (hiddenTimes().length && hiddenTimes().includes(sectionOn(l, date, now))) || !passesPriority(l);
