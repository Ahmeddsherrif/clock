import { dayKey } from "./time.js";

/* Which template a day uses: its own pick, else its week's plan (or the default week), else none. */
export const WEEK_START = 1; // first day of a planner week: 1 = Monday, 6 = Saturday, 0 = Sunday
export const weekStartKey = (date) => {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setDate(d.getDate() - ((d.getDay() - WEEK_START + 7) % 7));
  return dayKey(d);
};
export const templateForDate = ({ plan: p, templates }, date) => {
  /* a day's own pick (calendar header dropdown) wins; else the first template set to repeat on this weekday (template management) */
  const v = p.dates[dayKey(date)];
  if (v === "none") return "";
  if (v && templates.some((t) => t.id === v)) return v;
  const r = templates.find((t) => Array.isArray(t.repeatDays) && t.repeatDays.includes(date.getDay()));
  return r ? r.id : "";
};

/* each template has a colour (its own pick, else one from the palette by position) */
export const TPL_COLORS = ["#7b9cff", "#5fcf9f", "#ffb454", "#ff7a90", "#c08bff", "#4fd1e0", "#e6d36a", "#9aa6b8"];
export const tplColorOf = (templates, id) => { const i = templates.findIndex((t) => t.id === id); return i < 0 ? "" : templates[i].color || TPL_COLORS[i % TPL_COLORS.length]; };
