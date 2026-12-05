import { dayKey, dateFromKey } from "./time.js";

/* One recurrence rule for events and places (like Google Calendar):
   { repeat: "daily" | "weekdays" | "weekly" | "monthly" | "yearly", repeatEvery: 1..99, repeatDays: [0..6] (weekly), repeatEnd: "YYYY-MM-DD" | "" }
   anchored on a start date. "once" / "" mean no recurrence and are handled by the caller. */
export const REPEATS = [["daily", "Day", "Daily"], ["weekdays", "Weekday", "Every weekday (Mon–Fri)"], ["weekly", "Week", "Weekly"], ["monthly", "Month", "Monthly"], ["yearly", "Year", "Yearly"]];
export const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const dn = (d) => Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000);   // whole days, immune to daylight saving
export const everyOf = (r) => Math.max(1, Math.min(99, Math.round(Number(r.repeatEvery) || 1)));
export const daysOf = (r, anchor) => { const a = Array.isArray(r.repeatDays) ? r.repeatDays.filter((x) => x >= 0 && x <= 6) : []; return a.length ? [...new Set(a)].sort() : [dateFromKey(anchor).getDay()]; };

/** does the rule produce an occurrence on `date`, counting from the `anchor` day (YYYY-MM-DD)? */
export function recursOn(r, anchor, date) {
  const key = dayKey(date);
  if (key < anchor) return false;
  if (r.repeatEnd && key > r.repeatEnd) return false;
  const a = dateFromKey(anchor), n = everyOf(r);
  switch (r.repeat) {
    case "daily": return (dn(date) - dn(a)) % n === 0;
    case "weekdays": { const w = date.getDay(); return w >= 1 && w <= 5; }
    case "weekly": {
      if (!daysOf(r, anchor).includes(date.getDay())) return false;
      const sw = (d) => dn(d) - d.getDay();   // the Sunday that starts that week
      return (((sw(date) - sw(a)) / 7) % n + n) % n === 0;
    }
    case "monthly": {
      const months = (date.getFullYear() - a.getFullYear()) * 12 + date.getMonth() - a.getMonth();
      if (months % n !== 0) return false;
      const last = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
      return date.getDate() === Math.min(a.getDate(), last);   // the 31st lands on the last day of shorter months
    }
    case "yearly": {
      if ((date.getFullYear() - a.getFullYear()) % n !== 0 || date.getMonth() !== a.getMonth()) return false;
      const last = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
      return date.getDate() === Math.min(a.getDate(), last);
    }
    default: return true;
  }
}

/** "Every 2 weeks on Mon, Wed · until Dec 31" */
export function describeRule(r, anchor) {
  const n = everyOf(r), u = (REPEATS.find((x) => x[0] === r.repeat) || [])[1];
  if (!u) return "";
  let t = r.repeat === "weekdays" ? "Every weekday" : n === 1 ? ({ daily: "Every day", weekly: "Every week", monthly: "Every month", yearly: "Every year" })[r.repeat] : `Every ${n} ${u.toLowerCase()}s`;
  if (r.repeat === "weekly") t += ` on ${daysOf(r, anchor).map((d) => DOW[d]).join(", ")}`;
  if (r.repeat === "monthly") t += ` on day ${dateFromKey(anchor).getDate()}`;
  if (r.repeatEnd) t += ` · until ${new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" }).format(dateFromKey(r.repeatEnd))}`;
  return t;
}
