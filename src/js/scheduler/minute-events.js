import { dayKey, toMin } from "../domain/time.js";
import { eventIsPast } from "../domain/events.js";
import { $ } from "../core/constants.js";
import { pickSound } from "../state/schema.js";
import { live, post } from "../sync/tab-channel.js";
import { save } from "../sync/persistence.js";
import { finishDueTimers } from "../store/timers.js";
import { hasCheckMark, updateCheckMarks, startNewDay } from "../store/done.js";
import { editingTpl, eventsForDate, shownEventsForDate } from "../schedule/day-view.js";
import { tailDrag } from "../dial/arc-handles.js";
import { buildFace } from "../dial/build-face.js";
import { drag } from "../interactions/drag-event.js";
import { syncTimerNodes, updateComps } from "../timers/timers.js";
import { applyDone, updateAgenda, buildAgenda } from "../sidebar/agenda-list.js";
import { ctx, playChime } from "../audio/chime-player.js";
import { lastResumeTry, setLastResumeTry } from "./keep-alive.js";
import { renderLabelList } from "../windows/events-list.js";
import { ensureDay } from "../templates/day-instances.js";
import { renderTemplates } from "../templates/manager-views.js";
import { state } from "../store/data.js";

/* ------------------------------------------------------------------ *
 *  scheduling
 * ------------------------------------------------------------------ */
const minuteKey = (d) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}-${d.getHours()}-${d.getMinutes()}`;
let lastKey;
let lastMinuteIdx;
let lastRenderedEventDate;
export let lastVisibleEventIds = "";

function inQuiet(mod) {
  const q = state.chime.quiet;
  if (!q.enabled) return false;
  const a = toMin(q.from), b = toMin(q.to);
  if (a === b) return false;
  return a < b ? mod >= a && mod < b : mod >= a || mod < b;
}

/* catchUp: this minute went by unnoticed (the page was throttled, or the computer slept a moment). Events and alarms
   that fell in it still ring, a little late; the regular hourly / half-hourly chime does not, it would be stale. */
function onMinute(now, catchUp) {
  const mod = now.getHours() * 60 + now.getMinutes();
  let ring = false, snd = state.chime.sound;
  if (!catchUp && state.chime.enabled && mod % state.chime.interval === 0 && !inQuiet(mod)) ring = true;
  const hit = editingTpl ? null : eventsForDate(now).find((l) => !l.allDay && l.chime && toMin(l.time) === mod);
  if (hit) { ring = true; snd = pickSound(hit.sound, state.labelSound); }
  if (ring) fire("m" + minuteKey(now), { sound: snd });
}

// With several tabs open, only one should ring for a given event: the first audible tab to claim it.
export const claim = async (key) => {
  const k = "analogClock.fired.v1", mine = key + "|" + live.id;
  try {
    const cur = localStorage.getItem(k);
    if (cur && cur.split("|")[0] === key) return false;
    localStorage.setItem(k, mine);
    await new Promise((r) => setTimeout(r, 30 + Math.random() * 20));   // if two tabs claimed at once, the last write wins
    return localStorage.getItem(k) === mine;
  } catch {}
  return true;
};
export const audible = () => !!ctx && ctx.state === "running";
function fire(key, opts) {
  if (audible()) { claim(key).then((won) => { if (won) playChime(opts); }); return; }
  // this tab can't make sound (background tab, or the browser hasn't allowed audio here): ask the tabs that can
  post({ k: "ring", key, opts });
  playChime(opts);
}
export let hint;
let pastSeen;
let pastSeenInit = false;
function trackPastTransitions(now) {
  if (editingTpl) return;   // designing a template: the clock is only a preview, nothing is checked off or hidden
  if (drag || tailDrag) return; // wait until the drag is dropped
  const uncheck = [], forget = [];
  eventsForDate(now).forEach((ev) => {
    const past = eventIsPast(ev, now), prev = pastSeen.get(ev.id);
    // the first look after the app opens counts too: the event may have ended while the app was closed
    const turnedPast = past && (prev ? !prev.past : !pastSeenInit);
    if (turnedPast && state.display.hidePast && !hasCheckMark(ev.id) && !ev.allDay) {
      uncheck.push(ev.id);
    } else if (prev && prev.past && !past && prev.time !== ev.time && hasCheckMark(ev.id)) {
      forget.push(ev.id); // moved back out of the past
    }
    pastSeen.set(ev.id, { past, time: ev.time });
  });
  pastSeenInit = true;
  updateCheckMarks({ uncheck, forget });
}
export function tick() {
  const now = new Date();
  trackPastTransitions(now);
  const k = minuteKey(now);
  if (k !== lastKey) {
    lastKey = k;
    const idx = Math.floor(now.getTime() / 60000);
    for (let back = Math.min(idx - lastMinuteIdx - 1, 5); back >= 1; back--) onMinute(new Date((idx - back) * 60000), true);
    lastMinuteIdx = idx;
    onMinute(now);
    if (dayKey(now) !== lastRenderedEventDate) {
      lastRenderedEventDate = dayKey(now);
      if (ensureDay(now)) save();
      renderTemplates();
      buildFace(); renderLabelList(); buildAgenda();
    } else if (!editingTpl) {   // (while designing, frame() keeps the dial and the list current)
      const visibleEventIds = shownEventsForDate(now)
        .filter((event) => !eventIsPast(event, now))
        .map((event) => event.id)
        .sort()
        .join("|");
      if (visibleEventIds !== lastVisibleEventIds) buildFace();
      else updateAgenda(now);
    }
  }
  startNewDay();

  const finished = finishDueTimers();
  if (finished.length) {
    const sound = pickSound(finished[0].timer && finished[0].timer.sound, state.timerSound);
    fire("t" + finished.map((f) => `${f.id}:${f.end};`).join(""), { sound });
  }

  if (!hint.dataset.toast) hint.hidden = true;
  if (ctx && ctx.state !== "running" && Date.now() - lastResumeTry > 2000) { setLastResumeTry(Date.now()); try { ctx.resume().catch(() => {}); } catch {} }
}
export function setLastVisibleEventIds(value) { return (lastVisibleEventIds = value); }

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  lastKey = minuteKey(new Date());
  lastMinuteIdx = Math.floor(Date.now() / 60000);
  lastRenderedEventDate = dayKey();

  hint = $("#hint");
  /* "Automatically hide past events": uncheck an event once, at the moment it turns past - whether time passed
     or it was dragged/edited into the past. A manual check/uncheck is never overridden by that. Moving a past
     event back to the present/future clears its manual state, so turning past again hides it again. */
  pastSeen = new Map(); // event id -> { past } as of the previous look
}
