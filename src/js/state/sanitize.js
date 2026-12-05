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
    name: str(t && t.name, "Template", 40) || "Template",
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
    repeat: ["once", "daily", "weekly", "monthly", "yearly"].includes(l && l.repeat) ? l.repeat : "daily",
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
  }));
  out.labels.forEach(clampToDay);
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
      tpl: out.templates.some((t) => t.id === k.tpl) ? k.tpl : "",   // "" = an ordinary day's unscheduled event; else it belongs to that template only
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
    labelOrder: ["category", "time"].includes(d.labelOrder) ? d.labelOrder : D.display.labelOrder,
    // categories switched off with the eye in the Events window (""= events without a category): hidden on the dial and in the day list
    hiddenCats: Array.isArray(d.hiddenCats) ? [...new Set(d.hiddenCats.filter((x) => typeof x === "string" && (x === "" || out.categories.some((k) => k.id === x))))] : [],
    agendaCollapsed: bool(d.agendaCollapsed, D.display.agendaCollapsed),
    gaugesCollapsed: bool(d.gaugesCollapsed, D.display.gaugesCollapsed),
    timerElapsedArc: bool(d.timerElapsedArc, D.display.timerElapsedArc),
    stopwatchColor: col(d.stopwatchColor, D.display.stopwatchColor).toLowerCase() === "#0a84ff" ? D.display.stopwatchColor : col(d.stopwatchColor, D.display.stopwatchColor),
    showPast: bool(d.showPast, D.display.showPast),
    hidePast: bool(d.hidePast, D.display.hidePast),
    dial24: bool(d.dial24, D.display.dial24),
    numbers12: bool(d.numbers12, D.display.numbers12),
    numbers24: bool(d.numbers24, D.display.numbers24),
    ampm24: bool(d.ampm24, D.display.ampm24),
    pillsOnHover: bool(d.pillsOnHover, D.display.pillsOnHover),
    shortcutsOff: bool(d.shortcutsOff, D.display.shortcutsOff),
    // where the user dragged scheduled pills to (percent of the clock width, by event id)
    pillPos: Object.fromEntries(Object.entries(d.pillPos && typeof d.pillPos === "object" ? d.pillPos : {}).slice(0, 500)
      .filter(([, v]) => v && isFinite(v.x) && isFinite(v.y)).map(([id, v]) => [String(id).slice(0, 64), { x: Math.round(v.x * 100) / 100, y: Math.round(v.y * 100) / 100 }])),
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
  // older saved data: give it the four default gauges once (if you remove one later, it stays removed)
  out.gaugesSeeded = bool(c.gaugesSeeded, false);
  if (!out.gaugesSeeded) {
    CORE_CATEGORIES.forEach((k) => { if (!out.gauges.some((g) => g.cat === k.id)) out.gauges.push(blankGauge(k.id, k.domain)); });
    out.gaugesSeeded = true;
  }
  return out;
}
