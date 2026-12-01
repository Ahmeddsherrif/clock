/* ------------------------------------------------------------------ *
 *  helpers
 * ------------------------------------------------------------------ */
export const $  = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const uid = () => Math.random().toString(36).slice(2, 9);
export const SWATCHES = ["#b79cff", "#ffb45e", "#5fcf9f", "#7b9cff", "#ff8aa8"];
export const LOCK_ICON = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
export const EYE_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1.5 12S5.5 5 12 5s10.5 7 10.5 7-4 7-10.5 7S1.5 12 1.5 12z"/><circle cx="12" cy="12" r="3"/></svg>';
export const EYE_OFF_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.9 17.9A10.9 10.9 0 0 1 12 19.5C5.5 19.5 1.5 12 1.5 12a19 19 0 0 1 4.6-5.6M9.9 4.7A10 10 0 0 1 12 4.5c6.5 0 10.5 7.5 10.5 7.5a19 19 0 0 1-2.2 3.2M14.1 14.1a3 3 0 1 1-4.2-4.2"/><path d="M2 2l20 20"/></svg>';
export const GEAR_ICON = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>';
export const TIMER_COLORS = ["#5cd0e6", "#ffd27a", "#8fe3c0", "#c4a8ff", "#ff9e86", "#b4d86a", "#f2a0c4", "#9aa6b8"];
export const PRESETS = [5, 10, 15, 25, 45, 60];
export const ARC_SCALE_THRESHOLD_MIN = 30;
export const UNCATEGORIZED_COLOR = "#8a91a0";
/* Colours for categories you add yourself: same lightness and softness as the four defaults, so they sit well beside them. */
export const CAT_COLORS = ["#b79cff", "#5cd0e6", "#e8d17c", "#b4d86a", "#f58f7c", "#8fa3b8", "#d98cff", "#7fe0c2"];
/* The four default categories, from the Health / Work / Play / Love dashboard in "Designing Your Life".
   They can't be deleted or renamed (their gauges depend on them), but their colour is yours to change.
   Health comes first because the book puts it at the base: work, play and love are built on top of it. */
export const CORE_CATEGORIES = [
  { id: "c-health", name: "Health", domain: "health", color: "#5fcf9f" },   // sage green
  { id: "c-work",   name: "Work",   domain: "work",   color: "#7b9cff" },   // periwinkle
  { id: "c-play",   name: "Play",   domain: "play",   color: "#ffb45e" },   // warm amber
  { id: "c-love",   name: "Love",   domain: "love",   color: "#ff8aa8" },   // rose
];
export let CORE_BY_ID;
export const isCore = (id) => Object.prototype.hasOwnProperty.call(CORE_BY_ID, id);
export const LEGACY_CORE_COLORS = { "c-health": "#ff375f", "c-work": "#0a84ff" }; // the old defaults: swapped for the new ones, any colour you chose yourself is kept
export const blankGauge = (cat, domain) => ({ cat, value: 50, target: 50, domain, note: "", tackle: false, actionable: "", checked: 0, history: [] });
export const KEY = "analogClock.config.v1";
export const MAX_NAME = 1024; // event names: plenty for any title
export const RKEY = "analogClock.running.v2";
export const DKEY = "analogClock.done.v2"; // v2: ids now list the events UNCHECKED today (checked = shown on the clock, the default)
export const SVGNS = "http://www.w3.org/2000/svg";

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  CORE_BY_ID = Object.fromEntries(CORE_CATEGORIES.map((k) => [k.id, k]));
}
