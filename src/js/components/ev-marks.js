import { mkEl } from "../core/utils.js";
/* The small marks every event carries on the home clock, shared by the calendar and the inbox timeline:
   a colour dot (an alarm clock icon for alarms) and the AM / PM chip with its sun or moon. */

export function evDot() { const i = mkEl("i", "evDot"); i.setAttribute("aria-hidden", "true"); return i; }

/** fills a <small> with the time (minutes since midnight) and its AM / PM chip */
export function fillTime(small, min) {
  const h = Math.floor(min / 60) % 24, m = Math.round(min % 60), am = h < 12;
  small.textContent = `${h % 12 || 12}:${String(m).padStart(2, "0")}`;
  const ap = mkEl("span", "evAp " + (am ? "am" : "pm")); ap.textContent = am ? "AM" : "PM"; small.append(ap);
  return small;
}
export const evTime = (min) => fillTime(mkEl("small", "evTime"), min);
