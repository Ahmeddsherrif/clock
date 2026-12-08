import { body, $, phone, $$ } from "./setup.js";

let valueDesc;
const CHECK = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
const CARET = '<svg class="ddCaret" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
let layer;
let menu, list, sheetTitle;

export let active = null; // { sel, btn }
let cursor = -1; // highlighted option index
let typed = "", typedT = 0;

const optText = (o) => (o.textContent || o.label || o.value || "").trim();

function syncButton(sel) {
  const btn = sel._ddBtn;
  if (!btn) return;
  const o = sel.options[sel.selectedIndex];
  btn.firstElementChild.textContent = o ? optText(o) : "";
  if (o && sel._paint) sel._paint(btn.firstElementChild, o);   // a select may draw its own labels (coloured prefixes)
  btn.disabled = sel.disabled;
  btn.classList.toggle("empty", !o);
  const w = btn.parentNode; if (w && w.classList) for (const c of ["custom", "picked"]) w.classList.toggle("dd-" + c, sel.classList.contains(c));   // state classes follow the select
}

function enhance(sel) {
  if (sel._dd || sel.closest(".ddLayer")) return;
  sel._dd = true;
  const wrap = document.createElement("span");
  wrap.className = "dd " + [...sel.classList].map((c) => "dd-" + c).join(" ");
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "ddBtn";
  btn.setAttribute("aria-haspopup", "listbox");
  btn.setAttribute("aria-expanded", "false");
  btn.innerHTML = "<span></span>" + CARET;
  const label = sel.getAttribute("aria-label");
  if (label) btn.setAttribute("aria-label", label);
  sel.parentNode.insertBefore(wrap, sel);
  wrap.append(btn, sel);        // button first so a wrapping <label> activates it
  sel.classList.add("ddNative");
  sel.tabIndex = -1;
  sel.setAttribute("aria-hidden", "true");
  sel._ddBtn = btn;

  // programmatic `.value = x` must refresh the visible label
  Object.defineProperty(sel, "value", {
    configurable: true,
    get() { return valueDesc.get.call(this); },
    set(v) { valueDesc.set.call(this, v); syncButton(this); if (active && active.sel === this) renderList(); },
  });
  sel.addEventListener("change", () => syncButton(sel));
  new MutationObserver(() => { wrap.hidden = sel.hidden; syncButton(sel); if (active && active.sel === sel) renderList(); })
    .observe(sel, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled", "label", "hidden"] });
  btn.addEventListener("click", () => (active && active.sel === sel ? closeMenu() : openMenu(sel)));
  btn.addEventListener("keydown", (e) => {
    if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) { e.preventDefault(); openMenu(sel); }
    else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) { typeahead(sel, e.key, true); }
  });
  wrap.hidden = sel.hidden;
  syncButton(sel);
}

function renderList() {
  if (!active) return;
  const { sel } = active;
  list.textContent = "";
  [...sel.options].forEach((o, i) => {
    const li = document.createElement("div");
    li.className = "ddOpt";
    li.setAttribute("role", "option");
    li.dataset.i = i;
    li.id = "ddo" + i;
    li.setAttribute("aria-selected", String(i === sel.selectedIndex));
    li.disabled = o.disabled;
    li.innerHTML = '<span class="ddTxt"></span><span class="ddTick">' + CHECK + "</span>";
    li.firstChild.textContent = optText(o);
    if (sel._paint) sel._paint(li.firstChild, o);
    if (o.disabled) li.setAttribute("aria-disabled", "true");
    list.appendChild(li);
  });
  highlight(cursor);
}

function highlight(i, scroll = true) {
  const items = list.children;
  if (!items.length) return;
  cursor = Math.max(0, Math.min(items.length - 1, i));
  [...items].forEach((el, k) => el.classList.toggle("hot", k === cursor));
  menu.setAttribute("aria-activedescendant", items[cursor].id);
  if (scroll) items[cursor].scrollIntoView({ block: "nearest" });
}

function position() {
  if (!active) return;
  layer.classList.toggle("sheet", phone.matches);
  if (phone.matches) { menu.style.cssText = ""; return; }
  const r = active.btn.getBoundingClientRect();
  const vh = innerHeight, vw = innerWidth, gap = 6;
  menu.style.minWidth = Math.max(r.width, 120) + "px";
  menu.style.maxHeight = "";
  const mh = Math.min(menu.scrollHeight, 320);
  const below = vh - r.bottom - gap - 8, above = r.top - gap - 8;
  const openUp = below < Math.min(mh, 200) && above > below;
  const maxH = Math.max(120, Math.min(320, openUp ? above : below));
  menu.style.maxHeight = maxH + "px";
  const w = menu.offsetWidth;
  let left = r.left;
  if (left + w > vw - 8) left = Math.max(8, r.right - w);
  menu.style.left = left + "px";
  menu.style.right = "auto";
  if (openUp) { menu.style.top = "auto"; menu.style.bottom = vh - r.top + gap + "px"; }
  else { menu.style.bottom = "auto"; menu.style.top = r.bottom + gap + "px"; }
}

