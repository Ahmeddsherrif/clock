import { ITEM_COLORS } from "../domain/palette.js";
import { toMin, wrapDay, todayKey } from "../domain/time.js";
import { state } from "../store/data.js";
import { save } from "../sync/persistence.js";
import { placesChanged } from "../store/cards.js";
import { toast } from "../components/toast.js";
import { dayKey } from "../domain/time.js";
import { uid } from "../core/constants.js";
import { places, scopeOf, occurs, lenOf, dayOf, together } from "./places-model.js";
import { renderPlaces, placeParts } from "./place-dial.js";

/* ---- an event's place: a name on the event. Adding or moving an event makes sure a place of that name wraps it;
        where no place is there yet, one is added. Alarms are single moments (a place is at least 5 minutes), so they carry none. ---- */
/** every place name there is (from the arcs, and from events / unscheduled events that name one), with its colour */
export function placeChoices() {
  const m = new Map();
  const add = (name, color) => { const n = String(name || "").trim(), k = n.toLowerCase(); if (k && !m.has(k)) m.set(k, { name: n, color: color || ITEM_COLORS[m.size % ITEM_COLORS.length] }); };
  places().forEach((p) => add(p.name, p.color));
  [...(state.labels || []), ...(state.cards || [])].forEach((x) => add(x.place));
  return [...m.values()];
}
export const placeColorOf = (name) => { const k = String(name || "").trim().toLowerCase(), c = placeChoices().find((x) => x.name.toLowerCase() === k); return c ? c.color : "#6b7280"; };
/** the place an event belongs to: the one it names, else the arc it sits in on the clock */
export function placeNameOf(l) {
  if (l && l.place) return l.place;
  const pp = l ? placeParts(l)[0] : null;
  return pp ? pp.p.name : "";
}
export function ensurePlaceFor(l) {
  const name = l ? String(l.place || "").trim().slice(0, 24) : "";
  if (!name || l.alarm || l.allDay || !l.time) return false;
  const tpl = l.tpl || "", date = tpl ? "" : l.date || todayKey();   // an event belongs to one day: its place is for that day (a template event: for the template)
  const probe = { id: "_", tpl, date, enabled: true }, dd = date ? dayOf(date) : null;
  const rel = places().filter((o) => o.enabled !== false && together(probe, o) && (o.tpl || !dd || occurs(o, dd)));
  const key = name.toLowerCase(), same = (o) => String(o.name).trim().toLowerCase() === key;
  const start = wrapDay(toMin(l.time)), n = Math.min(288, Math.max(1, Math.ceil((l.durationMinutes || 5) / 5))), c0 = Math.floor(start / 5);
  const runs = []; let blocked = null;
  for (let i = 0; i < n; i++) {
    const m = ((c0 + i) * 5) % 1440, o = rel.find((q) => wrapDay(m - q.start) < lenOf(q));
    if (!o) { const r = runs[runs.length - 1]; if (r && r[1] === i - 1) r[1] = i; else runs.push([i, i]); }
    else if (!same(o)) blocked = o;
  }
  let made = false;
  const color = (places().find(same) || {}).color || ITEM_COLORS[new Set(places().map((q) => String(q.name).trim().toLowerCase())).size % ITEM_COLORS.length];
  runs.forEach(([a, b]) => {
    const s = ((c0 + a) * 5) % 1440, e = ((c0 + b + 1) * 5) % 1440, sc = scopeOf(probe);
    const before = rel.find((q) => same(q) && scopeOf(q) === sc && wrapDay(q.start + lenOf(q)) === s);
    const after = rel.find((q) => same(q) && scopeOf(q) === sc && wrapDay(q.start) === e);
    if (before) before.end = e; else if (after) after.start = s;
    else { const np = { id: uid(), name, icon: "", color, enabled: true, tpl, date, start: s, end: e }; places().push(np); rel.push(np); }
    made = true;
  });
  if (blocked && !made) toast(`${blocked.name} is already there, so ${name} was not added`);
  if (made) { save(); renderPlaces(); placesChanged(); }
  return made;
}
/* every change of places: saved, drawn on the dial, and announced (topic "places") so the lists and the calendar redraw too */
export function commit() { save(); renderPlaces(); placesChanged(); }
