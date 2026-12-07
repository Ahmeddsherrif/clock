/**
 * Habits: say what you want to do and how often ("Gym 3x a week 1h"), then do nothing more until you want to place it.
 * A window (built like the Events window, with the same categories) lists them with how much of this week's goal is still unplanned. Drag a habit onto the
 * calendar grid (any day) or onto the clock dial (today) and it becomes a real event, sized to what is left of the goal.
 * Events made this way carry `habit` (the habit's id), which is how the remaining time is counted.
 */
import { state } from "../store/data.js";
import { addEvent, dropEvent } from "../store/events.js";
import { subscribe } from "../store/bus.js";
import { save } from "../sync/persistence.js";
import { uid } from "../core/constants.js";
import { dayKey, dateFromKey, fmtHM, fmt12 } from "../domain/time.js";
import { editingTpl } from "../schedule/day-view.js";
import { catFilterEl, toggleCatVisible } from "../events/category-visibility.js";
import { handleLabelInput } from "../windows/events-window.js";
import { eventsChanged } from "../store/events.js";
import { $, $$, CAT_COLORS, isCore, EYE_ICON, EYE_OFF_ICON } from "../core/constants.js";
import { mkEl } from "../core/utils.js";
import { calendarOpen, dropTargetAt, showDropGhost, hideDropGhost, dateEvent } from "../calendar/calendar-view.js";
import { dialGeom, ZONE_OUT } from "../unscheduled/cards-model.js";
import { toast } from "../components/toast.js";
import { pushUndo } from "../components/undo-bar.js";

/* ---------------------------------- categories (the same ones events use) ---------------------------------- */
const KEYS = [
  ["c-health", /gym|workout|lift|run|jog|walk|swim|cycl|bike|yoga|stretch|sport|exercise|hike|pilates|steps|sleep|water|medit|breath|journal|gratitude|pray|mindful|therapy|relax|nap/i],
  ["c-work", /read|study|learn|course|lesson|language|vocab|class|book|podcast|code|write|project|deep work|work|build|design|plan|email|clean|tidy|budget/i],
  ["c-play", /guitar|piano|music|draw|paint|game|photo|hobby|sing|dance|film|movie|cook/i],
  ["c-love", /call|friend|family|date|partner|kids|visit|text|social|volunteer/i],
];
const guessCat = (name) => { const k = KEYS.find(([, re]) => re.test(name)); return k ? k[0] : ""; };
export const catOf = (id) => state.categories.find((k) => k.id === id);
const catName = (id) => (catOf(id) ? catOf(id).name : "No category");
export const catColor = (id) => (catOf(id) ? catOf(id).color : state.uncategorizedColor);
const ICONS = [
  [/gym|lift|workout|weights/i, "🏋️"], [/run|jog/i, "🏃"], [/walk|steps|hike/i, "🚶"], [/swim/i, "🏊"], [/cycl|bike/i, "🚴"], [/yoga|stretch|pilates/i, "🤸"],
  [/medit|mindful|breath/i, "🧘"], [/read|book/i, "📖"], [/write|journal/i, "✍️"], [/code|program/i, "💻"], [/study|learn|course|lesson|class/i, "🎓"],
  [/language|vocab/i, "🗣️"], [/guitar/i, "🎸"], [/piano|music|sing/i, "🎹"], [/draw|paint/i, "🎨"], [/sleep|nap/i, "😴"], [/water/i, "💧"],
  [/cook/i, "🍳"], [/call|friend|family/i, "📞"], [/pray/i, "🤲"], [/clean|tidy/i, "🧹"], [/podcast/i, "🎧"],
];
const guessIcon = (name) => { const h = ICONS.find(([re]) => re.test(name)); return h ? h[1] : "✨"; };

