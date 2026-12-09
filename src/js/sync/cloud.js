import { same } from "../domain/merge.js";
import { syncConfigured, syncCfg } from "../config/environment.js";
import { sanitize } from "../state/sanitize.js";
import { loadProblem } from "../state/load-and-backups.js";
import { liveSeen, liveBase } from "./agreed-copies.js";
import { syncNowBtn, setSyncStatus, syncLastTimeEl } from "./sync-controls.js";
import { handleLive } from "./incoming-changes.js";
import { live } from "./tab-channel.js";
import { state, running, doneState } from "../store/data.js";
import { todayStr } from "../domain/time.js";
import { setBusyProbe } from "../app/boot-bridge.js";
import { notesJson, notesReady } from "../unscheduled/notebook.js";
import { CLOUD_KEY, CLOUD_BASE, KINDS, SEND_GAP_MS, CHECK_MS, WATCHDOG_MS, SILENT_MS, isObj, sha256Hex, validNode, SCHEMA_VERSION, schemaOf, graftUnknown, lostMostItems, BOOT_GUARD_MS } from "./cloud-protocol.js";

/* ------------------------------------------------------------------ *
 *  Cloud sync: Firebase Realtime Database only (plain HTTPS + server-sent events, no SDK, no server code)
 *
 *  Layout:  /clock/<your key>/<kind>  (the database rules only allow it when <your key> equals the accessKey stored in the database)  =  { c: writer id, j: the JSON text, t: server time }
 *  kinds:   config (events, settings), running (countdowns), done (check marks), notes (notebook)
 *
 *    - A change is PUT straight away (throttled per kind while something is being dragged; the last one always goes out).
 *    - Every device holds one open event stream and is told the moment anything changes.
 *    - What arrives goes through handleLive() exactly like news from another tab: 3-way merge against the last copy
 *      this device shared with the database, the "wait while I am dragging" rule, and the sanitize() gate.
 *      Two devices that write at once both receive the other's copy, merge, and send the merged result: nothing is lost.
 *    - The last shared copy is kept on this device, so edits made offline merge in on the next open.
 *  The database address and the key come from the page address (?db=...&key=...) and are never stored or hard-coded.
 * ------------------------------------------------------------------ */
export let cloud;
const rt = { base: "", es: null, tree: {}, baselined: false, seen: {}, agreed: {}, sentAt: {}, timers: {}, inflight: new Set(), lastEvent: 0, retryT: 0, startedAt: Date.now() };

const curJson = (k) => (k === "notes" ? notesJson() : JSON.stringify(k === "config" ? state : k === "running" ? running : doneState));
const checking = (k) => { const t = cloud.check.get(k); return !!t && Date.now() - t < CHECK_MS; };
const persistBase = (k, json) => { try { localStorage.setItem(CLOUD_BASE + k, json); } catch {} };

/* ---------------------------------------------------------------- deploy safety */
// Publishing new code must never damage the saved data. Two rules:
//  1. This copy never overwrites fields it does not know (a copy of the page that is a version behind keeps what the newer one added).
//  2. Just after the page opens, a send that would erase most of the database copy is held back instead of sent.
function protect(k, json) {
  if (k !== "config") return json;
  const node = rt.tree.config, raw = validNode(node) ? node.j : rt.agreed.config;
  if (typeof raw !== "string" || !raw) return json;
  try {
    const mine = JSON.parse(json);
    if (Date.now() - rt.startedAt < BOOT_GUARD_MS && lostMostItems(raw, mine)) return null;
    return JSON.stringify(graftUnknown(raw, mine, sanitize));
  } catch { return json; }
}
// the database holds data written by a newer version of the code: stop reading and writing until this page has updated itself
function lockOut() {
  if (cloud.locked) return;
  cloud.locked = true; cloud.q.clear(); cloud.check.clear();
  for (const k of KINDS) { clearTimeout(rt.timers[k]); rt.timers[k] = 0; }
  paint();
  try { if (typeof window.__clockUpdateCheck === "function") window.__clockUpdateCheck(); } catch {}
}

