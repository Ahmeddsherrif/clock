import { merge3, same, isObj } from "../domain/merge.js";
import { KEY, RKEY, DKEY } from "../core/constants.js";
import { sanitize } from "../state/sanitize.js";
import { live } from "./tab-channel.js";
import { queueCloudSync } from "./cloud.js";
import { liveSeen, liveBase } from "./agreed-copies.js";
import { pendingLive, saveT, setSaveT, commitConfig, flushSave, saveRunning, saveDone } from "./persistence.js";
import { todayStr } from "../domain/time.js";
import { running, doneState, state, setState } from "../store/data.js";
import { replaceRunning } from "../store/timers.js";
import { replaceDone } from "../store/done.js";
import { tailDrag } from "../dial/arc-handles.js";
import { drag, cardDrag } from "../interactions/drag-event.js";
import { gDrag } from "../gauges/gestures.js";
import { dialLayersBusy } from "../shared/dial-layers.js";
import { fileBuffer, playChime } from "../audio/chime-player.js";
import { loadStoredFile } from "../audio/sound-file-store.js";
import { audible, claim } from "../scheduler/minute-events.js";
import { refreshUI } from "../settings/refresh-ui.js";
import { applyNotes, pushNotes } from "../unscheduled/notebook.js";

/* ------------------------------------------------------------------ *
 *  live sync: taking in what the other tabs / windows of this browser did
 *  (the sending side is next to save(), saveRunning() and saveDone())
 * ------------------------------------------------------------------ */
let liveT = 0, pointerDownAt = 0, lastInputAt = 0;
// mid-gesture: dragging a pill or handle or gauge, holding a slider, typing. Incoming changes wait for a calm moment.
const editingBusy = () => !!(drag || tailDrag || gDrag || cardDrag || dialLayersBusy()) || (pointerDownAt && Date.now() - pointerDownAt < 10000) || Date.now() - lastInputAt < 1200;

function receive(kind, json) {
  if (typeof json !== "string" || json === liveSeen[kind]) return;
  pendingLive[kind] = json;
  if (!liveT) liveT = setTimeout(() => applyPending(), 0);
}
export function applyPending(force) {
  clearTimeout(liveT); liveT = 0;
  if (!Object.keys(pendingLive).length) return;
  if (!force && editingBusy()) { liveT = setTimeout(() => applyPending(), 150); return; }
  for (const kind of Object.keys(pendingLive)) {
    const json = pendingLive[kind];
    delete pendingLive[kind];
    try { LIVE_APPLY[kind](json); } catch (error) { console.error("Live sync could not apply a change", error); }
  }
}
// After merging, a tab shares the merged result back. Cap that to once per 1.5 s per kind so two windows that can never
// agree (for instance one drops an entry the other keeps) cannot bounce changes between them forever.
const echoAt = {};
const echoOk = (kind) => { const t = Date.now(); if (t - (echoAt[kind] || 0) < 1500) return false; echoAt[kind] = t; return true; };
const LIVE_APPLY = {
  config(json) {
    // all three copies get today's defaults first: a copy saved before a setting existed lacks its key, and would otherwise look like
    // "this device changed it" (to the default) and win over the other device's real change
    const theirs = sanitize(JSON.parse(json));
    const mine = JSON.parse(JSON.stringify(state));
    const merged = liveBase.config ? merge3(sanitize(JSON.parse(liveBase.config)), mine, theirs) : theirs;
    const prevFile = state.chime.fileName;
    clearTimeout(saveT); setSaveT(0);
    setState(sanitize(merged));
    liveSeen.config = json;
    liveBase.config = JSON.stringify(state);
    refreshUI();
    if (state.chime.fileName !== prevFile || (state.chime.sound === "file" && !fileBuffer)) loadStoredFile().then(refreshUI);
    if (!same(merged, theirs) && echoOk("config")) commitConfig();   // this tab had edits of its own that the other one lacked: share them
    queueCloudSync("config");
  },
  running(json) {
    const theirs = JSON.parse(json) || {};
    const merged = merge3(liveBase.running ? JSON.parse(liveBase.running) : {}, running, theirs);
    replaceRunning(merged);
    liveSeen.running = json;
    liveBase.running = JSON.stringify(running);
    if (!same(merged, theirs) && echoOk("running")) saveRunning();
    queueCloudSync("running");
  },
  done(json) {
    const theirs = JSON.parse(json);
    if (!theirs || theirs.date !== todayStr() || !isObj(theirs.ids)) return;
    const empty = { date: theirs.date, ids: {} };
    let base = empty;
    try { const b = JSON.parse(liveBase.done); if (b && b.date === theirs.date && isObj(b.ids)) base = b; } catch {}
    const merged = merge3(base, doneState.date === theirs.date ? doneState : empty, theirs);
    replaceDone({ date: theirs.date, ids: isObj(merged.ids) ? merged.ids : {} });
    liveSeen.done = json;
    liveBase.done = JSON.stringify(doneState);
    if (!same(merged, theirs) && echoOk("done")) saveDone();
    queueCloudSync("done");
  },
  notes(json) {   // the notebook: merged page by page and stroke by stroke (see notebook.js)
    applyNotes(json).then((differs) => {
      liveSeen.notes = json;
      if (differs && echoOk("notes")) pushNotes();   // we had notes the other side lacked: share them
      queueCloudSync("notes");
    }).catch((error) => { console.error("Notebook sync failed", error); queueCloudSync("notes"); });
  },
};
export function handleLive(m) {
  if (!m || m.from === live.id) return;
  if (m.k === "config" || m.k === "running" || m.k === "done" || m.k === "notes") receive(m.k, m.json);
  else if (m.k === "sound") loadStoredFile().then(refreshUI);
  else if (m.k === "ring" && audible() && typeof m.key === "string") claim(m.key).then((won) => { if (won) playChime(m.opts || {}); });
}
// The `storage` event covers browsers without BroadcastChannel and anything saved by an older tab. It only says
// "something changed", so we read the newest stored value ourselves instead of trusting the (possibly older) event.
const pullStorage = () => {
  try {
    receive("config", localStorage.getItem(KEY));
    receive("running", localStorage.getItem(RKEY));
    receive("done", localStorage.getItem(DKEY));
  } catch {}
};

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  addEventListener("pointerdown", () => { pointerDownAt = Date.now(); }, true);
  ["pointerup", "pointercancel"].forEach((t) => addEventListener(t, () => { pointerDownAt = 0; }, true));
  addEventListener("input", () => { lastInputAt = Date.now(); }, true);
  if (live.bc) live.bc.onmessage = (e) => handleLive(e.data);
  addEventListener("storage", (e) => {
    if (e.storageArea !== localStorage || e.key === null) return;
    if ([KEY, RKEY, DKEY].includes(e.key)) pullStorage();
  });
  // a tab that was asleep or hidden catches up the moment it is shown again
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") { pullStorage(); applyPending(true); }
    else flushSave();
  });
}
