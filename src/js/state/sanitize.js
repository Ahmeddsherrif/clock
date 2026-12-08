import { dayKey, validDayKey } from "../domain/time.js";
import { clampToDay } from "../domain/events.js";
import {
  CORE_CATEGORIES, LEGACY_CORE_COLORS, isCore, uid, CAT_COLORS, MAX_NAME, SWATCHES, TIMER_COLORS, CORE_BY_ID,
  blankGauge,
} from "../core/constants.js";
import {
  DEFAULTS, bool, num, pickSound, str, tm, col, isRec, timestamp, legacyClockSize, LINE_STYLES, GAUGE_DOMAINS,
  guessDomain,
} from "./schema.js";

export function sanitize(c) {
  const D = DEFAULTS;
  const out = JSON.parse(JSON.stringify(D));
  if (!c || typeof c !== "object") return out;
  out.simpleView = bool(c.simpleView, D.simpleView);
  const ch = c.chime || {};
  out.chime.enabled = bool(ch.enabled, D.chime.enabled);
  out.chime.interval = [15, 30, 60].includes(ch.interval) ? ch.interval : D.chime.interval;
  out.chime.durationSec = num(ch.durationSec, 1, 30, D.chime.durationSec);
  out.chime.volume = num(ch.volume, 0, 1, D.chime.volume);
  out.chime.sound = pickSound(ch.sound, D.chime.sound);
  out.chime.fileName = str(ch.fileName, "", 120);
  out.chime.fadeIn = bool(ch.fadeIn, D.chime.fadeIn);
  out.chime.flash = bool(ch.flash, D.chime.flash);
  const q = ch.quiet || {};
  out.chime.quiet = {
    enabled: bool(q.enabled, false),
    from: tm(q.from, D.chime.quiet.from),
    to: tm(q.to, D.chime.quiet.to),
  };
  // the four default categories are always present, first, with their fixed names; your own come after them
  const saved = Array.isArray(c.categories) ? c.categories.filter((k) => k && typeof k === "object") : [];
  const core = CORE_CATEGORIES.map((d) => {
    const own = saved.find((k) => k.id === d.id);
    let color = col(own && own.color, d.color);
    if (color.toLowerCase() === LEGACY_CORE_COLORS[d.id]) color = d.color;
    return { id: d.id, name: d.name, color };
  });
  const custom = (Array.isArray(c.categories) ? saved.filter((k) => !isCore(k.id)) : [])
    .slice(0, 12 - core.length).map((k, i) => ({
      id: str(k.id, uid(), 20) || uid(),
      name: str(k.name, "Group", 14),
      color: col(k.color, CAT_COLORS[i % CAT_COLORS.length]),
    }));
  out.categories = [...core, ...custom];
  out.showLabels = bool(c.showLabels, true);
  out.labelSound = pickSound(c.labelSound, D.labelSound);
  out.timerSound = pickSound(c.timerSound, D.timerSound);
  out.uncategorizedColor = col(c.uncategorizedColor, D.uncategorizedColor);
  out.templates = (Array.isArray(c.templates) ? c.templates : []).slice(0, 12).map((t) => ({
    id: str(t && t.id, uid(), 20) || uid(),
    name: str(t && t.name, "Day", 100) || "Day",
    color: /^#[0-9a-f]{6}$/i.test(t && t.color) ? t.color : "",
    repeatDays: [...new Set((Array.isArray(t && t.repeatDays) ? t.repeatDays : []).filter((x) => Number.isInteger(x) && x >= 0 && x <= 6))].sort(),   // weekdays this template repeats on
  }));
  const tplOk = (v) => (out.templates.some((t) => t.id === v) ? v : "");
  out.weekPlans = (Array.isArray(c.weekPlans) ? c.weekPlans : []).slice(0, 12).map((w) => ({
    id: str(w && w.id, uid(), 20) || uid(),
    name: str(w && w.name, "Week", 40) || "Week",
    days: [0, 1, 2, 3, 4, 5, 6].map((i) => tplOk(w && Array.isArray(w.days) ? w.days[i] : "")),
  }));
  const wkOk = (v) => (out.weekPlans.some((w) => w.id === v) ? v : "");
  const pl = c.plan && typeof c.plan === "object" ? c.plan : {};
  out.plan = { fallback: tplOk(pl.fallback), weekdays: [0, 1, 2, 3, 4, 5, 6].map((i) => tplOk(Array.isArray(pl.weekdays) ? pl.weekdays[i] : "")), dates: {}, defaultWeek: wkOk(pl.defaultWeek), weeks: {}, days: {} };
  // older saves had one weekly pattern: it becomes the first week plan and the default
  if (!out.weekPlans.length && out.plan.weekdays.some(Boolean)) {
    out.weekPlans.push({ id: "wk-default", name: "My week", days: out.plan.weekdays.slice() });
    out.plan.defaultWeek = "wk-default";
    out.plan.weekdays = ["", "", "", "", "", "", ""];
  }
  const oldest = dayKey(new Date(Date.now() - 2 * 86400000));
  const oldestWeek = dayKey(new Date(Date.now() - 9 * 86400000));
  for (const [k, v] of Object.entries(pl.dates && typeof pl.dates === "object" ? pl.dates : {})) {
    if (validDayKey(k) && k >= oldest && (v === "none" || tplOk(v))) out.plan.dates[k] = v;
  }
  for (const [k, v] of Object.entries(pl.weeks && typeof pl.weeks === "object" ? pl.weeks : {})) {
    if (validDayKey(k) && k >= oldestWeek && (v === "none" || wkOk(v))) out.plan.weeks[k] = v;
  }
  for (const [k, v] of Object.entries(pl.days && typeof pl.days === "object" ? pl.days : {})) {
    if (validDayKey(k) && k >= oldest && v && typeof v === "object") out.plan.days[k] = { tpl: tplOk(v.tpl), sig: str(v.sig, "", 20000) };
  }
  out.labels = (Array.isArray(c.labels) ? c.labels : []).filter((l) => !(l && l.tpl) || tplOk(l.tpl)).slice(0, 24 + 12 * 24 + 3 * 24).map((l, i) => ({
    tpl: tplOk(l && l.tpl),
    from: str(l && l.from, "", 20),   // set on a day's own copy of a template event: the template it came from
    id: str(l && l.id, uid(), 40) || uid(),
    name: str(l && l.name, "Event", MAX_NAME),
    time: tm(l && l.time, "22:30"),
    date: validDayKey(l && l.date) ? l.date : dayKey(),
    allDay: false,   // the all-day option was removed: such an event is now an ordinary timed one
    alarm: bool(l && l.alarm, false),
    durationMinutes: Math.round(num(l && l.durationMinutes, 1, 10080, 30)),
    durationDays: Math.round(num(l && l.durationDays, 1, 31, 1)),
    color: col(l && l.color, SWATCHES[i % SWATCHES.length]),
    cat: out.categories.some((k) => k.id === (l && l.cat)) ? l.cat : "",
    sound: pickSound(l && l.sound, "default"),
    reminder: bool(l && l.reminder, true),
    windowMin: Math.round(num(l && l.windowMin, 5, 719, 90)),
    chime: bool(l && l.chime, true),
    place: str(l && l.place, "", 60).trim(),   // the place this event is in (a name); an alarm ignores it
    urg: bool(l && l.urg, false), imp: bool(l && l.imp, false),   // priority: every event can be urgent and / or important
    habit: str(l && l.habit, "", 20),   // the habit this event was scheduled from (counts toward its weekly goal)
    minMinutes: l && l.quota ? Math.round(num(l.minMinutes, 0, 720, 0)) : 0,   // a pool session can be made longer but not shorter than this
    quota: str(l && l.quota, "", 20),   // the weekly pool (Design > Unscheduled) this template event was taken from
  }));
  out.labels.forEach(clampToDay);
  // what you actually did: { "2026-12-07": { habitId: minutes } }, kept for about 13 months
  out.habitLog = {};
  { const oldest = dayKey(new Date(Date.now() - 400 * 86400000));
    for (const [k, v] of Object.entries(isRec(c.habitLog) ? c.habitLog : {})) {
      if (!validDayKey(k) || k < oldest || !isRec(v)) continue;
      const day = {};
      for (const [id, m] of Object.entries(v).slice(0, 40)) if (typeof id === "string" && id.length <= 20 && typeof m === "number" && m > 0) day[id] = Math.round(num(m, 1, 1440, 1));
      if (Object.keys(day).length) out.habitLog[k] = day;
    } }
  const seenHab = new Set();
  out.habits = (Array.isArray(c.habits) ? c.habits : []).filter((h) => isRec(h)).slice(0, 500).map((h) => {
    let id = str(h.id, "", 20) || uid();
    while (seenHab.has(id)) id = uid();
    seenHab.add(id);
    return {
      id,
      name: str(h.name, "Routine", 40).trim() || "Routine",
      cat: out.categories.some((x) => x.id === h.cat) ? h.cat : (({ body: "c-health", mind: "c-health", learn: "c-work", work: "c-work", play: "c-play", love: "c-love" })[h.group] || ""),   // the same categories as events (an older save had a "group" instead)
      icon: str(h.icon, "", 8),
      paused: bool(h.paused, false),   // a paused habit stays in the list but is left out of goals and totals
      at: tm(h.at, ""),   // the usual time of day ("" = none): the schedule pop-up starts there
      per: h.per === "day" ? "day" : "week",
      times: Math.round(num(h.times, 1, h.per === "day" ? 6 : 7, 3)),   // a week goal needs that many DIFFERENT days, so at most 7
      minutes: Math.round(num(h.minutes, 5, 720, 30)),
    };
  });
  const seenQuota = new Set();
  out.quotas = (Array.isArray(c.quotas) ? c.quotas : []).filter((q) => isRec(q)).slice(0, 30).map((q) => {
    let id = str(q.id, "", 20) || uid();
    while (seenQuota.has(id)) id = uid();
    seenQuota.add(id);
    return {
      id,
      name: str(q.name, "Event", MAX_NAME).trim() || "Event",
      cat: out.categories.some((x) => x.id === q.cat) ? q.cat : "",
      times: Math.round(num(q.times, 1, 7, 3)),
      minutes: Math.round(num(q.minutes, 5, 720, 60)),
      ...(q.noSplit ? { noSplit: true } : {}),   // optional rules of a habit: keep it in one piece, only in a place, only inside a time window
      ...(str(q.place, "", 60).trim() ? { place: str(q.place, "", 60).trim() } : {}),
      ...(/^\d\d:\d\d$/.test(q.from || "") && /^\d\d:\d\d$/.test(q.to || "") ? { from: q.from, to: q.to } : {}),
      ...(isRec(q.pos) && typeof q.pos.x === "number" && typeof q.pos.y === "number" ? { pos: { x: num(q.pos.x, 0, 1, 0.5), y: num(q.pos.y, 0, 1, 0.5) } } : {}),   // set while the pool floats on the screen
    };
  });
  const seenCard = new Set();
  out.cards = (Array.isArray(c.cards) ? c.cards : []).filter((k) => isRec(k)).slice(0, 60).map((k) => {
    const e = isRec(k.ev) ? k.ev : {}, p = isRec(k.pos) && typeof k.pos.x === "number" && typeof k.pos.y === "number" ? k.pos : null;
    let id = str(k.id, "", 40) || uid();
    while (seenCard.has(id)) id = uid();
    seenCard.add(id);
    return {
      id,
      name: str(k.name, "Event", MAX_NAME) || "Event",
      cat: out.categories.some((x) => x.id === k.cat) ? k.cat : "",
      place: str(k.place, "", 60).trim(),
      habit: str(k.habit, "", 20),   // set when the card is a session of a habit
      qFrom: str(k.qFrom, "", 40),   // the weekly pool this card was unscheduled from (wiring it back restores the link)
      tpl: out.templates.some((t) => t.id === k.tpl) ? k.tpl : "",   // "" = an ordinary day's unscheduled event; else it belongs to that template only
      urg: bool(k.urg, false), imp: bool(k.imp, false), est: k.habit ? Math.round(num(k.est, 0, 720, 0)) : [0, 5, 15, 30, 60, 120].includes(k.est) ? k.est : 0,   // stressor handling: urgent / important flags and a time estimate (0 = none)
      pos: p ? { x: Math.round(num(p.x, 0, 1, 0.5) * 10000) / 10000, y: Math.round(num(p.y, 0, 1, 0.5) * 10000) / 10000 } : null,
      // null for a card jotted down fresh; set when it came from an event (Detach), so wiring it back restores that event's options
      ev: isRec(k.ev) ? {
        alarm: bool(e.alarm, true),
        durationMinutes: Math.round(num(e.durationMinutes, 1, 10080, 30)),
        reminder: bool(e.reminder, false),
        windowMin: Math.round(num(e.windowMin, 5, 719, 60)),
        chime: bool(e.chime, true),
        sound: pickSound(e.sound, "default"),
      } : null,
    };
  });
  if (Array.isArray(c.timers)) {
    out.timers = c.timers.slice(0, 8).map((t, i) => ({
      id: str(t && t.id, uid(), 20) || uid(),
      minutes: Math.round(num(t && t.minutes, 1, 180, 10)),
      color: col(t && t.color, TIMER_COLORS[i % TIMER_COLORS.length]),
      sound: pickSound(t && t.sound, "default"),
    }));
  }
  const sw = c.stopwatch || {};
  out.stopwatch = {
    elapsedMs: Math.round(num(sw.elapsedMs, 0, 315576000000, 0)),
    startedAt: timestamp(sw.startedAt),
    originAt: timestamp(sw.originAt),
  };
  if (out.stopwatch.startedAt && !out.stopwatch.originAt) {
    out.stopwatch.originAt = Math.max(1, out.stopwatch.startedAt - out.stopwatch.elapsedMs);
  }
  const d = c.display || {};
  out.display = {
    digital: bool(d.digital, D.display.digital),
    countdown: bool(d.countdown, true),
    smoothSeconds: bool(d.smoothSeconds, true),
    keepAwake: bool(d.keepAwake, false),
    prefixBefore: typeof d.prefixBefore === "string" ? d.prefixBefore.replace(/[\r\n]/g, " ").slice(0, 12) : "[",   // Prefix style: the text before and after the word "prefix" (default "[prefix]"); synced like every display setting
    prefixAfter: typeof d.prefixAfter === "string" ? d.prefixAfter.replace(/[\r\n]/g, " ").slice(0, 12) : "]",
    shortcuts: bool(d.shortcuts, true),   // single-key shortcuts; Esc, Enter and the arrows always work
    labelOrder: ["category", "time", "priority", "place"].includes(d.labelOrder) ? d.labelOrder : D.display.labelOrder,
    // categories switched off with the eye in the Events window (""= events without a category): hidden on the dial and in the day list
    hiddenCats: Array.isArray(d.hiddenCats) ? [...new Set(d.hiddenCats.filter((x) => typeof x === "string" && (x === "" || out.categories.some((k) => k.id === x))))] : [],
    hiddenPlaces: Array.isArray(d.hiddenPlaces) ? [...new Set(d.hiddenPlaces.filter((x) => typeof x === "string").slice(0, 200))] : [],   // places switched off in the sidebar filter ("" = events in no place)
    hiddenTimes: Array.isArray(d.hiddenTimes) ? [...new Set(d.hiddenTimes.filter((x) => x === "now" || x === "upcoming" || x === "past"))] : [],   // time filter: parts of the day switched off
    priOnly: Array.isArray(d.priOnly) ? [...new Set(d.priOnly.filter((x) => x === "u" || x === "i" || x === "n"))] : [],   // priority filter: only events flagged urgent and / or important
    agendaCollapsed: bool(d.agendaCollapsed, D.display.agendaCollapsed),
    gaugesCollapsed: bool(d.gaugesCollapsed, D.display.gaugesCollapsed),
    timerElapsedArc: bool(d.timerElapsedArc, D.display.timerElapsedArc),
    stopwatchColor: col(d.stopwatchColor, D.display.stopwatchColor).toLowerCase() === "#0a84ff" ? D.display.stopwatchColor : col(d.stopwatchColor, D.display.stopwatchColor),
    showPast: bool(d.showPast, D.display.showPast),
    hidePast: bool(d.hidePast, D.display.hidePast),
    autoHideBars: bool(d.autoHideBars, D.display.autoHideBars),
    dial24: bool(d.dial24, D.display.dial24),
    numbers12: bool(d.numbers12, D.display.numbers12),
    numbers24: bool(d.numbers24, D.display.numbers24),
    ampm24: bool(d.ampm24, D.display.ampm24),
    pillsOnHover: bool(d.pillsOnHover, D.display.pillsOnHover),
    placePillsOnHover: bool(d.placePillsOnHover, D.display.placePillsOnHover),
    looseTap: bool(d.looseTap, D.display.looseTap),
    looseNew: ["float", "list"].includes(d.looseNew) ? d.looseNew : D.display.looseNew,
    looseWire: ["alarm", "event"].includes(d.looseWire) ? d.looseWire : D.display.looseWire,
    // the zoom (-100..100, shown as 0-100%) is part of the synced settings. Data saved before that keeps this browser's old size.
    clockSize: d.clockSize === undefined ? legacyClockSize() : Math.round(num(d.clockSize, -100, 100, 0)),
    liveMode: ["duration", "timed", "off"].includes(d.liveMode) ? d.liveMode : D.display.liveMode,
    liveSecs: Math.round(num(d.liveSecs, 3, 60, D.display.liveSecs)),
    liveSpeed: Math.round(num(d.liveSpeed, 0.3, 3, D.display.liveSpeed) * 10) / 10,
    liveStrength: ["soft", "medium", "vivid"].includes(d.liveStrength) ? d.liveStrength : D.display.liveStrength,
    livePillars: bool(d.livePillars, D.display.livePillars),
    liveArc: bool(d.liveArc, D.display.liveArc),
    liveList: bool(d.liveList, D.display.liveList),
    fillArcs: bool(d.fillArcs, bool(d.arcToCenter, D.display.fillArcs) || bool(d.arcFill, D.display.fillArcs)),
    showPlaces: bool(d.showPlaces, D.display.showPlaces),
    placeChip: bool(d.placeChip, D.display.placeChip),
    placeNames: bool(d.placeNames, D.display.placeNames),
    placeGlow: bool(d.placeGlow, D.display.placeGlow),
    weekStart: ["0", "1", "2", "3", "4", "5", "6"].includes(String(d.weekStart)) ? String(d.weekStart) : D.display.weekStart,
    plannedDay: d.plannedDay === "replace" ? "replace" : "keep",
    placeHatch: bool(d.placeHatch, D.display.placeHatch),
    placeMono: bool(d.placeMono, D.display.placeMono),
    eventMono: bool(d.eventMono, D.display.eventMono),
    placeStrength: ["soft", "medium", "vivid"].includes(d.placeStrength) ? d.placeStrength : D.display.placeStrength,
    placeSnap: ["1", "5", "10", "15", "30"].includes(String(d.placeSnap)) ? String(d.placeSnap) : D.display.placeSnap,   // a string, like the other segmented picks
    insideHalf: ["am", "pm"].includes(d.insideHalf) ? d.insideHalf : D.display.insideHalf,
    // line styles; settings saved with the earlier "dotted half" choice keep that half as the patterned one
    amLine: LINE_STYLES.includes(d.amLine) ? d.amLine : d.dottedHalf === "pm" ? "solid" : D.display.amLine,
    pmLine: LINE_STYLES.includes(d.pmLine) ? d.pmLine : d.dottedHalf === "pm" ? "dashed" : D.display.pmLine,
    vis: Object.fromEntries(Object.keys(D.display.vis).map((k) => [k, bool(d.vis && d.vis[k], true)])),
  };
  const seenGauge = new Set();
  out.gauges = (Array.isArray(c.gauges) ? c.gauges : []).filter((g) => {
    const ok = g && out.categories.some((k) => k.id === g.cat) && !seenGauge.has(g.cat);
    if (ok) seenGauge.add(g.cat);
    return ok;
  }).slice(0, 12).map((g) => ({
    cat: g.cat,
    value: Math.round(num(g.value, 0, 100, 50)),
    target: Math.round(num(g.target, 0, 100, 50)),   // the "enough" line: under it the gauge shows a red light
    domain: isCore(g.cat) ? CORE_BY_ID[g.cat].domain : GAUGE_DOMAINS[g.domain] ? g.domain : guessDomain(out.categories.find((k) => k.id === g.cat).name),
    note: str(g.note, "", 400),
    tackle: bool(g.tackle, false),
    actionable: g.actionable === "yes" || g.actionable === "no" ? g.actionable : "",
    checked: timestamp(g.checked),
    history: (Array.isArray(g.history) ? g.history : []).filter((h) => h && timestamp(h.t)).slice(-12).map((h) => ({ t: h.t, v: Math.round(num(h.v, 0, 100, 50)) })),
  }));
  const seenPl = new Set();
  out.places = (Array.isArray(c.places) ? c.places : []).filter((p) => p && typeof p.id === "string" && !seenPl.has(p.id) && seenPl.add(p.id)).slice(0, 60).map((p) => ({
    id: p.id,
    name: str(p.name, "Place", 60),
    icon: str(p.icon, "", 4),
    enabled: bool(p.enabled, true),
    tpl: typeof p.tpl === "string" && (out.templates || []).some((t) => t.id === p.tpl) ? p.tpl : "",   // a place of a template that no longer exists applies every day
    date: /^\d{4}-\d{2}-\d{2}$/.test(p.date) && !p.tpl ? p.date : "",   // a place made for one planned date only
    color: /^#[0-9a-f]{6}$/i.test(p.color) ? p.color : "#7b9cff",
    cat: out.categories.some((x) => x.id === p.cat) ? p.cat : "",   // a place has a category, like an event
    urg: bool(p.urg, false), imp: bool(p.imp, false),   // and a priority, like an event
    start: Math.round(num(p.start, 0, 1439, 0)),
    end: Math.round(num(p.end, 0, 1439, 0)),
    ...(str(p.quota, "", 20) ? { quota: str(p.quota, "", 20) } : {}),   // a session of a weekly place pool
  }));
  const seenPp = new Set();
  out.placePools = (Array.isArray(c.placePools) ? c.placePools : []).filter((q) => isRec(q) && typeof q.id === "string" && !seenPp.has(q.id) && seenPp.add(q.id)).slice(0, 30).map((q) => ({
    id: q.id, name: str(q.name, "Place", 60) || "Place",
    color: /^#[0-9a-f]{6}$/i.test(q.color) ? q.color : "#7b9cff",
    cat: out.categories.some((x) => x.id === q.cat) ? q.cat : "",
    urg: bool(q.urg, false), imp: bool(q.imp, false),
    times: Math.round(num(q.times, 1, 7, 3)), minutes: Math.round(num(q.minutes, 5, 1440, 120)),
    pos: isRec(q.pos) && typeof q.pos.x === "number" && typeof q.pos.y === "number" ? { x: num(q.pos.x, 0, 1, 0.5), y: num(q.pos.y, 0, 1, 0.5) } : null,
  }));
  // unscheduled places {id,name,color,cat,tpl,date,len,pos}: a place with no time yet (docked in the list, or floating at pos)
  const seenPc = new Set();
  out.placeCards = (Array.isArray(c.placeCards) ? c.placeCards : []).filter((k) => isRec(k) && typeof k.id === "string" && !seenPc.has(k.id) && seenPc.add(k.id)).slice(0, 60).map((k) => ({
    id: k.id,
    name: str(k.name, "Place", 60) || "Place",
    color: /^#[0-9a-f]{6}$/i.test(k.color) ? k.color : "#7b9cff",
    cat: out.categories.some((x) => x.id === k.cat) ? k.cat : "",
    urg: bool(k.urg, false), imp: bool(k.imp, false),
    poolFrom: str(k.poolFrom, "", 40),   // the weekly pool it was unscheduled from
    tpl: typeof k.tpl === "string" && (out.templates || []).some((t) => t.id === k.tpl) ? k.tpl : "",
    date: /^\d{4}-\d{2}-\d{2}$/.test(k.date) && !k.tpl ? k.date : "",
    len: Math.round(num(k.len, 5, 1440, 120)),
    pos: isRec(k.pos) && typeof k.pos.x === "number" && typeof k.pos.y === "number" ? { x: Math.round(num(k.pos.x, 0, 1, 0.5) * 10000) / 10000, y: Math.round(num(k.pos.y, 0, 1, 0.5) * 10000) / 10000 } : null,
  }));
  // older saved data: give it the four default gauges once (if you remove one later, it stays removed)
  out.gaugesSeeded = bool(c.gaugesSeeded, false);
  if (!out.gaugesSeeded) {
    CORE_CATEGORIES.forEach((k) => { if (!out.gauges.some((g) => g.cat === k.id)) out.gauges.push(blankGauge(k.id, k.domain)); });
    out.gaugesSeeded = true;
  }
  return out;
}
