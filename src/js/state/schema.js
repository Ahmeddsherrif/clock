import { UNCATEGORIZED_COLOR, CORE_CATEGORIES, blankGauge, TIMER_COLORS } from "../core/constants.js";

export let DEFAULTS;
const SOUNDS = [["bell", "Bell"], ["soft", "Soft notes"], ["beep", "Beeps"], ["chirp", "Chirp"], ["low", "Low gong"], ["file", "My file"]];
export let SOUND_IDS;
export const soundOpts = (withDefault) => (withDefault ? '<option value="default">Default</option>' : "") +
  SOUNDS.map(([v, n]) => `<option value="${v}">${n}</option>`).join("");
export const pickSound = (v, d) => (SOUND_IDS.includes(v) ? v : d);
export const LINE_STYLES = ["solid", "dashed", "dotted"];

export const legacyClockSize = () => { try { return Math.round(num(Number(localStorage.getItem("analogClock.size.v1")), -100, 100, 0)); } catch { return 0; } };
export const num  = (v, min, max, d) => (typeof v === "number" && isFinite(v) ? Math.min(max, Math.max(min, v)) : d);
export const bool = (v, d) => (typeof v === "boolean" ? v : d);
export const str  = (v, d, max = 40) => (typeof v === "string" ? v.slice(0, max) : d);
export const tm   = (v, d) => (typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : d);
export const col  = (v, d) => (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? v : d);
export const timestamp = (v) => typeof v === "number" && isFinite(v) && v > 0 && v <= 8640000000000000 ? v : 0;
export const isRec = (v) => !!v && typeof v === "object" && !Array.isArray(v); // (isObj, further down, does not exist yet when the settings are first read)
/* Dashboard areas from "Designing Your Life". Each gauge belongs to one; "other" is for categories that are not one of the four. */
export const GAUGE_DOMAINS = {
  health: { name: "Health", hint: "Body, mind and spirit: a healthy body, an engaged mind and, if it fits you, a practice bigger than yourself.", ask: "How are your body, mind and spirit doing?" },
  work:   { name: "Work", hint: "Everything you do that counts as work: paid jobs, volunteering, homemaking, caring for children or parents.", ask: "What counts as work in your life, and how is it going?" },
  play:   { name: "Play", hint: "Anything you do for the pure joy of doing it, not for merit or results.", ask: "Where does play show up for you?" },
  love:   { name: "Love", hint: "Love given and received: partner, children, family, friends, pets, community. It has to flow both ways.", ask: "Where is love flowing, from you and to you?" },
  other:  { name: "Other", hint: "How is this area going, and is it enough for you right now?", ask: "How is it going?" },
};
export let GAUGE_DOMAIN_IDS;
export const guessDomain = (name) => {
  const n = String(name || "").toLowerCase();
  if (/health|body|fitness|exercise|wellness|sleep|mind|spirit|medical/.test(n)) return "health";
  if (/work|job|career|study|school|business|office|project/.test(n)) return "work";
  if (/play|fun|hobby|hobbies|leisure|game|creative|relax|rest/.test(n)) return "play";
  if (/love|family|friend|partner|relationship|social|kids|children|community|romance/.test(n)) return "love";
  return "other";
};

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  /* ------------------------------------------------------------------ *
   *  config (defaults show the original clock: nothing extra on the face)
   * ------------------------------------------------------------------ */
  DEFAULTS = {
    version: 2,
    simpleView: false,
    chime: {
      enabled: true,
      interval: 60, // 60 | 30 | 15
      durationSec: 3,
      volume: 0.7,
      sound: "bell", // bell | soft | beep | file
      fileName: "",
      fadeIn: true,
      flash: true,
      quiet: { enabled: false, from: "23:00", to: "07:00" },
    },
    showLabels: true,
    labelSound: "soft",  // default for events
    timerSound: "beep",  // default for timers
    uncategorizedColor: UNCATEGORIZED_COLOR,
    categories: CORE_CATEGORIES.map(({ id, name, color }) => ({ id, name, color })),
    gaugesSeeded: true,   // false only for older saved data: it gets the four default gauges once
    gauges: CORE_CATEGORIES.map((k) => blankGauge(k.id, k.domain)), // life gauges {cat,value,target,domain,note,tackle,actionable,checked,history}: one per category, 0-100
    placePools: [],   // weekly pools of places {id,name,color,cat,urg,imp,times,minutes,pos}: "N sessions a week, M minutes each"; a place of a pool carries place.quota = its id
    placeCards: [],   // unscheduled places {id,name,color,cat,tpl,date,len,pos}: no time yet; pos = {x,y} while floating, null while docked in the list
    places: [],   // place arcs {id,name,icon,color,start,end}: start/end in minutes since midnight, every day
    templates: [],   // day templates: {id,name}; their events are labels with tpl = the template's id
    weekPlans: [],   // week plans {id,name,days:[7 template ids, index = Date.getDay()]}: which template each weekday uses
    plan: { fallback: "", weekdays: ["", "", "", "", "", "", ""], dates: {}, defaultWeek: "", weeks: {}, days: {} },
    // plan.dates: one day's own pick (id or "none"); plan.weeks: week start day -> week plan id (or "none"); plan.defaultWeek: used when a week has none;
    // plan.days: the day's editable copy was made from {tpl, sig} (sig = what the copy looked like, to tell whether it was edited)
    labels: [], // {id,name,time,date,allDay,alarm,durationMinutes,durationDays,color,cat,...}
    habits: [],   // habit goals {id,name,cat,icon,times,per:"day"|"week",minutes}: events scheduled from one carry label.habit = its id
    habitLog: {},   // what was actually done: { dayKey: { habitId: minutes } } (the Habit tracker)
    cards: [],  // unscheduled events {id,name,cat,pos,ev}: pos = {x,y} (0..1 of the window) while floating, null while parked in the sidebar list; ev = what it becomes once wired to the dial
    quotas: [],   // weekly pools made in Design {id,name,cat,times,minutes}: "Reading, 3 days, 1 hour"; each session dragged into a template is a label with quota = its id
    timers: [
      { id: "t5", minutes: 5, color: TIMER_COLORS[0] },
      { id: "t10", minutes: 10, color: TIMER_COLORS[1] },
      { id: "t25", minutes: 25, color: TIMER_COLORS[2] },
    ],
    stopwatch: { elapsedMs: 0, startedAt: 0, originAt: 0 },
    display: {
      digital: true, countdown: true, smoothSeconds: true, keepAwake: false, shortcuts: true, prefixBefore: "[", prefixAfter: "]",
      labelOrder: "category", hiddenCats: [], hiddenPlaces: [], priOnly: [], hiddenTimes: [], agendaCollapsed: false, gaugesCollapsed: true, vis: { alarms: true, reminders: true, eventList: true, nextEvent: true, timers: true, stopwatch: true, gauges: true, floaters: true }, looseTap: true, looseNew: "float", looseWire: "alarm", timerElapsedArc: true, fillArcs: false, insideHalf: "am", showPlaces: true, placeChip: true, placeNames: true, placeGlow: true, plannedDay: "keep", weekStart: "1", placeHatch: true, arcHash: false, placeMono: true, eventMono: true, placeStrength: "medium", placeSnap: "5", amLine: "dashed", pmLine: "solid", liveMode: "duration", liveSecs: 10, liveSpeed: 1, liveStrength: "medium", livePillars: true, liveArc: true, liveList: true, showPast: false, hidePast: false, autoHideBars: true, dial24: false, numbers12: false, numbers24: true, ampm24: false, pillsOnHover: false, placePillsOnHover: false, clockSize: 0, stopwatchColor: "#7b9cff",
    },
  };
  SOUND_IDS = SOUNDS.map((x) => x[0]);
  GAUGE_DOMAIN_IDS = Object.keys(GAUGE_DOMAINS); // also the display order: health at the base, then work, play, love
}
