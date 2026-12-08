import { stickyName } from "../core/prefix.js";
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
import { habitIdFor } from "../habits/habits.js";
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
  time, name = stickyName("Event"), cat = "", alarm = true, durationMinutes = 30,
  reminder = false, windowMin = 60, chime = true, sound = "default", urg = false, imp = false,
  place = "", habit = "", date = "", quota = "", minMinutes = 0,
}) {
  if (!habit && ctxCount() >= 24) { toast("24 events is the max"); return null; }
  const eventTime = tm(time, nextFive());
  const k = state.categories.find((x) => x.id === cat);
  if (editingTpl) habit = habitIdFor(name);   // made in a template = a habit
  const l = {
    id: uid(), name, time: eventTime, date: date || dayKey(), allDay: false,   // an event belongs to its one day; days repeat through templates
    alarm: !!alarm,
    durationMinutes: Math.max(1, Math.min(10080, Math.round(Number(durationMinutes) || 30))),
    durationDays: 1,
    color: k ? k.color : state.uncategorizedColor,
    cat: k ? k.id : "", sound: pickSound(sound, "default"), reminder: !!reminder, windowMin: Math.max(5, Math.min(719, Math.round(Number(windowMin) || 60))), chime: !!chime, urg: !!urg, imp: !!imp, tpl: editingTpl, place: String(place || "").trim().slice(0, 24), habit: String(habit || "").slice(0, 20), quota: editingTpl ? String(quota || "").slice(0, 20) : "", minMinutes: editingTpl && quota ? Math.max(0, Math.min(720, Math.round(Number(minMinutes) || 0))) : 0,   // alarms ignore it: a place is at least 5 minutes
  };
  clampToDay(l);
  addEvent(l);
  pushUndo(`Added event: ${l.name}`, () => dropEvent(l));
  return l;
}
