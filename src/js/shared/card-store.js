/**
 * The unscheduled cards of ANY kind: add, remove, move, and take a scheduled item off the clock. One implementation,
 * driven by the kind's entry in item-kinds.js. Every change is saved, announced (so the views redraw) and undoable.
 */
import { state } from "../store/data.js";
import { KINDS } from "./item-kinds.js";
import { clampPos } from "./floating.js";
import { pushUndo } from "../components/undo-bar.js";
import { toast } from "../components/toast.js";
import { clamp } from "../core/utils.js";
import { uid } from "../core/constants.js";

export const cardsOf = (kind) => state[KINDS[kind].stores.cards] || (state[KINDS[kind].stores.cards] = []);
export const poolsOf = (kind) => state[KINDS[kind].stores.pools] || (state[KINDS[kind].stores.pools] = []);
const poolOfCard = (kind, k) => { const id = k[KINDS[kind].poolField]; return id ? poolsOf(kind).find((q) => q.id === id) || null : null; };

/** add a card (floating at k.pos, or parked in the list when null); null when the kind's cap is reached */
export function addCardTo(kind, k) {
  const K = KINDS[kind];
  if (cardsOf(kind).length >= K.limits.cards) { toast(`${K.limits.cards} unscheduled ${K.nouns} is the max`); return null; }
  cardsOf(kind).push(k); K.changed();
  pushUndo(`Added: ${k.name}`, () => { state[K.stores.cards] = cardsOf(kind).filter((x) => x !== k); K.changed(); });
  return k;
}

/** remove a card, or the weekly pool it stands for (sessions already placed stay). `onRemove` runs just before a plain card goes. */
export function removeCardFrom(kind, k, { label = "Removed", onRemove } = {}) {
  const K = KINDS[kind];
  if (k[K.poolField]) {
    const q = poolOfCard(kind, k); if (!q) return;
    const list = poolsOf(kind), i = list.indexOf(q);
    list.splice(i, 1); K.changed();
    pushUndo(`${label}: ${q.name}`, () => { const l = poolsOf(kind); l.splice(Math.min(i, l.length), 0, q); K.changed(); });
    return;
  }
  const list = cardsOf(kind), i = list.indexOf(k); if (i < 0) return;
  if (onRemove) onRemove(k);
  list.splice(i, 1); K.changed();
  pushUndo(`${label}: ${k.name}`, () => { const l = cardsOf(kind); l.splice(Math.min(i, l.length), 0, k); K.changed(); });
}

/** float a card at `pos` ({x, y} fractions of the window) or park it in the list (null). A pool keeps its spot on the pool. */
export function moveCardTo(kind, k, pos) {
  const K = KINDS[kind], q = k[K.poolField] ? poolOfCard(kind, k) : null;
  if (k[K.poolField]) { if (q) { if (pos) q.pos = clampPos(pos); else delete q.pos; } K.changed(); return; }
  if (k.virtual) { K.changed(); return; }   // a habit's own entry stays in the list
  k.pos = pos ? clampPos(pos) : null;
  K.changed();
}

/** take a scheduled item off the clock: it becomes a card (floating where it was, or parked with toList) and Undo puts it back */
export function unscheduleItem(kind, item, { toList = false } = {}) {
  const K = KINDS[kind], H = K.hooks;
  if (cardsOf(kind).length >= K.limits.cards) { toast(`${K.limits.cards} unscheduled ${K.nouns} is the max`); return null; }
  const card = H.toCard(item, { toList });   // read the item's spot on the screen BEFORE it is taken off
  const restore = H.detach(item); if (!restore) return null;
  cardsOf(kind).push(card); K.changed();
  if (H.afterUnschedule) H.afterUnschedule(card, { toList });
  pushUndo(H.undoLabel(item), () => { state[K.stores.cards] = cardsOf(kind).filter((x) => x !== card); restore(); K.changed(); });
  return card;
}

/* ---- weekly pools ("N sessions a week, M minutes each"): the same rule and the same editing for every kind ---- */
const whole = (v) => Math.round(Number(v));

/** a new weekly pool; `extra` carries kind-specific fields. `silent` skips the undo bar (the caller shows its own message). */
export function createPool(kind, { name, times, minutes, silent = false, ...extra }) {
  const K = KINDS[kind];
  name = String(name || "").trim().slice(0, K.limits.name); if (!name) return null;
  if (poolsOf(kind).length >= K.limits.pools) { toast(`${K.limits.pools} weekly pools is the max`); return null; }
  const q = { id: uid(), name, cat: "", times: clamp(whole(times) || 3, 1, 7), minutes: clamp(whole(minutes) || 60, 5, K.limits.poolMinutes), ...extra };
  poolsOf(kind).push(q); K.changed();
  if (!silent) pushUndo(`Added: ${q.name}`, () => { state[K.stores.pools] = poolsOf(kind).filter((x) => x !== q); K.changed(); });
  return q;
}

/** change a pool's name, sessions a week or minutes each (values are clamped; empty ones keep what was there) */
export function updatePool(kind, id, { name, times, minutes }) {
  const K = KINDS[kind], q = poolsOf(kind).find((x) => x.id === id); if (!q) return null;
  q.name = String(name || q.name).trim().slice(0, K.limits.name) || q.name;
  q.times = clamp(whole(times) || q.times, 1, 7); q.minutes = clamp(whole(minutes) || q.minutes, 5, K.limits.poolMinutes);
  if (K.hooks.afterPoolUpdate) K.hooks.afterPoolUpdate(q);
  K.changed();
  return q;
}
