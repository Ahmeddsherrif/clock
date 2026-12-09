import { toMin, fmt12 } from "../domain/time.js";
import { eventTimeText } from "../domain/events.js";
import { $ } from "../core/constants.js";
import { labelNodes, clockEl, placeLabelItems, layoutFlag, f2 } from "./face.js";
import { dialAngle } from "./angles.js";
import { renderGeom } from "./arc-geometry.js";
import { relaneLive, pastRim } from "./lanes.js";
import { morePill, applyHitW, lineStyle, pillBounds, drawLead, layoutLabels } from "./leader-lines.js";
import { state } from "../store/data.js";

const openGroups = new Set();   // groups of close alarms the user opened (this session)
// three or more alarms within 10 minutes of the first share one label with a "+N" button
function groupAlarms(list) {
  const alarms = list.filter(({ n }) => n.l.alarm ).sort((p, q) => toMin(p.n.l.time) - toMin(q.n.l.time));
  const hide = new Set();
  for (let i = 0; i < alarms.length;) {
    let j = i + 1;
    while (j < alarms.length && toMin(alarms[j].n.l.time) - toMin(alarms[i].n.l.time) <= 10) j++;
    if (j - i >= 3) {
      const group = alarms.slice(i, j), lead = group[0].n, key = group.map((x) => x.n.l.id).join(), open = openGroups.has(key);
      const b = document.createElement("button");
      b.type = "button"; b.className = "grp"; b.textContent = open ? "\u2212" : `+${group.length - 1}`;
      b.title = open ? "Group these alarms" : group.slice(1).map(({ n }) => `${n.l.name || "Event"} ${fmt12(n.l.time)}`).join("\n");
      ["pointerdown", "pointerup", "dblclick"].forEach((t) => b.addEventListener(t, (e) => e.stopPropagation()));
      b.addEventListener("click", (e) => { e.stopPropagation(); if (open) openGroups.delete(key); else openGroups.add(key); layoutLabels(); });
      lead.pill.append(b);
      if (!open) group.slice(1).forEach(({ n }) => { n.pill.style.visibility = "hidden"; hide.add(n); });
      i = j;
    } else i++;
  }
  return list.filter(({ n }) => !hide.has(n));
}

