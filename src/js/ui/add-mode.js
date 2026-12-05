/* One shared "what does adding create?" mode: an event or a place. Used by the header, the dial's hover "+", the
   events list, Today / Plan / Design and the calendar, so they all agree. Places always need a time (never unscheduled). */
let mode = "event";
export const addMode = () => mode;
export const isPlaceMode = () => mode === "place";
const subs = [];
export const onAddMode = (fn) => subs.push(fn);
export function setAddMode(k) {
  k = k === "place" ? "place" : "event";
  if (k === mode) return;
  mode = k;
  document.body.classList.toggle("addPlaceMode", k === "place");
  document.querySelectorAll("[data-addmode]").forEach(paint);
  subs.forEach((f) => f(k));
  document.dispatchEvent(new CustomEvent("add-mode-changed", { detail: k }));
}
function paint(b) { b.dataset.mode = mode; b.querySelectorAll("button[data-add]").forEach((x) => x.setAttribute("aria-pressed", String(x.dataset.add === mode))); }
const ICON = {
  event: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M8 3v4M16 3v4M3.5 10h17M12 13.5v4M10 15.5h4"/></svg>',
  place: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.6"/></svg>',
};
/** one segmented switch with a sliding thumb: "Event | Place". The same component is used by the dock, the design / plan bar and the calendar bar. */
export function mountAddSwitch(parent, cls = "") {
  const d = document.createElement("div");
  d.className = "addModeSeg " + cls; d.dataset.addmode = "seg"; d.setAttribute("role", "group"); d.setAttribute("aria-label", "What adding creates");
  d.innerHTML = `<i class="amThumb" aria-hidden="true"></i><button type="button" data-add="event" title="Add events (E)">${ICON.event}<span>Event</span></button><button type="button" data-add="place" title="Add places: where you are during the day (P). Places always have a time.">${ICON.place}<span>Place</span></button>`;
  d.addEventListener("click", (e) => { const b = e.target.closest("button[data-add]"); if (b) setAddMode(b.dataset.add); });
  parent.append(d); paint(d); return d;
}
/** a small floating dock at the top centre of the clock page, shown in Today (design / plan have the switch in their own bar, the calendar in its bar) */
export function initHeaderToggle() {
  if (document.getElementById("addModeDock")) return;
  const dock = document.createElement("div"); dock.id = "addModeDock"; dock.className = "addModeDock";
  mountAddSwitch(dock, "big"); document.body.append(dock);
  document.addEventListener("keydown", (e) => {   // E / P on the clock page (the calendar keeps its own)
    if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest("input, select, textarea, [contenteditable], .eventSettingsDialog")) return;
    const cal = document.getElementById("calWin"); if (cal && !cal.hidden) return;
    if (e.key === "p" || e.key === "P") setAddMode(addMode() === "place" ? "event" : "place");   // (E already shows / hides events)
  });
}
