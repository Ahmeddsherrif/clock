/* ------------------------------------------------------------------ *
 *  ALL syncing, in one module (it used to be 7 files importing each other in a circle):
 *    1. agreed-copies   the last copy everyone agreed on, per kind
 *    2. tab-channel     tabs of one browser (BroadcastChannel)
 *    3. persistence     save to localStorage, publish to the other tabs and to the cloud
 *    4. rest-client     the one HTTP call to the Apps Script server
 *    5. sync-controls   the "sync now" button
 *    6. cloud           polling / pushing to the server, first start
 *    7. incoming-changes merging what other tabs / machines did
 *  Inits are called by main.js in the same order as before.
 * ------------------------------------------------------------------ */
import { uid, KEY, RKEY, DKEY, $ } from "../core/constants.js";
import { clampToDay } from "../domain/events.js";
import { merge3, same, stable, isObj } from "../domain/merge.js";
import { subscribe } from "../store/bus.js";
import { running, doneState, state, setState } from "../store/data.js";
import { takeSnapshot, loadProblem } from "../state/load-and-backups.js";
import { idbOp, loadStoredFile } from "../audio/sound-file-store.js";
import { renderSnaps } from "../settings/controls.js";
import { remoteCfg, isRemote } from "../config/environment.js";
import { toast } from "../components/toast.js";
import { sanitize } from "../state/sanitize.js";
import { todayStr } from "../domain/time.js";
import { replaceRunning } from "../store/timers.js";
import { replaceDone } from "../store/done.js";
import { tailDrag } from "../dial/arc-handles.js";
import { drag, cardDrag } from "../interactions/drag-event.js";
import { gDrag } from "../gauges/gestures.js";
import { fileBuffer, playChime } from "../audio/chime-player.js";
import { audible, claim } from "../scheduler/minute-events.js";
import { refreshUI } from "../settings/refresh-ui.js";

/* ================= agreed-copies ================= */
export const liveBase = { config: "", running: "", done: "" }; // the last copy this tab and the others agreed on
export const liveSeen = { config: "", running: "", done: "" };   // the last raw text written or received (to skip duplicates)

/* ================= tab-channel ================= */
export let live;
export const post = (msg) => {
  const m = Object.assign({ from: live.id }, msg);
  try { if (live.bc) live.bc.postMessage(m); } catch {}
  cloudSend(m);
};

/** Start-up work of this module. main.js calls it once, in load order. */
export function initChannel() {
  /* ------------------------------------------------------------------ *
   *  saving, and live sync between the tabs / windows of this browser
   *
   *  Every change is written at once (localStorage) and announced to the other tabs (BroadcastChannel;
   *  the `storage` event is the fallback). A tab that receives news does a 3-way merge against the last copy
   *  everyone agreed on, so two tabs edited at the same moment both keep their edits, and it waits while
   *  you are mid-gesture (dragging, typing, holding a slider) instead of pulling the rug out from under you.
   * ------------------------------------------------------------------ */
  live = { id: uid() + uid(), bc: null };
  try { live.bc = new BroadcastChannel("analogClock.live.v1"); } catch {}
}

/* ================= persistence ================= */
export const pendingLive = {}; // kind -> newest text received from another tab and not taken in yet (see "live sync" at the end)
/* Write our copy of `kind` to storage and tell the other tabs. If news from another tab is still waiting for a calm
   moment (we are mid-gesture), build on it instead of overwriting it: the shared copy is then our edits + theirs,
   while this tab's own screen catches up later. */
