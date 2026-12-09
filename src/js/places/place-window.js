import { unscheduleItem } from "../shared/card-store.js";
import { toMin, wrapDay, dayKey, dateFromKey, durText } from "../domain/time.js";
import { clockNow, editingTpl } from "../schedule/day-view.js";
import { state } from "../store/data.js";
import { refreshUI } from "../settings/refresh-ui.js";
import { toast } from "../components/toast.js";
import { setPanel } from "../views/settings-panel-toggle.js";
import { placeLabelItems } from "../dial/face.js";
import { setPlaceEnsurer } from "../store/events.js";
import { KINDS, registerKind, kindShown } from "../shared/item-kinds.js";
import { GEAR_ICON } from "../core/constants.js";
import { pushUndo } from "../components/undo-bar.js";
import { eventSettingsId } from "../windows/window-state.js";
import { closeEventSettings } from "../events/event-settings.js";
import { renameRow, autoGrow } from "../core/prefix.js";
import { emit } from "../store/bus.js";
import { activePlaces, placesForDate } from "./places-model.js";
import { placeParts } from "./place-dial.js";
import { places, applies, editable, tplName, listed, lenOf, clash, freeSlot } from "./places-model.js";
import { clampLeft, clampTop } from "../ui/popup-position.js";
import { renderPlaces, pcol, initDial, placeUi } from "./place-dial.js";
import { openItemSettings } from "../shared/item-settings.js";
import { removeCardFrom } from "../shared/card-store.js";
import { createKindList } from "../shared/kind-list.js";
import { timedItemForm, openAddPopup } from "../shared/kind-forms.js";
import { commit, ensurePlaceFor, placeChoices } from "./place-data.js";
import { closeOnEscapeKey } from "../ui/dismiss.js";
import { settingsChanged } from "../store/settings.js";

/* The place feature supplies only what is place-specific (which places apply, overlap rules, the dial); the list window, the forms and the
   add pop-up are the shared ones (shared/kind-list.js, shared/kind-forms.js), configured by KINDS.place and this api. */
const api = {
  items: places, listed, editable, applies, tplName, lenOf, clash, freeSlot, commit, color: pcol,
  ctx: () => ({ tpl: editingTpl || "", date: editingTpl ? "" : dayKey(clockNow()) }),
  openSettings: (p, anchor) => openPlaceSettings(p, anchor),
  remove: (p) => removePlace(p),
  add: () => addPlaceFn(),
  reveal: () => { if (!kindShown(state.display, "place")) { state.display[KINDS.place.display.show] = true; refreshUI(); } },
  afterDraw: () => {
    document.querySelectorAll('#pwin [data-pick="display.plannedDay"] button').forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.v === (state.display.plannedDay || "keep"))));
    emit("places-rendered");
  },
};
const addPlaceFn = (at, x, y, edit) => openAddPopup("place", api, { at, x, y, edit });
const kindList = createKindList("place", api), drawList = kindList.draw;
let pop;
/** add a place starting at `startMin` (minutes since midnight) in the current mode (today / design / plan); places always have a time */
registerKind("place", {
  ops: {   // the operations Today and the calendar share (shared/item-ops.js)
    open: (id, anchor) => { const p = places().find((x) => x.id === id); if (p) openPlaceSettings(p, anchor); },
    unschedule: (id, o = {}) => { const p = places().find((x) => x.id === id); if (p) { if (o.toList) unscheduleItem("place", p, { toList: true }); else emit("place-unschedule", { p }); } },
    remove: (id) => { const p = places().find((x) => x.id === id); if (p) removePlace(p); },
  },
  calendar: {   // what a click or drag on empty calendar space creates (calendar/calendar-view.js asks the kind, it does not know places)
    occupied: (key) => placesForDate(dateFromKey(key)),

    dialog: (key, existing, anchor, from, to) => {
      const r = anchor.getBoundingClientRect(), len = from != null && to != null ? (((to - from) % 1440) + 1440) % 1440 || 1440 : undefined;
      openAddPopup("place", { ...api, ctx: () => ({ tpl: "", date: key }) }, { at: from, len, x: r.left + r.width / 2, y: r.bottom, edit: existing || undefined });
    },
  },
  choices: () => placeChoices(),   // what other kinds can be grouped by (shared/list-groups.js groupBy)
  filterItems: () => activePlaces(),   // the sidebar Filter section
  eventRefs: (l) => placeParts(l).map((x) => x.p.id),   // the places an event is in
  addAt: (time, x, y) => addPlaceAt(toMin(time), x, y),
  deleteShown: () => { const p = places().find((x) => x.id === eventSettingsId), k = (state.placeCards || []).find((x) => x.id === eventSettingsId); if (p) removePlace(p); else if (k) { closeEventSettings(); removeCardFrom("place", k); } else closeEventSettings(); },   // the shared settings window is showing a place
});
export function addPlaceAt(startMin, x, y) { addPlaceFn(typeof startMin === "number" ? wrapDay(startMin) : undefined, x, y); }

