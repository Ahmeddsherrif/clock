import { detachEvent } from "../unscheduled/cards-model.js";
import { eventsChanged } from "../store/events.js";
import { $, uid, CAT_COLORS, isCore, UNCATEGORIZED_COLOR, $$ } from "../core/constants.js";
import { col } from "../state/schema.js";
import { save } from "../sync/persistence.js";
import { buildFace } from "../dial/build-face.js";
import { inlineRename } from "../events/inline-rename.js";
import { createLabel } from "../events/create-event.js";
import { pushUndo } from "../components/undo-bar.js";
import { buildAgenda } from "../sidebar/agenda-list.js";
import { gear } from "../settings/panel-elements.js";
import {
  twin, wwin, lwin, collapseLabelGroups, lwEdit, setLwEdit, manageBtn, eventSettingsId, eventSettings,
  eventSettingsReturnFocus, nextFive, lwCollapsed, lwBody, lwEditBtn, lwCatBtn,
} from "./window-state.js";
import { toggleCatVisible } from "../events/category-visibility.js";
import { renderLabelList } from "./events-list.js";
import { closeEventSettings, deleteEvent, placeEventSettings, openEventSettings } from "../events/event-settings.js";
import { setPanel } from "../views/settings-panel-toggle.js";
import { toast } from "../components/toast.js";
import { state } from "../store/data.js";

function openLabelsWin() {
  setPanel(false); twin.hidden = true; wwin.hidden = true;
  lwin.hidden = false;
  collapseLabelGroups();
  setLwEdit(false);
  renderLabelList();
  $("#lwClose").focus();
}
export function closeLabelsWin(quiet) { lwin.hidden = true; setLwEdit(false); if (quiet !== true) gear.focus(); }
function addLabelHere(cat) {
  const l = createLabel({ time: nextFive(), cat });
  if (!l) return;
  setLwEdit(false);
  lwCollapsed.delete(state.display.labelOrder === "time" ? "__sequence__" : cat || "");
  renderLabelList();
  const name = $(`.lrow[data-id="${l.id}"] .eventName`, lwBody);
  if (name) { name.scrollIntoView({ block: "nearest" }); inlineRename(name, l.id); }
}
function setLabelOrder(order) {
  if (!["category", "time", "priority", "place"].includes(order)) return;
  state.display.labelOrder = order;
  $("#labelOrder").value = order;
  $("#lwOrder").value = order;
  collapseLabelGroups();
  buildAgenda();
  renderLabelList();
  save();
}

