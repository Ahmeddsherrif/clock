/* Shared by the calendar page and the inbox timeline. */
export function pack(items) {   // side-by-side columns for events that overlap in time
  const list = items.slice().sort((a, b) => a.from - b.from || b.to - a.to), cols = [];
  let group = [], end = -1;
  const flush = () => { const n = cols.length; group.forEach((g) => { g.n = n; }); group = []; cols.length = 0; };
  list.forEach((it) => {
    if (it.from >= end) flush();
    let c = cols.findIndex((last) => last <= it.from);
    if (c < 0) { c = cols.length; cols.push(0); }
    cols[c] = it.to; it.c = c; group.push(it); end = Math.max(end, it.to);
  });
  flush();
  return list;
}
