import { PRI_GROUPS, priKey } from "../domain/priority.js";
import { subscribe } from "../store/bus.js";
import { toMin } from "../domain/time.js";
import { $ } from "../core/constants.js";
import { mkEl } from "../core/utils.js";
import { editingTpl } from "../schedule/day-view.js";
import { setText } from "../sidebar/readout-and-panel.js";
import { lwEdit, lwSummary, lwin, lwBody, lwEditBtn } from "./window-state.js";
import { groupEl } from "../events/event-form.js";
import { catFilterEl } from "../events/category-visibility.js";
import { catUiReady } from "../views/visibility-menu.js";
import { refreshCatUI } from "../views/category-dropdown.js";
import { state } from "../store/data.js";
import { placeChoices, placeNameOf } from "../places/places.js";

export function renderLabelList() {
  const shown = state.labels.filter((l) => (l.tpl || "") === editingTpl);   // normal events, or the template being designed
  setText($("#manageLabelsSub"), shown.length ? `${shown.length} event${shown.length === 1 ? "" : "s"} · edit, move, delete` : "No events yet");
  $("#lwOrder").value = state.display.labelOrder;
  $("#lwOrder").disabled = lwEdit;
  lwSummary.textContent = shown.length
    ? `${shown.length} event${shown.length === 1 ? "" : "s"} · double-click a name to rename, a row for settings`
    : "No events yet · add one below";
  if (catUiReady) refreshCatUI();   // category renamed / recolored / added / deleted: the dropdown follows
  if (lwin.hidden) return;
  const keep = lwBody.scrollTop;
  lwBody.textContent = "";
  const ordered = [...shown].sort((p, q) =>
    p.date.localeCompare(q.date) || Number(q.allDay) - Number(p.allDay) || toMin(p.time) - toMin(q.time)
  );
  let groups;
  if (state.display.labelOrder === "time" && !lwEdit) {
    groups = [{
      c: { id: "__sequence__", name: "All events", color: "#959cab" },
      items: ordered,
      isSequence: true,
    }];
  } else if (state.display.labelOrder === "place" && !lwEdit) {
    const names = placeChoices().map((c) => ({ name: c.name, color: c.color })), seen = new Set();
    groups = [...names, { name: "No place", color: "#6b7280", none: true }].filter((g) => { const k = g.name.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; })
      .map((g) => ({ c: { id: "__place_" + g.name, name: g.name, color: g.color }, items: ordered.filter((l) => (g.none ? !placeNameOf(l) : placeNameOf(l).toLowerCase() === g.name.toLowerCase())), isSequence: true })).filter((g) => g.items.length);
  } else if (state.display.labelOrder === "priority" && !lwEdit) {
    groups = PRI_GROUPS.map((g) => ({ c: { id: "__pri_" + g.key, name: g.title, color: g.color }, items: ordered.filter((l) => priKey(l) === g.key), isSequence: true })).filter((g) => g.items.length);
  } else {
    groups = state.categories.map((c) => ({ c, items: [] }));
    const none = { c: null, items: [], isUncategorized: true };
    ordered.forEach((l) => (groups.find((g) => g.c && g.c.id === l.cat) || none).items.push(l));
    if (none.items.length || lwEdit) groups.push(none);
  }
  if (!lwEdit) lwBody.appendChild(catFilterEl(shown));
  groups.forEach((g) => lwBody.appendChild(groupEl(g)));
  if (!groups.length) lwBody.appendChild(mkEl("p", "note", "No events yet."));
  setText(lwEditBtn, lwEdit ? "Done editing" : "Edit categories");
  lwEditBtn.setAttribute("aria-pressed", String(lwEdit));
  lwBody.scrollTop = keep;
}

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  subscribe("events", renderLabelList);
}