/** double-click a place pill: the pill turns into prefix + name boxes with the gear inside it, like editing an event pill.
    Enter / click away saves, Escape cancels, the gear saves and opens the settings. */
let editPill = null;
function editPlacePill(p, lbl) {
  if (!editable(p)) { toast("Belongs to another mode: switch mode to edit it"); return; }
  if (editPill) editPill.finish(true);
  const bg = lbl.querySelector(".plLbBg"); if (!bg) return;
  const r = bg.getBoundingClientRect(), tm = lbl.querySelector(".plLbTime"), ap = lbl.querySelector(".plLbApTxt");
  const pill = document.createElement("div"); pill.className = "plEditPill"; pill.style.setProperty("--c", pcol(p));
  pill.style.height = Math.round(r.height) + "px";
  pill.innerHTML = '<svg class="pepPin" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-6.5-5.7-6.5-11a6.5 6.5 0 0 1 13 0c0 5.3-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/></svg>';
  const rr = renameRow(p.name, 60, "plInlineRen"); pill.append(rr.row);
  const t = document.createElement("span"); t.className = "pepTime"; t.textContent = tm ? tm.textContent : "";
  const c = document.createElement("span"); c.className = "pepAp"; c.textContent = ap ? ap.textContent : "";
  const g = document.createElement("button"); g.type = "button"; g.className = "renGear pepGear"; g.innerHTML = GEAR_ICON; g.title = "Place settings"; g.setAttribute("aria-label", `Edit settings for ${p.name || "place"}`);
  pill.append(t, c, g);
  document.body.append(pill);
  lbl.style.opacity = "0"; lbl.style.pointerEvents = "none";
  const fit = () => { const w = pill.offsetWidth; pill.style.left = clampLeft(r.left, w) + "px"; pill.style.top = clampTop(r.top, pill.offsetHeight) + "px"; };
  autoGrow(rr, { onGrow: fit }); fit(); rr.nm.focus(); rr.nm.select();
  let fin = false;
  const finish = (ok) => {
    if (fin) return; fin = true; editPill = null;
    const v = rr.value(); pill.remove(); lbl.style.opacity = ""; lbl.style.pointerEvents = "";
    if (ok && v && v !== p.name) { p.name = v; commit(); }
  };
  editPill = { finish };
  rr.row.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") { e.preventDefault(); finish(true); } else if (e.key === "Escape") { e.preventDefault(); finish(false); } });
  rr.row.addEventListener("focusout", (e) => { if (!rr.inRow(e) && e.relatedTarget !== g) finish(true); });
  const keep = (e) => e.preventDefault();   // pressing the gear must not close the editor first
  g.addEventListener("pointerdown", keep); g.addEventListener("mousedown", keep);
  g.addEventListener("blur", (e) => { if (!rr.row.contains(e.relatedTarget)) finish(true); });
  g.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Escape") { e.preventDefault(); finish(false); } });
  g.addEventListener("click", (e) => { e.stopPropagation(); finish(true); setTimeout(() => { const it = placeLabelItems.find((x) => x.p === p && x.lbl.isConnected); openPlaceSettings(p, it ? it.lbl : document.body); }, 0); });
  pill.addEventListener("pointerdown", (e) => e.stopPropagation());
}
function removePlace(p) {
  const i = places().indexOf(p); if (i < 0) return;
  if (eventSettingsId === p.id) closeEventSettings();
  state.places = places().filter((x) => x !== p); commit();
  pushUndo(`Removed place: ${p.name || "place"}`, () => { places().push(p); commit(); });
}
/* the settings of one place open in the same window as an event's settings: same header, form fields and footer */
function openPlaceSettings(p, anchor) {
  if (!editable(p)) { toast("Belongs to another mode: switch mode to edit it"); return; }
  openItemSettings("place", { id: p.id, title: `${p.name || "Place"} settings`, form: timedItemForm("place", p, api), deleteLabel: "Delete place", anchor,
    detach: { label: "Unschedule", title: "Take it off the clock and keep it as a floating place" } });
}

