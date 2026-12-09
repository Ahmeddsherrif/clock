/**
 * Actions on settings (state.display, categories, templates, plans ...). Topic "settings": saved first, then refreshUI()
 * runs (see settings/refresh-ui.js). Callers use settingsChanged() instead of save() followed by refreshUI().
 */
import { changed } from "./bus.js";

export function settingsChanged() {
  changed("config", "settings");
}