/* ---------------------------------- text → habit ---------------------------------- */
/** "Gym 3x a week 1h", "Reading 7/week 30m", "Walk daily 30 min", "Meditate once a day 10" -> { name, times, per, minutes } (null where not said) */
export function parseHabit(text) {
  let t = ` ${String(text || "")} `, minutes = null, times = null, per = null;
  t = t.replace(/(\d+(?:[.,]\d+)?)\s*(hours?|hrs?|h)\b/i, (_, n) => { minutes = Math.round(parseFloat(n.replace(",", ".")) * 60); return " "; });
  if (minutes === null) t = t.replace(/(\d+)\s*(minutes?|mins?|m)\b/i, (_, n) => { minutes = Number(n); return " "; });
  const W = { once: 1, twice: 2, thrice: 3 };
  const unit = (u) => (/^d/i.test(u) ? "day" : "week");
  t = t.replace(/\b(once|twice|thrice|\d+)\s*(?:x|×|times?)?\s*(?:a|per|\/|every|each)?\s*(day|week|wk|d|w)\b/i, (_, n, u) => { times = W[n.toLowerCase()] || Number(n); per = unit(u); return " "; });
  if (times === null) t = t.replace(/\b(daily|every\s*day|each\s*day)\b/i, () => { times = 1; per = "day"; return " "; });
  if (times === null) t = t.replace(/\b(weekly|every\s*week)\b/i, () => { times = 1; per = "week"; return " "; });
  if (minutes === null) t = t.replace(/\b(\d{1,3})\s*$/, (_, n) => { minutes = Number(n); return " "; });
  const name = t.replace(/[·,;:|•–—-]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 40);
  return { name, times, per, minutes };
}

/* ---------------------------------- numbers ---------------------------------- */
const clampN = (v, a, b, d) => { v = Math.round(Number(v)); return Number.isFinite(v) ? Math.max(a, Math.min(b, v)) : d; };
/* "3 times a week, 1 hour" = at least 1 hour on each of 3 DIFFERENT days. Extra time on one day never makes up for another day.
   A day counts once it holds `dayNeed` minutes; the week needs `needDays` such days. ("Every day" = 7 days.) */
export const needDays = (h) => (h.per === "day" ? 7 : Math.min(7, h.times));
export const dayNeed = (h) => (h.per === "day" ? h.times * h.minutes : h.minutes);
export const weekMinutes = (h) => needDays(h) * dayNeed(h);
/** `mins` = minutes on each of the 7 days. The best `needDays` days count, each capped at `dayNeed`. */
export function analyse(h, mins) {
  const need = dayNeed(h), nd = needDays(h), target = nd * need;
  const credit = mins.slice().sort((a, b) => b - a).slice(0, nd).reduce((a, m) => a + Math.min(m, need), 0), total = mins.reduce((a, m) => a + m, 0);
  const full = mins.map((m) => m >= need), qual = full.filter(Boolean).length;
  return { need, nd, target, credit, total, extra: total - credit, left: target - credit, qual, full, part: mins.map((m) => m > 0 && m < need), met: qual >= nd };
}
export const hm = (m) => { m = Math.max(0, Math.round(m)); const h = Math.floor(m / 60), r = m % 60; return h ? (r ? `${h}h ${r}m` : `${h}h`) : `${r}m`; };
export const wkStart = (d) => { const ws = Number(state.display.weekStart) || 0, x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() - ((x.getDay() - ws + 7) % 7)); return x; };
export const weekKeys = (d) => { const s = wkStart(d); return Array.from({ length: 7 }, (_, i) => dayKey(new Date(s.getFullYear(), s.getMonth(), s.getDate() + i))); };
export const placed = (h, keys) => state.labels.filter((l) => !l.tpl && l.habit === h.id && keys.includes(l.date));
export const sum = (ls) => ls.reduce((a, l) => a + (l.alarm ? 0 : l.durationMinutes || 0), 0);
/** how much is planned in a week, and what is left of the goal */
export function progress(h, ref) {
  const keys = weekKeys(ref), ls = placed(h, keys), a = analyse(h, keys.map((k) => sum(ls.filter((l) => l.date === k))));
  return { ...a, keys, ls, done: a.credit, sessions: a.qual, sessionsTarget: a.nd, days: a.full };
}
/** the block a drop on `day` creates: what that day still lacks (at most one session), or a whole extra session if the day already counts */
function blockFor(h, day) {
  const have = sum(placed(h, [day])), need = dayNeed(h), lack = need - have;
  return lack > 0 ? { len: Math.min(h.minutes, lack), lack, extra: false } : { len: h.minutes, lack, extra: true };
}