/* ---------------------------------------------------------------- sending */
export function cloudSend(m) {   // newest copy of each kind only
  if (!cloud.on || cloud.locked || !KINDS.includes(m.k) || typeof m.json !== "string") return;
  cloud.q.set(m.k, m.json);
  if (cloud.ready) schedule(m.k, Math.max(0, SEND_GAP_MS[m.k] - (Date.now() - (rt.sentAt[m.k] || 0))));
}
function schedule(k, ms) {
  if (rt.timers[k] || rt.inflight.has(k) || !cloud.q.has(k)) return;
  rt.timers[k] = setTimeout(() => { rt.timers[k] = 0; flush(k); }, ms);
}
async function flush(k) {
  if (!cloud.on || !cloud.ready || cloud.locked) return;
  if (checking(k)) return schedule(k, 300);   // news from the database is waiting to be merged in: send the merged copy, not this one
  const json = cloud.q.get(k);
  if (json === undefined || rt.inflight.has(k)) return;
  cloud.q.delete(k); rt.inflight.add(k); rt.sentAt[k] = Date.now();
  syncNowBtn.classList.add("busy");
  let retryIn = 0;
  try {
    const out = protect(k, json);
    if (out === null) { cloud.q.set(k, cloud.q.get(k) ?? json); retryIn = 5000; cloud.held = true; paint(); return; }   // held back: see protect()
    cloud.held = false;
    // first push after a new version of the code: keep the copy the database held so far, so a bad deploy can always be rolled back by hand
    if (k === "config" && !rt.backedUp && validNode(rt.tree.config) && schemaOf(rt.tree.config) !== SCHEMA_VERSION) {
      rt.backedUp = true;
      try { await fetch(`${rt.base}/configBackup.json`, { method: "PUT", body: JSON.stringify(rt.tree.config), headers: { "Content-Type": "text/plain;charset=UTF-8" } }); } catch {}
    }
    const body = JSON.stringify({ c: live.id, j: out, t: { ".sv": "timestamp" }, v: SCHEMA_VERSION });
    const res = await fetch(`${rt.base}/${k}.json`, {
      method: "PUT", body, keepalive: body.length < 60000,   // keepalive lets a change still go out while the tab is closing
      headers: { "Content-Type": "text/plain;charset=UTF-8" },   // a "simple" request: no preflight round trip
    });
    if (!res.ok) throw new Error("HTTP " + res.status);
    rt.agreed[k] = json; persistBase(k, json);
    cloud.fails = 0; cloud.lastOk = Date.now(); paint();
  } catch (error) {
    if (!cloud.q.has(k)) cloud.q.set(k, json);   // keep it for the retry (unless something newer is already waiting)
    cloud.fails++; retryIn = Math.min(8000, 400 * 2 ** Math.min(cloud.fails, 5));
    paint(error);
  } finally {
    rt.inflight.delete(k);
    if (!rt.inflight.size) syncNowBtn.classList.remove("busy");
    schedule(k, retryIn || Math.max(0, SEND_GAP_MS[k] - (Date.now() - rt.sentAt[k])));
  }
}
function flushAllNow() {   // going to the background: send everything now
  for (const k of cloud.q.keys()) { clearTimeout(rt.timers[k]); rt.timers[k] = 0; flush(k); }
}

