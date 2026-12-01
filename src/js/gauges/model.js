import { dayKey } from "../domain/time.js";
import { eventSpan } from "../domain/events.js";
import { $ } from "../core/constants.js";
import { GAUGE_DOMAINS } from "../state/schema.js";
import { eventsForDate } from "../schedule/day-view.js";
import { state } from "../store/data.js";

export let gaugesEl, gaugeGrid, gaugeToggle, gaugeAdd;
export let gaugePop, gaugeTitle, gaugeNote, gaugeMini;
export const GAUGE_R = 46, GAUGE_CX = 60, GAUGE_CY = 60;
const DAY_MS = 86400000, RECHECK_DAYS = 30;
export const gaugeCat = (g) => state.categories.find((k) => k.id === g.cat);
export let gaugeNodes;
export let gaugeOpen = null; // { kind: "edit", cat } | { kind: "add" } while the pop-up is showing
export const gaugeLow = (g) => g.value < g.target; // the "red light"
// the book talks in quarters, not percentages: empty, a quarter, half, three-quarters, full
export const levelWord = (v) => (v < 13 ? "Empty" : v < 38 ? "¼" : v < 63 ? "½" : v < 88 ? "¾" : "Full");
export const levelSpoken = (v) => ({ Empty: "empty", "¼": "a quarter full", "½": "half full", "¾": "three-quarters full", Full: "full" })[levelWord(v)];
export const domainName = (id) => (GAUGE_DOMAINS[id] || GAUGE_DOMAINS.other).name;
export const joinNames = (a) => (a.length < 3 ? a.join(" and ") : `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}`);

// Mon-Sun week containing today: minutes and number of events scheduled in one category
export function weekStats(catId) {
  const now = new Date(), monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
  let min = 0, n = 0;
  for (let i = 0; i < 7; i++) {
    for (const ev of eventsForDate(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i))) {
      if (ev.cat !== catId) continue;
      n++;
      if (!ev.allDay) min += eventSpan(ev);
    }
  }
  return { min, n };
}
export const agoText = (t) => {
  const d = Math.round((Date.now() - t) / DAY_MS);
  return d <= 0 ? "today" : d === 1 ? "yesterday" : d < 14 ? `${d} days ago` : d < 60 ? `${Math.round(d / 7)} weeks ago` : `${Math.round(d / 30)} months ago`;
};
export const gaugeStale = (g) => g.checked > 0 && Date.now() - g.checked > RECHECK_DAYS * DAY_MS;
// change since the previous check-in day (history keeps one point per day)
export const gaugeTrend = (g) => (g.history.length >= 2 ? g.value - g.history[g.history.length - 2].v : 0);
// record that the person looked at this gauge now (value changed or confirmed)
export function touchGauge(g) {
  const now = Date.now(), last = g.history[g.history.length - 1];
  g.checked = now;
  if (last && dayKey(new Date(last.t)) === dayKey(new Date(now))) { last.t = now; last.v = g.value; }
  else g.history.push({ t: now, v: g.value });
  if (g.history.length > 12) g.history.splice(0, g.history.length - 12);
}
export function setGaugeOpen(value) { return (gaugeOpen = value); }

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  /* ------------------------------------------------------------------ *
   *  Life dashboard (bottom left): the "Health / Work / Play / Love dashboard" from Designing Your Life.
   *  One gauge per event category. The book's advice, as built here:
   *   - each gauge says how full that area of life is (empty, a quarter, half, three-quarters, full)
   *   - "enough" is personal: you set your own line, and a gauge under it shows a red light
   *   - no perfect balance is expected, but a very lopsided dashboard is flagged
   *   - write a few sentences about how it is going, and come back to re-check (the book says life design is iterative)
   *   - ask whether it is a design problem to tackle, and whether it is actionable (if not, it is a gravity problem)
   *  Each gauge also shows how much of that category is on the calendar this week.
   * ------------------------------------------------------------------ */
  gaugesEl = $("#gauges");
  gaugeGrid = $("#gaugeGrid");
  gaugeToggle = $("#gaugeToggle");
  gaugeAdd = $("#gaugeAdd");
  gaugePop = $("#gaugePop");
  gaugeTitle = $("#gaugeTitle");
  gaugeNote = $("#gaugeNote");
  gaugeMini = $("#gaugeMini");
  gaugeNodes = new Map(); // cat id -> its card, kept between renders so values glide instead of re-drawing
}
