import { toMin, fmt12 } from "../domain/time.js";
import { eventIsPast } from "../domain/events.js";
import { ARC_SCALE_THRESHOLD_MIN } from "../core/constants.js";
import { WALLPAPER } from "../platform/wallpaper-mode.js";
import { labelNodes, setArcPath, pt, f2, secondEl, minuteEl, hourEl } from "../dial/face.js";
import { dialAngle, dialMin, minuteAngle, hourAngle } from "../dial/angles.js";
import { scrubDirty, setScrubDirty, editingTpl, scrubMin, clockNow, previewing } from "../schedule/day-view.js";
import { updatePastEventDim } from "../events/live-status.js";
import { tickDialLayers } from "../shared/dial-layers.js";
import { segEls, tailDrag, showTail } from "../dial/arc-handles.js";
import { timerNodes, fmtLeft, updateComps } from "../timers/timers.js";
import { lastRdReal, setLastRdReal, lastRd, setLastRd, setText, rdTime, rdNext } from "../sidebar/readout-and-panel.js";
import { updateAgenda } from "../sidebar/agenda-list.js";
import { state, running } from "../store/data.js";
import { isChecked } from "../store/done.js";

function renderOverlays(now, nowFrac) {
  updatePastEventDim(now);
  tickDialLayers(now);   // every kind's dial layer dims up to the hour hand, like the event arcs
  // labels: thin remaining arc from "now" to the label line (hour scale)
  const aNowH = dialAngle(nowFrac);
  let next = null;
  labelNodes.forEach((n) => {
    const shown = isChecked(n.l, now);
    // the duration arc: the part that has already passed is dimmed, what is still to come stays bright, however far ahead
    // (an event that has ended is dimmed as a whole by updatePastEventDim)
    if (n.dur && n.hasDur && n.segs) {
      // The day is one loop from 00:00 to 23:59. Every piece of an arc is dimmed up to the time of day it has reached, and bright after it:
      // what has passed is dimmed, what is still to come is not (a piece after midnight of an event that started late counts as passed
      // early in the day, as if it were scheduled in the past and repeats tomorrow).
      const passedOf = (sg) => Math.min(Math.max(nowFrac - (sg.m0 % 1440), 0), sg.o1 - sg.o0);
      const key = n.segs.map((sg) => Math.round(passedOf(sg) * 20)).join(":");
      if (key !== n.durKey) {
        n.durKey = key;
        const perMin = 360 / dialMin();
        n.segs.forEach((sg) => {
          const el = segEls(n, sg.i), len = sg.o1 - sg.o0, pp = passedOf(sg);
          const part = (e, from, to) => {
            const on = (to - from) * perMin > 0.001;
            e.style.display = on ? "" : "none";
            if (on) setArcPath(e, sg.r, sg.a + from * perMin, (to - from) * perMin);
          };
          part(el.past, 0, pp);
          part(el.dur, pp, len);
          part(el.far, len, len);
        });
        n.durEnd.classList.remove("far");
        n.durTail.c.classList.remove("far");
      }
    }
    const delta = ((n.gStart ?? toMin(n.l.time)) - nowFrac + 1440) % 1440;
    const forced = tailDrag && tailDrag.kind === "rem" && tailDrag.id === n.l.id;   // keep the arc while it is being resized
    const armed = forced || (shown && !eventIsPast(n.l, now));
    showTail(n.remTail, armed && (n.l.reminder || forced));                  // the notification handle exists only while there is a notification
    n.trk.style.display = n.startLine.style.display = armed && n.l.reminder ? "" : "none";
    const active = n.l.reminder && armed && delta > 0 && delta <= (n.gWin ?? n.l.windowMin);   // the "time left" arc only shows once inside the window
    if (active) {
      n.rem.style.display = "";
      setArcPath(n.rem, n.r, aNowH, (delta / dialMin()) * 360);
      if (!next || delta < next.delta) next = { name: n.l.name, delta };
    } else { n.rem.style.display = "none"; }
  });

  // Countdown arcs use the minute ring for the final 30 minutes and the hour ring before that.
  const aNowM = minuteAngle(now);
  let j = 0;
  for (const [id, n] of timerNodes) {
    const run = running[id];
    if (!run || !(run.end > 0) || !(run.total > 0)) continue;
    const leftMs = Math.max(0, run.end - Date.now());   // timers always run on the real clock
    const leftMin = leftMs / 60000;
    const elapsedMin = Math.max(0, (run.total - leftMs) / 60000);
    const hourScale = state.display.dial24 || leftMin > ARC_SCALE_THRESHOLD_MIN;   // 24 h view has no minute hand: always start from the hour hand
    const r = (hourScale ? 32 : 38) - j * 1.2;
    const start = new Date(run.end - run.total);
    const elapsedHourScale = state.display.dial24 || run.total > ARC_SCALE_THRESHOLD_MIN * 60000;
    const elapsedRadius = (elapsedHourScale ? 29 : 35) - j * 1.2;
    if (state.display.timerElapsedArc && elapsedMin > 0) {
      const startAngle = elapsedHourScale ? hourAngle(start) : minuteAngle(start);
      const elapsedSweep = elapsedHourScale ? elapsedMin / dialMin() * 360 : elapsedMin * 6;
      setArcPath(n.elapsed, elapsedRadius, startAngle, elapsedSweep);
      n.elapsed.style.display = "";
    } else {
      n.elapsed.style.display = "none";
    }
    j++;
    const startAngle = hourScale ? aNowH : aNowM;
    const sweep = hourScale ? leftMin / dialMin() * 360 : leftMin * 6;
    setArcPath(n.remaining, r, startAngle, sweep);
    const aEnd = startAngle + sweep;
    const [x0, y0] = pt(r - 2, aEnd), [x1, y1] = pt(50.8, aEnd);
    n.endLine.setAttribute("x1", f2(x0)); n.endLine.setAttribute("y1", f2(y0));
    n.endLine.setAttribute("x2", f2(x1)); n.endLine.setAttribute("y2", f2(y1));
  }

  const rdDue = scrubDirty || (previewing() ? Date.now() - lastRdReal > 250 : now - lastRd > 250);
  setScrubDirty(false);
  if (rdDue) {
    setLastRd(+now); setLastRdReal(Date.now());
    setText(rdTime, state.display.digital ? fmt12(previewing() ? scrubMin : now.getHours() * 60 + now.getMinutes()) : "");
    setText(rdNext, state.display.countdown && next ? `${next.name || "Event"} in ${fmtLeft(next.delta)}` : "");
    updateComps();
    updateAgenda(now);
  }
}

