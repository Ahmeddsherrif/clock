import { $, CAT_COLORS, isCore, uid } from "../core/constants.js";
import { col } from "../state/schema.js";
import { save } from "../sync/persistence.js";
import { buildFace } from "../dial/build-face.js";
import { pushUndo } from "../components/undo-bar.js";
import { buildAgenda } from "../sidebar/agenda-list.js";
import { lwCollapsed } from "../windows/window-state.js";
import { renderLabelList } from "../windows/events-list.js";
import { toast } from "../components/toast.js";
import { subscribe, emit } from "../store/bus.js";
import { state } from "../store/data.js";

export let quick, qForm;
export let qCat = null, qModel = null;
/* One category picker for the add pop-up and the event settings: a chip per category, "+" makes a new one,
   tapping the chosen chip again clears it. get() says which is chosen, set(id) stores a choice, done() runs after a pick. */
const catPickers = [];
const nextCatColor = () => CAT_COLORS[Math.max(0, state.categories.filter((x) => !isCore(x.id)).length) % CAT_COLORS.length];
export function mountCatPicker(host, { get, set, done = () => {} }) {
  let draft = null;   // { color } while the new-category field is open
  const picker = { host, get, set, render, drafting: () => !!draft };
  function render() {
    host.textContent = "";
    const cur = get();
    state.categories.forEach((c) => {
      const b = document.createElement("button");
      b.type = "button"; b.className = "qc"; b.dataset.id = c.id; b.style.setProperty("--c", c.color);
      b.innerHTML = "<i></i><span></span>";
      $("span", b).textContent = c.name;
      b.setAttribute("aria-pressed", String(c.id === cur));
      host.appendChild(b);
    });
    if (draft) host.appendChild(newForm());
    else if (state.categories.length < 12) {
      const add = document.createElement("button");
      add.type = "button"; add.className = "qc qcAdd"; add.dataset.newCat = "1";
      add.textContent = "+"; add.title = "New category"; add.setAttribute("aria-label", "Add a new category");
      host.appendChild(add);
    }
  }
  function newForm() {
    const f = document.createElement("span");
    f.className = "qcNew"; f.style.setProperty("--c", draft.color);
    f.innerHTML = '<input type="color" aria-label="Category color" /><input type="text" class="txt" maxlength="14" placeholder="Category name" aria-label="New category name" autocomplete="off" /><button type="button" class="qcOk" aria-label="Create category" title="Create">✓</button><button type="button" class="qcNo" aria-label="Cancel" title="Cancel">✕</button>';
    const color = $('input[type="color"]', f), name = $("input.txt", f);
    color.value = draft.color;
    color.addEventListener("input", () => { draft.color = col(color.value, draft.color); f.style.setProperty("--c", draft.color); });
    const cancel = () => { draft = null; render(); done(); };
    name.addEventListener("keydown", (e) => {   // Enter here makes the category, not the event
      if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); commit(name.value); }
      else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); cancel(); }
    });
    color.addEventListener("keydown", (e) => e.stopPropagation());
    $(".qcOk", f).addEventListener("click", () => commit(name.value));
    $(".qcNo", f).addEventListener("click", cancel);
    requestAnimationFrame(() => name.focus());
    return f;
  }
  function commit(raw) {
    const nm = String(raw || "").trim().slice(0, 14);
    if (!nm) { const inp = $(".qcNew input.txt", host); if (inp) inp.focus(); return; }
    let k = state.categories.find((c) => c.name.toLowerCase() === nm.toLowerCase());   // same name: use that one
    if (!k) {
      if (state.categories.length >= 12) return toast("12 categories is the max");
      k = { id: uid(), name: nm, color: draft ? draft.color : nextCatColor() };
      state.categories.push(k);
      lwCollapsed.add(k.id);
      emit("categories");
      pushUndo(`Added category: ${k.name}`, () => {
        state.categories = state.categories.filter((x) => x !== k);
        state.display.hiddenCats = state.display.hiddenCats.filter((x) => x !== k.id);
        state.labels.forEach((l) => { if (l.cat === k.id) { l.cat = ""; l.color = state.uncategorizedColor; } });
        catPickers.forEach((x) => { if (x.host.isConnected) { if (x.get() === k.id) x.set(""); x.render(); } });
        renderLabelList(); buildFace(); buildAgenda(); save(); emit("categories");
      });
    }
    state.display.hiddenCats = state.display.hiddenCats.filter((x) => x !== k.id);   // a category you just made or picked must show
    draft = null;
    set(k.id);
    render(); renderLabelList(); save();
    done();
  }
  host.addEventListener("click", (e) => {
    if (e.target.closest("[data-new-cat]")) { draft = { color: nextCatColor() }; render(); return; }
    const b = e.target.closest(".qc");
    if (!b) return;
    set(b.dataset.id === get() ? "" : b.dataset.id);
    render(); done();
  });
  for (let i = catPickers.length - 1; i >= 0; i--) if (!catPickers[i].host.isConnected) catPickers.splice(i, 1);
  catPickers.push(picker);
  render();
  return picker;
}
/* Every picker (new-event pop-up, event settings, unscheduled cards) shows the same categories: whenever they change
   anywhere, each visible picker redraws, except one whose new-category field is open (that would eat what is typed). */
export function refreshCategoryPickers() { catPickers.forEach((x) => { if (x.host.isConnected && !x.drafting()) x.render(); }); }
export function setQCat(value) { return (qCat = value); }
export function setQModel(value) { return (qModel = value); }

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  subscribe("events", refreshCategoryPickers);       // categories added, removed, renamed or recoloured in the Events window
  subscribe("categories", refreshCategoryPickers);   // a category made from any picker
  quick = $("#quick");
  qForm = $("#qForm");
}
