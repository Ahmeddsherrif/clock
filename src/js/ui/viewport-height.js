/* ------------------------------------------------------------------ *
 *  keep browser chrome colour and mobile viewport tidy
 * ------------------------------------------------------------------ */
const setVh = () => document.documentElement.style.setProperty("--vh", innerHeight * 0.01 + "px");

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  setVh();
  addEventListener("resize", setVh);
}
