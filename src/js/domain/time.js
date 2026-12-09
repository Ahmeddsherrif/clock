/* Days are "YYYY-MM-DD" keys, times of day are "HH:MM" strings or minutes since midnight. */
export const toMin = (hhmm) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};
export const fmtHM = (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
/** minutes since midnight wrapped into 0..1439 (a time past midnight, or before it) */
/** where a stretch (start minute, length) stands at `now` on the repeating day: "now", "upcoming" or "past". One rule for every kind and for a part of an event. */
export const rangeSection = (start, len, now) => {
  const m = now.getHours() * 60 + now.getMinutes(), a = wrapDay(start), b = a + len;
  if (b > 1440 ? (m >= a || m < b - 1440) : (m >= a && m < b)) return "now";
  return b <= m ? "past" : "upcoming";
};
export const wrapDay = (m) => ((m % 1440) + 1440) % 1440;
/** "HH:MM" of any minute count (wrapped into the day) */
export const hhmm = (m) => fmtHM(wrapDay(m));
/** the short clock text of the place bands: "6:30a", "12:05p" */
export const fmtShort = (m) => { const w = wrapDay(m), h = Math.floor(w / 60), mm = Math.round(w % 60); return `${h % 12 || 12}:${String(mm).padStart(2, "0")}${h < 12 ? "a" : "p"}`; };
/** a length of time: "2h 30m", "45m", "3h" */
export const durText = (l) => { const h = Math.floor(l / 60), m = l % 60; return `${h ? h + "h" : ""}${h && m ? " " : ""}${m ? m + "m" : ""}`; };
/* Times are stored as "HH:MM" (so saved settings keep working) but are only ever SHOWN as 12-hour AM/PM. */
export const fmt12 = (t) => {
  const m = typeof t === "number" ? t : toMin(t);
  const h = Math.floor(m / 60) % 24, mm = m % 60;
  return `${h % 12 || 12}:${String(mm).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};
export const dayKey = (date = new Date()) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
export const todayKey = () => dayKey(new Date());
export const validDayKey = (value) => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
};
export const dateFromKey = (value) => {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day);
};
/** The key under which a day's check marks are saved (not zero padded, unlike dayKey). */
export const todayStr = (d = new Date()) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;

/** 90 -> "1h 30m", 45 -> "45m" */
export const fmtDuration = (m) => { m = Math.max(0, Math.round(m)); const h = Math.floor(m / 60), r = m % 60; return h ? (r ? `${h}h ${r}m` : `${h}h`) : `${r}m`; };
