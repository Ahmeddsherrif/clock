import { closeOnOutside } from "../ui/dismiss.js";
import { $ } from "../core/constants.js";
import { eventsForDate, clockNow, setPlaceFilter } from "../schedule/day-view.js";
import { eventSection } from "../domain/events.js";
import { eventsChanged } from "../store/events.js";
import { commitHiddenCats } from "../events/category-visibility.js";
import { activePlaces, placeParts, renderPlaces } from "../places/places.js";
import { state } from "../store/data.js";

/* The sidebar toolbar: "group by" (a segmented control that drives the order) and one Filter popover for category, place and priority.
   Filtering hides events from the dial and the lists; nothing is deleted. */
const hiddenPlaces = () => state.display.hiddenPlaces || (state.display.hiddenPlaces = []);
const priOnly = () => state.display.priOnly || (state.display.priOnly = []);
const evPlaces = (l) => { const ids = [...new Set(placeParts(l).map((x) => x.p.id))]; return ids.length ? ids : [""]; };
const hiddenTimes = () => state.display.hiddenTimes || (state.display.hiddenTimes = []);
const hides = (l) => {
  if (hiddenTimes().length && hiddenTimes().includes(eventSection(l, clockNow()))) return true;
  if (priOnly().length && !priOnly().some((f) => (f === "u" ? l.urg : f === "i" ? l.imp : !l.urg && !l.imp))) return true;
  return false;   // the place filter only hides the place bands: the events inside stay
};
/** place + priority filters only (time filters are for today), for the calendar */
export const passesFilter = (l) => !((priOnly().length && !priOnly().some((f) => (f === "u" ? l.urg : f === "i" ? l.imp : !l.urg && !l.imp))));
const activeCount = () => state.display.hiddenCats.length + hiddenPlaces().length + priOnly().length + hiddenTimes().length;

function sections() {
  const today = eventsForDate(clockNow()), out = [];
  const cats = state.categories.map((c) => ({ id: c.id, name: c.name, color: c.color }));
  cats.push({ id: "", name: "No category", color: state.uncategorizedColor });
  cats.forEach((c) => { c.on = !state.display.hiddenCats.includes(c.id); c.n = today.filter((l) => (l.cat || "") === c.id).length; });
  out.push({ g: "time", title: "Time", items: [["now", "Happening now", "#5fcf9f"], ["upcoming", "Upcoming", "#7b9cff"], ["past", "Past", "#9aa6b8"]].map(([id, name, color]) => ({ id, name, color, on: !hiddenTimes().includes(id), n: today.filter((l) => eventSection(l, clockNow()) === id).length })) });
  out.push({ g: "cat", title: "Categories", items: cats });
  const places = activePlaces().map((p) => ({ id: p.id, name: p.name, color: p.color }));
  {
    if (today.some((l) => evPlaces(l)[0] === "") || hiddenPlaces().includes("")) places.push({ id: "", name: "No place", color: "#9aa6b8" });
    places.forEach((p) => { p.on = !hiddenPlaces().includes(p.id); p.n = today.filter((l) => evPlaces(l).includes(p.id)).length; });
    out.push({ g: "place", title: "Places", items: places, empty: "No places yet. Add one from the Places button." });
  }
  out.push({ g: "pri", only: true, title: "Priority", items: [{ id: "u", name: "Urgent", color: "#ffa94d", on: priOnly().includes("u") }, { id: "i", name: "Important", color: "#7b9cff", on: priOnly().includes("i") }, { id: "n", name: "No priority", color: "#6b7280", on: priOnly().includes("n") }] });
  return out;
}
const instances = [];
const ICO = (d) => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const SEC_IC = {
  time: { c: "#5fcf9f", svg: ICO('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>') },
  cat: { c: "#7b9cff", svg: ICO('<path d="M3 12.5V4h8.5L21 13.5 13.5 21z"/><circle cx="8" cy="9" r="1.4"/>') },
  place: { c: "#ffb454", svg: ICO('<path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.4"/>') },
  pri: { c: "#ff7a90", svg: ICO('<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>') },
};
const openSecs = new Set(["cat"]);   // which sections of the flyout are unfolded
const refreshAll = () => instances.forEach((i) => i.refresh());
const commit = () => { eventsChanged(); renderPlaces(); refreshAll(); document.dispatchEvent(new Event("filter-changed")); };

