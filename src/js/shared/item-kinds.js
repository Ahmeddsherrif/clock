/**
 * Events and places are ONE thing: an item that sits on the dial (scheduled) or floats on the screen with no time yet
 * (an unscheduled card). They differ only in configuration: where each kind is stored, and which features it has.
 *
 *   features   what the kind supports. Shared code asks `has(kind, "priority")` instead of checking "is it a place?".
 *   stores     the names of the arrays in the saved state (unchanged: old saves and the cloud copy stay readable).
 *   limits     caps for cards and names.
 *   poolField  the card field that points at a weekly pool.
 *   ui         small presentation switches of the shared list row.
 *   hooks      what only a kind can do (made by that kind's module through registerKind): turning a scheduled item
 *              into a card (toCard) and taking it off the clock (detach). Added at start-up, never imported from here.
 *
 *   toolbar    how the kind appears in the top Event | Place | ... switch: label, icon (svg), title, hotkey, accent / ink colours.
 *              The switch, its hotkeys and its CSS are built from these entries, so nothing else needs to change.
 *
 * To add a third kind: one entry here (with `toolbar`), one registerKind() call (see kinds/README in docs/shared-layer.md).
 * The switch button, hotkey, floating container, dial layer and calendar mode are all created from the registry.
 */
import { cardsChanged, placesChanged } from "../store/cards.js";
import { MAX_NAME } from "../core/constants.js";
import { F } from "../state/field-schema.js";

/* The saved shape of a kind (sanitize.js builds every store of a kind from this, so a new kind needs no sanitize edit):
   item / pool / card are field declarations (state/field-schema.js); `max` caps each list. The shared fields are written once here. */
const tplOk = (v, ctx) => ctx.tpls.has(v), catOk = (v, ctx) => ctx.cats.has(v), dateOk = (v, ctx, raw) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !raw.tpl;
const common = (noun) => ({ color: F.color("#7b9cff"), cat: F.check(catOk), urg: F.flag(), imp: F.flag() });
const timedSchema = (noun) => ({
  max: { items: 60, pools: 30, cards: 60 },
  item: { name: F.text(noun, 60), icon: F.text("", 4), enabled: F.flag(true), tpl: F.check(tplOk), date: F.check(dateOk), ...common(noun), start: F.int(0, 1439, 0), end: F.int(0, 1439, 0), quota: F.opt(F.text("", 20)) },
  pool: { name: F.text(noun, 60, true), ...common(noun), times: F.int(1, 7, 3), minutes: F.int(5, 1440, 120), pos: F.pos() },
  card: { name: F.text(noun, 60, true), ...common(noun), poolFrom: F.text("", 40), tpl: F.check(tplOk), date: F.check(dateOk), len: F.int(5, 1440, 120), pos: F.pos() },
});

