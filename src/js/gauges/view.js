import { $ } from "../core/constants.js";
import { GAUGE_DOMAIN_IDS } from "../state/schema.js";
import { save } from "../sync/persistence.js";
import { f2 } from "../dial/face.js";
import { compactQuery, layoutLabels } from "../dial/leader-lines.js";
import {
  GAUGE_CX, GAUGE_R, GAUGE_CY, gaugeCat, gaugeLow, gaugeTrend, levelWord, domainName, levelSpoken, joinNames,
  gaugeStale, gaugeNodes, gaugeGrid, gaugeTitle, gaugeMini, gaugeNote, gaugeOpen, gaugesEl, gaugeToggle,
} from "./model.js";
import { closeGaugePop } from "./editor.js";
import { gDrag } from "./gestures.js";
import { state } from "../store/data.js";

function buildGauge(g) {
  const el = document.createElement("button");
  el.type = "button"; el.className = "gauge"; el.dataset.cat = g.cat;
  const ticks = [0, 25, 50, 75, 100].map((v) => {
    const a = Math.PI * (1 - v / 100), [c, sn] = [Math.cos(a), Math.sin(a)];
    return `<line x1="${f2(GAUGE_CX + (GAUGE_R - 9) * c)}" y1="${f2(GAUGE_CY - (GAUGE_R - 9) * sn)}" x2="${f2(GAUGE_CX + (GAUGE_R - 13) * c)}" y2="${f2(GAUGE_CY - (GAUGE_R - 13) * sn)}"/>`;
  }).join("");
  const d = `M${GAUGE_CX - GAUGE_R} ${GAUGE_CY}A${GAUGE_R} ${GAUGE_R} 0 0 1 ${GAUGE_CX + GAUGE_R} ${GAUGE_CY}`;
  el.innerHTML = `<svg viewBox="0 0 120 74" aria-hidden="true"><path class="gTrack" d="${d}" pathLength="100"/><path class="gGood" d="${d}" pathLength="100"/><g class="gTicks">${ticks}</g>` +
    `<path class="gFill" d="${d}" pathLength="100"/><path class="gOver" d="${d}" pathLength="100"/>` +
    `<g class="gTarget"><line x1="${GAUGE_CX - GAUGE_R - 8}" y1="${GAUGE_CY}" x2="${GAUGE_CX - GAUGE_R + 8}" y2="${GAUGE_CY}"/></g>` +
    `<g class="gKnob"><circle cx="${GAUGE_CX - GAUGE_R}" cy="${GAUGE_CY}" r="3.7"/></g>` +
    `<text class="gVal" x="${GAUGE_CX}" y="${GAUGE_CY - 2}" text-anchor="middle"><tspan class="gNum"></tspan></text></svg>` +
    '<span class="gName"><i class="gLow"></i><span></span><i class="gTrend"></i><i class="gFocus" title="A design problem you want to tackle"></i></span>';
  return el;
}
export function paintGauge(el, g) {
  const k = gaugeCat(g), v = g.value, low = gaugeLow(g), tr = gaugeTrend(g);
  el.style.setProperty("--c", k.color);
  el.style.setProperty("--v", v);
  // arc: the category color up to "enough"; whatever goes beyond it is a lighter shade. A thin white notch marks "enough".
  const base = Math.min(v, g.target), extra = Math.max(0, v - g.target);
  $(".gFill", el).style.strokeDasharray = `${base} 100`;
  $(".gFill", el).style.opacity = base > 0 ? "1" : "0";
  const gOver = $(".gOver", el);   // only the stretch beyond "enough" is drawn in the lighter shade
  gOver.style.strokeDasharray = `${extra} 100`;
  gOver.style.strokeDashoffset = `${-g.target}`;
  gOver.style.opacity = extra > 0 ? "1" : "0";
  $(".gKnob", el).style.transform = `rotate(${v * 1.8}deg)`;
  $(".gTarget", el).style.transform = `rotate(${g.target * 1.8}deg)`;
  $(".gTarget", el).style.opacity = g.target > 0 && g.target < 100 ? "1" : "0.55";
  const word = levelWord(v), num = $(".gNum", el);
  num.textContent = word;
  $(".gVal", el).style.fontSize = word.length > 1 ? "19px" : "27px";
  $(".gName span", el).textContent = k.name;
  const trend = $(".gTrend", el);
  trend.textContent = tr > 0 ? "▲" : tr < 0 ? "▼" : "";
  trend.className = `gTrend${tr > 0 ? " up" : tr < 0 ? " down" : ""}`;
  trend.title = tr ? `${tr > 0 ? "Higher" : "Lower"} than at your previous check` : "";
  $(".gFocus", el).style.display = g.tackle ? "block" : "none";
  el.classList.toggle("low", low);
  const area = domainName(g.domain);
  el.setAttribute("aria-label", `${k.name}${area.toLowerCase() === k.name.toLowerCase() || g.domain === "other" ? "" : ` (${area})`}: ${levelSpoken(v)}${low ? ", below your enough line" : ""}. Drag the dark ball to change it and the light ball for what is enough, or press enter for more.`);
}

