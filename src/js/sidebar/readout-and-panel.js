import { $ } from "../core/constants.js";
import { save } from "../sync/persistence.js";
import { layoutLabels } from "../dial/leader-lines.js";
import { state } from "../store/data.js";

export let rdTime, rdNext;
export const setText = (el, t) => { if (el && el.textContent !== t) el.textContent = t; };
export let lastRd = 0, lastRdReal = 0;
export let agList, agEmpty;
let agenda;
let agendaBody, agendaToggle;
export let agRefs = [];
export function applyAgendaCollapsed() {
  const collapsed = state.display.agendaCollapsed;
  agendaBody.hidden = collapsed;
  agenda.classList.toggle("collapsed", collapsed);
  requestAnimationFrame(layoutLabels);
  agendaToggle.setAttribute("aria-expanded", String(!collapsed));
  agendaToggle.setAttribute("aria-label", collapsed ? "Show event list" : "Hide event list");
  agendaToggle.title = collapsed ? "Show event list" : "Hide event list";
}
export function setLastRd(value) { return (lastRd = value); }
export function setLastRdReal(value) { return (lastRdReal = value); }
export function setAgRefs(value) { return (agRefs = value); }

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  /* ---- text readout ---- */
  rdTime = $("#rdTime");
  rdNext = $("#rdNext");

  /* ---- today's list: tap to check an event off ---- */
  agenda = $("#agenda");
  agList = $("#agList");
  agEmpty = $("#agEmpty");
  agendaBody = $("#agendaBody");
  agendaToggle = $("#agendaToggle");
  agendaToggle.addEventListener("click", () => {
    state.display.agendaCollapsed = !state.display.agendaCollapsed;
    applyAgendaCollapsed();
    save();
  });
  applyAgendaCollapsed();
}
