/* The modes of the page in ONE place, written to the <body> as data attributes (CSS reads them: body[data-kind="place"]).
     kind:  a KINDS id ("event", "place", ...)   what the top switch is on
     scope: "today" | "design"     a real day, or a day template being designed
   Set them only through setUiMode(); nothing else toggles these classes. (Other, older body classes - clockOnly, simple,
   hide-floaters, idle ... - are still toggled where they are used; move them here as they are touched.) */
const mode = { kind: "event", scope: "today" };
const paint = () => { if (!document.body) return; for (const k of Object.keys(mode)) if (document.body.dataset[k] !== mode[k]) document.body.dataset[k] = mode[k]; };
export const uiMode = () => ({ ...mode });
export function setUiMode(patch) { Object.assign(mode, patch); paint(); }
if (document.body) paint(); else document.addEventListener("DOMContentLoaded", paint, { once: true });