export function publish(kind, storageKey, mine) {
  let json = mine;
  if (pendingLive[kind] && liveBase[kind]) {
    try { json = JSON.stringify(merge3(JSON.parse(liveBase[kind]), JSON.parse(mine), JSON.parse(pendingLive[kind]))); } catch {}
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
export function save() {
  state.labels.forEach(clampToDay);
  if (onSaved) onSaved();
  const wait = 40 - (Date.now() - lastCommit);      // at most ~25 writes a second while something is being dragged
  if (wait <= 0) commitConfig();
  else if (!saveT) saveT = setTimeout(commitConfig, wait);
}
export function setSaveT(value) { return (saveT = value); }
export function setOnSaved(value) { return (onSaved = value); }

/** Start-up work of this module. main.js calls it once, in load order. */
export function initPersistence() {
  // saving is registered before any view subscribes, so a change is stored even if redrawing fails
  subscribe("save:config", save);
  subscribe("save:running", saveRunning);
  subscribe("save:done", saveDone);
  addEventListener("pagehide", () => { flushSave(); takeSnapshot(JSON.stringify(state)); });
  setInterval(() => { takeSnapshot(JSON.stringify(state)); renderSnaps(); }, 30 * 60 * 1000);
  addEventListener("beforeunload", () => flushSave());
  try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); } catch {}
}

/* ================= rest-client ================= */
/* ------------------------------------------------------------------ *
 *  REST client for the Apps Script web app (server)
 *
 *  An Apps Script web app only has GET and POST, so every call is a POST to <web app URL>?path=<route>:
 *    - the HTTP verb you mean goes in the body as "_method" (GET, PUT, POST, DELETE)
 *    - the access key goes in the body, never in the address
 *    - text/plain keeps it a "simple" request, so the browser sends no preflight
 *    - the answer is always {ok, status, data} or {ok: false, status, error, data?}
 *  Routes: server/Code.gs.
 * ------------------------------------------------------------------ */
const TIMEOUT_MS = 30000;

export class ApiError extends Error {
  constructor(message, status, data) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

/** One REST call. Resolves with the answer's `data`; rejects with an ApiError (status 0 when there was no answer). */
export async function request(method, path, body = {}) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const r = await fetch(`${remoteCfg.url}?path=${encodeURIComponent(path).replaceAll("%2F", "/")}`, {
      method: "POST", redirect: "follow", signal: ctl.signal,
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ ...body, key: remoteCfg.key, _method: method }),
    });
    const text = await r.text();
    let out; try { out = JSON.parse(text); } catch { out = null; }
    if (!out || typeof out.ok !== "boolean") throw new ApiError("The web app did not answer with data. Check the address and that access is set to Anyone.", 0);
    if (!out.ok) throw new ApiError(out.error || "Request failed", out.status, out.data);
    return out.data;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(error && error.name === "AbortError" ? "The web app took too long to answer" : (error && error.message) || String(error), 0);
  } finally { clearTimeout(timer); }
}

export const api = {
  /** POST sync: save `pushes` ([{k, json, base}]) and get everything newer than `known` ({config, running, done} revisions). */
  sync: (pushes, known) => request("POST", "sync", { pushes, known }),
  /** POST watch: held open by the server until a revision differs from `known` (or ~20 s). */
  watch: (known) => request("POST", "watch", { known }),
  health: () => request("GET", "health"),
};

/* ================= sync-controls ================= */
let syncStatusEl;
export let syncNowBtn;
export let syncLastTimeEl;
export function setSyncStatus(message) { if (syncStatusEl) syncStatusEl.textContent = message; }

/** Start-up work of this module. main.js calls it once, in load order. */
export function initControls() {
  syncStatusEl = $("#syncStatus");
  syncNowBtn = $("#syncNowBtn");
  syncLastTimeEl = $("#syncLastTime");
  syncNowBtn.classList.toggle("off", !cloud.on);
  syncNowBtn.title = cloud.on ? "Sync now" : "Sync needs the API line (see README)";

  // the round-arrows button: one REST call (POST sync) that pulls everything from the cloud, merges, and sends whatever the cloud lacks
  syncNowBtn.addEventListener("click", async () => {
    if (!cloud.on) return toast("Sync needs the API line (see README)");
    if (!cloud.ready) return toast("Still connecting…");
    cloud.manual = true;
    syncNowBtn.classList.add("busy");
    while (cloud.busy) await new Promise((r) => setTimeout(r, 120));
    cloud.revs = { config: 0, running: 0, done: 0 };   // ask for everything, whatever the revisions say
    cloud.manual = true;
    await cloudCycle();
    toast(cloud.fails ? "Sync failed: " + syncStatusEl.textContent : "Synced " + new Date().toLocaleTimeString());
  });
}

