/* ui/: presentation layer, separate from the application modules.
 *  1. Custom dropdowns: every <select> is enhanced with a styled button + listbox (anchored popover on desktop,
 *     bottom sheet on phones). The native <select> stays in the DOM as the source of truth, so the rest of the code
 *     keeps reading and writing .value and listening for "change".
 *  2. Side drawers on narrow screens: events list (left) and settings (right) with a scrim.
 *  Nothing here touches app state; it only drives classes and clicks the existing controls. */
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export let body;
export let phone;
export let drawerMode;

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  body = document.body;
  phone = matchMedia("(max-width: 640px)");
  drawerMode = matchMedia("(max-width: 1199px), (max-aspect-ratio: 1/1)");
}