let lastFrameAt = 0, lastOverlayAt = 0, overlayFailed = false;
const handT = { s: "", m: "", h: "" };
export function frame(ts) {
  requestAnimationFrame(frame);   // schedule first: a hiccup below can never stop the clock
  if (WALLPAPER && ts - lastFrameAt < 30) return;   // ~30 frames a second is plenty for a wallpaper
  lastFrameAt = ts;
  const now = clockNow();
  const sec = now.getSeconds() + (state.display.smoothSeconds ? now.getMilliseconds() / 1000 : 0);
  const exact = now.getSeconds() + now.getMilliseconds() / 1000;
  const m = now.getMinutes() + exact / 60;
  const h = (state.display.dial24 ? now.getHours() : now.getHours() % 12) + m / 60;

  // only touch the page when a hand actually moved (a style write every frame forces a repaint)
  const ts_ = `rotate(${(sec * 6).toFixed(2)}deg)`, tm = `rotate(${(m * 6).toFixed(2)}deg)`, th = `rotate(${(h * (state.display.dial24 ? 15 : 30)).toFixed(2)}deg)`;
  if (ts_ !== handT.s) secondEl.style.transform = handT.s = ts_;
  if (tm !== handT.m) minuteEl.style.transform = handT.m = tm;
  if (th !== handT.h) hourEl.style.transform = handT.h = th;

  if (WALLPAPER && !scrubDirty && ts - lastOverlayAt < 250) return;   // arcs and labels move slowly: 4 refreshes a second
  lastOverlayAt = ts;
  try { renderOverlays(now, now.getHours() * 60 + m); }
  catch (error) { if (!overlayFailed) { overlayFailed = true; console.error("Clock overlays could not be drawn", error); } }
}