/* -------------------------------------------------------------- receiving */
// the database holds something this device may lack: merge it in (handleLive -> receive -> LIVE_APPLY)
function incoming(k, json) {
  const prev = rt.agreed[k];   // the last copy this device shared with the database: the true common ancestor for the merge
  rt.agreed[k] = json; persistBase(k, json);
  let nothingNew = json === liveSeen[k];
  if (k === "done") { try { if (JSON.parse(json).date !== todayStr()) nothingNew = true; } catch { nothingNew = true; } }
  if (nothingNew) { cloud.check.delete(k); compare(k); return; }
  cloud.check.set(k, Date.now());
  if (typeof prev === "string") liveBase[k] = prev;   // an unsent edit must still count as "ours"
  handleLive({ from: "cloud", k, json });
}
// if this device holds something the database lacks (offline edits, a merge result), send it
function compare(k) {
  try {
    const cur = curJson(k);
    if (typeof rt.agreed[k] !== "string" || !same(JSON.parse(cur), JSON.parse(rt.agreed[k]))) cloudSend({ k, json: cur });
  } catch {}
}
// called by LIVE_APPLY once a kind has been merged in
export function queueCloudSync(k) {
  if (!cloud.on || !k || !cloud.check.has(k)) return;
  cloud.check.delete(k);
  compare(k);
}
function setAt(path, data) {   // apply one event of the stream to our copy of the tree
  const parts = path.split("/").filter(Boolean);
  if (!parts.length) { rt.tree = isObj(data) ? data : {}; return; }
  let node = rt.tree;
  for (const part of parts.slice(0, -1)) { if (!isObj(node[part])) node[part] = {}; node = node[part]; }
  const last = parts[parts.length - 1];
  if (data === null) delete node[last]; else node[last] = data;
}
function onStream(type, event) {
  rt.lastEvent = Date.now();
  let msg; try { msg = JSON.parse(event.data); } catch { return; }
  if (!msg || typeof msg.path !== "string") return;
  if (type === "put") setAt(msg.path, msg.data);
  else if (isObj(msg.data)) for (const [key, value] of Object.entries(msg.data)) setAt(msg.path.replace(/\/$/, "") + "/" + key, value);
  deliver();
}
function deliver() {
  if (!cloud.ready) return;
  for (const k of KINDS) {
    const node = rt.tree[k];
    if (!validNode(node)) continue;
    if (schemaOf(node) > SCHEMA_VERSION) { lockOut(); return; }
    const id = node.t + "|" + node.c;
    if (!rt.baselined) { rt.seen[k] = id; continue; }   // what the database held at connect time was already merged by start()
    if (id === rt.seen[k]) continue;
    const newer = !rt.seen[k] || node.t >= Number(rt.seen[k].split("|")[0]);
    rt.seen[k] = id;
    if (!newer || node.c === live.id) continue;          // an older copy, or our own write coming back
    incoming(k, node.j);
  }
  rt.baselined = true;
}

/* ------------------------------------------------------------- connection */
function closeStream() {
  clearTimeout(rt.retryT); rt.retryT = 0;
  if (rt.es) { try { rt.es.close(); } catch {} rt.es = null; }
  cloud.connected = false;
}
function connect() {
  if (!cloud.on) return;
  closeStream();
  let es;
  try { es = new EventSource(rt.base + ".json"); } catch { return retry(); }
  rt.es = es; rt.lastEvent = Date.now();
  es.onopen = () => { cloud.connected = true; cloud.fails = 0; rt.lastEvent = Date.now(); paint(); };
  es.addEventListener("put", (e) => onStream("put", e));
  es.addEventListener("patch", (e) => onStream("patch", e));
  es.addEventListener("keep-alive", () => { rt.lastEvent = Date.now(); });
  const lost = () => { if (rt.es === es) { try { es.close(); } catch {} rt.es = null; cloud.connected = false; paint(new Error("stream closed")); retry(); } };
  es.addEventListener("cancel", lost);        // the rules refused the stream
  es.addEventListener("auth_revoked", lost);
  es.onerror = () => { cloud.connected = false; if (es.readyState === 2) lost(); };   // 0 = the browser is already reconnecting by itself
}
function retry() {
  if (rt.retryT) return;
  cloud.fails++;
  rt.retryT = setTimeout(() => { rt.retryT = 0; connect(); }, Math.min(15000, 1000 * 2 ** Math.min(cloud.fails, 4)));
}
function wake() {
  if (!cloud.on || !cloud.ready) return;
  if (!rt.es || rt.es.readyState === 2) { cloud.fails = 0; connect(); }
  for (const k of cloud.q.keys()) schedule(k, 0);
}