/* ---------------------------------- dragging onto the calendar / the dial ---------------------------------- */
function dialSpot(x, y) {
  const g = dialGeom(), dx = x - g.cx, dy = y - g.cy, r = Math.hypot(dx, dy) / g.W * 100;
  if (r > ZONE_OUT) return null;
  const dial24 = !!state.display.dial24, steps = dial24 ? 288 : 144, deg = ((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360, m = (Math.round((deg / 360) * steps) % steps) * 5;
  let t;
  if (dial24) t = m;
  else { const half = r >= 48.2 ? (state.display.insideHalf === "am" ? "pm" : "am") : state.display.insideHalf; t = half === "am" ? m : m + 720; }
  return { min: t };
}
function startDrag(e, h, c) {
  if (e.button > 0 || !e.isPrimary || drag || e.target.closest("button, input, select")) return;
  if (e.pointerType === "touch" && !e.target.closest(".habGrip")) return;
  drag = { h, c, x0: e.clientX, y0: e.clientY, started: false, touch: e.pointerType === "touch", ghost: null, tgt: null };
  addEventListener("pointermove", dragMove); addEventListener("pointerup", dragEnd); addEventListener("pointercancel", dragEnd); addEventListener("keydown", dragKey, true);
}
function dragMove(e) {
  const d = drag; if (!d) return;
  if (!d.started) {
    if (Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < (d.touch ? 8 : 4)) return;
    d.started = true; document.body.classList.add("habDrag"); d.c.classList.add("dragging");
    d.ghost = el("div", "habGhost"); d.ghost.style.setProperty("--g", catColor(d.h.cat)); d.ghost.innerHTML = `<span></span><b></b><small></small>`;
    d.ghost.children[0].textContent = d.h.icon; d.ghost.children[1].textContent = d.h.name; document.body.append(d.ghost);
  }
  e.preventDefault();
  d.ghost.style.left = `${e.clientX}px`; d.ghost.style.top = `${e.clientY}px`;
  hideDropGhost(); d.tgt = null;
  let note = "Drop on a day, or on the clock";
  if (calendarOpen()) {
    const t = dropTargetAt(e.clientX, e.clientY);
    if (t) { const b = blockFor(d.h, t.day); d.tgt = { kind: "cal", t }; showDropGhost(t, { name: d.h.name, est: b.len }); note = b.extra ? `${hm(b.len)} · extra: this day already counts` : `${hm(b.len)} · ${b.lack - b.len > 0 ? hm(b.lack - b.len) + " still missing that day" : "completes this day ✓"}`; }
  } else {
    const s = dialSpot(e.clientX, e.clientY);
    if (s) { const b = blockFor(d.h, dayKey()); d.tgt = { kind: "dial", s }; note = `${fmt12(s.min)} · ${hm(b.len)} today`; }
  }
  d.ghost.children[2].textContent = note; d.ghost.classList.toggle("hot", !!d.tgt);
}
function dragEnd(e) {
  const d = drag; if (!d) return;
  cleanupDrag();
  if (!d.started || e.type !== "pointerup" || !d.tgt) return;
  if (d.tgt.kind === "cal") schedule(d.h, d.tgt.t.day, d.tgt.t.minute, false); else schedule(d.h, dayKey(), d.tgt.s.min, true);
}
function dragKey(e) { if (e.key === "Escape") { e.stopPropagation(); cleanupDrag(); } }
function cleanupDrag() {
  const d = drag; drag = null;
  removeEventListener("pointermove", dragMove); removeEventListener("pointerup", dragEnd); removeEventListener("pointercancel", dragEnd); removeEventListener("keydown", dragKey, true);
  document.body.classList.remove("habDrag"); hideDropGhost();
  if (d) { if (d.ghost) d.ghost.remove(); d.c.classList.remove("dragging"); }
}
/** make the event: `day` (a key) at `min` minutes. On the dial it is today's (or the template being designed) */
function schedule(h, day, min, fromDial) {
  const cat = catOf(h.cat), b = blockFor(h, day), at = Math.max(0, Math.min(1435, min));
  const l = { id: uid(), name: h.name, time: fmtHM(at), date: day, allDay: false, alarm: false, durationMinutes: Math.max(1, b.len), durationDays: 1, color: catColor(h.cat), cat: cat ? cat.id : "", sound: "default", reminder: false, windowMin: 60, chime: false, urg: false, imp: false, tpl: fromDial ? editingTpl : "", from: "", place: "", habit: h.id };
  addEvent(l);
  if (!fromDial) dateEvent(l, day);
  pushUndo(`Scheduled: ${h.name}`, () => dropEvent(l));
  ref = dateFromKey(day);
  const pr = progress(h, dateFromKey(day)), after = b.lack - b.len;
  toast(`${h.name} · ${fmt12(at)} · ${hm(b.len)} · ${b.extra ? "extra: that day already counts" : after > 0 ? hm(after) + " still missing that day" : `day done ✓ · ${pr.sessions}/${pr.sessionsTarget} days this week`}`);
  render();
}


/* ---------------------------------- the window (the same look and parts as the Events window) ---------------------------------- */
let hwin, hwBody, hwSummary, hwOrder, hwIn, hwHint, hwSum, hwWeekEl, railBtn, launchSub, ref = new Date(), drag = null, editing = null, edit = false, addCat = null, order = "category";
const closed = new Set();
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const isOpen = () => !!hwin && !hwin.hidden;
const freqText = (h) => (h.per === "day" ? (h.times === 1 ? `every day · ${hm(h.minutes)}` : `${h.times}× every day · ${hm(h.minutes)}`) : `${Math.min(7, h.times)} day${h.times === 1 ? "" : "s"} a week · ${hm(h.minutes)} each`);
const collapseAll = () => { closed.clear(); state.categories.forEach((c) => { if (!state.habits.some((h) => h.cat === c.id)) closed.add(c.id); }); };

function addHabit(spec) {
  if (state.habits.length >= 40) return toast("40 habits is the max");
  const h = { id: uid(), name: spec.name, cat: spec.cat, icon: guessIcon(spec.name), times: clampN(spec.times, 1, spec.per === "day" ? 6 : 7, 3), per: spec.per === "day" ? "day" : "week", minutes: clampN(spec.minutes, 5, 720, 30) };
  state.habits.push(h); closed.delete(h.cat); save(); render();
  pushUndo(`Added habit: ${h.name}`, () => { state.habits = state.habits.filter((x) => x !== h); save(); render(); });
}
function removeHabit(h) {
  const i = state.habits.indexOf(h); if (i < 0) return;
  state.habits.splice(i, 1); editing = null; save(); render();
  pushUndo(`Removed habit: ${h.name}`, () => { state.habits.splice(Math.min(i, state.habits.length), 0, h); save(); render(); });
}
function preview() {
  const p = parseHabit(hwIn.value);
  if (!p.name) { hwHint.textContent = addCat !== null ? `Adding to ${catName(addCat)} · name it, how often, how long` : "Name it, how often, how long: Gym 3x a week 1h"; return null; }
  const cat = addCat !== null ? addCat : guessCat(p.name), per = p.per || "week", t = clampN(p.times || 3, 1, per === "day" ? 6 : 7, 3), m = p.minutes || 30;
  hwHint.textContent = `${guessIcon(p.name)} ${p.name} · ${per === "day" ? (t === 1 ? "every day" : t + "× every day") : t + " different day" + (t === 1 ? "" : "s") + " a week"} · ${hm(m)} each day · ${catName(cat)}`;
  return { name: p.name, times: t, per, minutes: m, cat };
}
function submit() { const s = preview(); if (!s) return hwIn.focus(); addHabit(s); hwIn.value = ""; addCat = null; preview(); hwIn.focus(); }

/* ---- drawing ---- */
function render() {
  if (!hwin) return;
  const habits = state.habits, left = habits.reduce((a, h) => { const p = progress(h, ref); return a + Math.max(0, p.left); }, 0);
  const sub = habits.length ? `${habits.length} habit${habits.length === 1 ? "" : "s"} · ${left > 0 ? hm(left) + " left to place" : "all placed ✓"}` : "No habits yet";
  if (launchSub) launchSub.textContent = sub;
  if (!isOpen()) return;
  hwSummary.textContent = habits.length ? `${sub} · drag a habit onto the calendar or the clock` : "Type one above, then drag it onto the calendar or the clock";
  hwOrder.value = order; hwOrder.disabled = edit;
  const keys = weekKeys(ref), f = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
  hwWeekEl.textContent = `${keys.includes(dayKey()) ? "This week" : "Week"} · ${f.format(dateFromKey(keys[0]))} – ${f.format(dateFromKey(keys[6]))}`;
  let done = 0, target = 0; habits.forEach((h) => { const p = progress(h, ref); done += Math.min(p.done, p.target); target += p.target; });
  const pct = target ? Math.round((done / target) * 100) : 0;
  hwSum.style.setProperty("--p", String(pct)); hwSum.querySelector(".hwRing b").textContent = target ? `${pct}%` : "–";
  hwSum.querySelector(".hwSumT").textContent = target ? `${hm(done)} planned of ${hm(target)}` : "Nothing to plan yet";
  hwSum.querySelector(".hwSumS").textContent = target ? (target - done > 0 ? `${hm(target - done)} still to place` : "Everything is placed ✓") : "Habits you add show up here";
  const keep = hwBody.scrollTop; hwBody.textContent = "";
  let groups;
  if (order !== "category" && !edit) {
    const items = habits.slice().sort((a, b) => order === "name" ? a.name.localeCompare(b.name) : progress(b, ref).left - progress(a, ref).left);
    groups = [{ c: { id: "__all__", name: "All habits", color: "#959cab" }, items, isSequence: true }];
  } else {
    groups = state.categories.map((c) => ({ c, items: habits.filter((h) => h.cat === c.id) }));
    const none = { c: null, items: habits.filter((h) => !catOf(h.cat)), isUncategorized: true };
    if (none.items.length) groups.push(none);
  }
  if (!edit) hwBody.append(catFilterEl(habits));
  groups.forEach((g) => hwBody.append(groupEl(g)));
  $("#hwEdit").textContent = edit ? "Done editing" : "Edit categories"; $("#hwEdit").setAttribute("aria-pressed", String(edit));
  hwBody.scrollTop = keep;
}
function groupEl(g) {
  const id = g.isUncategorized ? "" : g.c.id, isClosed = closed.has(id) && !g.isSequence;
  const sec = mkEl("section", "lg0"); sec.style.setProperty("--c", g.isUncategorized ? state.uncategorizedColor : g.c.color);
  const head = mkEl("div", "lgh"); head.dataset.cat = id;
  const items = mkEl("div", "lgItems");
  if (edit && g.c && !g.isSequence) {
    const locked = isCore(g.c.id);
    head.innerHTML = '<input type="color" data-cf="color" aria-label="Category color" /><input class="txt" data-cf="name" maxlength="14" aria-label="Category name" />' + (locked ? '<span class="coreLock" role="img" title="Default category: you can change its color, but not its name, and it can\'t be deleted">🔒</span>' : '<button type="button" class="icon" data-cdel aria-label="Delete category">✕</button>');
    $("[data-cf=color]", head).value = g.c.color; $("[data-cf=name]", head).value = g.c.name;
    if (locked) { $("[data-cf=name]", head).readOnly = true; head.classList.add("core"); }
  } else if (edit) {
    head.innerHTML = '<span class="uncategorizedEditorName">No category</span>';
  } else {
    const toggle = mkEl("button", "lgh-toggle"); toggle.type = "button"; toggle.dataset.cat = id; toggle.setAttribute("aria-expanded", String(!isClosed)); toggle.classList.toggle("closed", isClosed);
    toggle.innerHTML = '<i class="dot"></i><span class="n"></span><span class="cnt"></span><span class="chev" aria-hidden="true">›</span>';
    $(".n", toggle).textContent = g.isSequence ? "All habits" : g.c ? g.c.name : "No category"; $(".cnt", toggle).textContent = String(g.items.length);
    const off = !g.isSequence && state.display.hiddenCats.includes(id); sec.classList.toggle("catOff", off);
    const kids = [toggle];
    if (!g.isSequence) {
      const vis = mkEl("button", "icon lgh-vis", off ? EYE_OFF_ICON : EYE_ICON); vis.type = "button"; vis.dataset.cvis = id; vis.setAttribute("aria-pressed", String(!off));
      const nm = g.c ? g.c.name : "No category"; vis.title = off ? `${nm} is hidden. Click to show it on the clock.` : `Hide ${nm} from the clock`; vis.setAttribute("aria-label", vis.title); kids.push(vis);
    }
    const add = mkEl("button", "icon lgh-add", "+"); add.type = "button"; add.dataset.hadd = g.isSequence ? "" : id; add.setAttribute("aria-label", `Add habit${g.isSequence ? "" : " to " + (g.c ? g.c.name : "No category")}`); kids.push(add);
    head.append(...kids);
  }
  sec.append(head);
  items.hidden = edit || isClosed;
  if (!edit && !isClosed) {
    if (!g.items.length) items.append(mkEl("p", "lgEmpty", "No habits here yet. Use + to add one."));
    g.items.forEach((h) => items.append(row(h)));
  }
  sec.append(items); return sec;
}
function row(h) {
  const p = progress(h, ref), c = el("article", "habCard" + (p.left <= 0 ? " full" : "") + (editing === h.id ? " editing" : ""));
  c.dataset.id = h.id; c.style.setProperty("--g", catColor(h.cat)); c.style.setProperty("--p", String(Math.min(100, p.target ? (p.done / p.target) * 100 : 0)));
  c.innerHTML = `<span class="habGrip" title="Drag onto the calendar or the clock" aria-hidden="true"><svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/></svg></span><span class="habIco"></span><div class="habMain"><div class="habTop"><b class="habName"></b><span class="habFreq"></span></div><div class="habBar"><i></i></div><div class="habMeta"><span class="habLeft"></span><span class="habPips" aria-hidden="true"></span></div></div><button type="button" class="habEdit" aria-label="Edit habit" title="Edit">✎</button>`;
  c.querySelector(".habIco").textContent = h.icon || "✨"; c.querySelector(".habName").textContent = h.name; c.querySelector(".habFreq").textContent = freqText(h);
  c.querySelector(".habLeft").textContent = (p.left > 0 ? `${p.sessions}/${p.sessionsTarget} days · ${hm(p.left)} to go` : `${p.sessions}/${p.sessionsTarget} days · goal planned ✓`) + (p.extra > 0 ? ` · +${hm(p.extra)} extra` : "");
  c.querySelector(".habLeft").title = "Each counted day needs its own time: extra minutes on one day don't make up for another day.";
  const pips = c.querySelector(".habPips"); p.days.forEach((on, i) => pips.append(el("i", on ? "on" : p.part[i] ? "part" : "")));
  c.querySelector(".habEdit").addEventListener("click", () => { editing = editing === h.id ? null : h.id; render(); });
  c.addEventListener("pointerdown", (e) => startDrag(e, h, c));
  if (editing === h.id) c.append(editor(h));
  return c;
}
function editor(h) {
  const d = el("div", "habEd"), opts = [...state.categories.map((k) => [k.id, k.name]), ["", "No category"]].map(([v, n]) => `<option value="${v}">${n.replace(/</g, "&lt;")}</option>`).join("");
  d.innerHTML = `<label class="wide">Name<input class="hName" maxlength="40" autocomplete="off"></label><label>Days / times<input class="hTimes" type="number" min="1" max="7"></label><label>Per<select class="hPer"><option value="day">day</option><option value="week">week</option></select></label><label>Minutes per day<input class="hMin" type="number" min="5" max="720" step="5"></label><label>Category<select class="hCat">${opts}</select></label><p class="habNote wide">Counts on separate days: “3 a week, 1h” needs 1h on 3 different days. Extra time on one day does not make up for another.</p><button type="button" class="habDel">Delete habit</button>`;
  const q = (s) => d.querySelector(s); q(".hName").value = h.name; q(".hTimes").value = h.times; q(".hPer").value = h.per; q(".hMin").value = h.minutes; q(".hCat").value = h.cat;
  const commit = () => {
    h.name = q(".hName").value.trim().slice(0, 40) || h.name; h.per = q(".hPer").value === "day" ? "day" : "week"; h.times = clampN(q(".hTimes").value, 1, h.per === "day" ? 6 : 7, h.times);
    h.minutes = clampN(q(".hMin").value, 5, 720, h.minutes); h.cat = q(".hCat").value; save(); render();
  };
  d.querySelectorAll("input,select").forEach((n) => n.addEventListener("change", commit));
  q(".habDel").addEventListener("click", () => removeHabit(h));
  d.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); e.target.blur(); } });
  d.addEventListener("pointerdown", (e) => e.stopPropagation());
  return d;
}

