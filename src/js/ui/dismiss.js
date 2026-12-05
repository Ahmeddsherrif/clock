/** The two ways every small pop-up closes. A pop-up is open while it is not `hidden`. */

/**
 * Closes `pop` when the pointer goes down outside it. `keep` lists what also counts as inside: elements (the button
 * that opens it) or selectors. With `capture`, this happens before the pressed element reacts.
 */
export function closeOnOutside(pop, close, { keep = [], capture = false } = {}) {
  const isKept = (target, k) => (typeof k === "string" ? !!(target.closest && target.closest(k)) : k.contains(target));
  document.addEventListener("pointerdown", (e) => {
    if (pop.hidden || pop.contains(e.target) || keep.some((k) => isKept(e.target, k))) return;
    close();
  }, capture);
}
/** Escape pressed inside `pop` closes it and goes no further, so nothing behind it closes as well. */
export function closeOnEscape(pop, close) {
  pop.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    close();
  });
}
