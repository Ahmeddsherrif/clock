import { toMin } from "../domain/time.js";
import { MAX_DUR, splitSegs } from "../domain/events.js";
import { f2, setArcPath, setLine, pt } from "./face.js";
import { dialAngle, dialMin } from "./angles.js";
import { tailDrag, wrap1440, ringOf, gripDeg, setTail, setCtl, showTail, segEls } from "./arc-handles.js";
import { pastRim } from "./lanes.js";
import { drawLead } from "./leader-lines.js";
import { state } from "../store/data.js";

export function renderGeom(n) {
  const l = n.l, dg = tailDrag && tailDrag.id === l.id ? tailDrag.cur : null;
  const dragKind = tailDrag && tailDrag.id === l.id ? tailDrag.kind : null;
  const dur = dg ? Math.min(dg.dur, MAX_DUR) : l.alarm ? 0 : Math.min(l.durationMinutes, MAX_DUR);
  const alarm = dur <= 0.001;
  const win = dg ? dg.win : l.windowMin;
  const start = wrap1440(dg ? dg.start : toMin(l.time));
  n.gStart = start; n.gDur = dur; n.gWin = win;
  // one event = one or more pieces: cut at every 12:00, one half of the day on the inner rings and the other on the outer rings
  const segs = splitSegs(start, dur).map((sg, i) => ({ ...sg, i, r: ringOf(n, i), a: dialAngle(sg.m0), sweep: ((sg.o1 - sg.o0) / dialMin()) * 360 }));
  n.segs = segs;
  const last = segs[segs.length - 1];
  if (n.gAm) n.gAm.setAttribute("r", f2((segs.find((sg) => sg.pm === (state.display.insideHalf === "pm")) || segs[0]).r));
  if (n.pill) n.pill.classList.toggle("pm", start >= 720);
  const a = dialAngle(start), gd = gripDeg(n.r, n.k || 1), gdL = gripDeg(last.r, n.k || 1);
  const sw = (win / dialMin()) * 360;
  const endH = last.a + Math.min(Math.max(last.sweep, gdL), 360 - gdL);
  const remH = Math.min(a - sw, a - gd * 1.2);
  setArcPath(n.trk, n.r, a - sw, sw);
  setLine(n.startLine, a - sw, n.r - 2.2, n.r + 2.2);
  setTail(n.remTail, n.r, remH, n.k);
  setCtl(n.remTail, n.r, remH, ["rmnotif"]);
  // an alarm is ONE slicer. If you are dragging an event's head down to nothing, that head becomes the slicer in front of you.
  const lone = alarm && (dragKind === "start" || dragKind === "dur") ? (dragKind === "start" ? n.startTail : n.durTail) : null;
  showTail(n.alarmTail, alarm && !lone);
  showTail(n.startTail, !alarm || lone === n.startTail);
  showTail(n.durTail, !alarm || lone === n.durTail);
  n.c.classList.toggle("isAlarm", alarm);
  if (n.pill) n.pill.classList.toggle("isAlarm", alarm);   // the pill's ball becomes an alarm-clock icon
  if (alarm) {
    setTail(n.alarmTail, n.r, a, n.k);
    setCtl(n.alarmTail, n.r, a, l.reminder ? ["dur"] : ["notif", "dur"]);
    if (lone) setTail(lone, n.r, a, n.k);
    setCtl(n.startTail, n.r, a, []); setCtl(n.durTail, n.r, a, []);
  } else {
    setTail(n.startTail, n.r, a, n.k);
    setCtl(n.startTail, n.r, a, l.reminder ? [] : ["notif"]);
    setTail(n.durTail, last.r, endH, n.k);   // the end head sits on the last piece
    setCtl(n.durTail, last.r, endH, ["toalarm"]);
  }
  setLine(n.endLine, a, Math.min(n.r - 2.2, 40), 43.6);
  if (n.rT > 50) { setLine(n.endLine, a, n.r + 1.3, pastRim - 0.3); n.endLine.style.display = ""; }   // a thin tie from the arc out to its leader
  else n.endLine.style.display = "";
  n.endLine.classList.toggle("deep", n.lane > 0);   // the spoke of a deeper ring is quiet until it is pointed at (see .spoke)
  const hideX = (from) => (n.xs || []).forEach((x, i) => { if (x && i >= from) x.dur.style.display = x.past.style.display = x.far.style.display = x.hit.style.display = "none"; });
  if (alarm) {
    n.dur.style.display = n.durPast.style.display = n.durFar.style.display = n.durEnd.style.display = n.durHit.style.display = "none";
    hideX(1);
    n.join.setAttribute("d", "");
    n.durEnd.classList.remove("far"); n.durTail.c.classList.remove("far");
    n.hasDur = false;                           // nothing to split while the event is in progress
  } else {
    n.hasDur = true;
    segs.forEach((sg) => {
      const el = segEls(n, sg.i);
      el.dur._pm = el.past._pm = el.far._pm = el.hit._pm = sg.pm;
      setArcPath(el.dur, sg.r, sg.a, sg.sweep);
      setArcPath(el.hit, sg.r, sg.a, sg.sweep);
      el.hit.style.display = "";
    });
    hideX(segs.length);
    n.durEnd.style.display = "";
    n.durKey = null;                            // renderOverlays re-splits it while the event is in progress
    setLine(n.durEnd, last.a + last.sweep, last.r - 2.2, last.r + 2.2);
    // the join: a short bridge at each cut from the ring before it to the ring after it, so the event reads as one
    let jd = "";
    for (let i = 1; i < segs.length; i++) {
      const p = segs[i - 1], q = segs[i];
      if (Math.abs(p.r - q.r) < 0.05) continue;
      const [x0, y0] = pt(p.r, q.a), [x1, y1] = pt(q.r, q.a);
      jd += `M${f2(x0)} ${f2(y0)}L${f2(x1)} ${f2(y1)}`;
    }
    n.join.setAttribute("d", jd);
  }
  drawLead(n);
  return a;
}
