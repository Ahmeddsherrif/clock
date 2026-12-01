import { dayKey } from "./time.js";

/* Which template a day uses: its own pick, else its week's plan (or the default week), else none. */
export const WEEK_START = 1; // first day of a planner week: 1 = Monday, 6 = Saturday, 0 = Sunday
export const weekStartKey = (date) => {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setDate(d.getDate() - ((d.getDay() - WEEK_START + 7) % 7));
  return dayKey(d);
};
export const templateForDate = ({ plan: p, templates, weekPlans }, date, ignorePick) => {
  const known = (id) => !!id && templates.some((t) => t.id === id);
  if (!ignorePick) {
    const v = p.dates[dayKey(date)];
    if (v === "none") return "";
    if (known(v)) return v;
  }
  const wk = p.weeks[weekStartKey(date)];
  const wp = wk === "none" ? null : weekPlans.find((w) => w.id === (wk || p.defaultWeek));
  if (wp) return known(wp.days[date.getDay()]) ? wp.days[date.getDay()] : "";
  if (known(p.weekdays[date.getDay()])) return p.weekdays[date.getDay()];
  return known(p.fallback) ? p.fallback : "";
};
