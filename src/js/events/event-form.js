import { groupHeadButtons } from "../shared/group-card.js";
import { itemForm } from "../shared/item-form.js";
import { PRIORITY_ROW_HTML, mountPriority } from "../shared/item-form-parts.js";
import { paintName, splitPrefix, joinPrefix, pfxRowHTML } from "../core/prefix.js";
import { fmt12 } from "../domain/time.js";
import { MAX_NAME, $, $$, UNCATEGORIZED_COLOR, uid, isCore, LOCK_ICON, EYE_OFF_ICON, EYE_ICON, GEAR_ICON } from "../core/constants.js";
import { mkEl } from "../core/utils.js";
import { soundOpts, pickSound } from "../state/schema.js";
import { eventColor } from "../state/load-and-backups.js";
import { catHidden } from "../schedule/day-view.js";
import { initT12 } from "../components/time-picker.js";
import { mountCatPicker } from "./category-picker.js";
import { playChime } from "../audio/chime-player.js";
import { lwCollapsed, lwEdit } from "../windows/window-state.js";
import { toast } from "../components/toast.js";
import { state } from "../store/data.js";
import { editingTpl } from "../schedule/day-view.js";
import { dayKey } from "../domain/time.js";
import { placeChoices } from "../places/places.js";

/* The event settings form and the add pop-up are the ONE shared item form (shared/item-form.js), configured by KINDS.event.features.
   `model` is the event itself (settings) or a draft (add); onChange(field) runs after the model has been updated. */
export function eventForm(model, { isNew = false, unscheduled = false, onChange = () => {}, pool = null, onPool = () => {} } = {}) {
  const habit = !!(unscheduled && pool && String(model.id || "").startsWith("quota_"));   // a weekly habit has no time of its own
  return itemForm("event", model, { isNew, unscheduled, habit, onChange, pool, onPool, placeChoices });
}

export function groupEl(g) {
  const id = g.isUncategorized ? "" : g.c ? g.c.id : "";
  const closed = lwCollapsed.has(id);
  const sec = mkEl("section", "lg0");
  sec.style.setProperty("--c", g.isUncategorized ? state.uncategorizedColor : g.c ? g.c.color : UNCATEGORIZED_COLOR);
  const head = mkEl("div", "lgh");
  head.dataset.cat = id;
  const items = mkEl("div", "lgItems");
  items.id = `label-items-${uid()}`;
  if (lwEdit && g.isUncategorized) {
    head.innerHTML = '<span class="uncategorizedEditorName">No category color</span><input type="color" data-cf="uncategorizedColor" aria-label="No category color" />';
    $("[data-cf=uncategorizedColor]", head).value = state.uncategorizedColor;
  } else if (lwEdit && g.c && !g.isSequence) {
    const locked = isCore(g.c.id);
    head.innerHTML = '<input type="color" data-cf="color" aria-label="Category color" /><input class="txt" data-cf="name" maxlength="14" aria-label="Category name" />' +
      (locked ? `<span class="coreLock" role="img" title="Default category: you can change its color, but not its name, and it can't be deleted" aria-label="${g.c.name} is a default category and can't be deleted">${LOCK_ICON}</span>`
              : '<button type="button" class="icon" data-cdel aria-label="Delete category">✕</button>');
    $("[data-cf=color]", head).value = g.c.color;
    $("[data-cf=name]", head).value = g.c.name;
    if (locked) { $("[data-cf=name]", head).readOnly = true; head.classList.add("core"); $("[data-cf=color]", head).setAttribute("aria-label", `${g.c.name} color`); }
    else $("[data-cdel]", head).setAttribute("aria-label", `Delete ${g.c.name} category`);
  } else {
    const nm0 = g.isSequence ? "All events" : g.c ? g.c.name : "No category";
    const { toggle, add } = groupHeadButtons({ name: nm0, count: g.items.length, closed, controls: items.id, toggleData: { cat: id }, addLabel: `Add event to ${nm0}`, addData: { gadd: "", cat: g.isSequence ? "" : id } });
    const off = !g.isSequence && catHidden(id);
    sec.classList.toggle("catOff", off);
    let vis = null;
    if (!g.isSequence) {
      vis = mkEl("button", "icon lgh-vis", off ? EYE_OFF_ICON : EYE_ICON);
      vis.type = "button";
      vis.dataset.cvis = id;
      vis.setAttribute("aria-pressed", String(!off));
      const nm = g.c ? g.c.name : "No category";
      vis.setAttribute("aria-label", `${off ? "Show" : "Hide"} ${nm} on the clock`);
      vis.title = off ? `${nm} is hidden. Click to show it on the clock.` : `Hide ${nm} from the clock`;
    }
    head.append(...[toggle, vis, add].filter(Boolean));
  }
  sec.appendChild(head);
  items.hidden = lwEdit || closed;
  if (!lwEdit && !closed) {
    if (!g.items.length) items.appendChild(mkEl("p", "lgEmpty", "No events here yet. Use + to add one."));
    g.items.forEach((l) => {
    const row = mkEl("div", "lrow", `<i></i><span class="rowLabel"><span class="category"></span><button type="button" class="eventName"></button></span><span class="t"></span><span class="eventRowActions"><button type="button" class="eventAction" data-event-settings>${GEAR_ICON}</button><button type="button" class="eventAction unschedEventAction" data-event-unsched>−</button><button type="button" class="eventAction deleteEventAction" data-event-delete>×</button></span>`);
      row.dataset.id = l.id;
      const labelCategory = state.categories.find((category) => category.id === l.cat);
      $(".category", row).textContent = g.isSequence
        ? `${labelCategory ? labelCategory.name : "No category"}`
        : "";
      row.style.setProperty("--c", eventColor(l));
      paintName($(".eventName", row), l.name || "Event");
      $(".eventName", row).setAttribute("aria-label", `${l.name || "event"}, press Enter to rename`); $(".eventName", row).title = "Double-click to rename, or press Enter";
      $("[data-event-settings]", row).setAttribute("aria-label", `Edit settings for ${l.name || "event"}`);
      $("[data-event-delete]", row).setAttribute("aria-label", `Delete ${l.name || "event"}`);
      { const u = $("[data-event-unsched]", row); u.setAttribute("aria-label", `Unschedule ${l.name || "event"}`); u.title = "Unschedule: it floats on the screen until you set a time"; }
      $(".t", row).textContent = l.allDay ? "All day" : fmt12(l.time);
      items.appendChild(row);
    });
  }
  sec.appendChild(items);
  return sec;
}
