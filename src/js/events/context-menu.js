import { closeOnEscape, closeOnOutside } from "../ui/dismiss.js";
import { eventsChanged, updateEvent } from "../store/events.js";
import { pushUndo } from "../components/undo-bar.js";
import { $ } from "../core/constants.js";
import { mkEl } from "../core/utils.js";
import { marksEl, labelNodes } from "../dial/face.js";
import { inlineRename, startPillRename } from "./inline-rename.js";
import { agList } from "../sidebar/readout-and-panel.js";
import { lwBody } from "../windows/window-state.js";
import { openEventSettings, deleteEvent } from "./event-settings.js";
import { detachEvent } from "../unscheduled/cards-model.js";
import { state } from "../store/data.js";
import { clampLeft, clampTop } from "../ui/popup-position.js";

export let evMenu;
let evMenuCtx = null;
export function hideEventMenu() { if (!evMenu.hidden) { evMenu.hidden = true; evMenuCtx = null; } }
export function showEventMenu(x, y, id, rename, anchor, touch = false) {
  const l = state.labels.find((x) => x.id === id);
  if (!l) return;
  const items = [["rename", "Rename"], ["settings", "Settings"], ["detach", "Unschedule"], ["delete", "Delete"]];
  showMenu(x, y, items, (a) => {
    if (a === "rename") { if (rename) rename(); }
    else if (a === "settings") openEventSettings(id, anchor);
    else if (a === "detach") detachEvent(id);
    else deleteEvent(id);
  }, touch);
}
// a small actions menu at (x, y). items: [action, label]; "del" and "delete" are marked as destructive
export function showMenu(x, y, items, pick, touch = false) {
  evMenu.textContent = "";
  items.forEach(([a, text]) => {
    const b = mkEl("button", a === "del" || a === "delete" ? "danger" : "");
    b.type = "button"; b.setAttribute("role", "menuitem"); b.dataset.a = a; b.textContent = text;
    evMenu.appendChild(b);
  });
  evMenuCtx = { pick, at: touch ? performance.now() : -1e9 };
  evMenu.hidden = false;
  const w = evMenu.offsetWidth, h = evMenu.offsetHeight;
  evMenu.style.left = `${clampLeft(x + 10, w)}px`;
  evMenu.style.top = `${clampTop(y + 10, h)}px`;
  $("button", evMenu).focus({ preventScroll: true });
}
// rows in the day list and in the Events window: right-click, or hold a finger down
function eventRowMenu(container, selector) {
  let timer = null, sx = 0, sy = 0, swallow = 0;
  const clear = () => { clearTimeout(timer); timer = null; };
  const skip = (t) => t.closest(".ren, input, select");
  const open = (row, x, y, touch = false) => {
    const r = row.getBoundingClientRect();
    showEventMenu(x || r.left + 24, y || r.top + r.height / 2, row.dataset.id, () => { const nm = $(".eventName", row); if (nm) inlineRename(nm, row.dataset.id); }, row, touch);
  };
  container.addEventListener("pointerdown", (e) => {
    if (e.pointerType !== "touch" || skip(e.target)) return;
    const row = e.target.closest(selector);
    if (!row) return;
    sx = e.clientX; sy = e.clientY;
    timer = setTimeout(() => { timer = null; swallow = performance.now(); open(row, sx, sy, true); }, 550);
  });
  container.addEventListener("pointermove", (e) => { if (timer && Math.hypot(e.clientX - sx, e.clientY - sy) > 10) clear(); });
  ["pointerup", "pointercancel"].forEach((t) => container.addEventListener(t, clear));
  container.addEventListener("click", (e) => { if (swallow && performance.now() - swallow < 700) { e.stopPropagation(); e.preventDefault(); swallow = 0; } }, true);
  container.addEventListener("contextmenu", (e) => {
    const row = e.target.closest(selector);
    if (!row || skip(e.target)) return;
    e.preventDefault();
    open(row, e.clientX, e.clientY);
  });
  // keyboard: Enter or F2 on a focused name renames it
  container.addEventListener("keydown", (e) => {
    const b = e.target.closest(".eventName");
    if (!b || (e.key !== "Enter" && e.key !== "F2")) return;
    const row = b.closest(selector);
    if (!row) return;
    e.preventDefault();
    inlineRename(b, row.dataset.id);
  });
}

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  /* ---- right-click (or press and hold on a touch screen) on an event: Rename / Settings / Delete ---- */
  evMenu = mkEl("div", "evMenu");
  evMenu.hidden = true;
  evMenu.setAttribute("role", "menu");
  evMenu.setAttribute("aria-label", "Event actions");
  document.body.appendChild(evMenu);
  evMenu.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b || !evMenuCtx || performance.now() - evMenuCtx.at < 350) return;   // the finger that opened it is still lifting
    const { pick } = evMenuCtx;
    hideEventMenu();
    pick(b.dataset.a);
  });
  evMenu.addEventListener("keydown", (e) => {
    const items = [...evMenu.querySelectorAll("button")], i = items.indexOf(document.activeElement);
    if (e.key === "ArrowDown") { e.preventDefault(); items[(i + 1) % items.length].focus(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
  });
  closeOnEscape(evMenu, hideEventMenu);
  closeOnOutside(evMenu, hideEventMenu, { capture: true });
  addEventListener("resize", hideEventMenu);
  addEventListener("blur", hideEventMenu);
  eventRowMenu(agList, ".ag");
  eventRowMenu(lwBody, ".lrow");
  marksEl.addEventListener("contextmenu", (e) => {
    const pill = e.target.closest(".mark");
    const n = pill && labelNodes.find((x) => x.pill === pill);
    if (!n || e.target.closest(".ren, .renGear")) return;
    e.preventDefault();
    showEventMenu(e.clientX, e.clientY, n.l.id, () => startPillRename(n), pill);
  });
}