export function handleLabelInput(e) {
  const el = e.target;
  if (el.dataset.cf) {                          // category name / color
    if (el.dataset.cf === "uncategorizedColor") {
      state.uncategorizedColor = col(el.value, UNCATEGORIZED_COLOR);
      buildFace();
      save();
      return;
    }
    const k = state.categories.find((x) => x.id === el.closest(".lgh").dataset.cat);
    if (!k) return;
    if (el.dataset.cf === "name" && isCore(k.id)) { el.value = k.name; return; }
    if (el.dataset.cf === "name") k.name = el.value.slice(0, 14);
    else { k.color = el.value; state.labels.forEach((l) => { if (l.cat === k.id) l.color = k.color; }); buildFace(); }
    save();
    return;
  }
}
function handleLabelChange(e) {
  const d = e.target.dataset;
  if (d && ["color", "uncategorizedColor"].includes(d.cf)) renderLabelList();
}

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  manageBtn?.addEventListener("click", () => openLabelsWin());
  $("#lwClose").addEventListener("click", closeLabelsWin);
  $("#eventSettingsClose").addEventListener("click", closeEventSettings);
  $("#eventSettingsDone").addEventListener("click", closeEventSettings);
  $("#eventSettingsDelete").addEventListener("click", () => { if (eventSettingsId) deleteEvent(eventSettingsId); });
  // Tab stays inside the open settings
  eventSettings.addEventListener("keydown", (e) => {
    if (e.key !== "Tab") return;
    const items = [...$(".eventSettingsPanel", eventSettings).querySelectorAll("button, input, select, summary")].filter((el) => !el.disabled && el.offsetParent !== null);
    if (!items.length) return;
    const first = items[0], last = items[items.length - 1];
    if (e.shiftKey && (document.activeElement === first || !items.includes(document.activeElement))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });
  addEventListener("resize", () => { if (!eventSettings.hidden) placeEventSettings(eventSettingsReturnFocus); });
  eventSettings.addEventListener("click", (e) => {
    if (e.target.closest("[data-settings-close]")) closeEventSettings();
  });
  $("#labelOrder").addEventListener("change", (e) => setLabelOrder(e.target.value));
  $("#lwOrder").addEventListener("change", (e) => setLabelOrder(e.target.value));
  $("#lwAdd").addEventListener("click", () => addLabelHere(""));
  lwEditBtn.addEventListener("click", () => {
    setLwEdit(!lwEdit);
    if (lwEdit) collapseLabelGroups();
    renderLabelList();
  });
  lwCatBtn.addEventListener("click", () => {
    if (state.categories.length >= 12) return toast("12 categories is the max");
    const k = { id: uid(), name: "New category", color: CAT_COLORS[Math.max(0, state.categories.filter((x) => !isCore(x.id)).length) % CAT_COLORS.length] };
    collapseLabelGroups();
    state.categories.push(k);
    lwCollapsed.add(k.id);
    setLwEdit(true);
    renderLabelList(); save();
    const inp = $(`.lgh[data-cat="${k.id}"] [data-cf=name]`, lwBody);
    if (inp) { inp.focus(); inp.select(); }
  });
  lwBody.addEventListener("input", handleLabelInput);
  lwBody.addEventListener("change", handleLabelChange);

  // double-click: the name renames it, the rest of the row opens its settings
  lwBody.addEventListener("dblclick", (e) => {
    const row = e.target.closest(".lrow");
    if (!row || e.target.closest(".ren, .eventAction")) return;
    const name = e.target.closest(".eventName");
    if (name) inlineRename(name, row.dataset.id); else openEventSettings(row.dataset.id, row);
  });
  lwBody.addEventListener("click", (e) => {
    const t = e.target;
    const row = t.closest(".lrow");
    if (row && t.closest("[data-event-settings]")) {
      openEventSettings(row.dataset.id, t.closest("[data-event-settings]"));
      return;
    }
    if (row && t.closest("[data-event-unsched]")) { detachEvent(row.dataset.id); return; }
    if (row && t.closest("[data-event-delete]")) {
      deleteEvent(row.dataset.id);
      return;
    }
    const cvis = t.closest("[data-cvis]");
    if (cvis) { toggleCatVisible(cvis.dataset.cvis); return; }
    const gadd = t.closest("[data-gadd]");
    if (gadd) { addLabelHere(gadd.dataset.cat); return; }
    const cdel = t.closest("[data-cdel]");
    if (cdel) {
      const k = state.categories.find((x) => x.id === cdel.closest(".lgh").dataset.cat);
      if (!k) return;
      if (isCore(k.id)) return toast(`${k.name} is a default category, so it stays. You can change its color.`);
      const idx = state.categories.indexOf(k), moved = state.labels.filter((l) => l.cat === k.id);
      state.categories = state.categories.filter((x) => x !== k);
      const wasOff = state.display.hiddenCats.includes(k.id);
      state.display.hiddenCats = state.display.hiddenCats.filter((x) => x !== k.id);
      moved.forEach((l) => { l.cat = ""; });
      lwCollapsed.delete(k.id);
      lwCollapsed.add("");
      pushUndo(`Removed ${k.name}`, () => {
        state.categories.splice(Math.min(idx, state.categories.length), 0, k);
        moved.forEach((l) => { l.cat = k.id; });
        if (wasOff) state.display.hiddenCats.push(k.id);
        lwCollapsed.add(k.id);
        eventsChanged();
      });
      eventsChanged();
      return;
    }
    const toggle = t.closest(".lgh-toggle");
    if (toggle && !lwEdit) {
      const id = toggle.dataset.cat;
      if (lwCollapsed.has(id)) lwCollapsed.delete(id); else lwCollapsed.add(id);
      renderLabelList();
      const nextToggle = $$(".lgh-toggle", lwBody).find((button) => button.dataset.cat === id);
      if (nextToggle) nextToggle.focus();
      return;
    }
  });
}
