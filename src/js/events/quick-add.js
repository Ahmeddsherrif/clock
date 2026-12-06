import { closeOnEscape, closeOnOutside } from "../ui/dismiss.js";
import { $ } from "../core/constants.js";
import { editingTpl } from "../schedule/day-view.js";
import { ctxCount, createLabel } from "./create-event.js";
import { qCat, setQCat, qModel, setQModel, qForm, quick } from "./category-picker.js";
import { nextFive } from "../windows/window-state.js";
import { eventForm } from "./event-form.js";
import { toast } from "../components/toast.js";
import { tplBar } from "../templates/day-instances.js";
import { state } from "../store/data.js";
import { isPlaceMode } from "../ui/add-mode.js";
import { addPlaceAt } from "../places/places.js";
import { toMin } from "../domain/time.js";
import { startName, commitName } from "../core/prefix.js";

export function openQuick(time, x, y) {
  if (ctxCount() >= 24) return toast("24 events is the max");
  if (qCat === null || (qCat && !state.categories.some((c) => c.id === qCat))) setQCat(state.categories.some((c) => c.id === "c-work") ? "c-work" : state.categories.length ? state.categories[0].id : "");
  setQModel({ name: startName(), time, alarm: true, durationMinutes: 30, cat: qCat, reminder: false, windowMin: 60, chime: true, sound: "default", urg: false, imp: false, place: "" });
  qForm.textContent = "";
  qForm.appendChild(eventForm(qModel, { isNew: true, onChange: (f) => { if (f === "cat") setQCat(qModel.cat); } }));
  quick.hidden = false;
  const w = quick.offsetWidth, h = quick.offsetHeight;
  quick.style.left = Math.max(8, x + 12 + w > innerWidth - 8 ? x - 12 - w : x + 12) + "px";   // beside the pointer, never under it
  const topMin = !tplBar.hidden ? tplBar.offsetHeight + 24 : 8;   // keep clear of the design bar
  quick.style.top = Math.min(Math.max(topMin, y - h / 2), Math.max(topMin, innerHeight - h - 8)) + "px";
  $("[data-f=name]", qForm).focus();
}
export const closeQuick = () => { quick.hidden = true; };
function commitQuick() {
  const m = qModel;
  if (!m) return;
  if (!m.alarm && !(m.durationMinutes >= 1 && m.durationMinutes <= 10080)) { toast("Duration must be 1–10,080 minutes"); return; }
  const created = createLabel({
    time: m.time || nextFive(), name: commitName(m.name), cat: m.cat || "", alarm: m.alarm, durationMinutes: m.durationMinutes,
    reminder: m.reminder, windowMin: m.windowMin, chime: m.chime, sound: m.sound, urg: m.urg, imp: m.imp, place: m.place || "",
  });
  if (created) closeQuick();
}

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  $("#qAdd").addEventListener("click", commitQuick);
  $("#qCancel").addEventListener("click", closeQuick);
  quick.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.target.closest("button, summary")) { e.preventDefault(); commitQuick(); }
  });
  closeOnEscape(quick, closeQuick);
  closeOnOutside(quick, closeQuick, { keep: [".addChip, #agAdd"] });
  $("#agAdd").addEventListener("click", (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    if (isPlaceMode()) { addPlaceAt(toMin(nextFive()), r.right, r.top); return; }
    openQuick(nextFive(), r.right, r.top);
  });
}