const OTHER_WINS = ["#lwin", "#twin", "#wwin"];
export function closePlacesWin(quiet) { if (!pop || pop.hidden) return; pop.hidden = true; const b = document.getElementById("placeBtn"); if (b) b.setAttribute("aria-expanded", "false"); if (quiet !== true) { const g = document.getElementById("gear"); if (g) g.focus(); } }
function togglePop(force) {
  const open = force !== undefined ? force : pop.hidden;
  if (open) { setPanel(false); OTHER_WINS.forEach((id) => { const w = document.querySelector(id); if (w) w.hidden = true; }); }
  pop.hidden = !open;
  document.getElementById("placeBtn").setAttribute("aria-expanded", String(open));
  if (open) { drawList(); document.getElementById("pwClose").focus(); }
}

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  setPlaceEnsurer(ensurePlaceFor);
  const btn = document.getElementById("placeBtn");
  pop = document.getElementById("pwin"); initDial();
  btn.addEventListener("click", (e) => { e.stopPropagation(); togglePop(); });
  const mp = document.getElementById("managePlaces"); if (mp) mp.addEventListener("click", () => togglePop(true));
  document.getElementById("pwClose").onclick = () => closePlacesWin();
  { const o = document.getElementById("pwOrder"); if (o) o.addEventListener("change", () => kindList.setOrder(o.value)); }
  // opening events / templates / week planner closes this window (one window at a time)
  ["#manageLabels", "#manageTemplates"].forEach((id) => { const b = document.querySelector(id); if (b) b.addEventListener("click", () => closePlacesWin(true)); });
  document.addEventListener("click", (e) => {
    const b = e.target.closest('[data-pick="display.plannedDay"] button');
    if (!b) return;
    state.display.plannedDay = b.dataset.v === "replace" ? "replace" : "keep"; settingsChanged(); renderPlaces();
  });
  document.getElementById("plAddBtn").addEventListener("click", () => addPlaceFn());
  const openSet = () => { closePlacesWin(true); setPanel(true); const d = document.getElementById("secPlaces"); if (d) { d.open = true; d.scrollIntoView({ block: "nearest" }); } };
  const os = document.getElementById("plOpenSettings"); if (os) os.addEventListener("click", openSet);
  const pm = document.getElementById("plManageBtn"); if (pm) pm.addEventListener("click", () => togglePop(true));
  closeOnEscapeKey(() => !pop.hidden, () => closePlacesWin(), { when: () => !document.querySelector(".eventSettingsDialog:not([hidden])") });
  renderPlaces();
}

/** the pieces the Places sidebar reuses (scheduled list rows, gear, delete, free-slot search, overlap check) */
export const placeApi = {
  listed, editable, applies, places, lenOf, dur: (p) => durText(lenOf(p)), freeSlot, clash, commit, removePlace, openPlaceSettings, addPlace: (...a) => addPlaceFn(...a),
  ctx: api.ctx,
};

placeUi.drawList = drawList; placeUi.editPill = editPlacePill; placeUi.remove = removePlace; placeUi.settings = openPlaceSettings;
