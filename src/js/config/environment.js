export let isAppsScriptRuntime;

/* The published page (GitHub Pages, also used as a Lively wallpaper) syncs with the Apps Script web app over HTTPS.
   Put the web app address in REMOTE_URL (it is useless without the key, so it may be public). NEVER put the key in this file:
   open the page with ?key=<your ACCESS_KEY> (bookmark that address; Lively gets the same address). Set REMEMBER_KEY to true
   below if you would rather have the browser remember the key. */
const REMOTE_URL = "https://script.google.com/macros/s/AKfycbwFV2ILNjs7ulJOXBghY4V3QiUYRjzmHEjUWqvDP966szxpsiqSuwzrV5VCSmBMZ9IyEw/exec"; // e.g. "https://script.google.com/macros/s/XXXXXXXX/exec"  (a pasted address ending in ?key=... also works)
const REMOTE_KEY = ""; // the ACCESS_KEY you set in Code.gs
const REMEMBER_KEY = false; // false: the key is read from the address (?key=...) every time and never saved in the browser
const REMOTE_STORE = "analogClock.remote.v1";
/* Real-time channel (Firebase Realtime Database): changes reach your other devices in well under a second instead of
   waiting for the Apps Script round trip. Paste the database address here, e.g. "https://my-clock-default-rtdb.europe-west1.firebasedatabase.app"
   (or open the page once with ?rt=<address>). Leave it empty to keep using Apps Script alone. docs/SETUP.md, section 4. */
const REALTIME_URL = "";
export let remoteCfg;
export let isRemote;
export let realtimeUrl = "";

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  isAppsScriptRuntime = typeof google !== "undefined" && !!(google.script && google.script.run);
  remoteCfg = (() => {
    let saved = {};
    if (REMEMBER_KEY) { try { saved = JSON.parse(localStorage.getItem(REMOTE_STORE)) || {}; } catch {} }
    else { try { localStorage.removeItem(REMOTE_STORE); } catch {} }   // clear anything an earlier version saved
    const q = new URLSearchParams(location.search);
    const qUrl = (q.get("url") || "").trim(), qKey = (q.get("key") || "").trim();
    let url = qUrl || REMOTE_URL.trim() || saved.url || "", key = qKey || REMOTE_KEY.trim() || saved.key || "";
    try {
      const u = new URL(url);
      if (!key && u.searchParams.get("key")) key = u.searchParams.get("key");
      u.search = ""; u.hash = ""; url = u.href;
    } catch { url = ""; }
    if (REMEMBER_KEY && !isAppsScriptRuntime && (qUrl || qKey)) {   // remember it in this browser and take the key out of the address bar
      try { localStorage.setItem(REMOTE_STORE, JSON.stringify({ url, key })); } catch {}
      try { q.delete("key"); q.delete("url"); const rest = q.toString(); history.replaceState(null, "", location.pathname + (rest ? "?" + rest : "") + location.hash); } catch {}
    }
    return { url, key };
  })();
  try {
    const u = new URL((new URLSearchParams(location.search).get("rt") || REALTIME_URL).trim());
    realtimeUrl = u.protocol === "https:" ? u.origin : "";
  } catch { realtimeUrl = ""; }
  isRemote = !isAppsScriptRuntime && /^https:\/\/script\.google\.com\//.test(remoteCfg.url) && !!remoteCfg.key;
}