/* ================= cloud ================= */
/* ------------------------------------------------------------------ *
 *  Cloud sync through the REST API of the Apps Script web app (server, called by rest-client.js)
 *
 *  The server keeps ONE copy of each kind of data ("config" = everything you set up, "running" = running timers,
 *  "done" = today's checked-off events) plus a revision number per kind. This page talks to it with a single call,
 *  POST sync {pushes, known}: "here are my changes, and here is what I already have; send me what is newer".
 *    - A change is sent within ~100 ms of being made.
 *    - Every device asks again about every 1.2 s while the page is visible (and at once when you come back to it).
 *    - A push carries the revision it was based on. If someone else saved in between, the server refuses it and sends
 *      their copy back; this page then 3-way merges (merge3, below) and sends the merged result. Nothing is lost.
 *    - Tabs of one browser also talk through BroadcastChannel, which is instantaneous.
 *    - The last copy this device agreed with the cloud is kept, so edits made offline merge in on the next open.
 * ------------------------------------------------------------------ */
const CLOUD_KEY = "analogClock.cloud.v2";
const CLOUD_BASE = "analogClock.cloudBase.v2.";
const CLOUD_KINDS = ["config", "running", "done"];
/* Polling is adaptive, which cuts the server's daily execution time about 3x without slowing real use:
   while anything happened lately (you edited, another machine changed something, you touched the page) ask every second;
   a page nobody is touching asks every few seconds; a hidden page every 20 s. A change you make is always pushed at once. */
const CLOUD_POLL_MS = 1000, CLOUD_POLL_IDLE_MS = 3000, CLOUD_POLL_HIDDEN_MS = 20000, CLOUD_ACTIVE_MS = 120000, CLOUD_CHECK_MS = 15000;
let cloudActiveAt = Date.now();
const cloudTouch = () => { cloudActiveAt = Date.now(); };
/* INSTANT SYNC: besides the normal sync call, a visible page keeps one "watch" request open on the server (it answers the moment
   anything is saved, or after ~20 s). It is a separate request, so it never delays your own saves. When it answers "changed" the
   normal sync runs at once and fetches the news. If the server has no watch (404) or it fails, the polling above carries on alone. */
let watching = false, watchOffUntil = 0, watchOkAt = 0;
const watchHealthy = () => Date.now() - watchOkAt < 40000;
async function cloudWatch() {
  if (watching || cloud.fails || !cloud.on || !cloud.ready || document.visibilityState !== "visible" || Date.now() < watchOffUntil) return;
  watching = true;
  try {
    while (cloud.on && cloud.ready && document.visibilityState === "visible" && !cloud.fails) {
      while (cloud.busy) await new Promise((r) => setTimeout(r, 40));   // a sync is running: its answer updates what we know
      const r = await api.watch(cloud.revs);
      watchOkAt = Date.now();
      if (r && r.changed) { cloudTouch(); await cloudCycle(); if (cloud.fails) break; }
    }
  } catch (error) {
    watchOffUntil = Date.now() + (error && error.status === 404 ? 600000 : 5000);   // no watch on this server: stop trying for a while
  } finally {
    watching = false;
    if (cloud.on && cloud.ready && document.visibilityState === "visible") setTimeout(cloudWatch, Math.max(300, watchOffUntil - Date.now()));
  }
}
export let cloud;
const curJson = (k) => JSON.stringify(k === "config" ? state : k === "running" ? running : doneState);
const checking = (k) => { const t = cloud.check.get(k); return !!t && Date.now() - t < CLOUD_CHECK_MS; };

