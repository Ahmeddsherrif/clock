/** When a place drag last ended, so the click that follows it is not taken for "add something here". */
let endedAt = 0;
export const markPlaceDragEnd = () => { endedAt = performance.now(); };
export const placeDragJustEnded = (ms = 350) => performance.now() - endedAt < ms;
