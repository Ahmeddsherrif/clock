/* Places outside the dial where a dragged card (event or any other kind) can be dropped to get a time: today only the calendar grid.
   A target is registered once and shared/card-drag.js asks every target while a card is dragged, so events and places behave the same.

   target = {
     at(x, y)            -> spot | null   what is under the pointer: { day, minute, scroller?, ... }
     show(spot, card)    draw the ghost / highlight there          hide()   remove it
     done(result, card, spot)  the kind's schedule() has run: `result` is what it returned (an event label, or true) or false when refused
   } */
const targets = [];
export const registerDropTarget = (t) => { targets.push(t); };
export function outerSpotAt(x, y) {
  for (const t of targets) { const spot = t.at(x, y); if (spot) return { t, spot }; }
  return null;
}
export const hideOuterGhosts = () => targets.forEach((t) => t.hide && t.hide());