/** One Filter button + popover. The sidebar and the Inbox each mount one; they share the same state. */
export function mountFilter(btn) {
  let pop, scrim, body, sub, reset;
  const badge = $(".fltN", btn);
function drawPop() {
  const focus = document.activeElement && document.activeElement.dataset ? `${document.activeElement.dataset.g}|${document.activeElement.dataset.id}` : "";
  body.textContent = "";
  sections().forEach((s) => {
    const on = s.items.filter((i) => i.on).length, all = s.items.length;
    const open = openSecs.has(s.g), sec = document.createElement("div"), head = document.createElement("button"), list = document.createElement("div");
    sec.className = "fSec" + (open ? " open" : ""); sec.dataset.g = s.g;
    head.type = "button"; head.className = "fSecHead"; head.dataset.sec = s.g; head.setAttribute("aria-expanded", String(open));
    sec.style.setProperty("--ic", SEC_IC[s.g].c);
    head.innerHTML = '<i class="fIco">' + SEC_IC[s.g].svg + '</i><b></b><em></em><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
    head.children[1].textContent = s.title;
    head.children[2].textContent = s.only ? (on ? `${on} selected` : "Everyone") : (on === all ? `All ${all}` : `${on} of ${all}`);
    head.classList.toggle("some", s.only ? on > 0 : on < all);
    list.className = "fList"; list.hidden = !open;
    if (s.items.length) {
      const bar = document.createElement("div"); bar.className = "fBar";
      bar.innerHTML = s.only ? '<small>Show only the ticked ones</small><button type="button" class="fAll" data-act="none">Clear</button>' : '<button type="button" class="fAll" data-act="all">All</button><button type="button" class="fAll" data-act="none">None</button>';
      bar.querySelectorAll(".fAll").forEach((x) => { x.dataset.g = s.g; });
      list.append(bar);
    }
    const rows = document.createElement("div"); rows.className = "fRows";
    s.items.forEach((it) => {
      const b = document.createElement("button");
      b.type = "button"; b.className = "fChip fRow"; b.dataset.g = s.g; b.dataset.id = it.id; b.style.setProperty("--c", it.color);
      b.setAttribute("role", "checkbox"); b.setAttribute("aria-checked", String(it.on)); b.setAttribute("aria-pressed", String(it.on));
      b.innerHTML = '<i class="fBox"><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg></i><span></span>' + (it.n === undefined ? "" : "<em></em>");
      $("span", b).textContent = it.name; if (it.n !== undefined) $("em", b).textContent = it.n;
      b.title = s.only ? (it.on ? `Showing only ${it.name.toLowerCase()} events` : `Show only ${it.name.toLowerCase()} events`) : (it.on ? `Hide ${it.name}` : `Show ${it.name}`);
      rows.append(b);
    });
    list.append(rows);
    if (!s.items.length && s.empty) { const m = document.createElement("div"); m.className = "fEmpty"; m.textContent = s.empty; list.append(m); }
    sec.append(head, list);
    body.append(sec);
  });
  const n = activeCount();
  sub.textContent = n ? `${n} filter${n > 1 ? "s" : ""} on` : "Showing everything";
  reset.disabled = !n;
  if (focus) { const again = [...body.querySelectorAll(".fChip")].find((x) => `${x.dataset.g}|${x.dataset.id}` === focus); if (again) again.focus({ preventScroll: true }); }
}
function refresh() {
  const n = activeCount();
  badge.hidden = !n; badge.textContent = String(n);
  btn.classList.toggle("some", n > 0);
  btn.setAttribute("aria-label", n ? `Filter events: ${n} on` : "Filter events");
  if (!pop.hidden) drawPop();
}
function place() {
  if (matchMedia("(max-width: 600px)").matches) { pop.style.left = pop.style.top = ""; return; }
  const r = btn.getBoundingClientRect(), pw = pop.offsetWidth, ph = pop.offsetHeight;
  pop.style.left = `${Math.round(Math.max(8, Math.min(innerWidth - pw - 8, r.left)))}px`;
  pop.style.top = `${Math.round(r.bottom + 8 + ph > innerHeight - 8 ? Math.max(8, innerHeight - ph - 8) : r.bottom + 8)}px`;
}
function setPop(open, focusBack = true) {
  if (open) { const c = $("#catPop"); if (c && !c.hidden) c.hidden = true; }
  pop.hidden = !open;
  scrim.hidden = !(open && matchMedia("(max-width: 600px)").matches);
  btn.setAttribute("aria-expanded", String(open));
  if (open) { drawPop(); place(); const f = $(".fChip", pop); if (f) f.focus({ preventScroll: true }); } else if (focusBack) btn.focus({ preventScroll: true });
}


  pop = document.createElement("div"); pop.className = "catPop"; pop.id = "filterPop"; pop.hidden = true;
  pop.setAttribute("role", "dialog"); pop.setAttribute("aria-label", "Filter events");
  pop.innerHTML = '<div class="catHead"><i class="fIco fHeadIco" style="--ic:#7b9cff">'+ICO('<path d="M3 5h18l-7 8v6l-4-2v-4z"/>')+'</i><span><b>Filter</b><small></small></span><button type="button" class="btn catAll">Reset</button></div><div class="fBody"></div><div class="catFoot">Filtered events leave the clock and the lists. Nothing is deleted.</div>';
  scrim = document.createElement("div"); scrim.className = "catScrim"; scrim.hidden = true;
  document.body.append(scrim, pop);
  body = $(".fBody", pop); sub = $(".catHead small", pop); reset = $(".catAll", pop);
  btn.addEventListener("click", () => setPop(pop.hidden));
  scrim.addEventListener("click", () => setPop(false));
  body.addEventListener("click", (e) => {
    const h = e.target.closest(".fSecHead");
    if (h) { const g = h.dataset.sec; openSecs.has(g) ? openSecs.delete(g) : openSecs.add(g); instances.forEach((i) => i.refresh()); return; }
    const al = e.target.closest(".fAll");
    if (al) {
      const g = al.dataset.g, none = al.dataset.act === "none", sec = sections().find((x) => x.g === g), ids = sec ? sec.items.map((i) => i.id) : [];
      if (g === "cat") commitHiddenCats(none ? ids : []);
      else if (g === "place") state.display.hiddenPlaces = none ? ids : [];
      else if (g === "time") state.display.hiddenTimes = none ? ids : [];
      else state.display.priOnly = [];
      commit(); return;
    }
    const c = e.target.closest(".fChip"); if (!c) return;
    const id = c.dataset.id, on = c.getAttribute("aria-pressed") === "true";
    if (c.dataset.g === "cat") { const h = state.display.hiddenCats.filter((x) => x !== id); commitHiddenCats(on ? [...h, id] : h); commit(); return; }
    if (c.dataset.g === "place") { const h = hiddenPlaces().filter((x) => x !== id); state.display.hiddenPlaces = on ? [...h, id] : h; }
    else if (c.dataset.g === "time") { const h = hiddenTimes().filter((x) => x !== id); state.display.hiddenTimes = on ? [...h, id] : h; }
    else { const h = priOnly().filter((x) => x !== id); state.display.priOnly = on ? h : [...h, id]; }
    commit();
  });
  reset.addEventListener("click", () => { state.display.hiddenPlaces = []; state.display.hiddenTimes = []; state.display.priOnly = []; commitHiddenCats([]); commit(); });
  closeOnOutside(pop, () => setPop(false, false), { keep: [btn, ".ddLayer"], capture: true });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !pop.hidden) { e.stopPropagation(); setPop(false); } }, true);
  addEventListener("resize", () => { if (!pop.hidden) place(); });
  document.addEventListener("cards-rendered", () => { if (!pop.hidden) drawPop(); });
  const inst = { refresh }; instances.push(inst); refresh();
  return inst;
}

/** Start-up work of this module. main.js calls it once, in load order. */
let seg;
export function refresh() {
  if (seg) [...seg.children].forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.o === state.display.labelOrder)));
  refreshAll();
}
export function init() {
  seg = $(".agSeg");
  setPlaceFilter(hides);
  mountFilter($("#filterBtn"));
  seg.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-o]"); if (!b) return;
    const sel = $("#labelOrder"); sel.value = b.dataset.o; sel.dispatchEvent(new Event("change", { bubbles: true }));
    refresh();
  });
  document.addEventListener("agenda-rebuild", refresh);
  refresh();
}
