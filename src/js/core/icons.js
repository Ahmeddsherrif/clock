/* Small icons that more than one module draws: the glyph paths, and the ready-made 10px chip buttons.
   (24x24 viewBox, drawn with the current text colour.) */
export const PATH = { minus: "M6 12h12", cross: "M6 6l12 12M18 6L6 18" };
const stroke = (size, width, d) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="${width}" stroke-linecap="round" aria-hidden="true"><path d="${d}"/></svg>`;
/** the "-" of the unschedule chip and the "x" of the delete chip */
export const ICON_MINUS = stroke(10, 3, PATH.minus);
export const ICON_CROSS = stroke(10, 3, PATH.cross);
/** the larger "x" of the menus */
export const ICON_CROSS_L = stroke(16, 2, PATH.cross);
