import { paintName } from "../core/prefix.js";
import { subscribe } from "../store/bus.js";
import { eventIsPast } from "../domain/events.js";
import { svgEl } from "../core/utils.js";
import { state } from "../store/data.js";
import { eventColor } from "../state/load-and-backups.js";
import { labelNodes, setLabelNodes, gLabels, gCtl, marksEl, setFocusN, arcsEl, firstBuild, setFirstBuild } from "./face.js";
import { clockNow, shownEventsForDate } from "../schedule/day-view.js";
import { updatePastEventDim } from "../events/live-status.js";
import { hitW, BTN_TIPS, BTN_ICONS, BTN_ICON_OF, showTail } from "./arc-handles.js";
import { LANE_TOP, relaneLive } from "./lanes.js";
import { layoutLabels } from "./leader-lines.js";
import { buildAgenda } from "../sidebar/agenda-list.js";
import { renderPlaces } from "../places/places.js";
import { setLastVisibleEventIds } from "../scheduler/minute-events.js";

/* Timed events live on the dial; all-day events appear only in today's list. */
export function buildFace() {
  const prevR = new Map(labelNodes.map((n) => [n.l.id, n.r]));   // arcs glide from where they were
  const prevK = new Map(labelNodes.map((n) => [n.l.id, n.k]));
  gLabels.textContent = "";
  gCtl.textContent = "";
  marksEl.textContent = "";
  setLabelNodes([]);
  setFocusN(null); arcsEl.classList.remove("focusing"); marksEl.classList.remove("focusing");
  const now = clockNow();
  const visibleEvents = shownEventsForDate(now).filter((event) => !eventIsPast(event, now));
  setLastVisibleEventIds(visibleEvents.map((event) => event.id).sort().join("|"));
  // past and checked-off events stay on the dial, dimmed
  const timedEvents = shownEventsForDate(now).filter((event) => !event.allDay);
  timedEvents.forEach((l) => {
    const color = state.display.eventMono ? "#7b9cff" : eventColor(l);
    const n = { l, color, g: svgEl("g"), r: prevR.has(l.id) ? prevR.get(l.id) : LANE_TOP, rT: LANE_TOP, k: prevK.has(l.id) ? prevK.get(l.id) : 1, kT: 1, lane: 0, fresh: !prevR.has(l.id) };
    // the event's own arc: spans its whole duration, from start to end
    {
      // an invisible, wider copy of the arc to grab: dragging it moves the event, same as dragging its pill
      n.durHit = svgEl("path", { class: "durHit", stroke: "transparent", "stroke-width": 2.6, "data-move": "1" });
      const hitTitle = svgEl("title"); hitTitle.textContent = "Drag to move this event"; n.durHit.append(hitTitle);
      n.dur = svgEl("path", { class: "dur", stroke: color });
      // the part of the duration that has already passed (dimmed while the event is in progress)
      n.durPast = svgEl("path", { class: "durPast", stroke: color });
      n.durPast.style.display = "none";
      // the part that lies a full dial turn or more ahead (dimmed: it shares the dial with times that come first)
      n.durFar = svgEl("path", { class: "durFar", stroke: color });
      n.durFar.style.display = "none";
      n.durEnd = svgEl("line", { class: "durEnd", stroke: color, "stroke-width": 0.45, opacity: 0.58 });
      // fills for "Fill arcs": a radial glow (AM) and diagonal stripes (PM), both in the event's colour
      n.gid = "evg" + String(l.id).replace(/[^\w-]/g, "");
      n.gAm = svgEl("radialGradient", { id: n.gid + "a", cx: 50, cy: 50, r: n.r, gradientUnits: "userSpaceOnUse" });
      [[0, .04], [.5, .15], [.82, .38], [.95, .72], [1, .96]].forEach(([o, op]) => n.gAm.append(svgEl("stop", { offset: o, "stop-color": color, "stop-opacity": op })));
      n.gPm = svgEl("linearGradient", { id: n.gid + "p", x1: 0, y1: 0, x2: 2.6, y2: 0, gradientUnits: "userSpaceOnUse", spreadMethod: "repeat", gradientTransform: "rotate(45)" });
      [[0, .1], [.16, .1], [.3, .68], [.62, .68], [.76, .1], [1, .1]].forEach(([o, op]) => n.gPm.append(svgEl("stop", { offset: o, "stop-color": color, "stop-opacity": op })));
      const defs = svgEl("defs"); defs.append(n.gAm, n.gPm);
      n.dur._n = n.durPast._n = n.durFar._n = n;
      n.g.append(defs, n.durHit, n.durPast, n.dur, n.durFar, n.durEnd);
      if (l.alarm) n.dur.style.display = n.durEnd.style.display = n.durHit.style.display = "none";   // an alarm has no length to show
    }
    {
      n.trk = svgEl("path", { class: "trk", stroke: color });
      n.startLine = svgEl("line", { stroke: color, "stroke-width": 0.45, opacity: 0.48 });
      n.rem = svgEl("path", { class: "rem", stroke: color });
      n.trk.style.display = n.startLine.style.display = n.rem.style.display = "none";   // renderOverlays shows them
      n.g.append(n.trk, n.startLine, n.rem);
    }
    n.join = svgEl("path", { class: "join", stroke: color });   // the short bridge between the AM part and the PM part of one event
    n.g.append(n.join);
    n.conn = svgEl("path", { class: "conn", stroke: color });
    n.node = svgEl("circle", { class: "node", r: 0.65, fill: color, stroke: color });
    n.g.append(n.conn, n.node);
    // heads: event start, event end, notification start, and the lone alarm slicer. Each one owns its hover buttons.
    n.c = svgEl("g", { class: "ctlSet" });
    const mkTail = (kind, tip, buttons = []) => {
      const c = svgEl("g", { class: `ctl ctl-${kind}` });
      c.style.setProperty("--c", color);
      const g = svgEl("g", { class: `tail tail-${kind}` });
      const title = svgEl("title"); title.textContent = tip;
      // `data-move` on the alarm: its one slicer is also what you drag to move it
      const hw = hitW(), hitAttrs = { class: "tailHit", x: -hw / 2, y: -2.6, width: hw, height: 5.2, rx: Math.min(1.3, hw / 2) };
      if (kind === "alarm") hitAttrs["data-move"] = "1"; else hitAttrs["data-tail"] = kind;
      const hit = svgEl("rect", hitAttrs);
      const grip = svgEl("g", { class: "grip" });
      // every head shares one look; an alarm is simply a single one
      grip.append(svgEl("rect", { class: "gripGlow", x: -0.85, y: -2.7, width: 1.7, height: 5.4, rx: 0.85 }),
        svgEl("rect", { class: "gripBody", x: -0.45, y: -2.3, width: 0.9, height: 4.6, rx: 0.45 }),
        svgEl("rect", { class: "gripCore", x: -0.15, y: -1.55, width: 0.3, height: 3.1, rx: 0.15 }));
      g.append(title, hit, grip);
      const btns = buttons.map(([act, side]) => {
        const stem = svgEl("line", { class: "stem" });
        const bridge = svgEl("line", { class: "bridge" });   // an invisible, wide copy: the pointer can cross from the head to the button
        const bg = svgEl("g", { class: "cbtn", "data-act": act });
        const bt = svgEl("title"); bt.textContent = BTN_TIPS[act];
        const inner = svgEl("g", { class: "cbIn" });
        inner.append(svgEl("circle", { class: "cbBody", r: 2.5 }),
          svgEl("path", { class: "cbIcon", d: BTN_ICONS[BTN_ICON_OF[act]], transform: "translate(-1.3 -1.3) scale(.108)" }));
        bg.append(bt, svgEl("circle", { class: "cbHit", r: 3.3 }), inner);
        return { act, side, g: bg, stem, bridge };
      });
      c.append(...btns.map((b) => b.bridge), ...btns.map((b) => b.stem), g, ...btns.map((b) => b.g));
      n.c.append(c);
      return { c, g, hit, btns };
    };
    n.startTail = mkTail("start", "Drag the start to make the event longer or shorter (its end stays put)", [["notif", -2.6]]);
    n.durTail = mkTail("dur", "Drag the end to make the event longer or shorter (its start stays put)", [["toalarm", 2.6]]);
    n.remTail = mkTail("rem", "Drag to change how long before the event the notification starts", [["rmnotif", -2.6]]);
    n.alarmTail = mkTail("alarm", "Drag to move the alarm", [["notif", -3.2], ["dur", 3.2]]);
    showTail(n.remTail, false);
    gCtl.append(n.c);
    gLabels.append(n.g);

    const el = document.createElement("div");
    el.className = "mark";
    el.dataset.time = l.time;
    if (l.alarm) el.classList.add("isAlarm");
    if (l.habit) el.classList.add("isHabit");
    el.tabIndex = 0;
    el.setAttribute("role", "slider");
    el.style.setProperty("--c", color);
    el.innerHTML = '<i></i><small></small><span dir="auto"></span>';
    paintName(el.lastChild, l.name || "Event");
    { const x = document.createElement("button"); x.type = "button"; x.className = "chipX"; x.setAttribute("aria-label", `Delete ${l.name || "event"}`); x.title = "Delete"; x.innerHTML = '<svg viewBox="0 0 24 24" width="10" height="10" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>'; x.dataset.id = l.id; el.appendChild(x); }
    { const u = document.createElement("button"); u.type = "button"; u.className = "chipX chipU"; u.setAttribute("aria-label", `Unschedule ${l.name || "event"}`); u.title = "Unschedule: it floats here until you set a time"; u.innerHTML = '<svg viewBox="0 0 24 24" width="10" height="10" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M6 12h12"/></svg>'; u.dataset.id = l.id; el.appendChild(u); }
    marksEl.appendChild(el);
    n.pill = el;
    if (n.fresh && !firstBuild) for (const x of [n.g, n.c, el]) x.classList.add("enter");   // newcomers fade in (not the whole dial on page load)
    labelNodes.push(n);
  });
  setFirstBuild(false);
  relaneLive(true);
  layoutLabels();
  buildAgenda();
  updatePastEventDim(clockNow());
  renderPlaces();
}

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  subscribe("events", buildFace);   // (it rebuilds the day list too)
}
