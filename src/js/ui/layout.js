import { currentPlace } from "../places/places.js";
import { stickyName } from "../core/prefix.js";
import { $, $$, MAX_NAME } from "../core/constants.js";
import { mkEl } from "../core/utils.js";
import { toMin, fmtHM, fmt12 } from "../domain/time.js";
import { clockNow, shownEventsForDate } from "../schedule/day-view.js";
import { createLabel } from "../events/create-event.js";
import { nextFive } from "../windows/window-state.js";
import { toast } from "../components/toast.js";
import { state } from "../store/data.js";
import { openCalendar, closeCalendar } from "../calendar/calendar-view.js";
import { closeNotebook } from "../unscheduled/notebook.js";
import { setPanel } from "../views/settings-panel-toggle.js";
import { parseQuick } from "../domain/quick-parse.js";

/* Layout: one job per area. The bottom bar is "where am I going", the right rail is "how the clock looks" (one View popup)
   plus time tools and settings. Design and Plan live under Calendar. Also here: quick add, the now / next line and the
   grouping of the settings panel. Existing buttons are moved or clicked, never re-implemented. */
const svg = (d, s = 20) => `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const modeOn = (m) => $(`.modeBtn[data-mode="${m}"]`)?.getAttribute("aria-pressed") === "true";
const press = (sel) => { const e = $(sel); if (e) e.click(); };
const shown = (sel) => { const e = $(sel); return !!e && !e.hidden; };
function leaveWindows() { closeCalendar(); closeNotebook(); setPanel(false); ["#lwin", "#twin", "#wwin", "#pwin"].forEach((s) => { const e = $(s); if (e) e.hidden = true; }); }

function bottomBar() {
  const bar = $("#modeRail"); if (!bar) return;
  const make = (key, label, icon, run) => { const b = mkEl("button", "", svg(icon) + `<span>${label}</span>`); b.type = "button"; b.dataset.k = key; b.title = label; b.addEventListener("click", run); return b; };
  const today = $('[data-m="normal"]', bar), notes = $('[data-m="notes"]', bar);
  ["design"].forEach((m) => { const b = $(`[data-m="${m}"]`, bar); if (b) b.hidden = true; });
  const sep = $(".railSep", bar); if (sep) sep.remove();
  today.addEventListener("click", () => leaveWindows());
  const cal = make("cal", "Calendar", '<rect x="3.5" y="5" width="17" height="15" rx="3"/><path d="M8 3v4M16 3v4M3.5 10h17"/>', () => { leaveWindows(); openCalendar("calendar"); });
  const stats = make("stats", "Stats", '<path d="M4 20V10M10 20V4M16 20v-8M22 20H2"/>', () => { leaveWindows(); openCalendar("stats"); });
  today.after(cal); notes.after(stats);   // no Add button here: quick add stays on the / key
  const sync = () => {
    const page = $("#calBtn").getAttribute("aria-pressed") === "true" || modeOn("design") ? "cal" : $("#statsBtn").getAttribute("aria-pressed") === "true" ? "stats" : shown("#nbWin") ? "notes" : "now";
    const want = { cal: page === "cal", stats: page === "stats" };
    const mark = (b, on) => { if (b.getAttribute("aria-current") !== String(on)) b.setAttribute("aria-current", String(on)); };   // only on a change: this bar is observed
    [cal, stats].forEach((b) => mark(b, want[b.dataset.k])); mark(today, page === "now"); mark(notes, page === "notes");
  };
  const mo = new MutationObserver(() => queueMicrotask(sync));
  ["#calBtn", "#statsBtn", "#nbWin"].forEach((s) => { const e = $(s); if (e) mo.observe(e, { attributes: true, attributeFilter: ["hidden", "aria-pressed"] }); });
  $$(".modeBtn").forEach((b) => mo.observe(b, { attributes: true, attributeFilter: ["aria-pressed"] }));
  new MutationObserver(sync).observe(bar, { subtree: true, attributes: true, attributeFilter: ["aria-current"] });
  sync();
  // Calendar and Statistics have their own buttons below, so the rail copies go away
  const grp = $("#calBtn").parentElement; grp.classList.add("movedAway");
}

/* The old View popup is gone: its tools sit in the side column as labelled one-tap buttons (presets and the Places shortcut were dropped; places live in Settings and the Calendar sidebar). */
function viewPopup() {
  const dial = $("#dialBtn"), grp = dial && dial.parentElement; if (!grp) return;
  const place = $("#placeBtn"); if (place) { place.hidden = true; place.style.display = "none"; }
  const names = { dialBtn: "24h dial", eye: "Events", gear: "Settings" };
  [...grp.children].forEach((b) => {
    if (b.id === "placeBtn" || b.querySelector(".ctlLbl")) return;
    const t = names[b.id] || (b.classList.contains("railDraft") ? "Draw" : "");
    if (!t) return;
    b.classList.add("labeled"); b.append(mkEl("span", "ctlLbl", t));
  });
}

let qBox, qIn, qHint;
const describe = (p) => `${p.name} · ${p.time ? fmt12(toMin(p.time)) : "next 5 minutes"} · ${p.duration ? `${p.duration} min event` : "alarm"} · today`;
function openQuickBox() {
  qBox.hidden = false; qIn.value = ""; qHint.textContent = "Try: gym 6pm 1h · call Sam 14:30"; qIn.focus();
}
function quickAdd() {
  qBox = mkEl("div", "quickBox", `<input type="text" maxlength="${MAX_NAME + 30}" placeholder="Quick add: gym 6pm 1h" aria-label="Quick add" autocomplete="off"><small></small>`);
  qBox.hidden = true; document.body.append(qBox); qIn = $("input", qBox); qHint = $("small", qBox);
  qIn.addEventListener("input", () => { const p = parseQuick(qIn.value); qHint.textContent = p.name ? describe(p) : "Try: gym 6pm 1h · call Sam 14:30"; });
  qIn.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Escape") { qBox.hidden = true; return; }
    if (e.key !== "Enter") return;
    const p = parseQuick(qIn.value); if (!p.name) return;
    const l = createLabel({ name: stickyName(p.name).slice(0, MAX_NAME), time: p.time || nextFive(), alarm: !p.duration, durationMinutes: p.duration || 30, cat: "", chime: true });
    if (l) { qBox.hidden = true; toast(`Added: ${describe({ ...p, name: l.name })}`); }
  });
  document.addEventListener("pointerdown", (e) => { if (!qBox.hidden && !qBox.contains(e.target) && !e.target.closest(".railAdd")) qBox.hidden = true; }, true);
  document.addEventListener("keydown", (e) => {
    const typing = e.target.closest && e.target.closest("input, textarea, select, [contenteditable]");
    const hot = (e.key.toLowerCase() === "k" && (e.ctrlKey || e.metaKey)) || (e.key === "/" && !typing && !e.ctrlKey && !e.metaKey && state.display.shortcuts);
    if (hot) { e.preventDefault(); e.stopPropagation(); openQuickBox(); }
  }, true);
}

/* the same icons as the Event / Place switch */
const SVG = (d) => `<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const TAG_ICON = { Now: SVG('<rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M8 3v4M16 3v4M3.5 10h17M12 13.5v4M10 15.5h4"/>'), Here: SVG('<path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.6"/>') };
function nowNext() {
  const readout = $("#ctlNow") || $("#readout"); if (!readout) return;
  const line = mkEl("div", "nowNext"); line.hidden = true; readout.append(line);
  const span = (m) => (m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m} min`);
  const tick = () => {
    const n = clockNow(), m = n.getHours() * 60 + n.getMinutes();
    const list = shownEventsForDate(n).filter((l) => !l.allDay).map((l) => ({ l, from: toMin(l.time) })).sort((a, b) => a.from - b.from);
    const cur = list.find((x) => !x.l.alarm && x.from <= m && m < x.from + (x.l.durationMinutes || 0));
    const nxt = list.find((x) => x.from > m);
    const pl = state.display.showPlaces === false ? null : currentPlace(n), plLen = pl ? ((pl.end - pl.start) % 1440 + 1440) % 1440 || 1440 : 0;
    const rows = [pl && ["Here", pl.name || "Place", `${span(plLen - (((m - pl.start) % 1440) + 1440) % 1440)} left`, pl.color], cur && ["Now", cur.l.name || "Event", `${span(cur.from + cur.l.durationMinutes - m)} left`], nxt && ["Next", nxt.l.name || "Event", `in ${span(nxt.from - m)}`]].filter(Boolean);   // the place always on top, events below
    const key = JSON.stringify(rows);
    if (line.dataset.key !== key) {   // one tidy row each: label, event name, time
      line.dataset.key = key;
      line.replaceChildren(...rows.map(([tag, name, when, color]) => { const row = mkEl("div", "nnRow nn" + tag), title = mkEl("span", "nnName", name); if (color) row.style.setProperty("--pc", color); title.title = name; { const tg = mkEl("b", "nnTag"); if (TAG_ICON[tag]) tg.insertAdjacentHTML("beforeend", TAG_ICON[tag]); tg.append(tag); row.append(tg); } row.append(title, mkEl("span", "nnWhen", when)); return row; }));
    }
    line.hidden = !rows.length;
  };
  tick(); setInterval(tick, 5000);
}

function groupSettings() {
  const main = $("#setMain"); if (!main) return;
  const q = (s) => $(s, main);
  const simple = q(":scope > .row.top"), size = q(".sizeRow"), launch = q(".launch");
  const secs = Object.fromEntries(["secDisplay", "secEvents", "secPlaces", "secSound", "secTimer", "secLoose", "secGeneral", "secData"].map((id) => [id, $("#" + id)]));
  if (!launch || Object.values(secs).some((s) => !s)) return;
  const old = [...main.children];
  const title = (t) => mkEl("p", "pLabel", t);
  const list = (...ids) => { const d = mkEl("div", "secList"); d.append(...ids.map((i) => secs[i])); return d; };
  const next = [simple, size, title("Open"), launch, title("Appearance"), list("secDisplay", "secEvents", "secPlaces"), title("Alerts and timers"), list("secSound", "secTimer"), title("Behavior"), list("secLoose", "secGeneral"), title("Sync and data"), list("secData")].filter(Boolean);
  main.append(...next);
  old.forEach((e) => { if (!next.includes(e) && (e.matches(".pLabel") || (e.matches(".secList") && !e.children.length))) e.remove(); });
  const rename = (id, t) => { const b = $(`#${id} > summary b`); if (b) b.textContent = t; };
  rename("secDisplay", "Face and readouts"); rename("secEvents", "Events on the clock"); rename("secLoose", "Unscheduled"); rename("secGeneral", "Controls and device"); rename("secPlaces", "Places on the clock");
  const u = $("#openUnsched b"); if (u) u.textContent = "Unscheduled";
}

/** Start-up work of this module. main.js calls it once, after the workspace and the draft pad. */
export function init() {
  groupSettings(); viewPopup(); quickAdd(); bottomBar(); nowNext();
}
