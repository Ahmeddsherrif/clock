/* The two input boxes (prefix | name), for forms and for in-place renaming. One markup, one style (styles/events/prefix.css). */
import { splitPrefix, joinPrefix, MAX_PREFIX } from "./format.js";

const esc = (t) => String(t).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

/** the boxes' markup: prefix input, grip, name input. The grip is a div: the pills style every nested span. */
const inputsHTML = ({ max = 120, placeholder = "Event name", aria = "Event name", preAttrs = "", nmAttrs = "", preClass = "", nmClass = "" } = {}) =>
  `<input type="text" class="txt pfxIn ${preClass}" ${preAttrs} maxlength="${MAX_PREFIX}" placeholder="Prefix" autocomplete="off" aria-label="Prefix" title="Prefix: shown before the name" /><div class="pfxGrip" role="separator" aria-orientation="vertical" tabindex="0" title="Drag to resize the prefix box · click to fold it to the left · double-click to reset"></div><input type="text" class="txt pfxNm ${nmClass}" ${nmAttrs} maxlength="${max}" placeholder="${esc(placeholder)}" autocomplete="off" aria-label="${esc(aria)}" />`;
/** a form row: <span class="pfxRow"> prefix | grip | name </span> */
export const pfxRowHTML = (o) => `<span class="pfxRow">${inputsHTML(o)}</span>`;
/** Enter in the prefix box jumps to the name box */
export function enterJumps(pre, nm) {
  if (nm) pre.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); nm.focus(); } });
}
/** the finished name from the two boxes, cut to max ("" when the name box is empty, so nothing is saved by mistake) */
export function fullName(pre, nm, max = 120) {
  const v = nm.value.trim();
  return v ? joinPrefix(pre.value, v).slice(0, max) : "";
}
/** Makes both boxes of a rename row grow with what is typed, fitting the text exactly (up to what fits the screen). onGrow runs after each
    resize: the caller keeps its pill / card on screen. Returns the resize function. */
export function autoGrow(rr, { onGrow } = {}) {
  const boxes = [rr.pre, rr.nm], native = typeof CSS !== "undefined" && CSS.supports && CSS.supports("field-sizing", "content");
  let ctx = null;
  boxes.forEach((b, i) => { Object.assign(b.style, { flex: i ? "0 1 auto" : "0 0 auto", minWidth: "3ch" });   // the name gives way first, so the prefix never scrolls out of sight
    if (native) b.style.fieldSizing = "content"; });
  const size = () => {
    const max = Math.max(120, innerWidth - 220);
    boxes.forEach((b) => {
      b.style.maxWidth = `${max}px`;
      if (native) return;
      const cs = getComputedStyle(b);   // older browsers: measure the text in the box's own font
      ctx = ctx || document.createElement("canvas").getContext("2d");
      ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      b.style.width = `${Math.min(max, Math.ceil(ctx.measureText(b.value || b.placeholder).width + parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight) + 4))}px`;
    });
    rr.nm.style.maxWidth = `${Math.max(80, max - rr.pre.offsetWidth - 24)}px`;   // prefix + name together stay within the screen
    if (onGrow) onGrow();
  };
  rr.row.addEventListener("input", size);
  size();
  return size;
}
/** The boxes of an in-place rename (pill, floating card, list). { row, pre, nm, value(), inRow(focusEvent) }:
    focus moving between the two boxes is not "leaving", so call inRow(e) in a focusout handler. */
export function renameRow(name, max = 120, cls = "") {
  const sp = splitPrefix(name), row = document.createElement("div");   // a div: the pills style every nested span
  row.className = `pfxRow renRow ren ${cls}`.trim();   // the row itself holds the inputs: a nested span would pick up the pills' span styling and stack them
  row.innerHTML = inputsHTML({ max, aria: "Rename event", preClass: "ren", nmClass: "ren" });
  const pre = row.querySelector(".pfxIn"), nm = row.querySelector(".pfxNm");
  pre.value = sp.pre; nm.value = sp.rest;
  enterJumps(pre, nm);
  return { row, pre, nm, value: () => fullName(pre, nm, max), inRow: (e) => !!e.relatedTarget && row.contains(e.relatedTarget) };
}