export function placePills() {
  layoutFlag.busy = true;
  try { placePillsInner(); } finally { layoutFlag.busy = false; }
}
function placePillsInner() {
  const shown = labelNodes.filter((n) => !n.pill.hidden);
  document.body.classList.toggle("hasPills", shown.length > 0 && !state.simpleView && state.showLabels);
  morePill.hidden = true; morePill.removeAttribute("title");
  const W = clockEl.clientWidth;
  if (!W || (!labelNodes.length && !placeLabelItems.length)) return;

  relaneLive();
  applyHitW();
  labelNodes.forEach((n) => n.pill.querySelectorAll(".grp").forEach((x) => x.remove()));
  let all = labelNodes.map((n) => {
    const l = n.l, a = dialAngle(toMin(l.time));
    renderGeom(n);
    n.conn.style.display = n.node.style.display = "none";
    lineStyle(n.conn, toMin(l.time) >= 720);
    {
      const [tt, pp] = fmt12(l.time).split(" ");
      const sm = n.pill.children[1];
      sm.textContent = tt;
      const chip = document.createElement("em");
      chip.className = "ap " + pp.toLowerCase();
      chip.textContent = pp;
      sm.append(chip);
      lineStyle(n.pill, pp === "PM");
    }
    n.pill.setAttribute("aria-valuetext", `${l.name} at ${eventTimeText(l)}`);
    n.pill.title = `${l.name || "Event"} ${eventTimeText(l)}. Drag it round the clock to change the time. Double-click the name to rename, or anywhere else for settings.`;
    return { n, a };
  }).filter(({ n }) => !n.pill.hidden && !n.pill.querySelector(".renRow, .ren")).sort((p, q) => p.a - q.a || p.n.lane - q.n.lane);
  all = document.body.classList.contains("hasPills") ? groupAlarms(all) : [];
  // place pills join the event pills: one set of columns, so each moves for the others
  const U = 100 / W;   // pixels to dial units
  const placeItems = placeLabelItems.filter((x) => x.lbl.isConnected).map((x) => { x.lbl.style.display = x.lead.style.display = ""; return { n: { pl: x }, pl: x, a: x.a, h: x.H / U, w: x.w / U }; });
  const items = all.concat(placeItems).sort((p, q) => p.a - q.a || (p.n.lane || 0) - (q.n.lane || 0));
  if (!items.length) return;

  const rc = clockEl.getBoundingClientRect(), vb = pillBounds();
  // everything below is in pixels relative to the clock's top-left corner
  const b = { left: vb.left - rc.left, right: vb.right - rc.left, top: vb.top - rc.top, bottom: vb.bottom - rc.top };
  const mid = W / 2;
  const bandPad = labelNodes.some((n) => n.rT > 50 || (n.xrT || []).some((t) => t > 50)) ? Math.max(0, ((pastRim - 54.6) / 100) * W) : 0;   // labels keep clear of the outer band
  const clear = mid + Math.max(24, Math.min(80, W * 0.12)) + bandPad;   // no pill may come closer than this to the center
  const room = Math.min(mid - clear - b.left, b.right - mid - clear);
  const gap = 16;   // breathing room between neighbouring pills
  // lines: 0 shows whole names; a number is the last resort when even small pills cannot all fit
  const style = (cls, maxW, lines = 0, list = items.filter((i) => !i.pl)) => list.forEach((item) => {
    const pill = item.n.pill, name = $("span", pill);
    pill.classList.remove("stack", "compact", "multi", "clamp", "oneline");
    if (cls) pill.classList.add(...cls.split(" "));
    if (lines) { pill.classList.add("clamp"); pill.style.setProperty("--lines", lines); }
    if (lines === 1) pill.classList.add("oneline");          // one line shows as many letters as fit
    pill.style.maxWidth = `${Math.floor(maxW)}px`;
    const wraps = () => name.offsetHeight > parseFloat(getComputedStyle(pill).lineHeight) * 1.5;
    if (wraps()) {
      pill.classList.add("multi");
      if (!pill.classList.contains("compact")) pill.classList.add("stack");   // time goes under a long name
    }
    // same steps as the calendar's events: the chip's icon goes first, then the whole chip, never a broken chip
    // (judged by the room the label is given, so a short name in a roomy label keeps its chip)
    if (maxW <= 100) pill.dataset.ap = "none"; else if (maxW <= 150) pill.dataset.ap = "text"; else pill.removeAttribute("data-ap");
    // a tag like [Work] is never cut short while something else can give way: the pill's icon goes first, so the name keeps the room
    pill.classList.remove("noIcon");
    const clipped = () => [...pill.querySelectorAll(".evPrefix")].some((e) => e.scrollWidth > e.clientWidth + 1);
    if (clipped()) { pill.classList.add("noIcon"); if (wraps()) { pill.classList.add("multi"); if (!pill.classList.contains("compact")) pill.classList.add("stack"); } }
    item.h = pill.offsetHeight;
  });
  const place = (n, left, top) => {
    n.pill.style.left = `${(left / W) * 100}%`;
    n.pill.style.top = `${(top / W) * 100}%`;
    n.pill.style.visibility = "";
  };
  if (!items.length) return;
  const overflow = (hiddenNodes) => {
    const count = hiddenNodes.length;
    if (!count) return;
    morePill.textContent = `+${count} more in the event list`;
    // hovering the chip names the events that did not fit
    morePill.title = hiddenNodes.map((n) => `${n.l.name || "Event"} ${fmt12(n.l.time)}`).join("\n");
    morePill.hidden = false;
    morePill.style.top = `${((b.bottom - morePill.offsetHeight) / W) * 100}%`;
  };

  {
    // the left column starts under the corner time whenever its widest pill would reach it
    let leftTop = b.top;
    const height = (column) => b.bottom - (column === left ? leftTop : b.top);
    const used = (column) => column.reduce((sum, item) => sum + item.h + gap, -gap);
    const room1 = Math.max(room, 90), base = room1 < 150 ? "stack" : "";   // a little tight: time under the name
    // [style, widest pill, most lines]: long names wrap into narrow blocks; crowding shortens them
    // pillars take all the width the side offers (capped so they stay tidy), then shed lines if still crowded
    const wide = Math.min(room1, Math.max(170, W * 0.5));
    const levels = [[base, wide, 8], ["compact", wide, 6], ["compact", wide, 4], ["compact", wide, 3], ["compact", wide, 2], ["compact", wide, 1]];
    let right, left;
    for (const [cls, maxW, lines] of levels) {
      style(cls, Math.min(room1, maxW), lines);
      right = items.filter((p) => p.a < 180);                  // top to bottom
      left = items.filter((p) => p.a >= 180).reverse();        // top to bottom
      const widest = Math.max(0, ...items.map((p) => (p.pl ? p.w : p.n.pill.offsetWidth)));
      const underCorner = vb.corner && mid - clear - widest < vb.corner.right - rc.left + gap;
      leftTop = underCorner ? Math.max(b.top, vb.corner.bottom - rc.top + gap) : b.top;
      // a full column hands pills nearest 12 or 6 o'clock to the other side
      const rebalance = (from, to) => {
        while (from.length > 1 && used(from) > height(from)) {
          const first = from[0], last = from[from.length - 1];
          const top = Math.abs(Math.sin((first.a * Math.PI) / 180)) <= Math.abs(Math.sin((last.a * Math.PI) / 180));
          if (used(to) + gap + (top ? first : last).h > height(to)) break;
          if (top) to.unshift(from.shift()); else to.push(from.pop());
        }
      };
      rebalance(right, left); rebalance(left, right);
      if (used(right) <= height(right) && used(left) <= height(left)) break;
    }
    const hidden = [];
    [[right, 1], [left, -1]].forEach(([column, side]) => {
      const columnTop = column === left ? leftTop : b.top;
      while (column.length && used(column) > height(column)) { const gone = column.pop(); if (gone.pl) { gone.pl.lbl.style.display = gone.pl.lead.style.display = "none"; continue; } gone.n.pill.style.visibility = "hidden"; hidden.push(gone.n); }
      // each pill sits as near its time as the column allows, so it follows its arc when the time changes;
      // (on the left side the dial runs upwards, so there the later events are higher: each pill stays beside its own arc)
      const tops = column.map(({ a, h }) => mid - clear * Math.cos((a * Math.PI) / 180) - h / 2);
      for (let i = 0; i < tops.length; i++) tops[i] = Math.max(tops[i], i ? tops[i - 1] + column[i - 1].h + gap : columnTop);
      for (let i = tops.length - 1; i >= 0; i--) {
        tops[i] = Math.min(tops[i], (i < tops.length - 1 ? tops[i + 1] - gap : b.bottom) - column[i].h);
      }
      column.forEach((item, i) => {
        const { n, h } = item, top = tops[i];
        const dy = Math.max(0, top - mid, mid - top - h);             // vertical distance from the center
        const dx = Math.max(12, Math.sqrt(Math.max(0, clear * clear - dy * dy)));
        const edge = side > 0 ? mid + dx : mid - dx;
        if (item.pl) {   // a place pill: moved into its slot, its line runs from the band to the pill's edge
          const x = side > 0 ? edge : edge - item.w;
          item.pl.lbl.setAttribute("transform", `translate(${f2((x + item.w / 2) * U)} ${f2((top + h / 2) * U)})`);
          item.pl.lead.setAttribute("x2", f2(edge * U)); item.pl.lead.setAttribute("y2", f2((top + h / 2) * U));
          return;
        }
        const x = side > 0 ? mid + dx : mid - dx - n.pill.offsetWidth;
        place(n, x, top);
        n.lead = { px: (edge / W) * 100, py: ((top + h / 2) / W) * 100 };
        n.conn.style.display = n.node.style.display = "";
        drawLead(n);
      });
    });
    overflow(hidden);
    return;
  }

}
/* A new size asks for a new layout. While the size is moving (a zoom glide, a slider drag) the pills simply scale with the clock
   and are laid out again at most every 120 ms, and once more when it stops: the layout is the costly part with many events. */
export let layoutHold = false, layoutTimer = 0;
const relayout = () => {
  if (!layoutHold && !document.body.classList.contains("sizing")) return layoutLabels();
  if (!layoutTimer) layoutTimer = setTimeout(() => { layoutTimer = 0; layoutLabels(); }, 120);
};
export function setLayoutHold(value) { return (layoutHold = value); }

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  new ResizeObserver(relayout).observe(clockEl);
  addEventListener("resize", () => requestAnimationFrame(layoutLabels));
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(layoutLabels);
}
