/**
 * The list row of an unscheduled (or scheduled) item, for ANY kind: grip, colour dot, name, settings / dock / delete,
 * the priority tags and category hint when the kind has those features. A kind adds its own parts through `decorate`.
 */
import { $, GEAR_ICON } from "../core/constants.js";
import { mkEl } from "../core/utils.js";
import { paintName } from "../core/prefix.js";
import { categories, display } from "../store/selectors.js";
import { priTags } from "../domain/priority.js";
import { CARD_ICON } from "../unscheduled/cards-model.js";
import { KINDS, has } from "./item-kinds.js";

const label = (el, text) => { if (el && !el.hasAttribute("aria-label")) { el.setAttribute("aria-label", text); if (!el.title) el.title = text; } };

/** opts: { color, className?, time?, decorate?(li, nameEl, k) } — `time` adds a small time column (scheduled rows) */
export function buildCardRow(kind, k, { color, className = "", time = false, decorate } = {}) {
  const K = KINDS[kind];
  const li = mkEl("li", `us${className ? " " + className : ""}${k.pos ? " floating" : ""}`,
    `<span class="usGrip" title="Drag onto the clock to set a time" aria-hidden="true">${CARD_ICON.grip}</span><span class="usDot" aria-hidden="true"></span><span class="usName" tabindex="0"></span>${time ? '<small class="kindSideT plSideT"></small>' : ""}<span class="usAct"><button type="button" class="eventAction" data-a="settings">${GEAR_ICON}</button><button type="button" class="eventAction unschedEventAction" data-a="dock">−</button><button type="button" class="eventAction deleteEventAction" data-a="del">×</button></span>`);
  li.dataset.id = k.id; li.style.setProperty("--c", color);
  const nm = $(".usName", li); paintName(nm, k.name);
  if (has(K, "priority") && (k.urg || k.imp)) li.dataset.pri = (k.urg ? "u" : "") + (k.imp ? "i" : "");
  if (decorate) decorate(li, nm, k);
  if (has(K, "priority") && display().labelOrder !== "priority") { const pt = priTags(k); if (pt) (K.ui.priInName ? nm.append(pt) : nm.after(pt)); }
  if (has(K, "category")) { const c = categories().find((x) => x.id === k.cat); if (c) li.title = c.name; }
  label($('[data-a="settings"]', li), `Edit settings for ${k.name}`);
  label($('[data-a="del"]', li), `Delete ${k.name}`);
  label($('[data-a="dock"]', li), `Move ${k.name} to the list`);
  return li;
}
