/**
 * The calendar's statistics page: where the time of the shown days goes (categories, hours, places).
 * Pure view code: it gets what it needs in `ctx` and asks the calendar to change view through ctx.show({ cat, page, cursor, view }).
 */
import { addDays, h12, hm, same, rangeOf } from "./calendar-model.js";
import { lineStyle } from "../dial/leader-lines.js";
import { mkText } from "../core/utils.js";
import { placesForDate } from "../places/places-model.js";
import { state } from "../store/data.js";

export function statsView({ view, cursor, calCat, DAYS, eventColor, placeCol, itemsFor, show }) {
  const days = rangeOf(view, cursor), perDay = days.map(() => 0), perHour = Array(24).fill(0), cat = new Map(), names = new Map();
  let count = 0, allDay = 0, total = 0;
  const plc = new Map(), PL = (p) => { let r = plc.get(p.id); if (!r) { r = { p, here: 0, busy: 0 }; plc.set(p.id, r); } return r; };
  let away = 0;   // event time that is in no place
  const hourEv = Array.from({ length: 24 }, () => new Map()), dayEv = days.map(() => new Map()), hourPl = Array.from({ length: 24 }, () => new Map()), dayPl = days.map(() => new Map());
  const bump = (mp, k, v) => mp.set(k, (mp.get(k) || 0) + v);
  days.forEach((d, di0) => {
    placesForDate(d).forEach((b) => { PL(b.p).here += b.to - b.from; bump(dayPl[di0], b.p.id, b.to - b.from); for (let m = Math.floor(b.from); m < b.to; m++) bump(hourPl[Math.floor(m / 60) % 24], b.p.id, 1); });
    itemsFor(d).forEach((it) => {
      if (it.from === null || !(it.len > 0)) return;
      let inPlace = 0;
      placesForDate(d).forEach((b) => { const o = Math.max(0, Math.min(it.from + it.len, b.to) - Math.max(it.from, b.from)); if (o > 0) { PL(b.p).busy += o; inPlace += o; } });
      away += Math.max(0, it.len - inPlace);
    });
  });
  const prevDays = days.map((d) => addDays(d, view === "month" ? -new Date(cursor.getFullYear(), cursor.getMonth(), 0).getDate() : -days.length));
  const prevTotal = prevDays.reduce((s, d) => s + itemsFor(d).reduce((a, it) => a + (it.from === null ? 0 : it.len), 0), 0);
  days.forEach((d, di) => itemsFor(d).forEach((it) => {
    if (!it.tail) count++;
    if (it.from === null) { if (!it.tail) allDay++; return; }
    const c = it.ev.cat || "", nm = (it.ev.name || "Event").trim();
    perDay[di] += it.len; total += it.len;
    cat.set(c, (cat.get(c) || 0) + it.len);
    const r = names.get(nm) || { n: 0, m: 0, color: eventColor(it.ev) }; r.n++; r.m += it.len; names.set(nm, r);
    bump(dayEv[di], c + "|" + (it.from >= 720 ? 1 : 0), it.len);
    for (let m = it.from; m < it.from + it.len; m += 1) { const hh = Math.floor(m / 60) % 24; perHour[hh] += 1; bump(hourEv[hh], c + "|" + (hh >= 12 ? 1 : 0), 1); }
  }));
  const plById = new Map([...plc.values()].map((r) => [r.p.id, r.p]));
  /* one column: a faint bar of the place(s) behind, and in front the events stacked by category, hashed like the pills (AM / PM line style) */
  const stackBars = (evMap, plMap, max, pmOf) => {
    const box = mkText("div", "sxBars");
    const pt = [...plMap.values()].reduce((a, b) => a + b, 0);
    if (pt > 0) {
      const pb = mkText("div", "sxPlBack"); pb.style.height = Math.min(100, (pt / max) * 100) + "%";
      [...plMap.entries()].forEach(([id, m]) => { const p = plById.get(id); if (!p) return; const sg = mkText("i", "sxPl"); sg.style.flex = String(m); sg.style.background = placeCol(p); sg.title = `${p.name}: ${hm(m)}`; pb.append(sg); });
      box.append(pb);
    }
    const et = [...evMap.values()].reduce((a, b) => a + b, 0);
    if (et > 0) {
      const eb = mkText("div", "sxEv"); eb.style.height = Math.min(100, (et / max) * 100) + "%";
      [...evMap.entries()].sort((a, b) => b[1] - a[1]).forEach(([key, m]) => {
        const [cid, half] = key.split("|"), k = state.categories.find((x) => x.id === cid), sg = mkText("i", "sxSeg");
        sg.style.setProperty("--c", k ? k.color : state.uncategorizedColor); sg.style.flex = String(m); sg.title = `${k ? k.name : "No category"}: ${hm(m)}`;
        lineStyle(sg, half === "1"); eb.append(sg);
      });
      box.append(eb);
    }
    return { box, et };
  };
  const wrap = mkText("div", "sxWrap"), tiles = mkText("div", "sxTiles");
  const busy = perDay.indexOf(Math.max(...perDay));
  const tile = (label, value, sub) => { const t = mkText("div", "sxTile"); t.append(mkText("small", "", label), mkText("b", "", value)); if (sub) t.append(mkText("span", "", sub)); tiles.append(t); };
  tile("Events", String(count), allDay ? `${allDay} all-day` : "");
  { const dl = prevTotal ? Math.round(((total - prevTotal) / prevTotal) * 100) : null;
    tile("Scheduled time", hm(total), `${Math.round((total / (days.length * 1440)) * 100)}% of the period${dl === null ? "" : ` · ${dl >= 0 ? "▲" : "▼"} ${Math.abs(dl)}% vs before`}`); }
  tile("Daily average", hm(total / days.length), "per day");
  tile("Busiest day", total ? new Intl.DateTimeFormat(undefined, { weekday: "short", day: "numeric", month: "short" }).format(days[busy]) : "–", total ? hm(perDay[busy]) : "");
  tile("Free time", hm(days.length * 1440 - total), "in the period");
  const sec = (title, sub) => { const h = mkText("div", "sxSecT"); h.append(mkText("h2", "", title), mkText("span", "", sub)); const g = mkText("div", "sxGrid"); return { h, g }; };
  const sOver = sec("Overview", "the numbers for this period"), sTime = sec("When", "how your time is spread"), sWhere = sec("Where it goes", "categories, places and your biggest events");
  const topCat = [...cat.entries()].sort((x, y) => y[1] - x[1])[0], tk = topCat && state.categories.find((x) => x.id === topCat[0]);
  if (topCat && total) { const ins = mkText("p", "sxInsight"); ins.textContent = `Most of your time goes to ${tk ? tk.name : "No category"}: ${hm(topCat[1])}, ${Math.round((topCat[1] / total) * 100)}% of what is scheduled.`; sOver.g.append(tiles, ins); } else sOver.g.append(tiles);
  wrap.append(sOver.h, sOver.g, sTime.h, sTime.g, sWhere.h, sWhere.g);
  let dest = sWhere.g;
  const card = (title) => { const c = mkText("section", "sxCard"); c.append(mkText("h3", "", title)); dest.append(c); return c; };
  // by category
  const cc = card("By category");
  const catRows = [...cat.entries()].sort((a, b) => b[1] - a[1]);
  if (catRows.length > 1) { const st = mkText("div", "sxStack"); catRows.forEach(([id, m]) => { const k = state.categories.find((x) => x.id === id), seg = mkText("i"); seg.style.flex = String(m); seg.style.background = k ? k.color : state.uncategorizedColor; seg.title = `${k ? k.name : "No category"}: ${hm(m)}`; st.append(seg); }); cc.append(st); }
  if (!catRows.length) cc.append(mkText("p", "sxEmpty", "No timed events in this period."));
  catRows.forEach(([id, m]) => {
    const k = state.categories.find((x) => x.id === id), r = mkText("div", "sxRow"), bar = mkText("span", "sxBar"), fill = mkText("i");
    fill.style.width = (m / catRows[0][1]) * 100 + "%"; fill.style.background = k ? k.color : state.uncategorizedColor; bar.append(fill);
    r.classList.add("sxLink"); r.title = "Show these events in the calendar"; r.addEventListener("click", () => { show({ cat: id, page: "calendar" }); });
    r.append(mkText("span", "sxName", k ? k.name : "No category"), bar, mkText("span", "sxVal", `${hm(m)} · ${Math.round((m / total) * 100)}%`)); cc.append(r);
  });
  // by place: how long you are at each place, and how much of it is filled with events
  const pc = card("By place");
  const prow = [...plc.values()].sort((a, b) => b.here - a.here);
  if (!prow.length) pc.append(mkText("p", "sxEmpty", "No places set. Add some from the Places button to see where your time goes."));
  prow.forEach((r) => {
    const row = mkText("div", "sxRow"), bar = mkText("span", "sxBar"), fill = mkText("i"), busyFill = mkText("i", "sxBusy");
    fill.style.width = (r.here / prow[0].here) * 100 + "%"; fill.style.background = placeCol(r.p); fill.style.opacity = ".4";
    busyFill.style.width = (r.busy / prow[0].here) * 100 + "%"; busyFill.style.background = placeCol(r.p);
    bar.style.position = "relative"; busyFill.style.position = "absolute"; busyFill.style.left = "0"; busyFill.style.top = "0"; bar.append(fill, busyFill);
    row.append(mkText("span", "sxName", r.p.name), bar, mkText("span", "sxVal", `${hm(r.here)} there · ${hm(r.busy)} busy`)); pc.append(row);
  });
  if (prow.length && away > 0) pc.append(mkText("p", "sxEmpty", `${hm(away)} of events fall outside any place.`));
  // over time
  dest = sTime.g;
  const oc = card(view === "day" ? "Through the day" : "Per day");
  const series = view === "day" ? perHour : perDay, evS = view === "day" ? hourEv : dayEv, plS = view === "day" ? hourPl : dayPl;
  const plTot = (mp) => [...mp.values()].reduce((a, b) => a + b, 0), max = Math.max(1, ...series, ...plS.map(plTot)), chart = mkText("div", "sxChart");
  series.forEach((v, i) => {
    const col = mkText("div", "sxCol"), lab = mkText("small", "", view === "day" ? (i % 3 === 0 ? String(i) : "") : view === "week" ? DAYS[days[i].getDay()] : String(days[i].getDate()));
    const { box } = stackBars(evS[i], plS[i], max);
    box.title = view === "day" ? `${h12(i * 60)}: ${hm(v)}` : `${new Intl.DateTimeFormat(undefined, { weekday: "short", day: "numeric", month: "short" }).format(days[i])}: ${hm(v)}`;
    if (view !== "day" && same(days[i], new Date())) col.classList.add("today");
    if (view !== "day") { col.classList.add("sxLink"); col.setAttribute("role", "button"); col.tabIndex = 0; const go = () => { show({ cursor: days[i], view: "day", page: "calendar" }); }; col.addEventListener("click", go); col.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } }); }
    if (view !== "month" && v > 0) { const ev = box.querySelector(".sxEv"); if (ev) ev.append(mkText("em", "sxVal", hm(v))); }
    col.append(box, lab); chart.append(col);
  });
  oc.append(chart);
  // time of day: when your events cluster, over the whole period
  const hc = card("Time of day"), hmax = Math.max(1, ...perHour, ...hourPl.map(plTot)), hch = mkText("div", "sxChart");
  perHour.forEach((v, i) => { const col = mkText("div", "sxCol"), { box } = stackBars(hourEv[i], hourPl[i], hmax); box.title = `${h12(i * 60)}: ${hm(v)}`; col.append(box, mkText("small", "", i % 3 === 0 ? String(i) : "")); hch.append(col); });
  hc.append(hch);
  // top events
  dest = sWhere.g;
  const tc = card("Biggest events");
  const top = [...names.entries()].sort((a, b) => b[1].m - a[1].m).slice(0, 8);
  if (!top.length) tc.append(mkText("p", "sxEmpty", "Nothing yet."));
  top.forEach(([nm, r]) => {
    const row = mkText("div", "sxRow"), bar = mkText("span", "sxBar"), fill = mkText("i");
    fill.style.width = (r.m / top[0][1].m) * 100 + "%"; fill.style.background = r.color; bar.append(fill);
    row.append(mkText("span", "sxName", nm), bar, mkText("span", "sxVal", `${hm(r.m)} · ${r.n}×`)); tc.append(row);
  });
  return wrap;
}
