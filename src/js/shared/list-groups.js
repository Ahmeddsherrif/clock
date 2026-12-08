/* The sidebar lists of both kinds group and filter the same way (state.display is shared): by category, priority, ... */
import { mkEl } from "../core/utils.js";
import { state } from "../store/data.js";
import { PRI_GROUPS, priKey } from "../domain/priority.js";

/** the priority filter (urgent / important / neither) of the list */
export function priOk(x) { const po = state.display.priOnly || []; return !po.length || po.some((f) => (f === "u" ? x.urg : f === "i" ? x.imp : !x.urg && !x.imp)); }
/** category groups, last one "No category"; `mono` maps a colour (events can show everything in one colour) */
export const catGroups = (mono = (c) => c) => [...state.categories.map((c) => ({ id: c.id, name: c.name, color: mono(c.color) })), { id: "", name: "No category", color: mono(state.uncategorizedColor) }];
/** a small sub-heading row of an Unscheduled list: "Name · count" */
export function subHead(ul, text, n, color) { const h = mkEl("li", "usSub"); if (color) h.style.setProperty("--g", color); h.textContent = `${text} · ${n}`; ul.appendChild(h); }
/** fill `ul` with `items` grouped by category or by priority (the two groupings both kinds have); returns false for any other order */
export function groupByCatOrPri(ul, items, order, add, mono) {
  if (order === "category") { catGroups(mono).forEach((c) => { const g = items.filter((k) => (k.cat || "") === c.id); if (g.length) { subHead(ul, c.name, g.length, c.color); g.forEach(add); } }); return true; }
  if (order === "priority") { PRI_GROUPS.forEach((g) => { const it = items.filter((k) => priKey(k) === g.key); if (it.length) { subHead(ul, g.title, it.length, g.color); it.forEach(add); } }); return true; }
  return false;
}
