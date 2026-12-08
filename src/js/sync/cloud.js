import { same } from "../domain/merge.js";
import { isAppsScriptRuntime, isRemote, remoteCfg } from "../config/environment.js";
import { sanitize } from "../state/sanitize.js";
import { loadProblem } from "../state/load-and-backups.js";
import { liveSeen, liveBase } from "./agreed-copies.js";
import { syncNowBtn, setSyncStatus, syncLastTimeEl } from "./sync-controls.js";
import { handleLive } from "./incoming-changes.js";
import { state, running, doneState } from "../store/data.js";
import { todayStr } from "../domain/time.js";
import { notesJson, notesReady } from "../unscheduled/notebook.js";
import { rtConnected, rtStart } from "./realtime.js";

/* ------------------------------------------------------------------ *
 *  Cloud sync through Apps Script (Code.gs)
 *
 *  The server keeps ONE copy of each kind of data ("config" = everything you set up, "running" = running timers,
 *  "done" = today's checked-off events) plus a revision number per kind. This page talks to it with a single call,
 *  exchange(pushes, knownRevs): "here are my changes, and here is what I already have; send me what is newer".
 *    - A change is sent as soon as the current event finishes.
 *    - Every device asks again about every 0.5 s while the page is visible (and at once when you come back to it).
 *      When the real-time channel (realtime.js) is connected, devices are told instantly instead, and this poll slows to 5 s.
 *    - A push carries the revision it was based on. If someone else saved in between, the server refuses it and sends
 *      their copy back; this page then 3-way merges (merge3, below) and sends the merged result. Nothing is lost.
 *    - Tabs of one browser also talk through BroadcastChannel, which is instantaneous.
 *    - The last copy this device agreed with the cloud is kept, so edits made offline merge in on the next open.
 * ------------------------------------------------------------------ */
const CLOUD_KEY = "analogClock.cloud.v2";
const CLOUD_BASE = "analogClock.cloudBase.v2.";
const CLOUD_KINDS = ["config", "running", "done", "notes"];
const CLOUD_POLL_MS = 500, CLOUD_POLL_RT_MS = 5000, CLOUD_POLL_HIDDEN_MS = 20000, CLOUD_CHECK_MS = 15000;   // with the real-time channel connected, Apps Script is only a safety net
export let cloud;
const gs = (fn, ...args) => isAppsScriptRuntime ? new Promise((resolve, reject) => {
  google.script.run
    .withSuccessHandler(resolve)
    .withFailureHandler((e) => reject(new Error(e && e.message ? e.message : String(e))))[fn](...args, String(window.__ACCESS_KEY || ""));
}) : remoteCall(fn, args);
// same call as google.script.run, made over HTTPS (text/plain keeps it a "simple" request, so the browser sends no preflight)
async function remoteCall(fn, args) {
  if (fn !== "exchange") throw new Error("Unknown call " + fn);
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 30000);
  try {
    const r = await fetch(remoteCfg.url, {
      method: "POST", redirect: "follow", signal: ctl.signal,
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ key: remoteCfg.key, pushes: args[0], known: args[1] }),
    });
    const text = await r.text();
    let out; try { out = JSON.parse(text); } catch { throw new Error(`The web app did not answer with data (HTTP ${r.status}). Check the address, that access is set to Anyone, and that you deployed a New version after editing Code.gs.`); }
    if (out && out.error) throw new Error(out.error);
    return out;
  } catch (error) {
    throw new Error(error && error.name === "AbortError" ? "The web app took too long to answer" : error.message || String(error));
  } finally { clearTimeout(timer); }
}
const curJson = (k) => (k === "notes" ? notesJson() : JSON.stringify(k === "config" ? state : k === "running" ? running : doneState));
const checking = (k) => { const t = cloud.check.get(k); return !!t && Date.now() - t < CLOUD_CHECK_MS; };

