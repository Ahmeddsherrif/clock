/**
 * Read-only views of the saved data. Modules that only READ settings use these instead of importing `state`, so the
 * shape of `state` can change in one place. Writing still goes through the actions next to this file.
 */
import { state } from "./data.js";

/** state.display: the show / hide / layout settings. */
export const display = () => state.display;
/** All categories. */
export const categories = () => state.categories;
/** The category with this id, or undefined. */
export const categoryById = (id) => state.categories.find((c) => c.id === id);
/** The colour of events that have no category. */
export const uncategorizedColor = () => state.uncategorizedColor;
