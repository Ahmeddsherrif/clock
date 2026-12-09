/**
 * The list window of a kind ("Places", and any later kind): a search box, one group card ("All places", a count, a + button) and one row
 * per item with the name, time, settings gear and delete. Made once from KINDS[kind] (noun, ui.emptyList, ui.groupAllLabel, ui.cssPrefix);
 * the kind passes in only what it knows:
 *   api.listed()            the items to list (this day / template)
 *   api.editable(item)      false: the row is read-only ("belongs to another mode")
 *   api.applies(item)       does the item apply today (a template item that does not is shown dimmed)
 *   api.tplName(id)         name of a template
 *   api.color(item)         the item's colour on the dial
 *   api.lenOf(item)         minutes
 *   api.commit()            save + redraw
 *   api.remove(item)        delete with undo
 *   api.openSettings(item, anchor)
 *   api.add()               open the add pop-up
 *   api.afterDraw?()        extra work after every redraw
 * Returns { draw, setOrder }. The list boxes are the elements with the class `<prefix>List` (the window and any other place that shows it).
 */
import { mkEl } from "../core/utils.js";
import { GEAR_ICON } from "../core/constants.js";
import { fmt12, durText } from "../domain/time.js";
import { paintName } from "../core/prefix.js";
import { categories } from "../store/selectors.js";
import { KINDS } from "./item-kinds.js";
import { groupShell, groupHeadButtons } from "./group-card.js";

const SORTS = {
  time: (a, b) => a.start - b.start,
  name: (a, b) => String(a.name).localeCompare(String(b.name)),
  color: (a, b) => String(a.color).localeCompare(String(b.color)),
};

export function createKindList(kind, api) {
  const K = KINDS[kind], P = K.ui.cssPrefix, Noun = K.noun.charAt(0).toUpperCase() + K.noun.slice(1);
  let query = "", order = "time"; const shut = new Set();   // search text, sort, collapsed groups (this session)
  const catColor = (p) => { const c = categories().find((x) => x.id === p.cat); return c ? c.color : p.color; };

  function draw() {
    document.querySelectorAll(`.${P}List`).forEach(drawInto);
    document.querySelectorAll(`.${P}Count`).forEach((c) => {
      const all = api.listed(), n = all.length, on = all.filter((p) => p.enabled !== false).length;
      c.textContent = n ? `${on} of ${n} on${c.closest(".lwin") ? " · double-click a name to rename, a row for settings" : ""}` : "None yet";
    });
    if (api.afterDraw) api.afterDraw();
  }
  function drawInto(box) {
    if (!box._built) {
      box._built = true; box.textContent = "";
      const bar = mkEl("div", `${P}Bar`, `<input type="search" class="${P}Find" placeholder="Find a ${K.noun}" aria-label="Find a ${K.noun}" autocomplete="off" spellcheck="false" />`);
      bar.firstChild.addEventListener("input", (e) => { query = e.target.value.trim().toLowerCase(); draw(); });
      box.append(bar, mkEl("div", `${P}Groups`));
    }
    const list = api.listed(), bar = box.firstChild, gbox = box.lastChild, find = bar.firstChild;
    bar.hidden = list.length < 5;
    if (find.value.trim().toLowerCase() !== query) find.value = query;
    gbox.textContent = "";
    if (!list.length) { gbox.append(mkEl("p", `${P}Empty`, K.ui.emptyList)); return; }
    const shown = list.filter((p) => !query || `${p.name}`.toLowerCase().includes(query));
    if (!shown.length) { gbox.append(mkEl("p", `${P}Empty`, `No ${K.noun} matches.`)); return; }
    const cmp = { ...SORTS, length: (a, b) => api.lenOf(b) - api.lenOf(a) }[order] || SORTS.time;
    const closed = shut.has("all"), { sec, head, items } = groupShell("#959cab");
    items.hidden = closed;
    const { toggle, add } = groupHeadButtons({ name: K.ui.groupAllLabel, count: shown.length, closed, addLabel: `Add ${K.noun}`,
      onToggle: () => { if (shut.has("all")) shut.delete("all"); else shut.add("all"); draw(); }, onAdd: () => api.add() });
    head.append(toggle, add);
    shown.sort(cmp).forEach((p) => items.append(row(p)));
    sec.append(items); gbox.append(sec);
  }

  /* a row is an event row: icon, name, time, gear (settings) and × (delete); double-click the name to rename, the row for settings */
  function row(p) {
    const on = p.enabled !== false, ok = api.editable(p);
    const r = mkEl("div", `lrow ${P}Row` + (on ? "" : " off") + (ok ? "" : " ro") + (p.tpl && !api.applies(p) ? " idle" : "") + (p.tpl ? " isHabit" : ""));
    r.dataset.id = p.id; r.style.setProperty("--c", catColor(p)); r.style.setProperty("--pc", api.color(p));
    r.innerHTML = `<i class="${P}Ico"></i><span class="rowLabel"><span class="category"></span><button type="button" class="eventName"></button></span><span class="t"></span><span class="eventRowActions"><button type="button" class="eventAction" data-pl-settings>${GEAR_ICON}</button><button type="button" class="eventAction deleteEventAction" data-pl-delete>×</button></span>`;
    const nm = r.querySelector(".eventName"), g = r.querySelector("[data-pl-settings]"), x = r.querySelector("[data-pl-delete]");
    r.querySelector(".category").textContent = p.tpl && api.tplName(p.tpl) ? api.tplName(p.tpl) : p.date ? "this day" : "";
    paintName(nm, p.name); nm.setAttribute("aria-label", `${p.name}, press Enter to rename`); nm.title = "Double-click to rename, or press Enter";
    r.querySelector(".t").textContent = `${fmt12(p.start)} – ${fmt12(p.end)}`; r.querySelector(".t").title = durText(api.lenOf(p));
    g.setAttribute("aria-label", `Edit settings for ${p.name}`); x.setAttribute("aria-label", `Delete ${p.name}`);
    if (!ok) { r.title = "Belongs to another mode: switch mode to edit it"; g.disabled = x.disabled = true; return r; }
    const rename = () => {
      const inp = mkEl("input", `txt ${P}Ren`); inp.value = p.name; inp.maxLength = 24; inp.setAttribute("aria-label", `${Noun} name`);
      nm.replaceWith(inp); inp.focus(); inp.select();
      let done = false;
      const fin = (save) => { if (done) return; done = true; const v = inp.value.trim(); if (save && v && v !== p.name) { p.name = v.slice(0, 24); api.commit(); } else draw(); };
      inp.onkeydown = (e) => { e.stopPropagation(); if (e.key === "Enter") fin(true); else if (e.key === "Escape") fin(false); };
      inp.onblur = () => fin(true);
    };
    nm.onclick = (e) => { if (e.detail === 0) rename(); };
    nm.ondblclick = (e) => { e.stopPropagation(); rename(); };
    g.onclick = (e) => { e.stopPropagation(); api.openSettings(p, g); };
    x.onclick = (e) => { e.stopPropagation(); api.remove(p); };
    r.ondblclick = (e) => { if (!e.target.closest(`.eventName, .${P}Ren, .eventAction`)) api.openSettings(p, g); };
    return r;
  }
  return { draw, setOrder: (o) => { order = o; draw(); } };
}
