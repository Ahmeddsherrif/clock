/* One shared "what does adding create?" mode: which KIND (event, place, ...) the top switch is on. Used by the header, the
   dial's hover "+", the events list, Today / Plan / Design and the calendar, so they all agree.
   Nothing here names a kind: the switch buttons, hotkeys and colours are built from the KINDS registry (shared/item-kinds.js),
   so a new kind appears in every switch by adding its registry entry. */
import { uiMode, setUiMode } from "./mode-state.js";
import { KINDS, DEFAULT_KIND, toolbarKinds } from "../shared/item-kinds.js";

export const addMode = () => uiMode().kind;
export const isKind = (k) => uiMode().kind === k;
const subs = [];
export const onAddMode = (fn) => subs.push(fn);
function paintBody() { const t = KINDS[uiMode().kind].toolbar; if (t && document.body) { document.body.style.setProperty("--kind-accent", t.accent); document.body.style.setProperty("--kind-ink", t.ink); } }   // CSS can colour by the active kind: var(--kind-accent)
export function setAddMode(k) {
  if (!KINDS[k]) k = DEFAULT_KIND;
  if (k === uiMode().kind) return;
  setUiMode({ kind: k }); paintBody();
  document.querySelectorAll("[data-addmode]").forEach(paint);
  subs.forEach((f) => f(k));
}
const esc = (t) => String(t).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
function paint(b) {
  const kinds = toolbarKinds(), cur = uiMode().kind, i = Math.max(0, kinds.findIndex((k) => k.id === cur));
  b.dataset.mode = cur;
  b.style.setProperty("--n", String(kinds.length)); b.style.setProperty("--i", String(i));   // the thumb: width 1/n, slides i steps
  const t = KINDS[cur].toolbar; if (t) { b.style.setProperty("--kind-accent", t.accent); b.style.setProperty("--kind-ink", t.ink); }
  b.querySelectorAll("button[data-add]").forEach((x) => x.setAttribute("aria-pressed", String(x.dataset.add === cur)));
}
/** one segmented switch with a sliding thumb: "Event | Place | ...". The same component is used by the dock, the design / plan bar and the calendar bar. */
export function mountAddSwitch(parent, cls = "") {
  const d = document.createElement("div");
  d.className = "addModeSeg " + cls; d.dataset.addmode = "seg"; d.setAttribute("role", "group"); d.setAttribute("aria-label", "What adding creates");
  d.innerHTML = `<i class="amThumb" aria-hidden="true"></i>` + toolbarKinds().map((k) =>
    `<button type="button" data-add="${esc(k.id)}" title="${esc(k.toolbar.title || "")}">${k.toolbar.icon}<span>${esc(k.toolbar.label)}</span></button>`).join("");
  d.addEventListener("click", (e) => { const b = e.target.closest("button[data-add]"); if (b) setAddMode(b.dataset.add); });
  parent.append(d); paint(d); return d;
}
/** a small floating dock at the top centre of the clock page, shown in Today (design / plan have the switch in their own bar, the calendar in its bar) */
export function initHeaderToggle() {
  paintBody();
  if (document.getElementById("addModeDock")) return;
  const dock = document.createElement("div"); dock.id = "addModeDock"; dock.className = "addModeDock";
  mountAddSwitch(dock, "big"); document.body.append(dock);
  document.addEventListener("keydown", (e) => {   // a kind's hotkey toggles it on / off (back to the default kind); the calendar keeps its own
    if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest("input, select, textarea, [contenteditable], .eventSettingsDialog")) return;
    const cal = document.getElementById("calWin"); if (cal && !cal.hidden) return;
    const k = toolbarKinds().find((x) => x.toolbar.hotkey && x.toolbar.hotkey.toLowerCase() === e.key.toLowerCase());
    if (k) setAddMode(addMode() === k.id ? DEFAULT_KIND : k.id);
  });
}
