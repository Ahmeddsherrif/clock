import { clampToDay } from "../domain/events.js";
import { merge3, same, stable } from "../domain/merge.js";
import { sanitize } from "../state/sanitize.js";
import { KEY, RKEY, DKEY } from "../core/constants.js";
import { subscribe } from "../store/bus.js";
import { running, doneState, state } from "../store/data.js";
import { takeSnapshot } from "../state/load-and-backups.js";
import { post } from "./tab-channel.js";
import { liveBase, liveSeen } from "./agreed-copies.js";
import { idbOp } from "../audio/sound-file-store.js";
import { renderSnaps } from "../settings/controls.js";
import { applyPending } from "./incoming-changes.js";

export const pendingLive = {}; // kind -> newest text received from another tab and not taken in yet (see "live sync" at the end)
/* Write our copy of `kind` to storage and tell the other tabs. If news from another tab is still waiting for a calm
   moment (we are mid-gesture), build on it instead of overwriting it: the shared copy is then our edits + theirs,
   while this tab's own screen catches up later. */
export function publish(kind, storageKey, mine) {
  let json = mine;
  if (pendingLive[kind] && liveBase[kind]) {
    try { const norm = (t) => (kind === "config" ? sanitize(JSON.parse(t)) : JSON.parse(t)); json = JSON.stringify(merge3(norm(liveBase[kind]), JSON.parse(mine), norm(pendingLive[kind]))); } catch {}
  }
  liveSeen[kind] = json;
  liveBase[kind] = mine;
  if (json !== mine && !same(JSON.parse(json), JSON.parse(mine))) pendingLive[kind] = json; else delete pendingLive[kind];
  try { localStorage.setItem(storageKey, json); } catch {}
  post({ k: kind, json });
}

export const saveRunning = () => publish("running", RKEY, JSON.stringify(running));
export const saveDone = () => publish("done", DKEY, JSON.stringify(doneState));

export let saveT = 0, idbT = 0, lastCommit = 0;
function backupConfig() {   // the second copy (IndexedDB), so settings survive if localStorage is cleared
  clearTimeout(idbT);
  try { idbOp("readwrite", (st) => st.put(JSON.stringify(state), "config")).catch(() => {}); } catch {}
}
export function commitConfig() {
  if (peeking) return;
  clearTimeout(saveT); saveT = 0;
  lastCommit = Date.now();
  publish("config", KEY, JSON.stringify(state));
  clearTimeout(idbT); idbT = setTimeout(backupConfig, 400);
}
/* When the tab hides or closes: write only if this tab holds something the others lack, and first take in
   anything still waiting, so an old copy never overwrites a newer one. */
export function flushSave(force) {
  if (force !== true) applyPending(true);
  if (force === true || stable(state) !== stable(liveBase.config ? JSON.parse(liveBase.config) : null)) commitConfig();
  backupConfig();
}
export let onSaved = null; // the gauges re-draw themselves from here whenever anything is saved (a category may have changed)
export let peeking = false;   // while the template is being held up for comparison nothing may be written
export const setPeeking = (v) => { peeking = v; };
export function save() {
  if (peeking) return;
  state.labels.forEach(clampToDay);
  if (onSaved) onSaved();
  const wait = 40 - (Date.now() - lastCommit);      // at most ~25 writes a second while something is being dragged
  if (wait <= 0) commitConfig();
  else if (!saveT) saveT = setTimeout(commitConfig, wait);
}
export function setSaveT(value) { return (saveT = value); }
export function setOnSaved(value) { return (onSaved = value); }

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  // saving is registered before any view subscribes, so a change is stored even if redrawing fails
  subscribe("save:config", save);
  subscribe("save:running", saveRunning);
  subscribe("save:done", saveDone);
  addEventListener("pagehide", () => { flushSave(); takeSnapshot(JSON.stringify(state)); });
  setInterval(() => { takeSnapshot(JSON.stringify(state)); renderSnaps(); }, 30 * 60 * 1000);
  addEventListener("beforeunload", () => flushSave());
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch {}
}
