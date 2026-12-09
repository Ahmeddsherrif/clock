/**
 * Calendar model: pure date helpers and "what shows on a date". No DOM, no view state: the view passes in the
 * category filter it wants applied (null = all).
 */
import { dayKey, dateFromKey, toMin, fmtDuration } from "../domain/time.js";
import { eventTail } from "../domain/events.js";
import { shownEventsForDate } from "../schedule/day-view.js";
import { placesForDate } from "../places/places-model.js";
import { state } from "../store/data.js";

export const WEEK_START = () => Number(state.display.weekStart) || 0;   // a setting; 0 = Sunday
export const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
export const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
export const weekStart = (d) => addDays(startOfDay(d), -((d.getDay() - WEEK_START() + 7) % 7));
export const same = (a, b) => dayKey(a) === dayKey(b);
export const dayDiff = (a, b) => Math.round((startOfDay(a) - startOfDay(b)) / 86400000);
export const h12 = (m) => { const h = Math.floor(m / 60) % 24, mm = m % 60; return `${h % 12 || 12}${mm ? ":" + String(mm).padStart(2, "0") : ""} ${h < 12 ? "AM" : "PM"}`; };
export const hm = fmtDuration;

/** the events of this date: the very same rule Today uses (schedule/day-view.js), so both views always agree */
export const startsOn = (date, calCat = null) => shownEventsForDate(date, calCat);
/** what shows on a date: {ev, from, to, len, day, tail}. Minutes are of that day; all-day items have from = null. Overnight events carry into the next day. */
export function itemsFor(date, calCat = null) {
  const out = [], day = dayKey(date);
  startsOn(date, calCat).forEach((ev) => {
    if (ev.allDay) { out.push({ ev, from: null, to: null, len: 0, day }); return; }
    const s = toMin(ev.time), len = ev.alarm ? 0 : ev.durationMinutes || 0;
    out.push({ ev, from: s, to: Math.min(1440, s + Math.max(len, 1)), len: Math.min(len, 1440 - s), day });
  });
  startsOn(addDays(date, -1), calCat).forEach((ev) => {
    if (ev.allDay || ev.alarm) return;
    const t = eventTail(ev);
    if (t > 0) out.push({ ev, from: 0, to: Math.min(1440, t), len: Math.min(1440, t), day, tail: true });
  });
  for (let k = 1; k < 14; k++) startsOn(addDays(date, -k), calCat).forEach((ev) => { if (ev.allDay && (ev.durationDays || 1) > k) out.push({ ev, from: null, to: null, len: 0, day, tail: true }); });
  return out;
}

/** The days a calendar view shows: one day, the week of `cursor`, or its whole month. */
export const rangeOf = (view, cursor) => {
  if (view === "day") return [startOfDay(cursor)];
  if (view === "3day") return Array.from({ length: 3 }, (_, i) => addDays(startOfDay(cursor), i));
  if (view === "week") return Array.from({ length: 7 }, (_, i) => addDays(weekStart(cursor), i));
  const n = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0).getDate();
  return Array.from({ length: n }, (_, i) => new Date(cursor.getFullYear(), cursor.getMonth(), i + 1));
};

/** the place already filling any part of [start, end) on that day (an end at or before the start runs into the next day) */
export function placeClash(key, start, end, exceptId) {
  const z = end > start ? end : end + 1440;
  const hit = (k, a, b) => placesForDate(dateFromKey(k)).find((x) => x.p.id !== exceptId && a < x.to && x.from < b);
  const next = () => { const d = dateFromKey(key); return dayKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)); };
  return hit(key, start, Math.min(z, 1440)) || (z > 1440 ? hit(next(), 0, z - 1440) : undefined);
}