export const KINDS = {
  event: {
    id: "event", noun: "event", nouns: "events",
    stores: { items: "labels", cards: "cards", pools: "quotas" },
    limits: { cards: 60, name: MAX_NAME, pools: 30, poolMinutes: 720, length: 10080 },
    display: { show: null, hidden: "hiddenCats" },   // settings keys (state.display): the "show on the dial" switch and the filter's hidden ids. Saved names stay as they were.
    poolField: "quota",       // on a card
    itemPoolField: "quota",   // on a scheduled item
    changed: cardsChanged,
    toolbar: { label: "Event", title: "Add events (E)", hotkey: null /* E already shows / hides the events list */, accent: "var(--accent)", ink: "#f4f6fb",
      icon: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M8 3v4M16 3v4M3.5 10h17M12 13.5v4M10 15.5h4"/></svg>` },
    features: {
      priority: true,   // urgent / important flags, tags, filter and grouping
      category: true,
      pools: true,      // weekly pools ("N sessions a week")
      routines: true,   // habits and template routines
      alarm: true,      // an item can be a zero-length alarm
      overlap: "stack", // two items may share time: the dial stacks them in lanes
      unscheduled: true, // can float on the screen with no time yet
      ownColor: false,  // its own colour swatches (false: the colour comes from its category)
      alerts: true,     // countdown arc, chime and sound
      poolRules: true,  // extra rules of a weekly pool: keep in one piece, only in a place, only between two times
      showSwitch: false, // a "show on the clock" switch in the settings
      duplicate: false, // a Duplicate button in the settings
      cardLength: false, // an unscheduled card has a length of its own (false: only a scheduled item does)
      bands: false,     // false: a pill / arc on the dial. true: a free-time band (calendar: needs a gap, other items stay put)
    },
    ui: { priInName: true, presets: { form: [["15m", 15], ["30m", 30], ["1h", 60], ["2h", 120]] }, article: "an event", floatClass: "", calHover: "", revealFlag: "", newCard: { title: "New unscheduled event", placeholder: "What needs a time?", name: "Event name" } },
  },
  place: {
    id: "place", noun: "place", nouns: "places",
    stores: { items: "places", cards: "placeCards", pools: "placePools" },
    limits: { cards: 60, name: 60, pools: Infinity, poolMinutes: 1440, length: 1440 },
    display: { show: "showPlaces", hidden: "hiddenPlaces" },
    poolField: "pool",
    itemPoolField: "quota",
    changed: placesChanged,
    schema: timedSchema("Place"),
    filter: { hiddenKey: "hiddenPlaces", title: "Places", none: "No place", empty: "No places yet. Add one from the Places button.", color: "#ffb454",
      icon: '<path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.4"/>' },   // the sidebar Filter section (views/view-controls.js)
    topics: { changed: "places", rendered: "places-rendered", unschedule: "place-unschedule" },   // bus topics (store/bus.js TOPICS)
    toolbar: { label: "Place", title: "Add places: where you are during the day (P). Places always have a time.", hotkey: "p", accent: "#ffb454", ink: "#ffe2bd",
      icon: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.6"/></svg>` },
    features: {
      priority: false,  // places carry no urgent / important flags: no Priority row in their forms, no tags, no grouping, and the priority filter leaves them alone
      category: true,
      pools: true,
      routines: true,
      alarm: false,
      ownColor: true,
      alerts: false,
      poolRules: false,
      showSwitch: true,
      duplicate: true,
      cardLength: true,
      overlap: "forbid", // places never overlap: a new one needs free time
      unscheduled: false,
      bands: true,
    },
    ui: { priInName: false, article: "a place", floatClass: "plFloat", calHover: "Place · ", revealFlag: "showPlaces", cssPrefix: "pl", popupClass: "placeQuick",
      presets: { form: [["15m", 15], ["30m", 30], ["1h", 60], ["2h", 120], ["4h", 240]], add: [["30m", 30], ["1h", 60], ["2h", 120], ["4h", 240], ["8h", 480]] },
      defaultNames: ["Home", "Office", "Gym", "Commute", "Cafe", "School"],
      emptyList: "Where are you during the day? Add a place like Home or Office: its colour wraps around the events inside that time.",
      groupAllLabel: "All places", orderField: "place",
      newCard: { title: "New unscheduled place", placeholder: "Which place needs a time?", name: "Place name" } },
  },
};

/** every kind id, in toolbar order (the order of the KINDS entries) */
export const kindIds = () => Object.keys(KINDS);
/** the kind the app starts in and falls back to */
export const DEFAULT_KIND = "event";
/** the kinds that show up in the top switch */
export const toolbarKinds = () => Object.values(KINDS).filter((k) => k.toolbar);
/** is this kind switched on for the dial? (`display` = state.display; a kind with no `show` key is always on) */
export const kindShown = (display, kind) => { const k = KINDS[kind].display && KINDS[kind].display.show; return !k || display[k] !== false; };
/** ids the sidebar filter has switched off for this kind */
export const hiddenIds = (display, kind) => { const k = KINDS[kind].display && KINDS[kind].display.hidden; return (k && display[k]) || []; };
/** the kind a list "group by" value stands for (e.g. labelOrder "place" -> the place kind), or undefined for category / priority / time */
export const kindByOrder = (order) => Object.values(KINDS).find((k) => k.ui && k.ui.orderField === order);
/** the item arrays of a kind in the saved state: getStore(state, "place", "items") -> state.places (created if missing) */
export const getStore = (state, kind, which = "items") => { const name = KINDS[kind].stores[which]; return state[name] || (state[name] = []); };
/** run a callback for every kind (shared code loops instead of naming kinds) */
export const eachKind = (fn) => Object.values(KINDS).forEach(fn);

/** does this kind have the feature? (`kind` is "event" | "place" or a kind descriptor) */
export const has = (kind, feature) => !!(typeof kind === "string" ? KINDS[kind] : kind).features[feature];
/** the value of a feature that is not just on / off (for example "overlap") */
export const feature = (kind, name) => (typeof kind === "string" ? KINDS[kind] : kind).features[name];
/** a kind's module adds what only it can do:
 *  { toCard(item, {toList}) -> card, detach(item) -> restore() | null, undoLabel(item), afterUnschedule?(card, {toList}),
 *    addAt(time "HH:MM", x, y)  open the add dialog / add a scheduled item at that time,
 *    addCard({name, cat, pos})  add an unscheduled card,
 *    section(item, now)         "now" | "upcoming" | "past",
 *    deleteShown(id)            delete the item the shared settings window is showing,
 *    afterPoolUpdate?(pool)     extra work when a weekly pool is edited } */
/** which weekly-list section an item of this kind is in right now */
export const sectionOf = (kind, item, now = new Date()) => KINDS[kind].hooks.section(item, now);
export const registerKind = (kind, hooks) => { Object.assign(KINDS[kind].hooks || (KINDS[kind].hooks = {}), hooks); };
