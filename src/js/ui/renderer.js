/* A view that must not be redrawn while the person is in the middle of something in it (typing in a rename box, dragging a card).
   Replaces the hand-kept "renderAgain" flags: draw() runs unless isBusy(); a skipped draw is remembered (pending) until
   the next run() or cancel(). */
export function createRenderer(draw, isBusy = () => false) {
  let pending = false;
  return {
    /** draw now, or remember to if busy. Returns true when it drew. */
    run() { if (isBusy()) { pending = true; return false; } pending = false; draw(); return true; },
    /** forget a skipped draw (the thing that made it busy is finishing and draws itself) */
    cancel() { pending = false; },
    get pending() { return pending; },
  };
}
