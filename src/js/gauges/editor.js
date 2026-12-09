import { $$, $, isCore, blankGauge, CORE_BY_ID } from "../core/constants.js";
import { GAUGE_DOMAIN_IDS, GAUGE_DOMAINS, guessDomain } from "../state/schema.js";
import { save } from "../sync/persistence.js";
import { pushUndo } from "../components/undo-bar.js";
import { clampLeft } from "../ui/popup-position.js";
import {
  gaugePop, gaugeGrid, gaugeAdd, setGaugeOpen, gaugeCat, gaugeNodes, levelWord, weekStats, gaugeLow, agoText,
  gaugeStale, gaugeTrend, touchGauge,
} from "./model.js";
import { paintGauge, renderGauges, applyGaugesCollapsed } from "./view.js";
import { state } from "../store/data.js";

// the pop-up (editor or category picker) sits just above whatever opened it, and stays inside the screen
function placeGaugePop(anchor) {
  const r = anchor.getBoundingClientRect(), w = Math.min(300, innerWidth - 16);
  gaugePop.style.width = `${w}px`;
  gaugePop.style.left = `${clampLeft(r.left + r.width / 2 - w / 2, w)}px`;
  if (r.top < innerHeight / 2) {   // the dials sit at the top on small screens: open the pop-up below them
    const top = Math.min(innerHeight - 180, r.bottom + 10);
    gaugePop.style.top = `${top}px`; gaugePop.style.bottom = "auto";
    gaugePop.style.maxHeight = `${Math.max(180, innerHeight - top - 8)}px`;
  } else {
    const bottom = Math.max(8, innerHeight - r.top + 10);
    gaugePop.style.top = "auto"; gaugePop.style.bottom = `${bottom}px`;
    gaugePop.style.maxHeight = `${Math.max(180, innerHeight - bottom - 8)}px`;
  }
}
export function closeGaugePop() {
  if (gaugePop.hidden) return;
  gaugePop.hidden = true;
  $$(".gauge.open", gaugeGrid).forEach((x) => x.classList.remove("open"));
  gaugeAdd.setAttribute("aria-expanded", "false");
  setGaugeOpen(null);
}
export function openGaugeEditor(cat) {
  const g = state.gauges.find((x) => x.cat === cat), k = g && gaugeCat(g), el = gaugeNodes.get(cat);
  if (!g || !k || !el) return;
  closeGaugePop();
  setGaugeOpen({ kind: "edit", cat });
  el.classList.add("open");
  gaugePop.style.setProperty("--c", k.color);
  gaugePop.innerHTML = '<div class="gpHead"><i class="gpDot"></i><b></b><output class="gpOut"></output></div>' +
    '<label class="gpArea"><span>Dashboard area</span><select class="gpDomain" aria-label="Dashboard area">' +
    GAUGE_DOMAIN_IDS.map((id) => `<option value="${id}">${GAUGE_DOMAINS[id].name}</option>`).join("") + "</select></label>" +
    '<p class="gpHint"></p>' +
    '<input type="range" class="gpLevel" min="0" max="100" step="1" aria-label="How full is this area of your life" />' +
    '<div class="gpQuarters" role="group" aria-label="Quick levels"><button type="button" data-v="0">Empty</button><button type="button" data-v="25">&frac14;</button><button type="button" data-v="50">&frac12;</button><button type="button" data-v="75">&frac34;</button><button type="button" data-v="100">Full</button></div>' +
    '<div class="gpLbl"><span>What’s enough for me</span></div>' +
    '<input type="range" class="gpEnough" min="0" max="100" step="5" aria-label="The level that feels like enough" />' +
    '<p class="gpSmall">Drag the light ball on the dial (or this slider) to where it feels like enough. Fill up to it and the red light goes off.</p>' +
    '<label class="gpLbl"><span>How’s it going? A few sentences</span></label>' +
    '<textarea class="gpNoteIn" rows="3" maxlength="400" aria-label="How it is going in this area"></textarea>' +
    '<p class="gpWeek"></p>' +
    '<label class="gpCheck"><input type="checkbox" class="gpTackle" /><span>A design problem I want to tackle</span></label>' +
    '<div class="gpGravity" hidden><span class="gpQ">Can you act on it?</span><div class="gpSeg" role="group" aria-label="Is it actionable"><button type="button" data-a="yes">Yes</button><button type="button" data-a="no">No</button></div><p class="gpSmall gpGMsg"></p></div>' +
    '<div class="gpFoot"><span class="gpChecked"></span><button type="button" class="gpStill">Still right</button></div>' +
    '<div class="gpAct"><button type="button" class="btn gpRemove">Remove</button><button type="button" class="btn pri gpDone">Done</button></div>';
  $("b", gaugePop).textContent = k.name;
  if (isCore(g.cat)) $(".gpArea", gaugePop).hidden = true;   // Health / Work / Play / Love already are their own dashboard area
  const q = (s) => $(s, gaugePop);
  const level = q(".gpLevel"), enough = q(".gpEnough"), domain = q(".gpDomain"), noteIn = q(".gpNoteIn"), tackle = q(".gpTackle");
  const showLevel = () => {
    q(".gpOut").textContent = levelWord(g.value);
    level.style.setProperty("--p", `${g.value}%`);
    level.style.setProperty("--t", `${g.target}%`);
    level.style.setProperty("--d", `${Math.min(g.value, g.target)}%`);
    $$(".gpQuarters button", gaugePop).forEach((b) => b.classList.toggle("on", Number(b.dataset.v) === g.value));
  };
  const showEnough = () => { enough.style.setProperty("--p", `${g.target}%`); level.style.setProperty("--t", `${g.target}%`); level.style.setProperty("--d", `${Math.min(g.value, g.target)}%`); };
  const showDomain = () => {
    const dm = GAUGE_DOMAINS[g.domain] || GAUGE_DOMAINS.other;
    q(".gpHint").textContent = dm.hint;
    noteIn.placeholder = dm.ask;
  };
  const showWeek = () => {
    const s = weekStats(g.cat);
    q(".gpWeek").textContent = (s.n ? `There are ${k.name} events on the calendar this week.` : `Nothing in ${k.name} is on the calendar this week.`) +
      (gaugeLow(g) && s.n === 0 ? " Add an event in this category to start acting on it." : "");
  };
  const showGravity = () => {
    q(".gpGravity").hidden = !g.tackle;
    $$(".gpSeg button", gaugePop).forEach((b) => b.classList.toggle("on", b.dataset.a === g.actionable));
    q(".gpGMsg").textContent = g.actionable === "no"
      ? "That is a gravity problem: a fact of life, not something you can solve. Reframe it into something you can act on."
      : g.actionable === "yes" ? "Good. Try one small experiment, and put it on the clock as an event in this category." : "";
  };
  const showFoot = () => {
    q(".gpChecked").textContent = g.checked ? `Last checked ${agoText(g.checked)}${gaugeStale(g) ? ". Time for a fresh look." : ""}` : "Not checked yet";
    const tr = gaugeTrend(g), prev = g.history[g.history.length - 2];
    if (tr && prev) q(".gpChecked").textContent += ` · ${tr > 0 ? "▲ higher" : "▼ lower"} than ${agoText(prev.t)}`;
  };
  const setLevel = (v) => { g.value = Math.round(v); touchGauge(g); level.value = g.value; showLevel(); showFoot(); showWeek(); paintGauge(el, g); save(); };

  level.value = g.value; enough.value = g.target; domain.value = g.domain; noteIn.value = g.note; tackle.checked = g.tackle;
  showLevel(); showEnough(); showDomain(); showWeek(); showGravity(); showFoot();

  level.addEventListener("input", () => setLevel(Number(level.value)));
  $$(".gpQuarters button", gaugePop).forEach((b) => b.addEventListener("click", () => setLevel(Number(b.dataset.v))));
  enough.addEventListener("input", () => { g.target = Math.round(Number(enough.value)); showEnough(); showWeek(); paintGauge(el, g); save(); });
  domain.addEventListener("change", () => { g.domain = GAUGE_DOMAINS[domain.value] ? domain.value : "other"; showDomain(); paintGauge(el, g); save(); });
  noteIn.addEventListener("input", () => { g.note = noteIn.value.slice(0, 400); save(); });
  tackle.addEventListener("change", () => {
    g.tackle = tackle.checked;
    if (!g.tackle) g.actionable = "";
    showGravity(); paintGauge(el, g); save();
  });
  $$(".gpSeg button", gaugePop).forEach((b) => b.addEventListener("click", () => {
    g.actionable = g.actionable === b.dataset.a ? "" : b.dataset.a;
    showGravity(); save();
  }));
  q(".gpStill").addEventListener("click", () => { touchGauge(g); showFoot(); paintGauge(el, g); save(); });
  q(".gpDone").addEventListener("click", closeGaugePop);
  q(".gpRemove").addEventListener("click", () => {
    const idx = state.gauges.indexOf(g), saved = JSON.parse(JSON.stringify(g));
    state.gauges.splice(idx, 1);
    closeGaugePop(); renderGauges(); save();
    pushUndo(`Removed the ${k.name} gauge`, () => {
      if (state.gauges.some((x) => x.cat === saved.cat) || !gaugeCat(saved)) return;
      state.gauges.splice(Math.min(idx, state.gauges.length), 0, saved);
      renderGauges(); save();
    });
  });
  placeGaugePop(el);
  gaugePop.hidden = false;
  level.focus();
}
const newGauge = (k) => blankGauge(k.id, isCore(k.id) ? CORE_BY_ID[k.id].domain : guessDomain(k.name));
export function openGaugePicker() {
  closeGaugePop();
  setGaugeOpen({ kind: "add" });
  gaugeAdd.setAttribute("aria-expanded", "true");
  const free = state.categories.filter((k) => !state.gauges.some((g) => g.cat === k.id));
  gaugePop.style.setProperty("--c", "#fff");
  gaugePop.innerHTML = '<div class="gpHead"><b>Add a gauge</b></div><p class="gpSmall gpPickHint">Health, Work, Play and Love already have their gauges. Add one for another area of your life if you want it.</p><div class="gpList"></div>';
  const listEl = $(".gpList", gaugePop);
  if (!free.length) {
    const p = document.createElement("p");
    p.className = "gpNote";
    p.textContent = "Every category already has a gauge. Add a category of your own under Settings → Manage events to give it one.";
    listEl.append(p);
  }
  free.forEach((k) => {
    const b = document.createElement("button");
    b.type = "button"; b.className = "gpCat"; b.style.setProperty("--c", k.color);
    b.innerHTML = "<i></i><span></span>";
    $("span", b).textContent = k.name;
    b.addEventListener("click", () => {
      state.gauges.push(newGauge(k));
      renderGauges(); save();
      if (state.display.gaugesCollapsed) { state.display.gaugesCollapsed = false; applyGaugesCollapsed(); }
      requestAnimationFrame(() => openGaugeEditor(k.id));
    });
    listEl.append(b);
  });
  if (free.length > 1 && state.gauges.length + free.length <= 12) {
    const all = document.createElement("button");
    all.type = "button"; all.className = "gpCat gpAll";
    all.textContent = "Add all categories";
    all.addEventListener("click", () => {
      free.forEach((k) => state.gauges.push(newGauge(k)));
      closeGaugePop();
      renderGauges(); save();
      if (state.display.gaugesCollapsed) { state.display.gaugesCollapsed = false; applyGaugesCollapsed(); }
    });
    listEl.append(all);
  }
  placeGaugePop(gaugeAdd);
  gaugePop.hidden = false;
  const first = $(".gpCat", gaugePop); if (first) first.focus();
}