export function cloudSend(m) {   // newest copy of each kind only
  if (!cloud.on || !CLOUD_KINDS.includes(m.k) || typeof m.json !== "string") return;
  cloud.q.set(m.k, { k: m.k, json: m.json });
  cloudTouch();
  if (cloud.ready) cloudSoon(30);
}
function cloudSoon(ms) {
  if (cloud.flushT) return;
  cloud.flushT = setTimeout(() => { cloud.flushT = 0; cloudCycle(); }, ms);
}
function cloudTick() {
  clearTimeout(cloud.timer);
  if (!cloud.on || !cloud.ready) return;
  const hidden = document.visibilityState !== "visible";
  const delay = cloud.fails ? Math.min(30000, 2000 * 2 ** Math.min(cloud.fails, 4)) : hidden ? CLOUD_POLL_HIDDEN_MS : watchHealthy() ? 10000 : Date.now() - cloudActiveAt < CLOUD_ACTIVE_MS ? CLOUD_POLL_MS : CLOUD_POLL_IDLE_MS;
  cloud.timer = setTimeout(cloudCycle, delay);
}
// what is waiting to be sent: everything except kinds that still have cloud news waiting to be merged in
const cloudSendable = () => [...cloud.q.keys()].filter((k) => !checking(k));
export async function cloudCycle() {
  if (!cloud.on || !cloud.ready) return;
  if (cloud.busy) { cloud.again = true; return; }
  cloud.busy = true;
  try {
    do {
      cloud.again = false;
      const list = [];
      for (const k of cloudSendable()) { list.push(cloud.q.get(k)); cloud.q.delete(k); }
      if (list.length || cloud.manual) syncNowBtn.classList.add("busy");
      let res;
      try {
        res = await api.sync(list.map((m) => ({ k: m.k, json: m.json, base: cloud.revs[m.k] | 0 })), cloud.revs);
      } catch (error) {   // keep the changes for the next try (unless something newer arrived meanwhile)
        for (const m of list) if (!cloud.q.has(m.k)) cloud.q.set(m.k, m);
        throw error;
      }
      if (!res || typeof res !== "object" || !res.revs) throw new Error("The web app returned an unexpected answer.");
      cloudApply(res, list);
      cloud.fails = 0; cloud.lastOk = Date.now();
      if (!watching) cloudWatch();
      cloudPersistBase();
      cloudPaint();
    } while (cloud.again || cloudSendable().length);
  } catch (error) {
    cloud.fails++;
    cloudPaint(error);
  } finally {
    cloud.busy = false; cloud.manual = false;
    syncNowBtn.classList.remove("busy");
    cloudTick();
  }
}
function cloudApply(res, list) {
  const accepted = new Set(res.accepted || []);
  // a plain DOM event: optional add-ons (src/js/addons/) listen to it, nothing here knows about them
  if (list.some((m) => accepted.has(m.k))) window.dispatchEvent(new CustomEvent("clock:saved", { detail: { kinds: [...accepted] } }));
  const sent = Object.fromEntries(list.map((m) => [m.k, m.json]));
  for (const k of CLOUD_KINDS) {
    cloud.revs[k] = Number(res.revs[k]) || 0;
    if (res.data && typeof res.data[k] === "string") cloudIncoming(k, res.data[k]);
    else if (accepted.has(k) && typeof sent[k] === "string") { cloud.server[k] = sent[k]; cloud.dirty.add(k); }
  }
}
// the cloud holds something newer than what this device has: merge it in (handleLive -> receive -> LIVE_APPLY)
function cloudIncoming(k, json) {
  const prev = cloud.server[k];   // the last copy this device agreed with the cloud: the true common ancestor for the merge
  cloud.server[k] = json; cloud.dirty.add(k);
  let nothingNew = json === liveSeen[k];
  if (k === "done") { try { if (JSON.parse(json).date !== todayStr()) nothingNew = true; } catch { nothingNew = true; } }
  if (nothingNew) { cloud.check.delete(k); cloudCompare(k); return; }
  cloud.check.set(k, Date.now());
  cloudTouch();   // another machine changed something: stay on the fast poll for a while
  // publish() resets liveBase to our own latest edit (right for BroadcastChannel, where delivery is certain). A push to
  // the cloud can be refused, so merge against what the cloud last held, or our unsent edits would look "unchanged".
  if (typeof prev === "string") liveBase[k] = prev;
  handleLive({ from: "cloud", k, json });
}
// if this device holds something the cloud lacks (offline edits, a merge result), send it
function cloudCompare(k) {
  try {
    const cur = curJson(k);
    if (!cloud.server[k] || !same(JSON.parse(cur), JSON.parse(cloud.server[k]))) cloudSend({ k, json: cur });
  } catch {}
}
// called by LIVE_APPLY once a kind has been merged in
export function queueCloudSync(k) {
  if (!cloud.on || !k || !cloud.check.has(k)) return;
  cloud.check.delete(k);
  shareLocal(k);
  cloudCompare(k);
  if (cloud.q.size) cloudSoon(60);
}
// news that came from the cloud: store it and hand it to the other tabs of this browser (publish() only runs for local edits)
function shareLocal(k) {
  try {
    const json = curJson(k);
    liveSeen[k] = json;
    try { localStorage.setItem(k === "config" ? KEY : k === "running" ? RKEY : DKEY, json); } catch {}
    if (live.bc) live.bc.postMessage({ from: live.id, k, json });
  } catch {}
}
function cloudPersistBase() {
  for (const k of cloud.dirty) { try { if (typeof cloud.server[k] === "string") localStorage.setItem(CLOUD_BASE + k, cloud.server[k]); } catch {} }
  cloud.dirty.clear();
}
export async function cloudStart(hadLocalData) {
  if (!cloud.on) return;
  let res;
  try { res = await api.sync([], { config: 0, running: 0, done: 0 }); }
  catch (error) { cloud.fails++; cloudPaint(error); setTimeout(() => cloudStart(hadLocalData), Math.min(30000, 2000 * cloud.fails)); return; }
  if (!res || !res.revs) { setSyncStatus("The web app returned an unexpected answer."); return; }
  const have = CLOUD_KINDS.filter((k) => res.data && typeof res.data[k] === "string");
  /* The cloud copy is never overwritten from here by a first start. (This used to ask "replace the cloud data with this device's?",
     and a browser that hides dialogs, like Lively's, answered No for you.)
       - blank or unreadable start: the cloud copy simply replaces it
       - this device has events or templates of its own and was never linked: they are merged INTO the cloud copy (the cloud wins any clash), nothing is lost */
  let firstMerge = null;
  if (have.includes("config")) {
    const mineHasData = hadLocalData && !loadProblem && (state.labels.length || state.templates.length);
    if (loadProblem || (!mineHasData && !cloud.linked)) liveBase.config = "";   // take the cloud copy as it is
    else if (!cloud.linked) {
      try {
        const cloudCfg = JSON.parse(res.data.config), merged = JSON.parse(JSON.stringify(cloudCfg));
        for (const list of ["labels", "templates", "weekPlans"]) {   // what you made on this device that the cloud lacks
          const ids = new Set((cloudCfg[list] || []).map((x) => x && x.id));
          const extra = (state[list] || []).filter((x) => x && !ids.has(x.id));
          if (extra.length) merged[list] = [...(merged[list] || []), ...extra];
        }
        if (!same(merged, cloudCfg)) firstMerge = JSON.stringify(sanitize(merged));
      } catch {}
    }
  }
  for (const k of CLOUD_KINDS) {
    cloud.revs[k] = Number(res.revs[k]) || 0;
    if (have.includes(k)) {
      let saved = null; try { saved = localStorage.getItem(CLOUD_BASE + k); } catch {}
      if (saved && !(k === "config" && (loadProblem || liveBase.config === ""))) liveBase[k] = saved;   // last copy agreed with the cloud: offline edits are merged, not overwritten
      cloud.q.delete(k);
      if (k === "config" && firstMerge) {
        liveBase.config = "";
        cloud.server.config = res.data.config; cloud.dirty.add("config");
        cloud.check.set("config", Date.now());
        handleLive({ from: "cloud", k, json: firstMerge });   // applied, then sent back to the cloud as the merged copy
      } else cloudIncoming(k, res.data[k]);
    } else if (!(k === "config" && loadProblem)) cloud.q.set(k, { k, json: curJson(k) });
  }
  cloud.linked = true;
  try { localStorage.setItem(CLOUD_KEY, JSON.stringify({ linked: true })); } catch {}
  cloud.ready = true;
  cloudPaint();
  cloudCycle();
  cloudWatch();
}
function cloudPaint(error) {
  if (error) {
    syncNowBtn.classList.add("off");
    setSyncStatus(`Can't reach the cloud (${error.message}). Your changes are kept and will be sent when it's back.`);
    syncNowBtn.title = "Offline. Retrying…";
    return;
  }
  const t = new Date(cloud.lastOk).toLocaleTimeString();
  syncNowBtn.classList.remove("off");
  syncNowBtn.title = `Sync now. Live, last checked ${t}`;
  syncLastTimeEl.textContent = `Last sync: ${t}`;
  setSyncStatus("Live. Every change is shared with your other devices within a second or two.");
}

