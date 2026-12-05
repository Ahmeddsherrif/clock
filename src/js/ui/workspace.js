import { $ } from "../core/constants.js";
import { openCalendar, closeCalendar } from "../calendar/calendar-view.js";
import { setPanel } from "../views/settings-panel-toggle.js";
import { state } from "../store/data.js";
import { openTplWin, openWeekWin, nextFive } from "../windows/window-state.js";
import { createLabel } from "../events/create-event.js";
import { mkEl } from "../core/utils.js";
import { openNotebook, closeNotebook, newNotebookPage } from "../unscheduled/notebook.js";

/* Workspace: five pages (Now / Inbox / Notes / Review / Setup) in one bar, collapsible sidebar sections, 
   a first-run tour, a reduced-motion switch and swipe-down to close a window on touch screens. */
const LS = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
const ICON = {
  now: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  plan: '<path d="M4 6h16M4 12h10M4 18h7"/><path d="M17 15v6M14 18h6"/>',
  notes: '<path d="M4 20l1-4L17 4l3 3L8 19z"/><path d="M14 7l3 3"/>',
  review: '<rect x="3.5" y="4.5" width="17" height="16" rx="3"/><path d="M8 3v4M16 3v4M3.5 10h17"/>',
  setup: '<circle cx="12" cy="12" r="3"/><path d="M12 2.8v2.6M12 18.6v2.6M2.8 12h2.6M18.6 12h2.6M5.5 5.5l1.8 1.8M16.7 16.7l1.8 1.8M5.5 18.5l1.8-1.8M16.7 7.3l1.8-1.8"/>',
};
const MODES = [["normal", "Today", "The clock, live"], ["design", "Design", "Design reusable day templates"], ["notes", "Notes", "Endless blank pen pages (N for a fresh canvas)"]];
ICON.normal = ICON.now; ICON.design = '<rect x="4" y="4" width="12.5" height="12.5" rx="3"/><path d="M8 20h8.5a3.5 3.5 0 0 0 3.5-3.5V8"/>'; ICON.inbox = '<path d="M4 6h16M4 12h10M4 18h7"/><path d="M17 15v6M14 18h6"/>'; ICON.review = '<path d="M4 20V10M10 20V4M16 20v-8M22 20H2"/>';
const WINS = ["#lwin", "#twin", "#wwin", "#pwin"];
const vis = (sel) => { const e = $(sel); return !!e && !e.hidden; };
const closeAll = (except) => {
  if (except !== "review") closeCalendar();
  if (except !== "notes") closeNotebook();
  if (except !== "setup") { setPanel(false); WINS.forEach((w) => { const e = $(w); if (e) e.hidden = true; }); }
};
const current = () => (vis("#nbWin") ? "notes" : vis("#calWin") ? "review" : ["#panel", "#lwin", "#twin", "#pwin"].some(vis) ? "setup" : "now");
const modeBtn = (m) => document.querySelector(`.modeBtn[data-mode="${m}"]`);
function go(mode) {
  closeAll(mode);
  if (mode === "notes") openNotebook();
  else if (mode === "review") openCalendar("calendar");
  else if (mode === "setup") setPanel(true);
  else { const b = modeBtn(mode); if (b && b.getAttribute("aria-pressed") !== "true") b.click(); }
  refreshRail();
}
let rail;
function refreshRail() {
  const c = current();
  const m = modeBtn("design")?.getAttribute("aria-pressed") === "true" ? "design" : "normal";
  rail.querySelectorAll("button").forEach((b) => b.setAttribute("aria-current", String(b.dataset.m === (c === "now" ? m : c))));
  document.querySelectorAll("[data-page]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.page === c)));
}

/* ---- collapsible sidebar sections (state is remembered) ---- */
const SECTIONS = ["nowGroup", "upcomingGroup", "pastGroup"];
let folded = new Set((LS.get("clock.folded") || "").split(",").filter(Boolean));
function applyFolds() {
  const list = $("#agList"); if (!list) return;
  { const n = list.querySelectorAll(".ag").length, c = $("#schedCount"); if (c) { c.textContent = String(n); c.hidden = !n; } }
  let sec = null;
  [...list.children].forEach((li) => {
    const s = SECTIONS.find((c) => li.classList.contains(c));
    if (s) { sec = s; li.classList.toggle("folded", folded.has(s)); li.setAttribute("aria-expanded", String(!folded.has(s))); li.tabIndex = 0; return; }
    li.classList.toggle("foldedRow", !!sec && folded.has(sec));
  });
  const us = $("#unsched"); if (us) us.classList.toggle("folded", folded.has("unsched"));
  const sc = $("#schedCard"); if (sc) sc.classList.toggle("folded", folded.has("sched"));
}
function toggleFold(key) { folded.has(key) ? folded.delete(key) : folded.add(key); LS.set("clock.folded", [...folded].join(",")); applyFolds(); }

const click = (sel_) => () => { const e = $(sel_); if (e) e.click(); };

/* ---- reduced motion ---- */
function toggleMotion(force) {
  const on = force !== undefined ? force : !document.documentElement.classList.contains("reduceMotion");
  document.documentElement.classList.toggle("reduceMotion", on); LS.set("clock.reduceMotion", on ? "1" : "0");
}

/* ---- first-run tour ---- */
let tourEl;
const TOUR = [
  ["Today", "The clock, the event happening now, and the next one. Nothing else gets in the way.", "normal"],
  ["Planning", "Open Calendar, then pick Templates, Week or Date under Planning.", ""],
  ["Notes", "A pen notebook like OneNote. Send a page's lines to the Inbox as cards.", "notes"],
  ["Sidebar", "Look options are under View on the right, next to timers and settings. Press / to quick add.", ""],
];
function tour(i) {
  if (!tourEl) { tourEl = mkEl("div", "tour"); tourEl.setAttribute("role", "dialog"); tourEl.setAttribute("aria-label", "Quick tour"); document.body.append(tourEl); }
  if (i >= TOUR.length) { tourEl.hidden = true; LS.set("clock.toured", "1"); return; }
  const [t, d, m] = TOUR[i]; tourEl.hidden = false;
  tourEl.innerHTML = `<div class="tourCard"><small>${i + 1} / ${TOUR.length}</small><b></b><p></p><div class="tourAct"><button type="button" class="btn" data-s="skip">Skip</button><button type="button" class="btn pri" data-s="next">${i === TOUR.length - 1 ? "Done" : "Next"}</button></div><span class="tourDots">${TOUR.map((_, j) => `<i${j === i ? ' class="on"' : ""}></i>`).join("")}</span></div>`;
  tourEl.querySelector("b").textContent = t; tourEl.querySelector("p").textContent = d;
  rail.querySelectorAll("button").forEach((b) => b.classList.toggle("tourHi", b.dataset.m === m));
  tourEl.querySelector('[data-s="next"]').addEventListener("click", () => tour(i + 1));
  tourEl.querySelector('[data-s="skip"]').addEventListener("click", () => { rail.querySelectorAll("button").forEach((b) => b.classList.remove("tourHi")); tour(99); });
  if (i === TOUR.length - 1) tourEl.querySelector('[data-s="next"]').addEventListener("click", () => rail.querySelectorAll("button").forEach((b) => b.classList.remove("tourHi")));
}

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  document.addEventListener("keydown", (e) => {   // N: straight to a fresh blank canvas with the pen
    if (e.key.toLowerCase() !== "n" || e.ctrlKey || e.metaKey || e.altKey || e.target.closest("input, textarea, select, [contenteditable]") || !state.display.shortcuts) return;
    e.preventDefault(); closeAll("notes"); newNotebookPage(); refreshRail();
  });
  if (LS.get("clock.reduceMotion") === "1") toggleMotion(true);
  rail = mkEl("nav", "modeRail"); rail.id = "modeRail"; rail.setAttribute("aria-label", "Modes");
  MODES.forEach(([m, label, hint]) => {
    const b = mkEl("button", "", `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[m]}</svg><span>${label}</span>`);
    b.type = "button"; b.dataset.m = m; b.title = hint; if (m === "notes") rail.append(mkEl("span", "railSep")); b.addEventListener("click", () => go(m)); rail.append(b);
  });
  document.body.append(rail);
  // sidebar "Pages" group: Inbox, Calendar, Statistics (Review)
  const calB = $("#calBtn"), grp = calB && calB.parentElement;
  if (grp) {
    grp.hidden = false; grp.setAttribute("aria-label", "Pages");
    calB.title = "Review: calendar (day, week, month)"; const sb = $("#statsBtn"); if (sb) sb.title = "Review: statistics, where your time goes";
    const tag = (btn, text) => { if (btn && !btn.querySelector(".ctlLbl")) { btn.classList.add("labeled"); btn.append(mkEl("span", "ctlLbl", text)); } };
    tag(calB, "Calendar"); tag(sb, "Statistics");
    // order of the capsules: Pages, Clock tools, Settings
    const icons = grp.parentElement, setGrp = gear && gear.parentElement;
    if (setGrp && setGrp !== grp) { setGrp.hidden = false; }
    grp.classList.add("pagesGroup"); icons.prepend(grp); if (setGrp) icons.prepend(setGrp);
    if (setGrp) setGrp.classList.add("settingsGroup");
  }
  const modeDock = $("#modeDock");
  if (modeDock) {   // Design: one button, in their own group under Settings (clicking the lit one goes back to today)
    modeDock.hidden = false; modeDock.classList.add("modesGroup"); modeDock.setAttribute("aria-label", "Template mode");
    modeDock.querySelectorAll('.modeBtn[data-mode="normal"]').forEach((b) => { b.hidden = true; });   // one button: Templates
    const tb = modeDock.querySelector('.modeBtn[data-mode="design"]');
    if (tb) { tb.classList.add("labeled"); tb.title = "Template mode: design reusable days (click again to leave)"; }
    const setG = gear && gear.parentElement; if (setG && setG.parentElement) setG.after(modeDock);
  }
  // keep the active mode in step with whichever window is open
  const mo = new MutationObserver(refreshRail);
  ["#nbWin", "#calWin", "#panel", "#wwin", ...WINS].forEach((s) => { const e = $(s); if (e) mo.observe(e, { attributes: true, attributeFilter: ["hidden"] }); });
  document.querySelectorAll(".modeBtn").forEach((b) => mo.observe(b, { attributes: true, attributeFilter: ["aria-pressed"] }));
  refreshRail();

  // sidebar sections
  const list = $("#agList");
  if (list) {
    new MutationObserver(applyFolds).observe(list, { childList: true });
    list.addEventListener("click", (e) => { const h = e.target.closest(SECTIONS.map((c) => "." + c).join(",")); if (h) toggleFold(SECTIONS.find((c) => h.classList.contains(c))); });
    list.addEventListener("keydown", (e) => { const h = e.target.closest(SECTIONS.map((c) => "." + c).join(",")); if (h && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); toggleFold(SECTIONS.find((c) => h.classList.contains(c))); } });
  }
  const usTitle = $("#usTitle"); if (usTitle) { usTitle.tabIndex = 0; usTitle.setAttribute("role", "button"); usTitle.style.cursor = "pointer"; usTitle.addEventListener("click", () => toggleFold("unsched")); usTitle.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggleFold("unsched"); } }); }
  const sTitle = $("#schedTitle"); if (sTitle) { sTitle.tabIndex = 0; sTitle.setAttribute("role", "button"); sTitle.style.cursor = "pointer"; sTitle.addEventListener("click", () => toggleFold("sched")); sTitle.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggleFold("sched"); } }); }

  // the event list takes whatever height the gauges leave: all of it when they are folded or hidden
  const gz = $("#gauges");
  if (gz) { const fit = () => document.documentElement.style.setProperty("--gaugesH", gz.offsetHeight ? `${gz.offsetHeight + 20}px` : "0px"); new ResizeObserver(fit).observe(gz); new MutationObserver(fit).observe(gz, { attributes: true }); fit(); }
  // Scheduled | Unscheduled menu: one list at a time (the choice is remembered)
  const body = $("#agendaBody"), tabs = $("#agTabs");
  if (body && tabs) {
    const setTab = (t) => { body.dataset.tab = t; tabs.querySelectorAll("button").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.t === t))); LS.set("clock.agTab", t); };
    tabs.addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) setTab(b.dataset.t); });
    setTab(LS.get("clock.agTab") === "unsched" ? "unsched" : "sched");
    const counts = () => { const a = $("#schedCount"), u = $("#usCount"); $("#tabSchedN").textContent = a ? a.textContent : "0"; $("#tabUnschedN").textContent = u && !u.hidden ? u.textContent : "0"; };
    ["#schedCount", "#usCount"].forEach((q) => { const e = $(q); if (e) new MutationObserver(counts).observe(e, { childList: true, characterData: true, subtree: true, attributes: true }); });
    counts();
    const ul = $("#usList"); if (ul) new MutationObserver(() => { if (ul.querySelector(".usNew")) setTab("unsched"); }).observe(ul, { childList: true });
    const ad = $("#agAdd"); if (ad) ad.addEventListener("click", () => setTab("sched"));
  }
  // the controls card (Now/Next, Filter, group-by, tabs) folds down to the tabs; the choice is remembered
  const card = $("#ctlCard"), fold = $("#ctlFold");
  if (card && fold) {
    const setFold = (f) => { card.classList.toggle("folded", f); fold.setAttribute("aria-expanded", String(!f)); const t = f ? "Show filters" : "Collapse filters"; fold.setAttribute("aria-label", t); fold.title = t; LS.set("clock.ctlFold", f ? "1" : "0"); };
    fold.addEventListener("click", () => setFold(!card.classList.contains("folded")));
    setFold(LS.get("clock.ctlFold") === "1");
  }
  applyFolds();

  // swipe down on a window's header closes it (touch)
  let y0 = null, hd = null;
  document.addEventListener("touchstart", (e) => { hd = e.target.closest(".lwHead, .stHead, .calBar"); y0 = hd && e.touches.length === 1 ? e.touches[0].clientY : null; }, { passive: true });
  document.addEventListener("touchend", (e) => {
    if (y0 == null || !hd) return;
    const dy = e.changedTouches[0].clientY - y0; y0 = null;
    if (dy > 90 && !e.target.closest("input, select, button")) { const x = hd.querySelector(".lwClose, .stX, .calClose"); if (x) x.click(); }
  }, { passive: true });

  if (!LS.get("clock.toured")) setTimeout(() => tour(0), 1200);
}