/* ----------------------------------------------------------------- start */
async function getTree() {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 30000);
  try {
    const r = await fetch(rt.base + ".json", { signal: ctl.signal });
    if (!r.ok) throw new Error(r.status === 401 || r.status === 403 ? "the database rules refused access (see docs/SETUP.md)" : "HTTP " + r.status);
    const out = await r.json();
    return isObj(out) ? out : {};
  } catch (error) {
    throw new Error(error && error.name === "AbortError" ? "the database took too long to answer" : error.message || String(error));
  } finally { clearTimeout(timer); }
}
export async function cloudStart(hadLocalData) {
  if (!cloud.on) return;
  await cloud.keyReady;
  // the notebook must be loaded before we compare it with the cloud, but a stuck load (blocked IndexedDB) must never stop sync from starting
  try { await Promise.race([notesReady(), new Promise((r) => setTimeout(r, 5000))]); } catch {}
  let tree;
  try { tree = await getTree(); }
  catch (error) { cloud.fails++; paint(error); setTimeout(() => cloudStart(hadLocalData), Math.min(30000, 2000 * cloud.fails)); return; }
  const have = KINDS.filter((k) => validNode(tree[k]));
  if (have.some((k) => schemaOf(tree[k]) > SCHEMA_VERSION)) {   // newer data than this code understands: touch nothing, wait for the update
    lockOut(); setTimeout(() => { cloud.locked = false; cloudStart(hadLocalData); }, 60000); return;
  }
  /* The cloud copy is never overwritten from here by a first start:
       - blank or unreadable start: the cloud copy simply replaces it
       - this device has events or templates of its own and was never linked: they are merged INTO the cloud copy (the cloud wins any clash), nothing is lost */
  let firstMerge = null;
  if (have.includes("config")) {
    const mineHasData = hadLocalData && !loadProblem && (state.labels.length || state.templates.length);
    if (loadProblem || (!mineHasData && !cloud.linked)) liveBase.config = "";   // take the cloud copy as it is
    else if (!cloud.linked) {
      try {
        const cloudCfg = JSON.parse(tree.config.j), merged = JSON.parse(JSON.stringify(cloudCfg));
        for (const list of ["labels", "templates", "weekPlans"]) {   // what you made on this device that the cloud lacks
          const ids = new Set((cloudCfg[list] || []).map((x) => x && x.id));
          const extra = (state[list] || []).filter((x) => x && !ids.has(x.id));
          if (extra.length) merged[list] = [...(merged[list] || []), ...extra];
        }
        if (!same(merged, cloudCfg)) firstMerge = JSON.stringify(sanitize(merged));
      } catch {}
    }
  }
  cloud.ready = true;   // sends may flow from here on
  for (const k of KINDS) {
    if (have.includes(k)) {
      const node = tree[k];
      rt.seen[k] = node.t + "|" + node.c;
      let saved = null; try { saved = localStorage.getItem(CLOUD_BASE + k); } catch {}
      if (saved && !(k === "config" && (loadProblem || liveBase.config === ""))) liveBase[k] = saved;   // last copy shared with the cloud: offline edits are merged, not overwritten
      cloud.q.delete(k);
      if (k === "config" && firstMerge) {
        liveBase.config = "";
        rt.agreed.config = node.j; persistBase("config", node.j);
        cloud.check.set("config", Date.now());
        handleLive({ from: "cloud", k, json: firstMerge });   // applied, then sent back to the cloud as the merged copy
      } else incoming(k, node.j);
    } else if (!(k === "config" && loadProblem)) cloudSend({ k, json: curJson(k) });
  }
  cloud.linked = true;
  rt.baselined = false;   // the stream's first event is the tree we just merged: note it, do not merge it again
  try { localStorage.setItem(CLOUD_KEY, JSON.stringify({ linked: true, fp: cloud.fp })); } catch {}
  cloud.lastOk = Date.now(); cloud.fails = 0;
  paint();
  connect();
  setInterval(() => { if (rt.es && Date.now() - rt.lastEvent > SILENT_MS) connect(); }, WATCHDOG_MS);
}

