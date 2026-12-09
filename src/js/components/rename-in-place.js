/* Rename something where it is: the name turns into a text box; Enter or leaving saves, Escape cancels.
   One lifecycle for the floating cards, the place list and the stressor cards (the pills on the clock size themselves
   as you type, so they keep their own editor in events/inline-rename.js).
     renameInPlace(nameEl, name, { max, cls, plain, aria, gear, onGear, onGrow, onCommit(newName), onClose() })
   plain: one text box instead of the prefix + name boxes.  gear: a button that stays beside the box (pressing it saves, then onGear()).
   onCommit runs only for a changed, non-empty name; onClose always runs, once, after the box is gone. */
import { mkEl } from "../core/utils.js";
import { renameRow, autoGrow } from "../core/prefix.js";

export function renameInPlace(nameEl, name, { max = 120, cls = "", plain = false, aria = "Rename", gear = null, onGear, onGrow, onCommit, onClose } = {}) {
  let rr, box, focusEl;
  if (plain) {
    box = focusEl = mkEl("input", `txt ${cls}`.trim()); box.value = name; box.maxLength = max; box.setAttribute("aria-label", aria);
    rr = { value: () => box.value.trim(), inRow: () => false };
  } else { rr = renameRow(name, max, cls); box = rr.row; focusEl = rr.nm; }
  nameEl.textContent = ""; nameEl.appendChild(box);
  if (gear) nameEl.after(gear);
  if (onGrow && !plain) autoGrow(rr, { onGrow });
  focusEl.focus(); focusEl.select();

  let done = false;
  const finish = (save) => {
    if (done) return; done = true;
    const v = rr.value().slice(0, max);
    if (save && v && v !== name && onCommit) onCommit(v);
    box.remove(); if (gear) gear.remove();
    if (onClose) onClose();
  };
  box.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") { e.preventDefault(); finish(true); } else if (e.key === "Escape") { e.preventDefault(); finish(false); } });
  // moving between the boxes (or to the gear) keeps the editor open; leaving all of it saves
  box.addEventListener("focusout", (e) => { if (!rr.inRow(e) && (!gear || e.relatedTarget !== gear)) finish(true); });
  box.addEventListener("pointerdown", (e) => e.stopPropagation());
  if (gear) {
    const keepFocus = (e) => { e.preventDefault(); e.stopPropagation(); };   // pressing the gear neither closes the editor nor drags the card
    gear.addEventListener("pointerdown", keepFocus); gear.addEventListener("mousedown", keepFocus);
    gear.addEventListener("blur", (e) => { if (!box.contains(e.relatedTarget)) finish(true); });
    gear.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Escape") { e.preventDefault(); finish(false); } });
    gear.addEventListener("click", (e) => { e.stopPropagation(); finish(true); if (onGear) onGear(); });
  }
  return { finish };
}