// one line under the gauges: red lights first, then lopsidedness, then "time to re-check"
function dashboardNote(list) {
  const nm = (g) => gaugeCat(g).name;
  if (!list.length) return null;
  const red = list.filter(gaugeLow);
  if (red.length) return { tone: "warn", text: `Below your “enough” line: ${joinNames(red.map(nm))}.` };
  if (list.length > 1) {
    const sorted = [...list].sort((a, b) => b.value - a.value), hi = sorted[0], lo = sorted[sorted.length - 1];
    if (hi.value - lo.value >= 50) return { tone: "info", text: `${nm(hi)} is far fuller than ${nm(lo)}. Perfect balance isn’t the goal, but a gap this big is worth a look.` };
  }
  const stale = list.filter(gaugeStale);
  if (stale.length) return { tone: "info", text: `It’s been a while since you checked ${joinNames(stale.map(nm))}. Take a fresh look.` };
  return { tone: "ok", text: "Every gauge is at or above your “enough” line." };
}
export function renderGauges() {
  const list = state.gauges.filter((g) => gaugeCat(g));
  if (list.length !== state.gauges.length) state.gauges = list;
  const keep = new Set(list.map((g) => g.cat));
  for (const [cat, el] of gaugeNodes) if (!keep.has(cat)) { el.remove(); gaugeNodes.delete(cat); }
  // health sits at the base of the book's diagram, then work, play, love, then your own areas
  const ordered = [...list].sort((a, b) => GAUGE_DOMAIN_IDS.indexOf(a.domain) - GAUGE_DOMAIN_IDS.indexOf(b.domain));
  ordered.forEach((g, i) => {
    let el = gaugeNodes.get(g.cat);
    if (!el) { el = buildGauge(g); gaugeNodes.set(g.cat, el); }
    paintGauge(el, g);
    if (gaugeGrid.children[i] !== el) gaugeGrid.insertBefore(el, gaugeGrid.children[i] || null);
  });
  gaugeGrid.classList.toggle("empty", !list.length);
  gaugeTitle.textContent = list.length ? "Dashboard" : "No gauges yet";
  // while the dashboard is folded away, four little rings still show where each area stands (and a red dot for a red light)
  gaugeMini.textContent = "";
  ordered.forEach((g) => {
    const k = gaugeCat(g), dot = document.createElement("i");
    dot.style.setProperty("--c", k.color); dot.style.setProperty("--v", g.value); dot.style.setProperty("--d", Math.min(g.value, g.target));
    dot.title = `${k.name}: ${levelSpoken(g.value)}${gaugeLow(g) ? " (below your enough line)" : ""}`;
    gaugeMini.append(dot);
  });
  gaugeMini.setAttribute("aria-label", list.length ? `Dashboard: ${list.map((g) => `${gaugeCat(g).name} ${levelSpoken(g.value)}`).join(", ")}` : "No gauges yet");
  // the summary line can change height, which would move the dials under a finger mid-drag: update it on release
  if (!(gDrag && gDrag.on)) {
    const note = dashboardNote(list);
    gaugeNote.textContent = note ? note.text : "";
    gaugeNote.dataset.tone = note ? note.tone : "";
  }
  if (gaugeOpen && gaugeOpen.kind === "edit" && !keep.has(gaugeOpen.cat)) closeGaugePop();
  document.documentElement.style.setProperty("--gaugeH", gaugesEl.offsetHeight ? `${gaugesEl.offsetHeight}px` : "0px");
  document.documentElement.style.setProperty("--gridH", `${gaugeGrid.offsetHeight || 100}px`);
}
export function applyGaugesCollapsed() {
  const collapsed = state.display.gaugesCollapsed;
  gaugesEl.classList.toggle("collapsed", collapsed);
  gaugeToggle.setAttribute("aria-expanded", String(!collapsed));
  gaugeToggle.title = gaugeToggle.ariaLabel = collapsed ? "Show gauges" : "Hide gauges";
  gaugeToggle.setAttribute("aria-label", gaugeToggle.title);
  if (collapsed && !compactQuery.matches) closeGaugePop();   // in the menu drawer the dials are always open
  requestAnimationFrame(() => {
    document.documentElement.style.setProperty("--gaugeH", gaugesEl.offsetHeight ? `${gaugesEl.offsetHeight}px` : "0px");
    document.documentElement.style.setProperty("--gridH", `${gaugeGrid.offsetHeight || 100}px`);
    layoutLabels();
  });
}

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  gaugeMini.addEventListener("click", () => gaugeToggle.click());
  gaugeToggle.addEventListener("click", () => {
    state.display.gaugesCollapsed = !state.display.gaugesCollapsed;
    applyGaugesCollapsed();
    save();
  });
}
