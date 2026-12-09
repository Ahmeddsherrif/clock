import { setEditingTpl as setEditing } from "../schedule/day-view.js";
import { setUiMode } from "../ui/mode-state.js";

/* Switching design mode on or off: the day model only holds the id; the UI mode (body classes) follows here, not inside the model. */
export const setEditingTpl = (id) => { setUiMode({ scope: id ? "design" : "today" }); return setEditing(id); };
