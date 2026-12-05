import { toMin } from "../domain/time.js";
import { eventSection, eventTimeText, eventIsPast } from "../domain/events.js";
import { GEAR_ICON, $ } from "../core/constants.js";
import { eventColor } from "../state/load-and-backups.js";
import { subscribe } from "../store/bus.js";
import { isChecked, setChecked } from "../store/done.js";
import { labelNodes } from "../dial/face.js";
import { clockNow, shownEventsForDate } from "../schedule/day-view.js";
import { updatePastEventDim, minutesUntilEvent, liveWanted } from "../events/live-status.js";
import { layoutLabels } from "../dial/leader-lines.js";
import { inlineRename } from "../events/inline-rename.js";
import { fmtLeft } from "../timers/timers.js";
import { agList, agRefs, setAgRefs, agEmpty, setText } from "./readout-and-panel.js";
import { openEventSettings, deleteEvent } from "../events/event-settings.js";
import { catUiReady } from "../views/visibility-menu.js";
import { refreshCatUI } from "../views/category-dropdown.js";
import { state } from "../store/data.js";

export function buildAgenda() {
  agList.textContent = ""; setAgRefs([]);
  const now = clockNow();
  const categoryOrder = new Map(state.categories.map((category, index) => [category.id, index]));
  const ordered = shownEventsForDate(now).sort((p, q) => {
    return Number(q.allDay) - Number(p.allDay) || toMin(p.time) - toMin(q.time);
  });
  const happeningNow = ordered.filter((event) => eventSection(event, now) === "now");
  const upcoming = ordered.filter((event) => eventSection(event, now) === "upcoming");
  const past = ordered.filter((event) => eventSection(event, now) === "past")
    .sort((a, b) => toMin(a.time) - toMin(b.time));
  const addRow = (l, showCategory, isPast = false) => {
    const li = document.createElement("li");
    li.className = "ag"; li.dataset.id = l.id; li.style.setProperty("--c", eventColor(l));
    li.innerHTML = `<button type="button" class="ck"></button><div class="nm"><span class="cat"></span><button type="button" class="eventName"></button><small class="st"></small></div><span class="tm"></span><button type="button" class="eventAction" data-event-settings>${GEAR_ICON}</button><button type="button" class="eventAction deleteEventAction" data-event-delete>×</button>`;
    const category = state.categories.find((c) => c.id === l.cat);
    $(".cat", li).textContent = showCategory ? (category ? category.name : "No category") : "";
    $(".eventName", li).textContent = l.name || "Event";
    $(".eventName", li).setAttribute("aria-label", `${l.name || "event"}, press Enter to rename`); $(".eventName", li).title = "Double-click to rename, or press Enter";
    $("[data-event-settings]", li).setAttribute("aria-label", `Edit settings for ${l.name || "event"}`);
    $("[data-event-delete]", li).setAttribute("aria-label", `Delete ${l.name || "event"}`);
    $(".tm", li).textContent = eventTimeText(l);
    li.classList.toggle("allDay", l.allDay);
    li.classList.toggle("isAlarm", !!l.alarm);
    li.classList.toggle("past", isPast);
    agList.appendChild(li);
    agRefs.push({ l, li, st: $(".st", li), ck: $(".ck", li), past: isPast, sec: eventSection(l, now) });
  };
  const addCategoryGroups = (events, isPast = false) => {
    const groups = new Map();
    events.forEach((event) => {
      const key = event.cat || "";
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(event);
    });
    const sortedGroups = [...groups.entries()].sort(([a], [b]) =>
      (categoryOrder.get(a) ?? state.categories.length) - (categoryOrder.get(b) ?? state.categories.length));
    sortedGroups.forEach(([categoryId, events]) => {
      const heading = document.createElement("li");
      heading.className = "agGroup sectionCategoryGroup";
      heading.textContent = state.categories.find((category) => category.id === categoryId)?.name || "No category";
      agList.appendChild(heading);
      events.forEach((event) => addRow(event, false, isPast));
    });
  };
  const addSectionHeading = (cls, text) => {
    const heading = document.createElement("li");
    heading.className = `agGroup ${cls}`;
    heading.textContent = text;
    agList.appendChild(heading);
  };
  if (happeningNow.length) {
    addSectionHeading("nowGroup", "Happening now");
    if (state.display.labelOrder === "category") addCategoryGroups(happeningNow);
    else happeningNow.forEach((event) => addRow(event, true));
  }
  if (upcoming.length) {
    addSectionHeading("upcomingGroup", "Upcoming");
    if (state.display.labelOrder === "category") addCategoryGroups(upcoming);
    else upcoming.forEach((event) => addRow(event, true));
  }
  if (past.length) {
    const heading = document.createElement("li");
    heading.className = "agGroup pastGroup";
    const label = document.createElement("span");
    label.textContent = "Past";
    const tog = document.createElement("button");
    tog.type = "button"; tog.className = "pastToggle";
    // bulk switch for the past events' checkboxes
    const allShown = past.every((event) => isChecked(event));
    tog.textContent = allShown ? "Hide all on clock" : "Show all on clock";
    tog.addEventListener("click", () => {
      setChecked(past, !allShown, { rebuild: true });
    });
    heading.append(label, tog);
    agList.appendChild(heading);
  }
  if (state.display.labelOrder === "category") addCategoryGroups(past, true);
  else past.forEach((event) => addRow(event, true, true));
  agEmpty.hidden = agRefs.length > 0;
  applyDone();
  updateAgenda(clockNow());
  if (catUiReady) refreshCatUI();
}

