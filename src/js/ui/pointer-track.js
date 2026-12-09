/* Follow the pointer anywhere on the page until it is let go (or the browser takes it away):
   onMove(e) for every move, then onEnd(e) once, for the pointerup or the pointercancel. Returns stop() to end it early without onEnd.
   { pointerId } follows only that finger / pen / mouse; { target } is where the listeners live (the window by default). */
export function trackPointer(onMove, onEnd, { pointerId, target = window } = {}) {
  const mine = (e) => pointerId === undefined || e.pointerId === pointerId;
  const move = (e) => { if (mine(e)) onMove(e); };
  const end = (e) => { if (!mine(e)) return; stop(); onEnd(e); };
  const stop = () => { target.removeEventListener("pointermove", move); target.removeEventListener("pointerup", end); target.removeEventListener("pointercancel", end); };
  target.addEventListener("pointermove", move); target.addEventListener("pointerup", end); target.addEventListener("pointercancel", end);
  return stop;
}
