/* Start-up guard (a plain script: it must work even when the modules do not).
 *
 *  - Opened from disk: browsers do not load modules from file://, so say what to do instead of staying blank.
 *  - Just after an update: the browser may still hold some old files next to new ones, which stops the modules from
 *    loading. In that case every file is fetched afresh and the page reloads, once.
 */
(() => {
  "use strict";
  const TRIED = "analogClock.freshReload";

  function notice(text) {
    const box = document.createElement("div");
    box.setAttribute("role", "alert");
    box.textContent = text;
    box.style.cssText = "position:fixed;left:50%;bottom:22px;transform:translateX(-50%);z-index:999;max-width:90vw;padding:12px 18px;border-radius:14px;background:rgba(24,28,36,.96);color:#eceef4;font:600 14px system-ui,sans-serif;border:1px solid rgba(255,255,255,.14)";
    document.body.appendChild(box);
  }

  addEventListener("load", async () => {   // module scripts have run (or failed) by now
    if ((window.__clock && window.__clock.started)) { try { sessionStorage.removeItem(TRIED); } catch {} return; }
    if (location.protocol === "file:") return notice("The clock cannot run from a file. Open it from your web address, or double-click serve.bat while editing.");
    let tried = true;   // if the attempt cannot be remembered, do not reload: it could loop
    try { tried = !!sessionStorage.getItem(TRIED); sessionStorage.setItem(TRIED, "1"); } catch {}
    if (tried) return notice("The clock could not start. Check your connection and reload.");
    const files = performance.getEntriesByType("resource").map((e) => e.name)
      .filter((url) => url.startsWith(location.origin) && /\.(js|css)$/.test(new URL(url).pathname));
    await Promise.allSettled(files.map((url) => fetch(url, { cache: "reload" })));
    location.reload();
  });
})();