/* ---- opening, closing ---- */
const OTHERS = ["#lwin", "#twin", "#wwin", "#pwin", "#panel", "#htwin"];
export function openHabits() {
  OTHERS.forEach((s) => { const e = $(s); if (e && !e.hidden) e.hidden = true; });
  const gear = $("#gear"); if (gear) gear.setAttribute("aria-expanded", "false");
  hwin.hidden = false; collapseAll(); edit = false; ref = new Date(); sync(); render(); preview(); hwIn.focus();
}
export function closeHabits() { if (hwin.hidden) return; hwin.hidden = true; edit = false; sync(); }
const sync = () => { if (railBtn) { railBtn.setAttribute("aria-pressed", String(isOpen())); railBtn.setAttribute("aria-expanded", String(isOpen())); } };
const toggle = () => (isOpen() ? closeHabits() : openHabits());

function deleteCategory(k) {
  if (isCore(k.id)) return toast(`${k.name} is a default category, so it stays. You can change its color.`);
  const idx = state.categories.indexOf(k), movedEv = state.labels.filter((l) => l.cat === k.id), movedHab = state.habits.filter((h) => h.cat === k.id), wasOff = state.display.hiddenCats.includes(k.id);
  state.categories = state.categories.filter((x) => x !== k); state.display.hiddenCats = state.display.hiddenCats.filter((x) => x !== k.id);
  movedEv.forEach((l) => { l.cat = ""; }); movedHab.forEach((h) => { h.cat = ""; }); closed.delete(k.id);
  pushUndo(`Removed ${k.name}`, () => { state.categories.splice(Math.min(idx, state.categories.length), 0, k); movedEv.forEach((l) => { l.cat = k.id; }); movedHab.forEach((h) => { h.cat = k.id; }); if (wasOff) state.display.hiddenCats.push(k.id); eventsChanged(); render(); });
  eventsChanged(); save(); render();
}

