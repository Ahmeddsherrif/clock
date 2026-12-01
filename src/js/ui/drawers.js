import { $, body, drawerMode, $$ } from "./setup.js";
import { active } from "./dropdowns.js";

let scrim, agenda, panel, gear;
let agendaToggle;
const leftOpen = () => body.classList.contains("drawerLeft");
const rightOpen = () => !panel.hidden;

function syncScrim() {
  const on = drawerMode.matches && (leftOpen() || rightOpen());
  scrim.hidden = !on;
  body.classList.toggle("drawerOpen", on);
}
function setLeft(open) {
  body.classList.toggle("drawerLeft", open);
  agendaToggle.setAttribute("aria-expanded", String(open));
  agendaToggle.setAttribute("aria-label", open ? "Close menu" : "Open menu: events and gauges");
  agendaToggle.title = open ? "Close menu" : "Events and gauges";
  if (!open) $("#gaugePop").hidden = true;
  if (open && rightOpen()) gear.click();
  syncScrim();
}

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  /* ------------------------------------------------------------------ *
   *  side drawers (narrow / portrait screens)
   * ------------------------------------------------------------------ */
  scrim = $("#scrim");
  agenda = $("#agenda");
  panel = $("#panel");
  gear = $("#gear");
  agendaToggle = $("#agendaToggle");

  // On narrow screens the top-left button opens the drawer instead of collapsing the list.
  document.addEventListener("click", (e) => {
    if (!drawerMode.matches) return;
    if (e.target.closest("#agendaToggle")) { e.stopPropagation(); e.preventDefault(); setLeft(!leftOpen()); }
  }, true);
  // opening settings closes the events drawer
  gear.addEventListener("click", () => { if (drawerMode.matches && leftOpen()) body.classList.remove("drawerLeft"); setTimeout(syncScrim, 0); });
  new MutationObserver(syncScrim).observe(panel, { attributes: true, attributeFilter: ["hidden"] });

  scrim.addEventListener("click", () => { if (leftOpen()) setLeft(false); if (rightOpen()) gear.click(); });
  $$("[data-close-drawer]").forEach((b) => b.addEventListener("click", () => {
    if (b.closest("#panel")) { if (rightOpen()) gear.click(); } else setLeft(false);
  }));
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && leftOpen() && !active) setLeft(false);
  });
  // choosing "+ Add" or opening the event manager from the drawer should reveal the dialog
  agenda.addEventListener("click", (e) => {
    if (drawerMode.matches && e.target.closest("#agAdd")) setTimeout(() => body.classList.remove("drawerLeft"), 0), setTimeout(syncScrim, 10);
  });
  drawerMode.addEventListener("change", () => { body.classList.remove("drawerLeft"); syncScrim(); });
}
