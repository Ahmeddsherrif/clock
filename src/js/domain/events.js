import { dayKey, dateFromKey, toMin, fmt12 } from "./time.js";

/* What an event means in time: when it occurs, whether it is past or happening, how it is cut and written. */
export const eventStartsOn = (event, date) => {
  const today = dayKey(date), start = event.date;
  if (today < start) return false;
  const anchor = dateFromKey(start);
  switch (event.repeat) {
    case "once": return today === start;
    case "weekly": return date.getDay() === anchor.getDay();
    case "monthly": return date.getDate() === anchor.getDate();
    case "yearly": return date.getMonth() === anchor.getMonth() && date.getDate() === anchor.getDate();
    default: return true;
  }
};
/* An event may run past midnight (11 PM to 1 AM) and carries on round the dial; it can be at most one whole turn of the day long. */
export const clampToDay = (l) => {
  if (l.allDay || l.alarm) return;
  if (l.durationMinutes > 1440) l.durationMinutes = 1440;
};
// minutes an event occupies on the dial (an alarm is a single instant)
export const eventSpan = (event) => (event.alarm ? 0 : event.durationMinutes);
// "past" = the event has ended; one that has started but not finished is still current, not past
export const eventIsPast = (event, now) =>
  !event.allDay && toMin(event.time) + eventSpan(event) < now.getHours() * 60 + now.getMinutes();
// "happening now" = all-day events, plus timed events that have started and not yet ended
const eventTail = (event) => (event.allDay || event.alarm ? 0 : Math.max(0, toMin(event.time) + event.durationMinutes - 1440)); // minutes that run past midnight
export const eventIsNow = (event, now) => {
  if (event.allDay) return true;
  const m = now.getHours() * 60 + now.getMinutes();
  // the day is one loop (00:00 to 23:59, no tomorrow): the part of an event after midnight is "now" early in the same day
  const tail = eventTail(event);
  return !eventIsPast(event, now) && (toMin(event.time) <= m || (tail > 0 && m <= tail));
};
// which agenda section an event belongs to right now: "now", "upcoming" or "past"
export const eventSection = (event, now) => (eventIsPast(event, now) ? "past" : eventIsNow(event, now) ? "now" : "upcoming");
/* An event is cut at every 12:00 (noon and midnight): the part before sits on the AM rings inside the clock, the part after on the
   PM rings outside it, and a short join at the cut keeps it one event. Offsets o0..o1 are minutes into the event. */
export const MAX_DUR = 1440;
export const splitSegs = (start, dur) => {
  if (!(dur > 0.001)) return [{ o0: 0, o1: 0, m0: start, pm: Math.floor(start / 720) % 2 === 1 }];
  const out = [];
  let o = 0;
  while (o < dur - 0.001) {
    const m = start + o, cut = (Math.floor(m / 720) + 1) * 720, len = Math.min(dur - o, cut - m);
    if (len >= 0.4 || !out.length) out.push({ o0: o, o1: o + len, m0: m, pm: Math.floor(m / 720) % 2 === 1 });
    else out[out.length - 1].o1 = o + len;
    o += len;
  }
  return out;
};
// the clock is cyclic: there is no "tomorrow", so an event that passes midnight carries on round the dial with no "+1d" note
export const eventTimeText = (event) => {
  if (event.allDay) return `All day${event.durationDays > 1 ? ` · ${event.durationDays} days` : ""}`;
  if (event.alarm) return fmt12(event.time);
  const start = toMin(event.time), end = start + event.durationMinutes;
  const startText = fmt12(start), endText = fmt12(end % 1440);
  const samePeriod = end < 1440 && Math.floor(start / 720) === Math.floor((end % 1440) / 720);
  const compactStart = samePeriod ? startText.replace(/ (AM|PM)$/, "") : startText;
  return `${compactStart}–${endText}`;
};
const eventScheduleText = (event) => {
  if (event.tpl) return eventTimeText(event);
  const date = dateFromKey(event.date);
  const day = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(date);
  const repeat = { once: "Once", daily: "Daily", weekly: "Weekly", monthly: "Monthly", yearly: "Yearly" }[event.repeat] || "Daily";
  return `${eventTimeText(event)} · ${repeat} · ${day}`;
};