export function cloudSend(m) {   // newest copy of each kind only
  if (!cloud.on || !CLOUD_KINDS.includes(m.k) || typeof m.json !== "string") return;
  cloud.q.set(m.k, { k: m.k, json: m.json });
  if (cloud.ready) cloudSoon(0);
}
function cloudSoon(ms) {
  if (cloud.flushT) return;
  cloud.flushT = setTimeout(() => { cloud.flushT = 0; cloudCycle(); }, ms);
}
function cloudTick() {
  clearTimeout(cloud.timer);
  if (!cloud.on || !cloud.ready) return;
  const hidden = document.visibilityState !== "visible";
  const delay = cloud.fails ? Math.min(30000, 2000 * 2 ** Math.min(cloud.fails, 4)) : hidden ? CLOUD_POLL_HIDDEN_MS : rtConnected() ? CLOUD_POLL_RT_MS : CLOUD_POLL_MS;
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
        res = await gs("exchange", list.map((m) => ({ k: m.k, json: m.json, base: cloud.revs[m.k] | 0 })), cloud.revs);
      } catch (error) {   // keep the changes for the next try (unless something newer arrived meanwhile)
        for (const m of list) if (!cloud.q.has(m.k)) cloud.q.set(m.k, m);
        throw error;
      }
      if (!res || typeof res !== "object" || !res.revs) throw new Error("The Apps Script returned an unexpected answer.");
      cloudApply(res, list);
      cloud.fails = 0; cloud.lastOk = Date.now();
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
  cloudCompare(k);
  if (cloud.q.size) cloudSoon(60);
}
function cloudPersistBase() {
  for (const k of cloud.dirty) { try { if (typeof cloud.server[k] === "string") localStorage.setItem(CLOUD_BASE + k, cloud.server[k]); } catch {} }
  cloud.dirty.clear();
}
export async function cloudStart(hadLocalData) {
  if (!cloud.on) return;
  // the notebook must be loaded before we compare it with the cloud, but a stuck load (blocked IndexedDB) must never stop sync from starting
  try { await Promise.race([notesReady(), new Promise((r) => setTimeout(r, 5000))]); } catch {}
  let res;
  try { res = await gs("exchange", [], { config: 0, running: 0, done: 0, notes: 0 }); }
  catch (error) { cloud.fails++; cloudPaint(error); setTimeout(() => cloudStart(hadLocalData), Math.min(30000, 2000 * cloud.fails)); return; }
  if (!res || !res.revs) { cloud.fails++; setSyncStatus("The Apps Script returned an unexpected answer. Retrying…"); setTimeout(() => cloudStart(hadLocalData), Math.min(30000, 2000 * cloud.fails)); return; }
  if (res.revs.notes === undefined) setSyncStatus("The Apps Script copy of Code.gs is out of date (no notebook sync). Paste the new src/server/Code.gs and use Deploy > Manage deployments > New version.");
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
  rtStart();   // the real-time channel starts once the cloud copy has been merged in (it ignores what the database already held)
  cloudCycle();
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
  setSyncStatus(rtConnected() ? "Real-time. Changes reach your other devices within about a second; Google keeps the saved copy." : "Live. Changes are sent immediately and checked on other visible devices every half-second.");
}

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  cloud = {
    on: isAppsScriptRuntime || isRemote, ready: false, linked: false,
    revs: { config: 0, running: 0, done: 0, notes: 0 },   // the server revision each kind of ours is based on
    server: {},                                  // kind -> the last json the cloud is known to hold
    check: new Map(),                            // kind -> time: news from the cloud is waiting to be merged in
    dirty: new Set(), q: new Map(),              // kinds whose bookmark must be stored / changes waiting to be sent
    busy: false, again: false, fails: 0, timer: 0, flushT: 0, manual: false, lastOk: 0,
  };
  try { const m = JSON.parse(localStorage.getItem(CLOUD_KEY)); cloud.linked = !!(m && m.linked); } catch {}
  window.__clockBusy = () => !!cloud.on && !cloud.fails && (cloud.busy || cloud.q.size > 0); // read by the auto-refresh: wait while changes are being sent (if the cloud is unreachable they are kept on this device and sent after the reload)
  addEventListener("online", () => cloudCycle());
  addEventListener("focus", () => cloudCycle());
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") cloudCycle();
    else if (cloud.q.size) { clearTimeout(cloud.flushT); cloud.flushT = 0; cloudCycle(); }   // going to the background: send now
  });
}
