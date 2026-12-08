import { detachEvent } from "../unscheduled/cards-model.js";
import { paintName } from "../core/prefix.js";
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
import { refresh as refreshViewControls } from "../views/view-controls.js";
import { state } from "../store/data.js";
import { placeChips, placeParts, partTime, activePlaces } from "../places/places.js";
import { PRI_GROUPS, priKey, priTags } from "../domain/priority.js";

/* Where a part of an event (its stretch inside one place) stands right now, on the repeating day: "now", "upcoming" or "past".
   A part after midnight belongs to the early hours of the same day (the event began the day before), so it is judged on its own. */
function partSection(part, now) {
  const m = now.getHours() * 60 + now.getMinutes(), a = ((part.from % 1440) + 1440) % 1440, b = a + (part.to - part.from);
  if (b > 1440 ? (m >= a || m < b - 1440) : (m >= a && m < b)) return "now";
  return b <= m ? "past" : "upcoming";
}
const secOf = (r, now) => (r.part ? partSection(r.part, now) : eventSection(r.l, now));
export function buildAgenda() {
  agList.textContent = ""; setAgRefs([]);
  const now = clockNow();
  const categoryOrder = new Map(state.categories.map((category, index) => [category.id, index]));
  const ordered = shownEventsForDate(now).sort((p, q) => {
    return Number(q.allDay) - Number(p.allDay) || toMin(p.time) - toMin(q.time);
  });
  // an event that runs through several places is listed once per place (its arc on the dial stays whole), each row judged on its own
  const entries = [];
  ordered.forEach((l) => {
    const parts = placeParts(l);
    if (parts.length > 1) parts.forEach((part, idx) => entries.push({ l, part, idx, cat: l.cat, a: ((part.from % 1440) + 1440) % 1440 }));
    else entries.push({ l, part: null, idx: 0, cat: l.cat, a: l.allDay ? -1 : toMin(l.time) });
  });
  entries.forEach((e) => { e.sec = secOf(e, now); });
  const happeningNow = entries.filter((e) => e.sec === "now");
  const upcoming = entries.filter((e) => e.sec === "upcoming");
  const past = entries.filter((e) => e.sec === "past").sort((x, y) => x.a - y.a);
  const addRow = (entry, showCategory, isPast = false) => addOneRow(entry.l, showCategory, isPast, entry.part, entry.idx, entry.sec);
  const addOneRow = (l, showCategory, isPast, part, partIndex, sec) => {
    const li = document.createElement("li");
    if (part) li.dataset.part = String(partIndex);
    li.className = "ag"; li.dataset.id = l.id; li.style.setProperty("--c", eventColor(l));
    li.innerHTML = `<button type="button" class="ck"></button><div class="nm"><span class="cat"></span><button type="button" class="eventName"></button><small class="st"></small></div><span class="tm"></span><span class="agActs"><button type="button" class="eventAction" data-event-settings>${GEAR_ICON}</button><button type="button" class="eventAction unschedEventAction" data-event-unsched>−</button><button type="button" class="eventAction deleteEventAction" data-event-delete>×</button></span>`;
    const category = state.categories.find((c) => c.id === l.cat);
    $(".cat", li).textContent = showCategory ? (category ? category.name : "No category") : "";
    paintName($(".eventName", li), l.name || "Event");
    $(".eventName", li).setAttribute("aria-label", `${l.name || "event"}, press Enter to rename`); $(".eventName", li).title = "Double-click to rename, or press Enter";
    $("[data-event-settings]", li).setAttribute("aria-label", `Edit settings for ${l.name || "event"}`);
    $("[data-event-delete]", li).setAttribute("aria-label", `Delete ${l.name || "event"}`);
    { const u = $("[data-event-unsched]", li); u.setAttribute("aria-label", `Unschedule ${l.name || "event"}`); u.title = "Unschedule: it floats on the screen until you set a time"; }
    $(".tm", li).textContent = part ? partTime(part) : eventTimeText(l);
    li.append(placeChips(l, part));
    if (state.display.labelOrder !== "priority") { const pt = priTags(l); if (pt) $(".nm", li).append(pt); }   // the group says it when grouped by priority
    li.dataset.pri = priKey(l);
    li.classList.toggle("allDay", l.allDay);
    li.classList.toggle("isAlarm", !!l.alarm);
    li.classList.toggle("isHabit", !!l.habit);
    li.classList.toggle("past", isPast);
    agList.appendChild(li);
    agRefs.push({ l, li, part, st: $(".st", li), ck: $(".ck", li), past: isPast, sec });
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
  const addPriorityGroups = (events, isPast = false) => {
    PRI_GROUPS.forEach((g) => {
      const items = events.filter((event) => priKey(event.l) === g.key);
      if (!items.length) return;
      const heading = document.createElement("li");
      heading.className = "agGroup sectionCategoryGroup priGroup";
      heading.style.setProperty("--g", g.color);
      heading.textContent = g.title;
      agList.appendChild(heading);
      items.forEach((event) => addRow(event, true, isPast));
    });
  };
  const addPlaceGroups = (events, isPast = false) => {
    const places = activePlaces(), groups = new Map();
    events.forEach((entry) => {
      const key = entry.part ? entry.part.p.id : (placeParts(entry.l)[0]?.p.id ?? "");
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(entry);
    });
    const rank = (id) => { const i = places.findIndex((p) => p.id === id); return i < 0 ? 1e6 : i; };
    [...groups.entries()].sort(([a], [b]) => rank(a) - rank(b)).forEach(([id, items]) => {
      const p = places.find((x) => x.id === id), heading = document.createElement("li");
      heading.className = "agGroup sectionCategoryGroup priGroup";
      heading.style.setProperty("--g", p ? p.color : "#6b7280");
      heading.textContent = p ? p.name : "No place";
      agList.appendChild(heading);
      items.forEach((entry) => addRow(entry, true, isPast));
    });
  };
  const addGrouped = (events, isPast = false) => {
    const order = state.display.labelOrder;
    if (order === "category") addCategoryGroups(events, isPast);
    else if (order === "priority") addPriorityGroups(events, isPast);
    else if (order === "place") addPlaceGroups(events, isPast);
    else events.forEach((event) => addRow(event, true, isPast));
  };
  const addSectionHeading = (cls, text) => {
    const heading = document.createElement("li");
    heading.className = `agGroup ${cls}`;
    heading.textContent = text;
    agList.appendChild(heading);
  };
  if (happeningNow.length) {
    addSectionHeading("nowGroup", "Happening now");
    addGrouped(happeningNow);
  }
  if (upcoming.length) {
    addSectionHeading("upcomingGroup", "Upcoming");
    addGrouped(upcoming);
  }
  if (past.length) {
    const heading = document.createElement("li");
    heading.className = "agGroup pastGroup";
    const label = document.createElement("span");
    label.textContent = "Past";
    heading.append(label);
    agList.appendChild(heading);
  }
  addGrouped(past, true);
  agEmpty.hidden = agRefs.length > 0;
  applyDone();
  updateAgenda(clockNow());
  if (catUiReady) refreshCatUI();
  refreshViewControls();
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
  // an event (or one place-part of it) crossed from upcoming -> happening now -> past: rebuild so it moves to its new section
  // (skipped while a name is being edited inline, so the input isn't torn down)
  if (!agList.querySelector(".ren") && agRefs.some((r) => r.sec !== secOf(r, now))) { buildAgenda(); return; }
  const m = now.getHours() * 60 + now.getMinutes();
  // minutes until a row starts: a part is judged on its own stretch, a whole event as before
  const until = (r) => (r.part ? (r.sec === "now" ? 0 : (((r.part.from % 1440) + 1440) % 1440) - m) : minutesUntilEvent(r.l, now));
  agRefs.forEach((r) => { r.past = r.part ? r.sec === "past" : eventIsPast(r.l, now); });
  let next = null, best = Infinity;
  agRefs.forEach((r) => {
    if (r.past || r.l.allDay) return;
    const dl = until(r);
    if (dl >= 0 && dl < best) { best = dl; next = r; }
  });
  agRefs.forEach((r) => {
    const d = isChecked(r.l, now), dl = r.l.allDay ? Infinity : until(r);
    r.li.classList.toggle("done", d);
    r.li.classList.toggle("next", r === next);
    r.li.classList.toggle("past", r.past);
    setText(r.ck, d ? "✓" : "");
    r.ck.setAttribute("aria-label", `${d ? "Hide on clock" : "Show on clock"}: ${r.l.name || "event"}`);
    r.ck.setAttribute("aria-pressed", String(d));
    const glowNow = !r.past && !r.l.allDay && state.display.liveList && (r.part ? r.sec === "now" : liveWanted(r.l, now));
    setText(r.st, glowNow ? "now" : (!r.past && r === next ? (dl === 0 ? "now" : `in ${fmtLeft(dl)}`) : ""));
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
  document.addEventListener("agenda-rebuild", () => { if (!agList.querySelector(".ren")) buildAgenda(); });
  agList.addEventListener("click", (e) => {
    if (e.target.closest(".ren")) return;
    const li = e.target.closest(".ag");
    if (!li) return;
    const id = li.dataset.id;
    if (e.target.closest("[data-event-settings]")) openEventSettings(id, e.target.closest("[data-event-settings]"));
    else if (e.target.closest("[data-event-unsched]")) detachEvent(id);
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
