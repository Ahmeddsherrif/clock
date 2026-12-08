/**
 * The bottom bar, in labelled groups:  Today | Plan (Design) | Review (Calendar, Stats) | More (Notes, Draw).
 * Nothing here is re-implemented: the buttons are the ones other modules built. The planner lives in Design's right sidebar.
 * Runs after the layout and workspace modules.
 */
import { $ } from "../core/constants.js";
import { mkEl } from "../core/utils.js";

export function init() {
  const rail = $("#modeRail"); if (!rail) return;
  const pick = (sel) => rail.querySelector(sel);
  const today = pick('[data-m="normal"]'), design = pick('[data-m="design"]'), notes = pick('[data-m="notes"]'), cal = pick('[data-k="cal"]'), stats = pick('[data-k="stats"]'), draft = pick(".railDraft");
  if (design) { design.hidden = false; design.querySelector("span").textContent = "Design"; design.title = "Design: build reusable days"; }
  const groups = [["Today", [today]], ["Plan", [design]], ["Review", [cal, stats]], ["More", [notes, draft]]];
  rail.textContent = "";
  groups.forEach(([label, btns]) => {
    const list = btns.filter(Boolean); if (!list.length) return;
    const g = mkEl("div", "railGrp"); g.dataset.label = label; g.setAttribute("role", "group"); g.setAttribute("aria-label", label); g.style.setProperty("--n", String(list.length)); g.append(...list); rail.append(g);
  });
  // the top controls no longer carry Habits / Planner / Design
  document.querySelectorAll(".habRail, #modeDock").forEach((g) => g.classList.add("movedAway"));
}
