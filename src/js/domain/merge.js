export const stable = (v) => JSON.stringify(v, (k, x) => (x && typeof x === "object" && !Array.isArray(x)
  ? Object.fromEntries(Object.keys(x).sort().map((y) => [y, x[y]])) : x));
export const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
export const same = (a, b) => stable(a) === stable(b);
const keyOf = (x) => (isObj(x) && typeof x.id === "string" ? x.id : isObj(x) && typeof x.cat === "string" ? x.cat : null);
const keyed = (a) => Array.isArray(a) && a.every((x) => keyOf(x) !== null);
/* 3-way merge of plain JSON: what changed here since `base` + what changed there since `base`.
   Objects merge key by key, lists of items with an id (events, timers, categories, gauges) merge item by item;
   a true clash on one value keeps ours (the edit made last). */
export function merge3(base, mine, theirs) {
  if (same(mine, base)) return theirs;
  if (same(theirs, base) || same(mine, theirs)) return mine;
  if (isObj(mine) && isObj(theirs)) {
    const b = isObj(base) ? base : {}, out = {};
    for (const k of new Set([...Object.keys(mine), ...Object.keys(theirs)])) {
      const m = mine[k], t = theirs[k];
      if (m === undefined) { if (!same(t, b[k])) out[k] = t; }          // we removed it: it stays removed unless they changed it
      else if (t === undefined) { if (!same(m, b[k])) out[k] = m; }     // they removed it
      else out[k] = merge3(b[k], m, t);
    }
    return out;
  }
  if (keyed(mine) && keyed(theirs)) {
    const bArr = keyed(base) ? base : [];
    const B = new Map(bArr.map((x) => [keyOf(x), x])), M = new Map(mine.map((x) => [keyOf(x), x])), T = new Map(theirs.map((x) => [keyOf(x), x]));
    const order = same(mine.map(keyOf), bArr.map(keyOf)) ? [...theirs.map(keyOf), ...mine.map(keyOf)] : [...mine.map(keyOf), ...theirs.map(keyOf)];
    const out = [];
    for (const id of new Set(order)) {
      const m = M.get(id), t = T.get(id), b = B.get(id);
      if (m && t) out.push(merge3(b, m, t));
      else if (m) { if (!(b && same(m, b))) out.push(m); }              // they deleted it: gone, unless we changed or added it
      else if (t) { if (!(b && same(t, b))) out.push(t); }              // we deleted it
    }
    return out;
  }
  return mine;
}
