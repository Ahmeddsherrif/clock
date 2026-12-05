import { CARD_ICON } from "../unscheduled/cards-model.js";

/* One hover/touch button strip shared by floating cards, list rows and scheduled pills.
   kinds: "time" | "cat" | "dock" | "float" | "del". Buttons carry data-a so one click handler per surface serves them all. */
export const ACTION_LABEL = { time: "Set a time", cat: "Change category", dock: "Move to the list", float: "Float it on the screen", del: "Delete" };
export const actionButtons = (kinds) => kinds.map((a) => `<button type="button" class="fcBtn" data-a="${a}" title="${ACTION_LABEL[a]}" aria-label="${ACTION_LABEL[a]}">${CARD_ICON[a]}</button>`).join("");
export const actionBar = (cls, kinds, id = "") => `<span class="${cls}"${id ? ` data-id="${id}"` : ""}>${actionButtons(kinds)}</span>`;
