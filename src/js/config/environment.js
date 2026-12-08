export let syncCfg = { db: "", key: "" };
export let syncConfigured = false;

/* Sync runs on Firebase Realtime Database only. NO address or key is stored in this code base or in the browser:
   open the page with  ?db=<database address>&key=<your secret key>  (bookmark that address; Lively gets the same one).
   Both are read from the address every time and never saved. Only a one-way fingerprint is kept, to notice a change of account. */
const LEGACY_KEYS = ["analogClock.remote.v1", "analogClock.webAppUrl"];

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  for (const k of LEGACY_KEYS) { try { localStorage.removeItem(k); } catch {} }   // clear anything an earlier version saved
  const q = new URLSearchParams(location.search);
  const key = (q.get("key") || "").trim();
  let db = "";
  try {
    const u = new URL((q.get("db") || q.get("rt") || "").trim());
    if (u.protocol === "https:" && /(\.firebaseio\.com|\.firebasedatabase\.app)$/.test(u.hostname)) db = u.origin;
  } catch {}
  syncCfg = { db, key };
  syncConfigured = !!db && /^[A-Za-z0-9_-]{8,}$/.test(key) && !!(window.crypto && crypto.subtle) && typeof EventSource !== "undefined";
}
