/* The data side of places: which places apply to a day, where free time is, the pieces a place is cut into at midnight.
   No drawing in here (places.js draws the arcs, places-sidebar.js the lists). */
import { toMin, dayKey, wrapDay, hhmm, fmt12 } from "../domain/time.js";
import { clockNow, editingTpl, tplForDate } from "../schedule/day-view.js";
import { state } from "../store/data.js";
import { feature, hiddenIds } from "../shared/item-kinds.js";

export const places = () => state.places || (state.places = []);
/* Places live in one of three scopes and never move between them:
   design  tpl = a template: only seen and edited while that template is designed; it shows on every day using the template.
   plan    date = one planned day: only seen and edited while planning that date (and on that day itself).
   A day shows its template's places and the day's own places. */
export const scopeOf = (p) => (p.tpl ? "design" : p.date ? "plan" : "none");   // a place with neither is not shown anywhere
export const ctxTpl = () => editingTpl || tplForDate(clockNow()) || "";
/* a place belongs to one date */
export const occurs = (p, date) => !!p.date && dayKey(date) === p.date;
export const applies = (p) => {
  if (editingTpl) return p.tpl === editingTpl;
  if (p.tpl) return p.tpl === ctxTpl();
  return occurs(p, clockNow());
};
/** can this place be dragged / edited in the current mode? only the places of the mode you are in */
export const editable = (p) => (editingTpl ? p.tpl === editingTpl : !p.tpl && !!p.date);
/** the places of any date, as blocks of that day: [{p, from, to}] in minutes (used by the calendar page) */
export function placesForDate(date) {
  const key = dayKey(date), tpl = tplForDate(date) || "";
  const out = [];
  const hidP = hiddenIds(state.display, "place");
  /* a day shows its picked template's places plus places added to that day itself; nothing repeats */
  places().filter((p) => p.enabled !== false && !hidP.includes(p.id)).forEach((p) => {
    const ok = p.tpl ? p.tpl === tpl : p.date === key;
    if (!ok) return;
    const s = wrapDay(p.start), l = lenOf(p);
    out.push({ p, from: s, to: Math.min(1440, s + l) });
    if (s + l > 1440) out.push({ p, from: 0, to: s + l - 1440 });
  });
  return out;
}
export const active = () => places().filter((p) => p.enabled !== false && applies(p));
export const activePlaces = () => active();
export const tplName = (id) => { const t = (state.templates || []).find((x) => x.id === id); return t ? t.name : ""; };
export const listed = () => places().filter((p) => (editingTpl ? p.tpl === editingTpl : applies(p)));
export const lenOf = (p) => { const d = wrapDay(p.end - p.start); return d === 0 ? 1440 : d; };

/* places never overlap: two places that can be active on the same day (same template, or one of them every-day) must not share time */
export const ov = (s1, l1, s2, l2) => [-1440, 0, 1440].some((k) => s1 < s2 + k + l2 && s2 + k < s1 + l1);
export const dayOf = (k) => { const [y, m, d] = String(k).split("-").map(Number); return new Date(y, m - 1, d); };
/* two places conflict when they can be active on the same day: same scope; or an every-day place with a template / day place (unless planned days replace the every-day ones); or a day place with the template its day uses */
export const together = (a, b) => {
  const sa = scopeOf(a), sb = scopeOf(b);
  if (sa === sb) return (a.tpl || "") === (b.tpl || "") && (a.date || "") === (b.date || "");
  if (sa === "none" || sb === "none") return false;
  const d = sa === "plan" ? a : b, t = sa === "plan" ? b : a;
  return tplForDate(dayOf(d.date)) === t.tpl;
};
export const clash = (p, start, len) => feature("place", "overlap") !== "forbid" ? undefined : places().find((o) => o.id !== p.id && o.enabled !== false && together(p, o) && ov(wrapDay(start), len, wrapDay(o.start), lenOf(o)));
/** the first free stretch of at least `want` minutes for a new place (null when the day is full) */
export function freeSlot(tpl, want, date = "") {
  const probe = { id: "_", tpl, date, enabled: true };
  for (let t = 0; t < 1440; t += 5) {
    for (let len = want; len >= 30; len -= 30) if (!clash(probe, t, len)) return { start: t, len };
  }
  return null;
}

/* cut a place at every dial turn so each piece fits one ring (12 h dial: at 12:00 / 24:00; 24 h dial: at midnight) */
export function pieces(p) {
  const out = [];
  let s = wrapDay(p.start), left = lenOf(p);
  while (left > 0) {
    const take = Math.min(left, 720 - (s % 720));
    out.push({ m0: s, len: take, pm: Math.floor(s / 720) % 2 === 1 });
    s = wrapDay(s + take); left -= take;
  }
  return out;
}

export function currentPlace(now = new Date()) {
  const m = now.getHours() * 60 + now.getMinutes();
  return active().find((p) => wrapDay(m - p.start) < lenOf(p)) || null;
}


/** Editing one day's template place (moving it to another day, stretching it) gives that day its OWN copy of its template's places, the way a day
    gets its own copy of the template's events (templates/day-instances.js): the template never changes, the day shows its copies and is no longer
    "following" the template. Returns the copy of `p` (or `p` itself when it already belongs to a date). */
export function ownDayPlace(p, key) {
  if (!p.tpl) return p;
  const tpl = p.tpl, stamp = key.replace(/-/g, ""), copies = places().filter((x) => x.tpl === tpl && x.enabled !== false).map((x) => ({ ...x, id: `${x.id}_${stamp}`, tpl: "", date: key, from: tpl }));
  places().push(...copies);
  state.plan.dates[key] = "none";   // the day stops showing the template's places: it has its own now
  return copies.find((x) => x.id === `${p.id}_${stamp}`) || null;
}
