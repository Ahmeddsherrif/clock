/** Actions on the habit log. The only place that writes state.habitLog: change it, save it, tell the views. */
import { state } from "../store/data.js";
import { changed } from "../store/bus.js";

/** Set the minutes done for habit `id` on day `dayKey` (0 clears the entry). */
export function setHabitLog(dayKey, id, minutes) {
  if (!state.habitLog) state.habitLog = {};
  const log = state.habitLog, m = Math.max(0, Math.min(1440, Math.round(Number(minutes) || 0)));
  if (m > 0) (log[dayKey] || (log[dayKey] = {}))[id] = m;
  else if (log[dayKey]) { delete log[dayKey][id]; if (!Object.keys(log[dayKey]).length) delete log[dayKey]; }
  changed("config", "habits-changed");
}
