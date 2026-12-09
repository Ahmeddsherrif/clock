import { toMin, wrapDay } from "../domain/time.js";
import { $ } from "../core/constants.js";
import { svgEl } from "../core/utils.js";
import { save } from "../sync/persistence.js";
import { buildFace } from "./build-face.js";
import { state } from "../store/data.js";

export let clockEl, arcsEl, marksEl;
let ticksEl;
export let hourEl, minuteEl, secondEl;
let dialBtn;
let ticksFor = null;
export function applyDial() {
  const on = !!state.display.dial24;
  document.body.classList.toggle("dial24", on);
  clockEl.classList.toggle("dial24", on);
  dialBtn.setAttribute("aria-pressed", String(on));
  dialBtn.title = dialBtn.ariaLabel = on ? "Back to the 12-hour clock" : "24-hour view: the whole day in one turn";
  dialBtn.setAttribute("aria-label", dialBtn.title);
  const showNums = on ? state.display.numbers24 : state.display.numbers12;
  const ampm = on && showNums && state.display.ampm24;
  document.body.classList.toggle("hasNums", showNums);   // numbers sit outside the rim, so the dial gets a little smaller
  const key = `${on}|${showNums}|${ampm}`;
  if (ticksFor === key) return;
  ticksFor = key;
  ticksEl.textContent = "";
  const count = on ? 96 : 144, perHour = on ? 4 : 12;
  for (let i = 0; i < count; i++) {
    const t = document.createElement("div");
    t.className = "tick" + (i % perHour === 0 ? " major" : "");
    t.style.transform = `rotate(${(i * 360) / count}deg)`;
    ticksEl.appendChild(t);
  }
  // hour numbers around the rim: 0-23 on the 24-hour dial (optionally with AM/PM), 1-12 on the 12-hour dial
  const hours = on ? 24 : 12;
  for (let i = 0; showNums && i < hours; i++) {
    const h = on ? i : i || 12, a = (i / hours) * 2 * Math.PI, num = document.createElement("div");
    num.className = "hourNum" + (i % (hours / 4) === 0 ? " key" : "");
    num.textContent = String(ampm ? h % 12 || 12 : h);   // with AM/PM the hours read the 12-hour way: 12 AM, 1 PM ... never "13 PM"
    if (ampm) {
      const ap = document.createElement("small");
      ap.textContent = i < 12 ? "AM" : "PM";
      num.appendChild(ap);
    }
    num.style.left = `${50 + 55.5 * Math.sin(a)}%`;
    num.style.top = `${50 - 55.5 * Math.cos(a)}%`;
    ticksEl.appendChild(num);
  }
}

export const pt = (r, a) => {
  const t = (a * Math.PI) / 180;
  return [50 + r * Math.sin(t), 50 - r * Math.cos(t)];
};
export const f2 = (n) => n.toFixed(2);

