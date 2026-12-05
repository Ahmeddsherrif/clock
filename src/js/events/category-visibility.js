import { eventsChanged } from "../store/events.js";
import { $, $$ } from "../core/constants.js";
import { mkEl } from "../core/utils.js";
import { save } from "../sync/persistence.js";
import { catHidden } from "../schedule/day-view.js";
import { buildFace } from "../dial/build-face.js";
import { buildAgenda } from "../sidebar/agenda-list.js";
import { lwBody } from "../windows/window-state.js";
import { renderLabelList } from "../windows/events-list.js";
import { state } from "../store/data.js";

// "Show on the clock": one chip per category, click to hide or show its events on the dial and in the day list
export function catFilterEl(shown) {
  const box = mkEl("div", "catFilter");
  box.setAttribute("role", "group");
  box.setAttribute("aria-label", "Show categories on the clock");
  box.appendChild(mkEl("small", "", state.display.hiddenCats.length ? "Show on the clock · some categories are hidden" : "Show on the clock"));
  const chips = state.categories.map((c) => ({ id: c.id, name: c.name, color: c.color }));
  if (shown.some((l) => !l.cat) || catHidden("")) chips.push({ id: "", name: "No category", color: state.uncategorizedColor });
  chips.forEach((c) => {
    const b = mkEl("button", "", "<i></i><span></span>");
    b.type = "button";
    b.dataset.cvis = c.id;
    b.style.setProperty("--c", c.color);
    $("span", b).textContent = `${c.name} ${shown.filter((l) => (l.cat || "") === c.id).length}`;
    b.setAttribute("aria-pressed", String(!catHidden(c.id)));
    b.title = catHidden(c.id) ? `Show ${c.name} on the clock` : `Hide ${c.name} from the clock`;
    box.appendChild(b);
  });
  return box;
}
// one place that applies a change of the hidden categories everywhere (dial, day list, manager, dropdown)
export function commitHiddenCats(next) {
  if (next) state.display.hiddenCats = [...new Set(next)];
  eventsChanged();
}
export function toggleCatVisible(id) {
  const list = state.display.hiddenCats, i = list.indexOf(id);
  if (i < 0) list.push(id); else list.splice(i, 1);
  commitHiddenCats();
  const again = $$("[data-cvis]", lwBody).find((el) => el.dataset.cvis === id);
  if (again) again.focus();
}