/** The round-arrows button: pull everything from the database, merge it, and send whatever it lacks. */
export async function cloudSyncNow() {
  if (!cloud.on || !cloud.ready || cloud.locked) return;
  syncNowBtn.classList.add("busy");
  try {
    const tree = await getTree();
    for (const k of KINDS) {
      if (validNode(tree[k])) { rt.seen[k] = tree[k].t + "|" + tree[k].c; incoming(k, tree[k].j); }
      else cloudSend({ k, json: curJson(k) });
    }
    for (const k of cloud.q.keys()) { clearTimeout(rt.timers[k]); rt.timers[k] = 0; await flush(k); }
    cloud.fails = 0; cloud.lastOk = Date.now(); paint();
  } catch (error) { cloud.fails++; paint(error); }
  finally { if (!rt.inflight.size) syncNowBtn.classList.remove("busy"); }
}

function paint(error) {
  if (!syncNowBtn) return;
  if (cloud.locked) {
    syncNowBtn.classList.add("off");
    setSyncStatus("Your data in the cloud is newer than this copy of the page. Syncing is paused so nothing is overwritten; the page refreshes itself when the new version is available.");
    syncNowBtn.title = "Paused until the page updates";
    return;
  }
  if (cloud.held) setSyncStatus("A change that would have erased most of your data was held back for safety. Reload the page to take the cloud copy.");
  if (error || (cloud.fails && !cloud.connected)) {
    syncNowBtn.classList.add("off");
    setSyncStatus(`Can't reach the cloud${error ? ` (${error.message})` : ""}. Your changes are kept and will be sent when it's back.`);
    syncNowBtn.title = "Offline. Retrying…";
    return;
  }
  const t = new Date(cloud.lastOk || Date.now()).toLocaleTimeString();
  syncNowBtn.classList.remove("off");
  syncNowBtn.title = `Sync now. Live, last synced ${t}`;
  syncLastTimeEl.textContent = `Last sync: ${t}`;
  setSyncStatus(cloud.connected ? "Live through Firebase. Changes reach your other devices within about a second." : "Connecting to the cloud…");
}

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  cloud = {
    on: syncConfigured, ready: false, linked: false, connected: false, fp: "",
    q: new Map(),            // kind -> json waiting to be sent
    check: new Map(),        // kind -> time: news from the cloud is waiting to be merged in
    fails: 0, lastOk: 0,
    get busy() { return rt.inflight.size > 0; },
  };
  if (!cloud.on) return;
  // the fingerprint of the address + key is derived once; a changed address or key starts from a clean link
  const ready = (async () => {
    rt.base = `${syncCfg.db}/clock/${encodeURIComponent(syncCfg.key)}`;
    cloud.fp = (await sha256Hex("fp|" + syncCfg.db + "|" + syncCfg.key)).slice(0, 16);
    let meta = null; try { meta = JSON.parse(localStorage.getItem(CLOUD_KEY)); } catch {}
    if (meta && meta.fp === cloud.fp) cloud.linked = !!meta.linked;
    else { for (const k of KINDS) { try { localStorage.removeItem(CLOUD_BASE + k); } catch {} } }
  })();
  cloud.keyReady = ready;
  setBusyProbe(() => !!cloud.on && !cloud.fails && (rt.inflight.size > 0 || cloud.q.size > 0)); // read by the auto-refresh: wait while changes are being sent
  addEventListener("online", wake);
  addEventListener("focus", wake);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") wake();
    else flushAllNow();
  });
}