function arcD(r, a0, sweep) {
  sweep = Math.min(Math.max(sweep, 0.2), 359.9);
  const [x0, y0] = pt(r, a0), [x1, y1] = pt(r, a0 + sweep);
  return `M${f2(x0)} ${f2(y0)}A${r} ${r} 0 ${sweep > 180 ? 1 : 0} 1 ${f2(x1)} ${f2(y1)}`;
}
export function setArcPath(el, r, a0, sweep) {
  sweep = Math.min(Math.max(sweep, 0.2), 359.9);
  arcsEl.classList.toggle("fillMode", !!state.display.fillArcs);
  const outer = r > 50;   // the outer band stays a plain arc, even in fill mode
  el.style.strokeWidth = outer && state.display.fillArcs ? "1.3" : "";   // same width as a plain inner arc
  if (state.display.fillArcs && !outer) {
    const [x0, y0] = pt(r, a0), [x1, y1] = pt(r, a0 + sweep);
    el.setAttribute("d", `M50 50L${f2(x0)} ${f2(y0)}A${r} ${r} 0 ${sweep > 180 ? 1 : 0} 1 ${f2(x1)} ${f2(y1)}Z`);
  } else {
    el.setAttribute("d", arcD(r, a0, sweep));
  }
  // plain arcs follow the AM / PM line style of Settings: a dashed or dotted half is hashed with diagonal stripes like the pill beside it, a solid half is plain
  if (el._n && el._n.gid) {
    const pm = el._pm !== undefined ? el._pm : isPmNode(el._n), ls = state.display.fillArcs || !state.display.arcHash ? "solid" : pm ? state.display.pmLine : state.display.amLine;
    el.style.strokeDasharray = ""; el.style.strokeLinecap = "";
    el.style.stroke = ls === "dashed" || ls === "dotted" ? `url(#${el._n.gid}h)` : "";
  }
  // event wedges: AM = a glow that deepens toward the rim, PM (12 h dial only) = fine night stripes, so the two read apart
  el.style.fill = !state.display.fillArcs || outer ? "none"
    : el._n ? `url(#${el._n.gid}${(el._pm !== undefined ? el._pm : isPmNode(el._n)) && !state.display.dial24 ? "p" : "a"})`
    : el.getAttribute("stroke") || "currentColor";
}
const isPmNode = (n) => wrapDay(n.gStart ?? toMin(n.l.time)) >= 720;
const line = (a, r0, r1, color, w, op = 1) => {
  const [x0, y0] = pt(r0, a), [x1, y1] = pt(r1, a);
  return svgEl("line", { x1: f2(x0), y1: f2(y0), x2: f2(x1), y2: f2(y1), stroke: color, "stroke-width": w, opacity: op });
};
export let gTimers;
export let stopwatchArc;
export let gLabels;
export const applyStopwatchColor = () => {
  const color = state.display.stopwatchColor;
  document.documentElement.style.setProperty("--sw-color", color);
  stopwatchArc.setAttribute("stroke", color);   // also used as the fill when "Fill arcs" is on
};
export let gCtl;
export const placeLabelItems = []; // place pills waiting to be laid out with the event pills: [{p, lbl, lead, w, H, a}] (w, H in dial units, a = angle of the place's middle)
export const layoutFlag = { busy: false }; // true while the pills are being laid out (renderPlaces must not start another layout then)
export let labelNodes = []; // [{l, g, r, trk, startLine, rem, endLine, conn, pill}]
export let focusN = null, firstBuild = true; // focusN: the event under the pointer (see "hover focus")
export const setLine = (el, a, r0, r1) => {
  const [x0, y0] = pt(r0, a), [x1, y1] = pt(r1, a);
  el.setAttribute("x1", f2(x0)); el.setAttribute("y1", f2(y0));
  el.setAttribute("x2", f2(x1)); el.setAttribute("y2", f2(y1));
};
export function setLabelNodes(value) { return (labelNodes = value); }
export function setFocusN(value) { return (focusN = value); }
export function setFirstBuild(value) { return (firstBuild = value); }

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  /* ------------------------------------------------------------------ *
   *  clock face
   * ------------------------------------------------------------------ */
  clockEl = $("#clock");
  ticksEl = $("#ticks");
  arcsEl = $("#arcs");
  marksEl = $("#marks");
  hourEl = $("#hour");
  minuteEl = $("#minute");
  secondEl = $("#second");

  // 12-hour dial: 144 ticks, one per 5 minutes (2.5 degrees): the same steps labels snap to; every 12th is the hour.
  // 24-hour dial: a tick every 15 minutes, a long one every hour, and the hours 0-23 written around the rim.
  dialBtn = $("#dialBtn");

  dialBtn.addEventListener("click", () => {
    state.display.dial24 = !state.display.dial24;
    applyDial();
    buildFace();
    save();
  });
  applyDial();

  gTimers = svgEl("g", { class: "tg" });
  const gStopwatch = svgEl("g", { class: "swg" });
  stopwatchArc = svgEl("path", { class: "stopwatchArc" });
  gLabels = svgEl("g", { class: "lg" });
  gStopwatch.append(stopwatchArc);
  gCtl = svgEl("g", { class: "cg" }); // handles + hover buttons: always above every arc
  arcsEl.append(gTimers, gStopwatch, gLabels, gCtl);
}
