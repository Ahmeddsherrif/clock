/* The group card of every list window ("All events", a category, "All places" ...): a coloured section, a header with a
   fold toggle + count + "+" button, and an items box. The events window and the places window both build their groups from these,
   so a new kind's list looks and folds the same. */
import { mkEl } from "../core/utils.js";

/** the empty card: { sec, head, items } (`sec` already holds `head`; append `items` after filling it) */
export function groupShell(color, itemsId) {
  const sec = mkEl("section", "lg0"), head = mkEl("div", "lgh"), items = mkEl("div", "lgItems");
  if (color) sec.style.setProperty("--c", color);
  if (itemsId) items.id = itemsId;
  sec.append(head);
  return { sec, head, items };
}
/** the fold toggle and the "+" button of a header. `toggleData` / `addData` are data-* attributes the window's click handler reads. */
export function groupHeadButtons({ name, count, closed, controls, toggleData = {}, addLabel, addData = {}, onToggle, onAdd }) {
  const toggle = mkEl("button", "lgh-toggle" + (closed ? " closed" : ""), '<i class="dot"></i><span class="n"></span><span class="cnt"></span><span class="chev" aria-hidden="true">›</span>');
  toggle.type = "button"; toggle.setAttribute("aria-expanded", String(!closed)); if (controls) toggle.setAttribute("aria-controls", controls);
  toggle.querySelector(".n").textContent = name; toggle.querySelector(".cnt").textContent = String(count);
  Object.entries(toggleData).forEach(([k, v]) => { toggle.dataset[k] = v; });
  if (onToggle) toggle.onclick = onToggle;
  const add = mkEl("button", "icon lgh-add", "+"); add.type = "button"; add.setAttribute("aria-label", addLabel);
  Object.entries(addData).forEach(([k, v]) => { add.dataset[k] = v; });
  if (onAdd) add.onclick = onAdd;
  return { toggle, add };
}
