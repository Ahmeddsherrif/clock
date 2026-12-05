import { toMin, fmt12 } from "../domain/time.js";
import { eventTimeText } from "../domain/events.js";
import { $ } from "../core/constants.js";
import { labelNodes, clockEl, pt, f2 } from "./face.js";
import { dialAngle } from "./angles.js";
import { renderGeom } from "./arc-geometry.js";
import { relaneLive, pastRim } from "./lanes.js";
import { morePill, applyHitW, rimOf, lineStyle, pillBounds, drawLead, layoutLabels } from "./leader-lines.js";
import { save } from "../sync/persistence.js";
import { state } from "../store/data.js";

function autoPlacePills() {
  const shown = labelNodes.filter((n) => !n.pill.hidden);
  document.body.classList.toggle("hasPills", shown.length > 0 && !state.simpleView && state.showLabels);
  morePill.hidden = true; morePill.removeAttribute("title");
  const W = clockEl.clientWidth;
  if (!W || !labelNodes.length) return;

  relaneLive();
  applyHitW();
  const items = labelNodes.map((n) => {
    const l = n.l, a = dialAngle(toMin(l.time));
    renderGeom(n);
    const [nx, ny] = pt(rimOf(n), a);
    n.node.setAttribute("cx", f2(nx)); n.node.setAttribute("cy", f2(ny));
    n.conn.style.display = n.node.style.display = "none";
    [n.conn, n.node].forEach((el) => el.classList.toggle("atIn", n.rT <= 50));
    n.endLine.classList.toggle("atOut", n.rT > 50);
    [n.conn, n.endLine].forEach((el) => lineStyle(el, toMin(l.time) >= 720));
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
    n.pill.title = `${l.name || "Event"} ${eventTimeText(l)}. Drag to move. Double-click the name to rename, or anywhere else for settings.`;
    return { n, a };
  }).filter(({ n }) => !n.pill.hidden).sort((p, q) => p.a - q.a || p.n.lane - q.n.lane);
  if (!items.length || !document.body.classList.contains("hasPills")) return;

  const rc = clockEl.getBoundingClientRect(), vb = pillBounds();
  // everything below is in pixels relative to the clock's top-left corner
  const b = { left: vb.left - rc.left, right: vb.right - rc.left, top: vb.top - rc.top, bottom: vb.bottom - rc.top };
  const mid = W / 2;
  const bandPad = labelNodes.some((n) => n.rT > 50 || (n.xrT || []).some((t) => t > 50)) ? Math.max(0, ((pastRim - 54.6) / 100) * W) : 0;   // labels keep clear of the outer band
  const clear = mid + Math.max(24, Math.min(80, W * 0.12)) + bandPad;   // no pill may come closer than this to the center
  const room = Math.min(mid - clear - b.left, b.right - mid - clear);
  const gap = 10;   // breathing room between neighbouring pills
  // lines: 0 shows whole names; a number is the last resort when even small pills cannot all fit
  const style = (cls, maxW, lines = 0) => items.forEach((item) => {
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
    item.h = pill.offsetHeight;
  });
  const place = (n, left, top) => {
    n.pill.style.left = `${(left / W) * 100}%`;
    n.pill.style.top = `${(top / W) * 100}%`;
    n.pill.style.visibility = "";
  };
  const overflow = (hiddenNodes) => {
    const count = hiddenNodes.length;
    if (!count) return;
    morePill.textContent = `+${count} more in the event list`;
    // hovering the chip names the events that did not fit
    morePill.title = hiddenNodes.map((n) => `${n.l.name || "Event"} ${fmt12(n.l.time)}`).join("\n");
    morePill.hidden = false;
    morePill.style.top = `${((b.bottom - morePill.offsetHeight) / W) * 100}%`;
  };

  /* Flexible placement. Used when the two side columns cannot hold every pill (a big dial, a narrow or upright window,
     many events): each pill goes into whatever free space is around the dial - any side, any corner - as close to its
     own time as it fits, with a leader to its time. Pills never overlap each other, the buttons or the time readout,
     and a leader never crosses another pill or another leader. A pill that really cannot fit is counted in "+N more". */
  const placeFree = () => {
    const PI = Math.PI, cx = mid, cy = mid, rim = W * 0.514;
    const R = rim + Math.max(14, Math.min(36, W * 0.05)) + bandPad;          // a pill stays at least this far from the centre
    const bl = 8 - rc.left, br = b.right, bt = b.top, bb = b.bottom;
    const blocked = [];                                             // fixed parts of the page, in clock pixels
    ["#side", "#agendaToggle", "#gauges", "#syncNowBtn"].forEach((selector) => {
      const el = $(selector), r = el && el.getBoundingClientRect();
      if (r && r.width && r.height) blocked.push({ l: r.left - rc.left - 6, t: r.top - rc.top - 6, r: r.right - rc.left + 6, b: r.bottom - rc.top + 6 });
    });
    const touches = (x, y, w, h, o, pad = 0) => x < o.r + pad && o.l < x + w + pad && y < o.b + pad && o.t < y + h + pad;
    const orient = (ax, ay, bx, by, qx, qy) => Math.sign((bx - ax) * (qy - ay) - (by - ay) * (qx - ax));
    // two events at the same time start their leaders from the same point on the rim: that is not a crossing
    const sameStart = (p, q) => Math.abs(p[0] - q[0]) < 0.5 && Math.abs(p[1] - q[1]) < 0.5;
    const segsCross = (p, q) => !sameStart(p, q) && orient(p[0], p[1], p[2], p[3], q[0], q[1]) !== orient(p[0], p[1], p[2], p[3], q[2], q[3]) &&
      orient(q[0], q[1], q[2], q[3], p[0], p[1]) !== orient(q[0], q[1], q[2], q[3], p[2], p[3]);
    const segHitsRect = (s, o) => {
      const x = o.l, y = o.t, w = o.r - o.l, h = o.b - o.t;
      if (s[0] >= x && s[0] <= x + w && s[1] >= y && s[1] <= y + h) return true;
      return [[x, y, x + w, y], [x + w, y, x + w, y + h], [x, y + h, x + w, y + h], [x, y, x, y + h]].some((e) => segsCross(s, e));
    };
    const room2 = Math.max(60, br - bl);
    const tries = [["", 210, 3], ["compact", 190, 2], ["compact", 160, 1], ["compact", 130, 1]];
    let result = null;
    for (let level = 0; level < tries.length; level++) {
      const [cls, maxW, lines] = tries[level];
      style(cls, Math.min(room2 * 0.7, maxW), lines);
      const boxes = [], leaders = [], found = [], failed = [];
      for (const item of items) {
        const w = item.n.pill.offsetWidth, h = item.h, a = item.a;
        const ar = (a * PI) / 180;
        const rr = (rimOf(item.n) / 100) * W;
        const ax = cx + Math.sin(ar) * rr, ay = cy - Math.cos(ar) * rr;   // where its time sits on the rim
        let best = null;
        for (let da = 0; da <= 180; da += 4) {
          for (const sign of da ? [1, -1] : [1]) {
            const rad = ((a + da * sign) * PI) / 180, ux = Math.sin(rad), uy = -Math.cos(rad);
            for (let t = 0; t <= 150; t += 10) {
              const cost = da * 3 + t;
              if (best && cost >= best.cost) break;
              const x = Math.round(cx + ux * (R + t) - w / 2 + (ux * w) / 2), y = Math.round(cy + uy * (R + t) - h / 2 + (uy * h) / 2);
              if (x < bl || x + w > br || y < bt || y + h > bb) continue;
              const dx = Math.max(x - cx, 0, cx - (x + w)), dy = Math.max(y - cy, 0, cy - (y + h));
              if (Math.hypot(dx, dy) < R) continue;                      // never onto the dial
              if (blocked.some((o) => touches(x, y, w, h, o))) continue;
              if (boxes.some((o) => touches(x, y, w, h, o, gap))) continue;
              const rect = { l: x, t: y, r: x + w, b: y + h };
              const ex = Math.max(x, Math.min(x + w, ax)), ey = Math.max(y, Math.min(y + h, ay));
              const seg = [ax, ay, ex, ey];
              if (leaders.some((s) => segsCross(seg, s) || segHitsRect(s, rect))) continue;
              if (boxes.some((o) => segHitsRect(seg, o))) continue;
              best = { cost, x, y, ex, ey, seg, rect };
              break;                                                     // a larger t only costs more
            }
          }
        }
        if (best) { boxes.push(best.rect); leaders.push(best.seg); found.push({ item, ...best }); } else failed.push(item);
      }
      result = { found, failed };
      if (!failed.length) break;
    }
    result.failed.forEach(({ n }) => { n.pill.style.visibility = "hidden"; });
    result.found.forEach(({ item, x, y, ex, ey }) => {
      place(item.n, x, y);
      item.n.lead = { px: (ex / W) * 100, py: (ey / W) * 100 };
      item.n.conn.style.display = item.n.node.style.display = "";
      drawLead(item.n);
    });
    overflow(result.failed.map(({ n }) => n));
  };

  if (room >= 84) {
    // the left column starts under the corner time whenever its widest pill would reach it
    let leftTop = b.top;
    const height = (column) => b.bottom - (column === left ? leftTop : b.top);
    const used = (column) => column.reduce((sum, item) => sum + item.h + gap, -gap);
    const base = room < 150 ? "stack" : "";
    // [style, widest pill, most lines]: long names wrap into narrow blocks; crowding shortens them
    const levels = [[base, 150, 6], ["compact", 150, 6], ["compact", 170, 3], ["compact", 200, 2], ["compact", 220, 1]];
    let right, left;
    for (const [cls, maxW, lines] of levels) {
      style(cls, Math.min(room, maxW), lines);
      right = items.filter((p) => p.a < 180);                  // top to bottom
      left = items.filter((p) => p.a >= 180).reverse();        // top to bottom
      const widest = Math.max(0, ...items.map((p) => p.n.pill.offsetWidth));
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
    if (used(right) > height(right) || used(left) > height(left)) { placeFree(); return; }
    const hidden = [];
    [[right, 1], [left, -1]].forEach(([column, side]) => {
      const columnTop = column === left ? leftTop : b.top;
      while (column.length && used(column) > height(column)) { const gone = column.pop(); gone.n.pill.style.visibility = "hidden"; hidden.push(gone.n); }
      const tops = column.map(({ a, h }) => mid - clear * Math.cos((a * Math.PI) / 180) - h / 2);
      for (let i = 0; i < tops.length; i++) tops[i] = Math.max(tops[i], i ? tops[i - 1] + column[i - 1].h + gap : columnTop);
      for (let i = tops.length - 1; i >= 0; i--) {
        tops[i] = Math.min(tops[i], (i < tops.length - 1 ? tops[i + 1] - gap : b.bottom) - column[i].h);
      }
      column.forEach(({ n, a, h }, i) => {
        const top = tops[i];
        const dy = Math.max(0, top - mid, mid - top - h);             // vertical distance from the center
        const dx = Math.max(12, Math.sqrt(Math.max(0, clear * clear - dy * dy)));
        const x = side > 0 ? mid + dx : mid - dx - n.pill.offsetWidth;
        place(n, x, top);
        const edge = side > 0 ? mid + dx : mid - dx;
        n.lead = { px: (edge / W) * 100, py: ((top + h / 2) / W) * 100 };
        n.conn.style.display = n.node.style.display = "";
        drawLead(n);
      });
    });
    overflow(hidden);
    return;
  }

  // little room beside the dial (narrow, upright or a big clock): pills go wherever there is free space around it
  placeFree();
}
/* A new size asks for a new layout. While the size is moving (a zoom glide, a slider drag) the pills simply scale with the clock
   and are laid out again at most every 120 ms, and once more when it stops: the layout is the costly part with many events. */
/* ---- pills the user dragged to a spot of their own (percent of the clock width, by event id) ----
   They live in the saved settings (state.display.pillPos), so they are backed up, restored and synced like everything else. */
const POS_KEY = "clock.pillPos.v1";   // an earlier version kept them here: moved into the settings once, then removed
const posMap = () => state.display.pillPos || (state.display.pillPos = {});
export const hasPillPos = () => Object.keys(posMap()).length > 0;
export const setPillPos = (id, pos) => { posMap()[id] = pos; };
export function savePillPos() { save(); }
export function migratePillPos() {
  try {
    const old = JSON.parse(localStorage.getItem(POS_KEY) || "null");
    if (old && typeof old === "object") {
      Object.entries(old).forEach(([id, v]) => { if (v && isFinite(v.x) && isFinite(v.y) && !posMap()[id]) posMap()[id] = { x: +v.x, y: +v.y }; });
      localStorage.removeItem(POS_KEY); save();
    }
  } catch {}
}
// put a dragged pill where the user left it and run its leader to the pill's nearest edge
export function applyPillPos(n) {
  const p = posMap()[n.l.id], W = clockEl.clientWidth;
  if (!p || !W || n.pill.hidden) return false;
  const w = n.pill.offsetWidth, h = n.pill.offsetHeight, x = (p.x / 100) * W, y = (p.y / 100) * W;
  n.pill.style.left = `${p.x}%`; n.pill.style.top = `${p.y}%`; n.pill.style.visibility = "";
  const a = (dialAngle(toMin(n.l.time)) * Math.PI) / 180, rr = (rimOf(n) / 100) * W;
  const ax = W / 2 + Math.sin(a) * rr, ay = W / 2 - Math.cos(a) * rr;
  n.lead = { px: (Math.max(x, Math.min(x + w, ax)) / W) * 100, py: (Math.max(y, Math.min(y + h, ay)) / W) * 100 };
  n.conn.style.display = n.node.style.display = "";
  drawLead(n);
  return true;
}
export function placePills() {
  autoPlacePills();
  if (hasPillPos() && document.body.classList.contains("hasPills")) labelNodes.forEach(applyPillPos);
}
export function resetPillPos() { state.display.pillPos = {}; savePillPos(); layoutLabels(); }

export let layoutHold = false, layoutTimer = 0;
const relayout = () => {
  if (!layoutHold && !document.body.classList.contains("sizing")) return layoutLabels();
  if (!layoutTimer) layoutTimer = setTimeout(() => { layoutTimer = 0; layoutLabels(); }, 120);
};
export function setLayoutHold(value) { return (layoutHold = value); }

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  new ResizeObserver(relayout).observe(clockEl);
  migratePillPos();
  const rb = $("#pillReset");
  if (rb) { rb.addEventListener("click", resetPillPos); }
  addEventListener("resize", () => requestAnimationFrame(layoutLabels));
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(layoutLabels);
}
