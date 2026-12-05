/* ------------------------------------------------------------------ *
 *  Auto refresh: when you publish a new version of this page (GitHub Pages), every open copy reloads itself.
 *  About once a minute each copy asks whether index.html changed (a tiny conditional request: the server answers
 *  "not modified" and sends nothing). When it did, and also every few minutes in any case, the page and every script
 *  and stylesheet it loaded are re-checked and compared with what is running. No version number to bump.
 *  Re-checking also refreshes the browser's cache, so the reload gets the new files together.
 *  It waits for a quiet moment (no typing, no open editor, nothing unsent) and never reloads twice in a row for the same version.
 *  Not used inside Apps Script, and  ?autorefresh=0  in the address turns it off.
 * ------------------------------------------------------------------ */
(() => {
  const CHECK_MS = 60000, IDLE_MS = 20000, FIRST_MS = 15000, FULL_EVERY = 5;   // a full comparison at least every 5th check
  const h = location.hostname;
  if (!/^https?:$/.test(location.protocol) || /(^|\.)(googleusercontent\.com|google\.com)$/.test(h)) return;
  if (new URLSearchParams(location.search).get("autorefresh") === "0") return;

  const hash = (str) => {   // two 32-bit FNV-style hashes: plenty to tell two versions of a page apart
    let a = 0x811c9dc5, b = 0x9e3779b9;
    for (let i = 0; i < str.length; i++) { const c = str.charCodeAt(i); a = Math.imul(a ^ c, 16777619); b = Math.imul(b ^ c, 0x85ebca6b) + i | 0; }
    return (a >>> 0).toString(36) + (b >>> 0).toString(36) + str.length.toString(36);
  };
  const pageUrl = location.origin + location.pathname;
  const assets = () => [...new Set(performance.getEntriesByType("resource").map((e) => e.name.split("?")[0])
    .filter((url) => url.startsWith(location.origin) && /\.(js|css)$/.test(url)))].sort();
  // one signature for the page and the files it loaded; `cache` says whether to ask the server
  const signature = async (cache) => {
    const texts = await Promise.all([pageUrl, ...files].map(async (url) => {
      const res = await fetch(url, { cache });   // same credentials mode as the page, so this refreshes the very cache the reload uses
      if (!res.ok) throw new Error(`${res.status} ${url}`);
      return url + "\u0000" + await res.text();
    }));
    return hash(texts.join("\u0001"));
  };
  // what is running: read from the browser's cache right after loading
  let files = [], live = null, checks = 0;

  let lastInput = Date.now(), lastTag = null, pending = null, busyToast = null;
  ["pointerdown", "keydown", "wheel", "touchstart"].forEach((t) => addEventListener(t, () => { lastInput = Date.now(); }, { capture: true, passive: true }));

  const quiet = () => {
    if (Date.now() - lastInput < IDLE_MS) return false;
    const a = document.activeElement;
    if (a && (/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || a.isContentEditable) && a.type !== "checkbox") return false;
    if (document.querySelector(".quick:not([hidden]), .eventSettingsDialog:not([hidden]), .lwin:not([hidden]), .panel:not([hidden]), .catPop:not([hidden]), .visPop:not([hidden]), .timerAdd:not([hidden]), .ddLayer:not([hidden]), body.dragging, body.sizing")) return false;
    if (typeof window.__clockBusy === "function" && window.__clockBusy()) return false;   // changes not yet sent to the cloud
    return true;
  };

  function reloadSoon() {
    if (busyToast) return;
    try { sessionStorage.setItem("analogClock.reloadedFor", pending); } catch {}
    busyToast = document.createElement("div");
    busyToast.setAttribute("role", "status");
    busyToast.textContent = "New version found. Refreshing…";
    busyToast.style.cssText = "position:fixed;left:50%;bottom:22px;transform:translateX(-50%);z-index:999;padding:10px 18px;border-radius:999px;background:rgba(24,28,36,.94);color:#eceef4;font:600 14px system-ui,sans-serif;border:1px solid rgba(255,255,255,.14);box-shadow:0 10px 30px rgba(0,0,0,.6)";
    document.body.appendChild(busyToast);
    setTimeout(() => location.reload(), 1200);
  }

  async function check() {
    if (busyToast || !live) return;
    try {
      const res = await fetch(pageUrl, { cache: "no-cache" });
      if (!res.ok) return;
      const tag = res.headers.get("etag") || res.headers.get("last-modified");
      if (!(tag && tag === lastTag) || checks++ % FULL_EVERY === FULL_EVERY - 1) {
        const remote = await signature("no-cache");
        lastTag = tag;
        pending = remote === live ? null : remote;
      }
    } catch { return; }                          // offline or blocked: try again next time
    if (!pending) return;
    let done = null;
    try { done = sessionStorage.getItem("analogClock.reloadedFor"); } catch {}
    if (done === pending) return;                // already reloaded for this version and it still differs (an extension changed the page?): never loop
    if (quiet()) reloadSoon();
  }

  const arm = () => setTimeout(() => { check().finally(arm); }, CHECK_MS + Math.random() * 5000);
  const start = async () => {
    files = assets();
    try { live = await signature("force-cache"); } catch { return setTimeout(start, CHECK_MS); }
    setTimeout(() => { check(); arm(); }, FIRST_MS);
  };
  if (document.readyState === "complete") start(); else addEventListener("load", start);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") check(); });
  addEventListener("online", check);
  window.__clockUpdateCheck = check;   // for testing: run it from the console
  window.__clockUpdateState = () => ({ live, pending, lastTag, files: files.length, quiet: quiet() });
})();
