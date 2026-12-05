import { addEvent, dropEvent } from "../store/events.js";
import { fmtHM, dayKey } from "../domain/time.js";
import { clampToDay } from "../domain/events.js";
import { uid } from "../core/constants.js";
import { tm, pickSound } from "../state/schema.js";
import { save } from "../sync/persistence.js";
import { editingTpl } from "../schedule/day-view.js";
import { buildFace } from "../dial/build-face.js";
import { pushUndo } from "../components/undo-bar.js";
import { nextFive } from "../windows/window-state.js";
import { renderLabelList } from "../windows/events-list.js";
import { toast } from "../components/toast.js";
import { cleanGuests, cleanGoogleColor } from "../domain/calendar-fields.js";
import { state } from "../store/data.js";

/* ---- add an event on the go ---- */
export const timeAt = (deg) => {
  if (state.display.dial24) return fmtHM((Math.round((((deg % 360) + 360) % 360) / 360 * 288) % 288) * 5);   // the dial shows the whole day
  const m12 = (Math.round((((deg + 360) % 360) / 360) * 144) % 144) * 5; // 5-minute steps = the ticks
  const d = new Date(), nowM = d.getHours() * 60 + d.getMinutes();
  // the next time the hour hand will actually reach that spot
  const cand = [m12, m12 + 720].sort((p, q) => ((p - nowM + 1440) % 1440) - ((q - nowM + 1440) % 1440))[0];
  return fmtHM(cand % 1440);
};

export const ctxCount = () => state.labels.filter((l) => (l.tpl || "") === editingTpl).length;
export function createLabel({
  time, name = "Event", cat = "", alarm = true, durationMinutes = 30,
  reminder = false, windowMin = 60, chime = true, sound = "default",
  location = "", notes = "", guests = [], gcolor = "",   // Google Calendar details
}) {
  if (ctxCount() >= 24) { toast("24 events is the max"); return null; }
  const eventTime = tm(time, nextFive());
  const k = state.categories.find((x) => x.id === cat);
  const l = {
    id: uid(), name, time: eventTime, date: dayKey(), repeat: "once", allDay: false,   // a plain event belongs to today; repeating is what templates are for
    alarm: !!alarm,
    durationMinutes: Math.max(1, Math.min(10080, Math.round(Number(durationMinutes) || 30))),
    durationDays: 1,
    color: k ? k.color : state.uncategorizedColor,
    cat: k ? k.id : "", sound: pickSound(sound, "default"), reminder: !!reminder, windowMin: Math.max(5, Math.min(719, Math.round(Number(windowMin) || 60))), chime: !!chime, tpl: editingTpl,
    location: String(location).slice(0, 200), notes: String(notes).slice(0, 1000), guests: cleanGuests(guests), gcolor: cleanGoogleColor(gcolor),
  };
  clampToDay(l);
  addEvent(l);
  pushUndo(`Added event: ${l.name}`, () => dropEvent(l));
  return l;
}
