import { fmtHM } from "../domain/time.js";
import { $ } from "../core/constants.js";
import { gear } from "../settings/panel-elements.js";
import { closeLabelsWin } from "./events-window.js";
import { setPanel } from "../views/settings-panel-toggle.js";
import { renderTemplates } from "../templates/manager-views.js";
import { state } from "../store/data.js";

export let lwin, lwBody, manageBtn;
export let twin, wwin;
let wwTab = "planner";
export const closeToolWins = () => { if (!twin.hidden) twin.hidden = true; if (!wwin.hidden) wwin.hidden = true; };
export function openTplWin() {
  setPanel(false); closeLabelsWin(true); wwin.hidden = true;
  twin.hidden = false; renderTemplates(); $("#twClose").focus();
}
export function openWeekWin() {
  setPanel(false); closeLabelsWin(true); twin.hidden = true;
  wwin.hidden = false; setWeekTab(wwTab); renderTemplates(); $("#wwClose").focus();
}
export function closeTplWin() { twin.hidden = true; gear.focus(); }
export function closeWeekWin() { wwin.hidden = true; gear.focus(); }
export function setWeekTab(tab) {
  wwTab = tab;
  $("#wwPlannerView").hidden = tab !== "planner"; $("#wwPlansView").hidden = tab !== "plans"; $("#wwFoot").hidden = tab !== "plans";
  $("#wwTabPlanner").setAttribute("aria-pressed", String(tab === "planner")); $("#wwTabPlans").setAttribute("aria-pressed", String(tab === "plans"));
}
export let eventSettings, eventSettingsBody;
export let eventSettingsTitle;
export let lwEditBtn, lwCatBtn, lwSummary;
export let eventSettingsId = null, eventSettingsReturnFocus = null, lwEdit = false;
export let lwCollapsed;
export const catOf = (l) => state.categories.find((k) => k.id === l.cat);
export const nextFive = () => { const d = new Date(); return fmtHM((Math.ceil((d.getHours() * 60 + d.getMinutes() + 1) / 5) * 5) % 1440); };
export function collapseLabelGroups() {
  lwCollapsed.clear();
  state.categories.forEach((category) => lwCollapsed.add(category.id));
  lwCollapsed.add("");
  lwCollapsed.add("__sequence__");
}
export function setEventSettingsId(value) { return (eventSettingsId = value); }
export function setEventSettingsReturnFocus(value) { return (eventSettingsReturnFocus = value); }
export function setLwEdit(value) { return (lwEdit = value); }

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  /* ---- labels window: grouped by category ---- */
  lwin = $("#lwin");
  lwBody = $("#lwBody");
  manageBtn = $("#manageLabels");
  /* the other two windows (Manage templates, Week planner) work like the events window: one at a time, Esc closes */
  twin = $("#twin");
  wwin = $("#wwin");
  eventSettings = $("#eventSettings");
  eventSettingsBody = $("#eventSettingsBody");
  eventSettingsTitle = $("#eventSettingsTitle");
  lwEditBtn = $("#lwEdit");
  lwCatBtn = $("#lwCat");
  lwSummary = $("#lwSummary");
  lwCollapsed = new Set([...state.categories.map((category) => category.id), "", "__sequence__"]);
}