/** Start-up work of this module. main.js calls it once, in load order. */
export function initCloud() {
  cloud = {
    on: isRemote, ready: false, linked: false,
    revs: { config: 0, running: 0, done: 0 },   // the server revision each kind of ours is based on
    server: {},                                  // kind -> the last json the cloud is known to hold
    check: new Map(),                            // kind -> time: news from the cloud is waiting to be merged in
    dirty: new Set(), q: new Map(),              // kinds whose bookmark must be stored / changes waiting to be sent
    busy: false, again: false, fails: 0, timer: 0, flushT: 0, manual: false, lastOk: 0,
  };
  try { const m = JSON.parse(localStorage.getItem(CLOUD_KEY)); cloud.linked = !!(m && m.linked); } catch {}
  window.__clockBusy = () => !!cloud.on && !cloud.fails && (cloud.busy || cloud.q.size > 0); // read by the auto-refresh: wait while changes are being sent (if the cloud is unreachable they are kept on this device and sent after the reload)
  addEventListener("online", () => cloudCycle());
  addEventListener("focus", () => { cloudTouch(); cloudCycle(); });
  ["pointerdown", "keydown", "touchstart"].forEach((t) => addEventListener(t, cloudTouch, { capture: true, passive: true }));
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") { cloudTouch(); cloudCycle(); cloudWatch(); }
    else if (cloud.q.size) { clearTimeout(cloud.flushT); cloud.flushT = 0; cloudCycle(); }   // going to the background: send now
  });
}

/* ================= incoming-changes ================= */
/* ------------------------------------------------------------------ *
 *  live sync: taking in what the other tabs / windows of this browser did
 *  (the sending side is next to save(), saveRunning() and saveDone())
 * ------------------------------------------------------------------ */
let liveT = 0, pointerDownAt = 0, lastInputAt = 0;
// mid-gesture: dragging a pill or handle or gauge, holding a slider, typing. Incoming changes wait for a calm moment.
const editingBusy = () => !!(drag || tailDrag || gDrag || cardDrag) || (pointerDownAt && Date.now() - pointerDownAt < 10000) || Date.now() - lastInputAt < 1200;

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
    const theirs = JSON.parse(json);
    const mine = JSON.parse(JSON.stringify(state));
    const merged = liveBase.config ? merge3(JSON.parse(liveBase.config), mine, theirs) : theirs;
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
};
export function handleLive(m) {
  if (!m || m.from === live.id) return;
  if (m.k === "config" || m.k === "running" || m.k === "done") receive(m.k, m.json);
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
export function initIncoming() {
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
