import { state, setState } from "../store/data.js";
import { KEY } from "../core/constants.js";
import { sanitize } from "./sanitize.js";

/* Safe loading. If the saved settings exist but cannot be read (a damaged copy, or a bug in a new version of this page), the page
   starts from blank settings: those blank settings must NEVER be taken for "you deleted everything" and pushed to the cloud.
   So the unreadable copy is set aside, and the cloud copy simply replaces the blank start (see cloudStart). */
export let loadProblem = false;
let rawAtLoad;
const load = () => {
  if (rawAtLoad === null) return sanitize(null);
  try { return sanitize(JSON.parse(rawAtLoad)); }
  catch (error) {
    loadProblem = true;
    console.error("Saved settings could not be read", error);
    try { localStorage.setItem(KEY + ".unreadable", rawAtLoad); } catch {}
    return sanitize(null);
  }
};

/* Backup copies: a few snapshots of your settings and events, kept on this device (Settings > Sync & device > Restore).
   One is taken every time the page opens and every few hours while it stays open, but only while there is something worth
   keeping, and only when it differs from the last one. The cloud keeps its own history too (Google Drive > Manage versions). */
const SNAP_KEY = "analogClock.snapshots.v1", SNAP_KEEP = 6, SNAP_EVERY_MS = 3 * 3600 * 1000;
export const readSnaps = () => { try { const a = JSON.parse(localStorage.getItem(SNAP_KEY)); return Array.isArray(a) ? a.filter((x) => x && typeof x.json === "string" && x.t) : []; } catch { return []; } };
export function takeSnapshot(json, force) {
  try {
    const c = JSON.parse(json);
    if (!c || !((Array.isArray(c.labels) && c.labels.length) || (Array.isArray(c.templates) && c.templates.length))) return;   // nothing worth keeping
    const snaps = readSnaps(), last = snaps[snaps.length - 1];
    if (last && (last.json === json || (!force && Date.now() - last.t < SNAP_EVERY_MS))) return;
    snaps.push({ t: Date.now(), json, n: Array.isArray(c.labels) ? c.labels.length : 0 });
    while (snaps.length > SNAP_KEEP) snaps.shift();
    localStorage.setItem(SNAP_KEY, JSON.stringify(snaps));
  } catch {}
}
/** a category colour, or the one mono colour of "All events in one colour" */
export const evMono = (c) => (state.display && state.display.eventMono ? "#7b9cff" : c);
export const eventColor = (event) => {
  if (state.display && state.display.eventMono) return "#7b9cff";   // "All events in one colour": the Event button blue
  const category = state.categories.find((item) => item.id === event.cat);
  return category ? category.color : state.uncategorizedColor;
};

/** the colour of a floating card: the one mono colour when "All events / places in one colour" is on */
export const floatColor = (k, place) => (place ? (state.display.placeMono ? "#ffb454" : eventColor(k)) : (state.display.eventMono ? "#7b9cff" : eventColor(k)));

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  rawAtLoad = (() => { try { return localStorage.getItem(KEY); } catch { return null; } })();
  setState(load());
  if (rawAtLoad && !loadProblem) takeSnapshot(rawAtLoad);
}
