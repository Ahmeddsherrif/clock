import { toggleScheduled } from "../events/event-settings.js";
import { $, MAX_NAME } from "../core/constants.js";
import { mkEl } from "../core/utils.js";
import { save } from "../sync/persistence.js";
import { tailDrag } from "../dial/arc-handles.js";
import { cardDrag, drag } from "../interactions/drag-event.js";
import { quick } from "../events/category-picker.js";
import { pushUndo } from "../components/undo-bar.js";
import { applyAgendaCollapsed } from "../sidebar/readout-and-panel.js";
import { panel } from "../settings/panel-elements.js";
import { lwin, twin, wwin, eventSettings } from "../windows/window-state.js";
import { evMenu } from "../events/context-menu.js";
import { setPanel } from "../views/settings-panel-toggle.js";
import { visPop } from "../views/visibility-menu.js";
import { toast } from "../components/toast.js";
import { looseHidden, usList, addCard, usAddBtn, usEmpty, modeCards, inMode } from "./cards-model.js";
import { renderAgain, renderCards } from "./cards-view.js";
import { lastCardDrag } from "./cards-drag.js";
import { tpop, nc, cpop, openNewCard } from "./popups.js";
import { state } from "../store/data.js";
import { pfxRowHTML, startPrefix, rememberPrefix, fullName } from "../core/prefix.js";

// a double-click on empty space (the background itself: not the clock, a list, a panel or a card)
const overlayOpen = () => !panel.hidden || !lwin.hidden || !twin.hidden || !wwin.hidden || !eventSettings.hidden || !quick.hidden || !evMenu.hidden || !visPop.hidden
  || !$("#gaugePop").hidden || !tpop.hidden || !nc.hidden || !cpop.hidden || !!$(".timerAdd:not([hidden])") || !!$(".catPop:not([hidden])") || document.body.classList.contains("drawerOpen");
const isBackground = (t) => t === document.body || t === document.documentElement || t === $(".stage");
let bgPress = null;

// the + in the sidebar: a line to type in, at the top of the list (it always parks the card in the list)
function openUsInline() {
  let li = $(".usNew", usList);
  if (!li) {
    li = mkEl("li", "usNew", pfxRowHTML({ max: MAX_NAME, placeholder: "Jot it down, set the time later", aria: "New unscheduled event", preClass: "usPre", nmClass: "usNm" }));
    usList.prepend(li);
    const input = $(".usNm", li), pre = $(".usPre", li); startPrefix(pre);
    const end = () => { if (li.isConnected) li.remove(); if (renderAgain) renderCards(); };
    pre.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") input.focus(); else if (e.key === "Escape") { e.preventDefault(); end(); usAddBtn.focus(); } });
    pre.addEventListener("blur", () => { if (!input.value.trim() && document.activeElement !== input) setTimeout(() => { if (document.activeElement !== input && document.activeElement !== pre) end(); }, 120); });
    input.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter") { e.preventDefault(); const name = fullName(pre, input, MAX_NAME); if (!name) return; rememberPrefix(pre); li.remove(); addCard({ name, cat: "", pos: null }); openUsInline(); }
      else if (e.key === "Escape") { e.preventDefault(); end(); usAddBtn.focus(); }
    });
    input.addEventListener("blur", () => { if (!input.value.trim()) setTimeout(() => { if (document.activeElement !== pre) end(); }, 120); });
  }
  usEmpty.hidden = true;
  $(".usNm", li).focus();
}

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  document.addEventListener("pointerdown", (e) => {
    bgPress = null;
    if (e.button > 0 || !e.isPrimary || !isBackground(e.target) || !state.display.looseTap || looseHidden() || overlayOpen() || cardDrag || drag || tailDrag) return;
    bgPress = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId };
  });
  // opened from the double-click (the second press of bgPress is the one that counts): a single click does nothing
  document.addEventListener("dblclick", (e) => {
    const p = bgPress; bgPress = null;
    if (!p || !isBackground(e.target) || performance.now() - p.t > 700 || Math.hypot(e.clientX - p.x, e.clientY - p.y) > 12) return;
    if (performance.now() - lastCardDrag < 400 || overlayOpen()) return;
    e.preventDefault();
    openNewCard(p.x, p.y, state.display.looseNew !== "list");
  });
  document.addEventListener("keydown", (e) => {
    if (!state.display.shortcuts || (e.key !== "n" && e.key !== "N")) return;
    if (e.ctrlKey || e.metaKey || e.altKey || ["input", "select", "textarea"].includes((e.target.tagName || "").toLowerCase()) || e.target.isContentEditable) return;
    if (looseHidden() || overlayOpen()) return;
    e.preventDefault();
    openNewCard(innerWidth / 2, innerHeight * 0.3, state.display.looseNew !== "list");
  });
  usAddBtn.addEventListener("click", openUsInline);
  $("#openUnsched").addEventListener("click", () => {
    setPanel(false);
    const dm = matchMedia("(max-width: 1199px), (max-aspect-ratio: 1/1)");
    if (dm.matches) { if (!document.body.classList.contains("drawerLeft")) $("#agendaToggle").click(); }
    else if (state.display.agendaCollapsed) { state.display.agendaCollapsed = false; applyAgendaCollapsed(); save(); }
    setTimeout(openUsInline, 60);
  });
  $("#looseDock").addEventListener("click", () => {
    const moved = modeCards().filter((k) => k.pos);
    if (!moved.length) return toast("Nothing is floating");
    const before = moved.map((k) => k.pos);
    moved.forEach((k) => { k.pos = null; });
    renderCards(); save();
    pushUndo(`Moved ${moved.length} to the list`, () => { moved.forEach((k, i) => { k.pos = before[i]; }); renderCards(); save(); });
  });
  $("#looseClear").addEventListener("click", (e) => {
    const b = e.currentTarget;
    if (!modeCards().length) return toast("Nothing to delete");
    if (b.dataset.sure !== "1") { b.dataset.sure = "1"; b.textContent = "Tap again to delete all"; setTimeout(() => { b.dataset.sure = ""; b.textContent = "Delete all"; }, 4000); return; }
    b.dataset.sure = ""; b.textContent = "Delete all";
    const all = modeCards();
    state.cards = state.cards.filter((k) => !inMode(k)); renderCards(); save();
    pushUndo(`Deleted ${all.length} unscheduled`, () => { state.cards = state.cards.concat(all); renderCards(); save(); });
  });

  // drop-in places for detaching: the event menu and the event settings
  $("#eventSettingsDetach").addEventListener("click", toggleScheduled);
}