export function applyDone() {
  const now = clockNow();
  // checked = shown on the dial (upcoming: normal, past: dimmed); unchecked = hidden; "auto-hide past" hides ended events too
  labelNodes.forEach((n) => {
    const vis = isChecked(n.l, now) && !(n.l.alarm && state.display.vis.alarms === false);
    n.pill.hidden = !vis;
    n.g.style.display = n.c.style.display = vis ? "" : "none";
  });
  layoutLabels();
  updatePastEventDim(now);
}

export function updateAgenda(now) {
  // an event crossed from upcoming -> happening now -> past: rebuild so it moves to its new section
  // (skipped while a name is being edited inline, so the input isn't torn down)
  if (!agList.querySelector(".ren") && agRefs.some((r) => r.sec !== eventSection(r.l, now))) { buildAgenda(); return; }
  agRefs.forEach((r) => { r.past = eventIsPast(r.l, now); });
  let nextId = null, best = Infinity;
  agRefs.forEach((r) => {
    if (r.past || r.l.allDay) return;
    const dl = minutesUntilEvent(r.l, now);
    if (dl >= 0 && dl < best) { best = dl; nextId = r.l.id; }
  });
  agRefs.forEach((r) => {
    const d = isChecked(r.l, now), dl = r.l.allDay ? Infinity : minutesUntilEvent(r.l, now);
    r.li.classList.toggle("done", d);
    r.li.classList.toggle("next", r.l.id === nextId);
    r.li.classList.toggle("past", r.past);
    setText(r.ck, d ? "✓" : "");
    r.ck.setAttribute("aria-label", `${d ? "Hide on clock" : "Show on clock"}: ${r.l.name || "event"}`);
    r.ck.setAttribute("aria-pressed", String(d));
    const glowNow = !r.past && !r.l.allDay && state.display.liveList && liveWanted(r.l, now);
    setText(r.st, glowNow ? "now" : (!r.past && r.l.id === nextId ? (dl === 0 ? "now" : `in ${fmtLeft(dl)}`) : ""));
  });
  updatePastEventDim(now);
}

function toggleDone(id) {
  const ev = state.labels.find((x) => x.id === id);
  if (!ev) return;
  setChecked([ev], !isChecked(ev));
}

function showChecks({ rebuild }) {
  applyDone();
  if (rebuild) buildAgenda(); else updateAgenda(clockNow());
}

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  subscribe("done", showChecks);
  agList.addEventListener("click", (e) => {
    if (e.target.closest(".ren")) return;
    const li = e.target.closest(".ag");
    if (!li) return;
    const id = li.dataset.id;
    if (e.target.closest("[data-event-settings]")) openEventSettings(id, e.target.closest("[data-event-settings]"));
    else if (e.target.closest("[data-event-delete]")) deleteEvent(id);
    else if (e.target.closest(".ck")) toggleDone(id);
  });
  // double-click: the name renames it, the rest of the row opens its settings
  agList.addEventListener("dblclick", (e) => {
    if (e.target.closest(".ren, .ck, .eventAction")) return;
    const li = e.target.closest(".ag");
    if (!li) return;
    const name = e.target.closest(".eventName");
    if (name) inlineRename(name, li.dataset.id); else openEventSettings(li.dataset.id, li);
  });
}
