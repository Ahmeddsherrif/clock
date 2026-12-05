export let WALLPAPER;

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  /* Wallpaper mode (Lively and similar, or add ?wallpaper to the address): the page is drawn by an embedded browser that is
     often software-rendered, so it draws at 30 frames a second, refreshes the arcs 4 times a second and drops the blur and
     glow effects (see "html.wallpaper" in styles/views/wallpaper.css). Those effects are what made it freeze there. */
  WALLPAPER = window.__WALLPAPER === true || /[?&]wallpaper\b/i.test(location.search) || /lively/i.test(navigator.userAgent) || typeof window.livelyPropertyListener === "function";
  if (WALLPAPER) document.documentElement.classList.add("wallpaper");
}
