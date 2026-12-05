/* The page is public, so it holds no address and no key. Everything it needs to sync is ONE string, the "API line"
   printed by `setup` in the Apps Script project:  https://script.google.com/macros/s/.../exec?key=<ACCESS_KEY>
   Desk Wallpaper (or a bookmark) opens the page as  <page>#api=<API line>.  A fragment is never sent to any server,
   and nothing is stored in the browser: no #api=, no sync (local mode). */
export let remoteCfg;
export let isRemote;

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  let url = "", key = "";
  /* The API line comes from #api=... once; it is then remembered in this browser, so every other tab / window opened
     without the fragment (plain bookmark, "duplicate tab", a reload) syncs too. A new #api= replaces the remembered one. */
  const STORE = "analogClock.api.v1";
  try {
    let api = new URLSearchParams(location.hash.slice(1)).get("api") || "";
    if (api) { try { localStorage.setItem(STORE, api); } catch {} }
    else { try { api = localStorage.getItem(STORE) || ""; } catch {} }
    const u = new URL(api);
    key = u.searchParams.get("key") || "";
    u.search = ""; u.hash = "";
    url = u.href;
  } catch { url = ""; key = ""; }
  remoteCfg = { url, key };
  isRemote = /^https:\/\/script\.google\.com\//.test(url) && !!key;
}
