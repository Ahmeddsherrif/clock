import { mkText } from "../core/utils.js";
import { dayKey, todayKey } from "../domain/time.js";
import { liveWanted } from "../events/live-status.js";
import { h12 } from "./calendar-model.js";
import { state } from "../store/data.js";

/* The calendar's "now": the red line, the dimming of what has passed and the glow of what is happening. It draws into the grid
   it is given and knows nothing else of the calendar: c = { win, body, busy, follow, followPause, view, page, hour, goToday } (getters). */
export function createNowLine(c) {
function tick() {   // the red "now" line, in today's column
  if (c.win().hidden || c.busy()) return;
  const now0 = new Date(), dd = state.display;
  c.body().querySelectorAll(".calEv").forEach((b) => {   // "happening now" glow follows the same settings as the clock
    const ev = state.labels.find((x) => x.id === b.dataset.id);
    b.classList.toggle("live", !!ev && !b.dataset.tail && b.dataset.day === dayKey(now0) && dd.liveArc !== false && liveWanted(ev, now0));
  });
  const col = c.body().querySelector(`.calCol[data-day="${todayKey()}"]`);
  c.body().querySelectorAll(".calNow").forEach((n) => { if (!col || n.parentNode !== col) n.remove(); });
  if (!col && c.follow() && c.view() !== "month" && c.page() === "calendar" && performance.now() >= c.followPause()) { c.goToday(); return; }   // a new day began: follow it
  pastShade();
  if (!col) return;
  if (!col.querySelector(".calNow")) { const line = mkText("div", "calNow"); line.append(mkText("span", "calNowTime", "")); col.append(line); }
  nowMove();
}
/* every second: the red line glides (seconds included, no jumps per minute) and, with Follow on, the grid scrolls to keep it in view */
/* everything already past is dimmed, like the arcs on the dial: whole earlier days, and today up to the red line */
function pastShade() {
  const n = new Date(), today = dayKey(n), px = ((n.getHours() * 60 + n.getMinutes() + n.getSeconds() / 60) / 60) * c.hour();
  c.body().querySelectorAll(".calCol").forEach((col) => {
    const k = col.dataset.day, h = k < today ? c.hour() * 24 : k === today ? px : 0;
    let sh = col.querySelector(":scope > .calPastShade");
    if (!h) { if (sh) sh.remove(); return; }
    if (!sh) { sh = mkText("div", "calPastShade"); col.append(sh); }
    sh.style.height = h + "px";
  });
}
/* the "happening now" glow belongs to the part of the event that is still ahead: an overlay clipped below the red line */
function liveGlow() {
  const nowPx = ((new Date().getHours() * 60 + new Date().getMinutes() + new Date().getSeconds() / 60) / 60) * c.hour(), keep = new Set();
  c.body().querySelectorAll(".calEv.live").forEach((b) => {
    const col = b.parentNode; if (!col || !b.dataset.id) return;
    const key = b.dataset.id; keep.add(key);
    let g = col.querySelector(`:scope > .calLiveGlow[data-for="${key}"]`);
    if (!g) { g = mkText("div", "calLiveGlow"); g.dataset.for = key; col.append(g); }
    g.style.setProperty("--c", getComputedStyle(b).getPropertyValue("--c") || "#7b9cff");
    g.style.top = b.offsetTop + "px"; g.style.left = b.offsetLeft + "px"; g.style.width = b.offsetWidth + "px"; g.style.height = b.offsetHeight + "px";
    g.style.borderRadius = getComputedStyle(b).borderRadius;
    g.style.clipPath = `inset(${Math.max(0, Math.min(b.offsetHeight, nowPx - b.offsetTop))}px -40px -40px -40px)`;
  });
  c.body().querySelectorAll(".calLiveGlow").forEach((g) => { if (!keep.has(g.dataset.for)) g.remove(); });
}
function nowMove() {
  if (c.win().hidden || c.busy()) return;
  pastShade(); liveGlow();
  const line = c.body().querySelector(".calNow"); if (!line) return;
  const n = new Date(), mins = n.getHours() * 60 + n.getMinutes() + n.getSeconds() / 60, px = (mins / 60) * c.hour();
  line.style.top = px + "px";
  const lbl = line.firstChild, t = h12(n.getHours() * 60 + n.getMinutes()); if (lbl && lbl.textContent !== t) lbl.textContent = t;
  if (!c.follow() || c.page() !== "calendar" || performance.now() < c.followPause()) return;
  const sc = c.body().querySelector(".calScroll"); if (!sc) return;
  const want = Math.max(0, Math.min(sc.scrollHeight - sc.clientHeight, px - sc.clientHeight * 0.4));
  if (Math.abs(sc.scrollTop - want) > 1.5) sc.scrollTo({ top: want, behavior: Math.abs(sc.scrollTop - want) > 200 ? "smooth" : "auto" });
}
  return { tick, nowMove, pastShade, liveGlow };
}