export function init() {
  if (!Array.isArray(state.habits)) state.habits = [];
  hwin = $("#hwin"); hwBody = $("#hwBody"); hwSummary = $("#hwSummary"); hwOrder = $("#hwOrder"); hwIn = $("#hwIn"); hwHint = $("#hwHint"); hwSum = $("#hwSum"); hwWeekEl = $("#hwWeek"); launchSub = $("#manageHabitsSub");
  // the rail icon: its own capsule right under Design
  const grp = el("div", "ctlGroup modesGroup habRail"); grp.setAttribute("role", "group"); grp.setAttribute("aria-label", "Habits");
  railBtn = el("button", "eye labeled habRailBtn"); railBtn.type = "button"; railBtn.id = "habBtn"; railBtn.title = "Habits: goals you place on the calendar or the clock (H)"; railBtn.setAttribute("aria-label", "Habits"); railBtn.setAttribute("aria-pressed", "false"); railBtn.setAttribute("aria-expanded", "false");
  railBtn.innerHTML = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a9 9 0 1 0 9 9"/><path d="M8 12l3 3 7-8"/></svg><em class="mlbl">Habits</em>`;
  grp.append(railBtn);
  const anchor = $("#modeDock") || $("#gear")?.parentElement; if (anchor) anchor.after(grp); else ($(".controlIcons") || document.body).append(grp);
  railBtn.addEventListener("click", toggle);
  $("#manageHabits").addEventListener("click", openHabits);
  $("#hwClose").addEventListener("click", closeHabits);
  hwOrder.addEventListener("change", () => { order = ["progress", "name"].includes(hwOrder.value) ? hwOrder.value : "category"; render(); });
  $("#hwForm").addEventListener("submit", (e) => { e.preventDefault(); submit(); });
  hwIn.addEventListener("input", preview);
  $("#hwAdd").addEventListener("click", () => { edit = false; addCat = null; render(); hwIn.focus(); preview(); });
  $("#hwEdit").addEventListener("click", () => { edit = !edit; render(); });
  $("#hwCat").addEventListener("click", () => {
    if (state.categories.length >= 12) return toast("12 categories is the max");
    const k = { id: uid(), name: "New category", color: CAT_COLORS[Math.max(0, state.categories.filter((x) => !isCore(x.id)).length) % CAT_COLORS.length] };
    state.categories.push(k); closed.add(k.id); edit = true; save(); eventsChanged(); render();
    const inp = $(`.lgh[data-cat="${k.id}"] [data-cf=name]`, hwBody); if (inp) { inp.focus(); inp.select(); }
  });
  $("#hwTop .hwNav").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; const n = Number(b.dataset.d), s = wkStart(ref); ref = n ? new Date(s.getFullYear(), s.getMonth(), s.getDate() + 7 * n) : new Date(); render(); });
  hwBody.addEventListener("input", handleLabelInput);
  hwBody.addEventListener("click", (e) => {
    const t = e.target, cvis = t.closest("[data-cvis]"); if (cvis) return toggleCatVisible(cvis.dataset.cvis);
    const add = t.closest("[data-hadd]"); if (add) { addCat = add.dataset.hadd; edit = false; render(); hwIn.focus(); preview(); return; }
    const del = t.closest("[data-cdel]"); if (del) { const k = state.categories.find((x) => x.id === del.closest(".lgh").dataset.cat); if (k) deleteCategory(k); return; }
    const tg = t.closest(".lgh-toggle"); if (tg && !edit) { const id = tg.dataset.cat; if (closed.has(id)) closed.delete(id); else closed.add(id); render(); }
  });
  // one window at a time, like the others
  const mo = new MutationObserver(() => { if (isOpen() && OTHERS.some((s) => { const e = $(s); return e && !e.hidden; })) closeHabits(); });
  OTHERS.forEach((s) => { const e = $(s); if (e) mo.observe(e, { attributes: true, attributeFilter: ["hidden"] }); });
  document.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const typing = e.target.closest && e.target.closest("input, select, textarea, [contenteditable]");
    if (e.key === "Escape" && isOpen() && !drag && !$("#eventSettings:not([hidden])")) { closeHabits(); return; }
    if (e.key.toLowerCase() === "h" && !typing) toggle();
  });
  subscribe("events", () => { if (!drag) render(); });
  render(); sync();
  setInterval(() => { if (isOpen() && !drag && !hwin.contains(document.activeElement)) render(); }, 4000);   // sync, undo and other tabs
}
