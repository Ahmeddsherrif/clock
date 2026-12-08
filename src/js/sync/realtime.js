import { realtimeUrl, remoteCfg } from "../config/environment.js";
import { live } from "./tab-channel.js";
import { liveBase, liveSeen } from "./agreed-copies.js";
import { handleLive } from "./incoming-changes.js";

/* ------------------------------------------------------------------ *
 *  Real-time channel (Firebase Realtime Database, plain HTTPS + server-sent events: no SDK)
 *
 *  Apps Script is a fine place to keep your data, but every call to it takes a second or more, so it cannot make two
 *  devices follow each other within a second. This module is the fast lane next to it:
 *    - a change is PUT to the database straight away (at most ~3 per second per kind while something is being dragged,
 *      the last one always goes out), and
 *    - every device holds one open event stream and is told the moment anything changes.
 *  What arrives goes through handleLive() exactly like news from another tab, so the same 3-way merge, the same
 *  "wait while I am dragging" rule and the same sanitize() gate apply. Apps Script still receives every change as the
 *  durable copy and is polled slowly as a safety net (see cloud.js).
 *
 *  Only config (events, stopwatch, settings), running (countdowns) and done (check marks) travel here. The notebook is
 *  big and does not need to be instant: it stays on Apps Script.
 *
 *  Safety: the data sits under /clock/<SHA-256 of your access key>, so nobody who lacks the key can find or read it
 *  (the database rules in docs/SETUP.md allow reading only below that secret name, never listing it).
 * ------------------------------------------------------------------ */
const KINDS = ["config", "running", "done"];
const SEND_GAP_MS = { config: 350, running: 100, done: 100 };   // minimum time between two sends of one kind
const WATCHDOG_MS = 20000, SILENT_MS = 75000;                   // the database sends a keep-alive about every 30 s
const rt = {
  on: false, base: "", es: null, connected: false, tree: {}, baselined: false,
  seen: {},                       // kind -> "time|writer" of the newest node already handled
  agreed: {},                     // kind -> the last copy this device and the database are known to share
  q: new Map(), inflight: new Set(), sentAt: {}, timers: {},
  fails: 0, lastEvent: 0, retryT: 0, watchdog: 0,
};

export const rtOn = () => rt.on;
export const rtConnected = () => rt.on && rt.connected;

const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
async function sha256Hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/* ---------------------------------------------------------------- sending */
export function rtSend(m) {   // newest copy of each kind only
  if (!rt.on || !KINDS.includes(m.k) || typeof m.json !== "string") return;
  rt.q.set(m.k, m.json);
  schedule(m.k, Math.max(0, SEND_GAP_MS[m.k] - (Date.now() - (rt.sentAt[m.k] || 0))));
}
function schedule(k, ms) {
  if (rt.timers[k] || rt.inflight.has(k) || !rt.q.has(k)) return;
  rt.timers[k] = setTimeout(() => { rt.timers[k] = 0; flush(k); }, ms);
}
async function flush(k) {
  const json = rt.q.get(k);
  if (json === undefined || rt.inflight.has(k)) return;
  rt.q.delete(k); rt.inflight.add(k); rt.sentAt[k] = Date.now();
  let retryIn = 0;
  try {
    const body = JSON.stringify({ c: live.id, j: json, t: { ".sv": "timestamp" } });
    const res = await fetch(`${rt.base}/${k}.json`, {
      method: "PUT", body, keepalive: body.length < 60000,   // keepalive lets a change still go out while the tab is closing
      headers: { "Content-Type": "text/plain;charset=UTF-8" },   // a "simple" request: no preflight round trip
    });
    if (!res.ok) throw new Error("HTTP " + res.status);
    rt.agreed[k] = json; rt.fails = 0;
  } catch {
    if (!rt.q.has(k)) rt.q.set(k, json);   // keep it for the retry (unless something newer is already waiting)
    rt.fails++; retryIn = Math.min(5000, 400 * 2 ** Math.min(rt.fails, 4));
  } finally {
    rt.inflight.delete(k);
    schedule(k, retryIn || Math.max(0, SEND_GAP_MS[k] - (Date.now() - rt.sentAt[k])));
  }
}

/* -------------------------------------------------------------- receiving */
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
  for (const k of KINDS) {
    const node = rt.tree[k];
    if (!isObj(node) || typeof node.j !== "string" || typeof node.t !== "number") continue;
    const id = node.t + "|" + node.c;
    if (!rt.baselined) { rt.seen[k] = id; continue; }   // what the database held when we connected: Apps Script already gave us that
    if (id === rt.seen[k]) continue;
    const newer = !rt.seen[k] || node.t >= Number(rt.seen[k].split("|")[0]);
    rt.seen[k] = id;
    if (!newer || node.c === live.id) continue;          // an older copy, or our own write coming back
    // the common ancestor for the merge is the last copy we shared with the database, not our own latest edit:
    // an edit that has not been acknowledged yet must still count as "ours"
    if (typeof rt.agreed[k] === "string" && node.j !== liveSeen[k]) liveBase[k] = rt.agreed[k];
    rt.agreed[k] = node.j;
    handleLive({ from: "rt", k, json: node.j });
  }
  if (!rt.baselined) rt.baselined = true;
}

/* ------------------------------------------------------------- connection */
function closeStream() {
  clearTimeout(rt.retryT); rt.retryT = 0;
  if (rt.es) { try { rt.es.close(); } catch {} rt.es = null; }
  rt.connected = false;
}
function connect() {
  if (!rt.on) return;
  closeStream();
  let es;
  try { es = new EventSource(rt.base + ".json"); } catch { return retry(); }
  rt.es = es; rt.lastEvent = Date.now();
  es.onopen = () => { rt.connected = true; rt.lastEvent = Date.now(); rt.fails = 0; };
  es.addEventListener("put", (e) => onStream("put", e));
  es.addEventListener("patch", (e) => onStream("patch", e));
  es.addEventListener("keep-alive", () => { rt.lastEvent = Date.now(); });
  const lost = () => { if (rt.es === es) { try { es.close(); } catch {} rt.es = null; rt.connected = false; retry(); } };
  es.addEventListener("cancel", lost);        // the rules refused the stream
  es.addEventListener("auth_revoked", lost);
  es.onerror = () => { rt.connected = false; if (es.readyState === 2) lost(); };   // 0 = the browser is already reconnecting by itself
}
function retry() {
  if (rt.retryT) return;
  rt.fails++;
  rt.retryT = setTimeout(() => { rt.retryT = 0; connect(); }, Math.min(15000, 1000 * 2 ** Math.min(rt.fails, 4)));
}

/** Called once the cloud is linked (cloud.js). Does nothing unless a database address and the access key are known. */
export async function rtStart() {
  if (rt.on || !realtimeUrl) return;
  const key = String(remoteCfg.key || window.__ACCESS_KEY || "");
  if (!key || !(window.crypto && crypto.subtle) || typeof EventSource === "undefined") return;
  try { rt.base = `${realtimeUrl}/clock/${await sha256Hex(key)}`; } catch { return; }
  rt.on = true;
  connect();
  rt.watchdog = setInterval(() => { if (rt.es && Date.now() - rt.lastEvent > SILENT_MS) connect(); }, WATCHDOG_MS);
  const wake = () => { if (rt.on && (!rt.es || rt.es.readyState === 2)) { rt.fails = 0; connect(); } };
  addEventListener("online", wake);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") wake(); });
}
