/* Actions on unscheduled events (floating cards) and on places. The data is already changed when these are called:
   they save it and tell the views (topic "cards" / "places") to redraw, so the models never import a view. */
import { changed, emit } from "./bus.js";

/** cards were added / moved / removed / edited: save and redraw */
export const cardsChanged = () => changed("config", "cards");
/** only redraw the cards (something that shows them changed, nothing to save) */
export const cardsRedraw = () => emit("cards");
/** places or unscheduled places changed: save and redraw (arcs and sidebar) */
export const placesChanged = () => changed("config", "places");
