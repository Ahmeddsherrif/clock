import { closeOnOutside } from "../ui/dismiss.js";
import { $ } from "../core/constants.js";
import { eventsForDate, clockNow, catHidden } from "../schedule/day-view.js";
import { closeQuick } from "../events/quick-add.js";
import { commitHiddenCats } from "../events/category-visibility.js";
import { setVisPop, setCatUiReady, setVisReady, applyVis } from "./visibility-menu.js";
import { state } from "../store/data.js";
import { clampLeft } from "../ui/popup-position.js";
import { hiddenCats } from "../schedule/filters.js";

let catBtn, catStack, catLbl;
let catPop;
let catScrim;
let catBody, catSub, catAll;
const catRows = () => {
  const today = eventsForDate(clockNow());
  const rows = state.categories.map((c) => ({ id: c.id, name: c.name, color: c.color }));
  if (today.some((l) => !l.cat) || catHidden("")) rows.push({ id: "", name: "No category", color: state.uncategorizedColor });
  rows.forEach((r) => { r.off = catHidden(r.id); r.n = today.filter((l) => (l.cat || "") === r.id).length; });
  return rows;
};
export function refreshCatUI() {
  const rows = catRows(), off = rows.filter((r) => r.off).length;
  // the button: a stack of category dots (hollow = hidden) and a short status
  catStack.textContent = "";
  rows.slice(0, 4).forEach((r) => {
    const i = document.createElement("i");
    i.style.setProperty("--c", r.color); i.classList.toggle("off", r.off);
    catStack.append(i);
  });
  catLbl.textContent = off === 0 ? "Categories" : off === rows.length ? "All hidden" : `${off} hidden`;
  catBtn.classList.toggle("some", off > 0);
  catBtn.setAttribute("aria-label", off ? `Categories: ${off} of ${rows.length} hidden` : "Categories: all shown");
  // the pop-up: rebuilt only when the list of categories changed, otherwise updated in place (keeps keyboard focus)
  if (catPop.hidden) return;
  const key = rows.map((r) => r.id).join("\u0001");
  if (catBody.dataset.key !== key) {
    catBody.dataset.key = key; catBody.textContent = "";
    rows.forEach((r, n) => {
      const row = document.createElement("label");
      row.className = "catRow"; row.dataset.id = r.id;
      row.htmlFor = `catSw${n}`;   // explicit: a <button> inside a label is labelable too and would otherwise win
      row.innerHTML = `<i class="catDot"></i><span class="catTxt"><b></b><small></small></span><button type="button" class="catOnly" aria-pressed="false">Only</button><input type="checkbox" class="sw" id="catSw${n}" />`;
      catBody.append(row);
    });
  }
  rows.forEach((r) => {
    const row = [...catBody.children].find((el) => el.dataset.id === r.id);
    if (!row) return;
    row.style.setProperty("--c", r.color);
    row.classList.toggle("off", r.off);
    $("b", row).textContent = r.name;
    $("small", row).textContent = r.off ? "Hidden" : r.n ? `${r.n} today` : "Nothing today";
    const input = $("input", row);
    input.checked = !r.off;
    input.setAttribute("aria-label", `Show ${r.name} on the clock`);
    const only = $(".catOnly", row);
    const solo = !r.off && rows.every((o) => o === r || o.off);
    only.setAttribute("aria-pressed", String(solo && rows.length > 1));
    only.setAttribute("aria-label", solo && rows.length > 1 ? `Show all categories again` : `Show only ${r.name}`);
    only.hidden = rows.length < 2;
  });
  catSub.textContent = off === 0 ? "All shown on the clock" : `${rows.length - off} of ${rows.length} shown on the clock`;
  catAll.disabled = off === 0;
}
function placeCatPop() {
  if (matchMedia("(max-width: 600px)").matches) { catPop.style.left = catPop.style.top = ""; return; }
  const r = catBtn.getBoundingClientRect(), pw = catPop.offsetWidth, ph = catPop.offsetHeight;
  const left = clampLeft(r.left, pw);
  let top = r.bottom + 8;
  if (top + ph > innerHeight - 8) top = Math.max(8, innerHeight - ph - 8);
  catPop.style.left = `${Math.round(left)}px`; catPop.style.top = `${Math.round(top)}px`;
  catPop.style.transformOrigin = `${Math.round(Math.max(16, r.left + r.width / 2 - left))}px 0`;
}
function setCatPop(open, focusBack = true) {
  if (open) { setVisPop(false); closeQuick(); }
  catPop.hidden = !open;
  catScrim.hidden = !(open && matchMedia("(max-width: 600px)").matches);
  catBtn.setAttribute("aria-expanded", String(open));
  if (open) {
    refreshCatUI(); placeCatPop();
    const first = $("input", catPop); if (first) first.focus({ preventScroll: true });
  } else if (focusBack) catBtn.focus({ preventScroll: true });
}

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  /* ---- categories dropdown (events window, top left): hide / show a category on the spot ---- */
  catBtn = $("#catBtn");
  catStack = $(".catStack", catBtn);
  catLbl = $(".catLbl", catBtn);
  catPop = document.createElement("div");
  catPop.className = "catPop";
  catPop.id = "catPop";
  catPop.hidden = true;
  catPop.setAttribute("role", "dialog");
  catPop.setAttribute("aria-label", "Show or hide categories");
  catPop.innerHTML = '<div class="catHead"><span><b>Categories</b><small></small></span><button type="button" class="btn catAll">Show all</button></div><div class="catBody"></div><div class="catFoot">Hidden categories leave the clock and the list. Nothing is deleted.</div>';
  catScrim = document.createElement("div");
  catScrim.className = "catScrim";
  catScrim.hidden = true;
  document.body.append(catScrim, catPop);
  catBody = $(".catBody", catPop);
  catSub = $(".catHead small", catPop);
  catAll = $(".catAll", catPop);
  catBtn.addEventListener("click", () => setCatPop(catPop.hidden));
  catScrim.addEventListener("click", () => setCatPop(false));
  catBody.addEventListener("change", (e) => {
    const row = e.target.closest(".catRow");
    if (!row) return;
    const id = row.dataset.id, hidden = hiddenCats().filter((x) => x !== id);
    commitHiddenCats(e.target.checked ? hidden : [...hidden, id]);
  });
  catBody.addEventListener("click", (e) => {
    const only = e.target.closest(".catOnly");
    if (!only) return;
    e.preventDefault();   // a button inside the row's label: don't also flip the switch
    const id = only.closest(".catRow").dataset.id, rows = catRows();
    const solo = rows.every((r) => (r.id === id ? !r.off : r.off));
    commitHiddenCats(solo ? [] : rows.filter((r) => r.id !== id).map((r) => r.id));
  });
  catAll.addEventListener("click", () => commitHiddenCats([]));
  closeOnOutside(catPop, () => setCatPop(false, false), { keep: [catBtn, ".ddLayer"], capture: true });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !catPop.hidden) { e.stopPropagation(); setCatPop(false); }
  }, true);
  addEventListener("resize", () => { if (!catPop.hidden) { placeCatPop(); catScrim.hidden = !matchMedia("(max-width: 600px)").matches; } });
  setCatUiReady(true);
  refreshCatUI();

  setVisReady(true);
  applyVis();
}
