/* The sidebar lists of both kinds group and filter the same way (display() is shared): by category, priority, ... */
import { mkEl } from "../core/utils.js";
import { categories, display, uncategorizedColor } from "../store/selectors.js";
import { PRI_GROUPS, priKey } from "../domain/priority.js";
import { kindByOrder, has } from "./item-kinds.js";

/** the priority filter (urgent / important / neither) of the list */
/** passes the priority filter; a kind without the "priority" feature (kind given) is never filtered by it */
export function priOk(x, kind) { if (kind && !has(kind, "priority")) return true; const po = display().priOnly || []; return !po.length || po.some((f) => (f === "u" ? x.urg : f === "i" ? x.imp : !x.urg && !x.imp)); }
/** category groups, last one "No category"; `mono` maps a colour (events can show everything in one colour) */
export const catGroups = (mono = (c) => c) => [...categories().map((c) => ({ id: c.id, name: c.name, color: mono(c.color) })), { id: "", name: "No category", color: mono(uncategorizedColor()) }];
/** a small sub-heading row of an Unscheduled list: "Name · count" */
export function subHead(ul, text, n, color) { const h = mkEl("li", "usSub"); if (color) h.style.setProperty("--g", color); h.textContent = `${text} · ${n}`; ul.appendChild(h); }
/** THE grouping of every list (events, places, any later kind; scheduled and unscheduled): `order` is display().labelOrder.
 *  "category" / "priority", or the id a kind registers as ui.orderField ("place"): one group per item of that kind, then "none".
 *  opts: of(x) -> the item (when the list holds wrappers), mono(colour), linkName(x) -> the name of the linked item (for a kind order).
 *  Returns [{ id, name, color, items, none? }] without empty groups, or null for any other order (time, ...). */
export function groupBy(order, items, { of = (x) => x, mono = (c) => c, linkName = () => "" } = {}) {
  const live = (gs) => gs.filter((g) => g.items.length);
  if (order === "category") {
    const cats = catGroups(mono), known = new Set(cats.map((c) => c.id));
    return live(cats.map((c) => ({ id: c.id, name: c.name, color: c.color, none: c.id === "", items: items.filter((x) => { const id = of(x).cat || ""; return id === c.id || (c.id === "" && !known.has(id)); }) })));
  }
  if (order === "priority") return live(PRI_GROUPS.map((g) => ({ id: g.key, name: g.title, color: g.color, items: items.filter((x) => priKey(of(x)) === g.key) })));
  const L = kindByOrder(order); if (!L) return null;
  const seen = new Set(), choices = L.hooks && L.hooks.choices ? L.hooks.choices() : [];
  return live([...choices.map((c) => ({ name: c.name, color: c.color, none: false })), { name: L.filter.none, color: "#6b7280", none: true }]
    .filter((g) => { const k = g.name.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; })
    .map((g) => ({ id: "__link_" + g.name, name: g.name, color: g.color, none: g.none, items: items.filter((x) => { const n = String(linkName(x) || "").trim().toLowerCase(); return g.none ? !n : n === g.name.toLowerCase(); }) })));
}
/** fill `ul` with `items` as sub-headed groups (category / priority / a kind order); returns false for any other order */
export function groupByCatOrPri(ul, items, order, add, mono, linkName) {
  const gs = groupBy(order, items, { mono, linkName }); if (!gs) return false;
  gs.forEach((g) => { subHead(ul, g.name, g.items.length, g.color); g.items.forEach(add); });
  return true;
}
