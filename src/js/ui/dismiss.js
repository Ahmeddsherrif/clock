/**
 * The ways every small pop-up closes. A pop-up is open while it is not `hidden`.
 *
 * All pop-ups share ONE document listener per event and phase (capture / bubble), instead of one listener each.
 * Handlers of a phase run in the order they were registered, exactly as separate listeners would.
 */
const phases = {
  true: { pointer: [], key: [], pointerWired: false, keyWired: false },
  false: { pointer: [], key: [], pointerWired: false, keyWired: false },
};
function wire(capture, type, list) {
  const phase = phases[capture];
  if (phase[list + "Wired"]) return;
  phase[list + "Wired"] = true;
  document.addEventListener(type, (e) => { for (const fn of phase[list].slice()) fn(e); }, capture);
}
const on = (capture, type, fn) => {
  const list = type === "pointerdown" ? "pointer" : "key";
  wire(capture, type, list);
  phases[capture][list].push(fn);
};

const isKept = (target, k) => (typeof k === "string" ? !!(target.closest && target.closest(k)) : k.contains(target));

/**
 * Closes `pop` when the pointer goes down outside it. `keep` lists what also counts as inside: elements (the button
 * that opens it) or selectors. With `capture`, this happens before the pressed element reacts.
 */
export function closeOnOutside(pop, close, { keep = [], capture = false } = {}) {
  closeWhenOutside(() => !pop.hidden, (target) => pop.contains(target), close, { keep, capture });
}
/**
 * Like closeOnOutside for a pop-up that is created and thrown away: `isOpen()` says whether it is showing and
 * `inside(target)` whether a pressed element belongs to it.
 */
export function closeWhenOutside(isOpen, inside, close, { keep = [], capture = false } = {}) {
  on(capture, "pointerdown", (e) => {
    if (!isOpen() || inside(e.target) || keep.some((k) => isKept(e.target, k))) return;
    close(e);
  });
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
/**
 * Escape anywhere closes a pop-up while `isOpen()` (and `when(e)`, if given, allows it). `stop` keeps the key from
 * reaching anything else; `capture` runs it before the page's own handlers.
 */
export function closeOnEscapeKey(isOpen, close, { stop = false, capture = false, when = () => true } = {}) {
  on(capture, "keydown", (e) => {
    if (e.key !== "Escape" || !isOpen() || !when(e)) return;
    if (stop) e.stopPropagation();
    close(e);
  });
}