function openMenu(sel) {
  if (sel.disabled) return;
  if (active) closeMenu(false);
  active = { sel, btn: sel._ddBtn };
  cursor = sel.selectedIndex;
  sheetTitle.textContent = sel.getAttribute("aria-label") || labelText(sel) || "Choose";
  layer.hidden = false;
  active.btn.setAttribute("aria-expanded", "true");
  renderList();
  position();
  highlight(cursor);
  menu.focus({ preventScroll: true });
}
function labelText(sel) {
  const l = sel.closest("label, .row");
  const s = l && l.querySelector(":scope > span");
  return s ? s.textContent.trim() : "";
}

function closeMenu(refocus = true) {
  if (!active) return;
  const { btn } = active;
  btn.setAttribute("aria-expanded", "false");
  active = null; layer.hidden = true; list.textContent = "";
  if (refocus) btn.focus({ preventScroll: true });
}

function choose(i) {
  if (!active) return;
  const { sel } = active;
  const o = sel.options[i];
  if (!o || o.disabled) return;
  const changed = sel.selectedIndex !== i;
  sel.selectedIndex = i;
  syncButton(sel);
  closeMenu();
  if (changed) {
    sel.dispatchEvent(new Event("input", { bubbles: true }));
    sel.dispatchEvent(new Event("change", { bubbles: true }));
  }
}

function typeahead(sel, ch, fromButton) {
  clearTimeout(typedT);
  typed += ch.toLowerCase();
  typedT = setTimeout(() => { typed = ""; }, 700);
  const opts = [...sel.options];
  const start = fromButton ? sel.selectedIndex + (typed.length === 1 ? 1 : 0) : cursor + (typed.length === 1 ? 1 : 0);
  const order = [...opts.keys()].map((k) => (k + start) % opts.length);
  const hit = order.find((k) => optText(opts[k]).toLowerCase().startsWith(typed));
  if (hit === undefined) return;
  if (fromButton) {
    sel.selectedIndex = hit; syncButton(sel);
    sel.dispatchEvent(new Event("input", { bubbles: true }));
    sel.dispatchEvent(new Event("change", { bubbles: true }));
  } else highlight(hit);
}

const scan = (root) => {
  if (root.nodeType !== 1) return;
  if (root.tagName === "SELECT") enhance(root);
  else $$("select", root).forEach(enhance);
};

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  /* ------------------------------------------------------------------ *
   *  custom dropdowns
   * ------------------------------------------------------------------ */
  valueDesc = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value");

  // one shared popup for the whole page
  layer = document.createElement("div");
  layer.className = "ddLayer";
  layer.hidden = true;
  layer.innerHTML = '<div class="ddScrim"></div><div class="ddMenu" role="listbox" tabindex="-1"><div class="ddSheetHead"><b></b><button type="button" class="ddDone">Done</button></div><div class="ddList"></div></div>';
  body.appendChild(layer);
  menu = $(".ddMenu", layer);
  list = $(".ddList", layer);
  sheetTitle = $(".ddSheetHead b", layer);
  // keep the app's "click outside closes the panel" handlers from firing while a menu is used
  ["pointerdown", "mousedown", "touchstart", "click"].forEach((t) => layer.addEventListener(t, (e) => e.stopPropagation()));

  list.addEventListener("click", (e) => {
    const o = e.target.closest(".ddOpt");
    if (o) choose(Number(o.dataset.i));
  });
  list.addEventListener("pointermove", (e) => {
    const o = e.target.closest(".ddOpt");
    if (o && Number(o.dataset.i) !== cursor) highlight(Number(o.dataset.i), false);
  });
  $(".ddScrim", layer).addEventListener("click", () => closeMenu());
  $(".ddDone", layer).addEventListener("click", () => closeMenu());
  menu.addEventListener("keydown", (e) => {
    const n = list.children.length;
    if (e.key === "ArrowDown") { e.preventDefault(); highlight(cursor + 1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); highlight(cursor - 1); }
    else if (e.key === "Home") { e.preventDefault(); highlight(0); }
    else if (e.key === "End") { e.preventDefault(); highlight(n - 1); }
    else if (e.key === "PageDown") { e.preventDefault(); highlight(cursor + 8); }
    else if (e.key === "PageUp") { e.preventDefault(); highlight(cursor - 8); }
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); choose(cursor); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeMenu(); }
    else if (e.key === "Tab") { closeMenu(false); }
    else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) typeahead(active.sel, e.key, false);
  });
  // capture so Escape closes the dropdown before the app's own Escape handler closes a panel
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && active) { e.preventDefault(); e.stopPropagation(); closeMenu(); }
  }, true);
  addEventListener("resize", () => { if (active) position(); });
  // scrolling the page behind an anchored popover closes it; scrolling the popover itself must not
  addEventListener("scroll", (e) => { if (active && !phone.matches && !layer.contains(e.target)) closeMenu(false); }, true);
  scan(document.body);
  new MutationObserver((muts) => muts.forEach((m) => m.addedNodes.forEach(scan)))
    .observe(document.body, { childList: true, subtree: true });
}
