/**
 * The forms of a TIMED kind (an item with a start and an end on the dial), made once for every kind:
 *   timedItemForm   the settings form of a scheduled item (opened in the shared settings window)
 *   openAddPopup    the small "add / edit" pop-up (name, time, length, category ...)
 *   cardForm        the settings form of an unscheduled (floating) card
 * What differs between kinds is data in KINDS[kind] (noun, ui.presets, ui.defaultNames, limits) and a few functions the kind
 * passes in `api`:
 *   api.items()                 the scheduled items of the kind (the saved list)
 *   api.lenOf(item)             minutes an item lasts
 *   api.clash(probe, start, len)  the item it would overlap, or undefined
 *   api.freeSlot(tpl, len, date)  { start, len } or null
 *   api.ctx()                   { tpl, date }: the template being designed / the day shown
 *   api.commit()                save + redraw after a change
 *   api.openSettings(item, anchor)   open the settings window for an item
 *   api.reveal?()               called after an add (turn the layer on)
 *   api.touch() / api.save()    card forms only: save + redraw the lists / save only
 */
import { emit } from "../store/bus.js";
import { mkEl } from "../core/utils.js";
import { ITEM_COLORS } from "../domain/palette.js";
import { mountCatPicker } from "../events/category-picker.js";
import { toMin, wrapDay, hhmm, fmt12 } from "../domain/time.js";
import { state } from "../store/data.js";
import { toast } from "../components/toast.js";
import { initT12 } from "../components/time-picker.js";
import { uid } from "../core/constants.js";
import { startName, commitName } from "../core/prefix.js";
import { placeBesidePoint } from "../ui/popup-position.js";
import { eventSettingsTitle, eventSettingsReturnFocus } from "../windows/window-state.js";
import { KINDS, getStore } from "./item-kinds.js";
import { mountPresets, mountSwatches, switchEl, POOL_FIELD_HTML, poolOfItem, applyPoolTo } from "./item-form-parts.js";
import { createPool } from "./card-store.js";
import { createItemPopup } from "./item-popup.js";
import { itemForm } from "./item-form.js";

const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const poolInputs = (root) => ({ times: root.querySelector("[data-f=pool]"), minutes: root.querySelector("[data-f=poolMin]") });

/** the settings form of a scheduled item of `kind`: the shared item form (shared/item-form.js) over this kind's start / end fields */
export function timedItemForm(kind, p, api) {
  const K = KINDS[kind], design = !!api.ctx().tpl, { lenOf } = api;
  const apply = (s, l) => {
    const hit = api.clash(p, s, l);
    if (hit) { toast(`That overlaps ${hit.name}: pick a free time`, "error"); return false; }
    p.start = wrapDay(s); p.end = wrapDay(s + l); api.commit(); return true;
  };
  /* the form talks time / durationMinutes; the item stores start / end. A change that would overlap is refused: the form repaints from here. */
  const model = new Proxy(p, {
    get: (t, k) => (k === "time" ? hhmm(t.start) : k === "durationMinutes" ? lenOf(t) : k === "alarm" ? false : t[k]),
    set: (t, k, v) => { if (k === "time") apply(toMin(v) % 1440, lenOf(t)); else if (k === "durationMinutes") apply(t.start, v); else t[k] = v; return true; },
  });
  const pl0 = poolOfItem(kind, p), pool = design ? { times: pl0 ? String(pl0.times) : "", minutes: String(pl0 ? pl0.minutes : lenOf(p)), note: "" } : null;
  return itemForm(kind, model, {
    pool, onPool: (key) => { if (key === "minutes" && !poolOfItem(kind, p)) return; applyPoolTo(kind, p, pool.times, pool.minutes, lenOf); api.commit(); },
    onChange: (f) => { if (f === "time" || f === "durationMinutes" || f === "length") return; if (f === "name") eventSettingsTitle.textContent = `${p.name} settings`; api.commit(); },
    onDuplicate: () => {
      const s = api.freeSlot(p.tpl || "", lenOf(p), p.date || "");
      if (!s) { toast(`No free time left for another ${K.noun}`); return; }
      const c = { ...p, id: uid(), name: (p.name + " 2").slice(0, K.limits.name), start: s.start, end: wrapDay(s.start + s.len) };
      api.items().push(c); api.commit(); api.openSettings(c, eventSettingsReturnFocus);
    },
  });
}

const popups = new Map();   // one add pop-up element per kind
/** the add / edit pop-up of `kind`: the SAME shared item form as the settings (shared/item-form.js, as a new item), with Add / Cancel.
 *  `at`: start minute (or undefined for the first free time); x, y: where the pointer is; `edit`: an item to change */
export function openAddPopup(kind, api, { at, len: want, x, y, edit } = {}) {
  const K = KINDS[kind], { lenOf } = api, list = api.items();
  const ctx = api.ctx(), design = !!ctx.tpl, tpl = edit ? edit.tpl || "" : ctx.tpl, date = edit ? edit.date || "" : design ? "" : ctx.date;
  let f = null;
  if (edit) f = { start: wrapDay(edit.start), len: lenOf(edit) };
  else if (typeof at === "number") {
    const probe = { id: "_", tpl, date, enabled: true };
    for (const len of [...(want ? [want] : []), 240, 210, 180, 150, 120, 90, 60, 30, 15, 5]) if (!f && !api.clash(probe, at, len)) f = { start: wrapDay(at), len };
    if (!f) { const b = api.clash(probe, at, 5); toast(`${b ? b.name : `Another ${K.noun}`} is already at ${fmt12(wrapDay(at))}: pick a free time`, "error"); return; }
  } else f = api.freeSlot(tpl, 240, date);
  if (!f) { toast(`The day is full: shorten a ${K.noun} to add another`); return; }
  const used = new Set(list.filter((o) => (o.tpl || "") === tpl && (o.date || "") === date).map((o) => o.color));
  const m = { id: edit ? edit.id : undefined, name: edit ? edit.name : startName(), time: hhmm(f.start), durationMinutes: f.len, cat: edit ? edit.cat || "" : "", urg: edit ? !!edit.urg : false, imp: edit ? !!edit.imp : false, enabled: true, alarm: false,
    color: edit ? edit.color : ITEM_COLORS.find((c) => !used.has(c)) || ITEM_COLORS[list.length % ITEM_COLORS.length] };
  const pl0 = edit && poolOfItem(kind, edit), pool = design ? { times: pl0 ? String(pl0.times) : "", minutes: String(pl0 ? pl0.minutes : f.len), note: "" } : null;
  let pq = popups.get(kind);
  const closePq = () => { if (pq) pq.hidden = true; if (!edit) emit("item-draft", { kind, off: true }); };
  if (!pq) { pq = createItemPopup(K.ui.popupClass || `${kind}Quick`, `New ${K.noun}`, closePq); popups.set(kind, pq); }
  pq.innerHTML = `<div class="qFormHost"></div><div class="qAct"><span class="evHint">${edit ? "Enter to save" : "Enter to add"}</span>${edit ? '<button type="button" class="btn" data-a="del">Delete</button>' : ""}<button type="button" class="btn" data-a="cancel">Cancel</button><button type="button" class="btn pri" data-a="add">${edit ? "Save" : "Add"}</button></div>`;
  if (edit) pq.setAttribute("aria-label", `Edit ${K.noun}`);
  // the not-yet-saved item is shown as a ghost wherever the kind is drawn (dial, calendar): one channel for every kind
  const draft = () => { if (!edit) emit("item-draft", { kind, name: m.name, color: m.color, start: toMin(m.time) % 1440, len: Math.max(1, Math.round(Number(m.durationMinutes)) || 1), date, tpl }); };
  const form = itemForm(kind, m, { isNew: true, pool, onChange: draft });   // the draft is edited in place; nothing is saved until Add
  pq.firstChild.append(form); draft();
  const q = (sel) => pq.querySelector(sel);
  const commitQ = () => {
    const start = toMin(m.time) % 1440, len = Math.round(Number(m.durationMinutes));
    if (!(len >= 1 && len <= K.limits.length)) { toast(`Length must be 1 to ${K.limits.length} minutes`, "error"); return; }
    const hit = api.clash({ id: edit ? edit.id : "_", tpl, date, enabled: true }, start, len);
    if (hit) { toast(`That overlaps ${hit.name}: pick a free time`, "error"); return; }
    const names = K.ui.defaultNames, name = commitName(m.name, names[list.length % names.length]);
    const poolN = pool ? Math.round(Number(pool.times)) : 0, poolMin = () => { const v = Math.round(Number(pool && pool.minutes)); return v >= 5 && v <= 1440 ? v : len; };
    if (!edit && design && poolN >= 1 && poolN <= 7) {   // a weekly pool: waits in Unscheduled until its sessions are placed
      createPool(kind, { name, times: poolN, minutes: poolMin(), silent: true, color: m.color, cat: m.cat || "", urg: m.urg, imp: m.imp, pos: null });
      closePq(); api.commit(); toast(`${name}: ${poolN} sessions a week. Drag it from Unscheduled onto the clock.`); return;
    }
    if (edit) {
      Object.assign(edit, { name, color: m.color, cat: m.cat || "", urg: m.urg, imp: m.imp, start, end: wrapDay(start + len) });
      if (design) applyPoolTo(kind, edit, pool.times, pool.minutes, lenOf);
      closePq(); api.commit(); return;
    }
    list.push({ id: uid(), name, icon: "", color: m.color, cat: m.cat || "", urg: m.urg, imp: m.imp, enabled: true, tpl, date, start, end: wrapDay(start + len) });
    if (api.reveal) api.reveal();
    closePq(); api.commit();
  };
  q("[data-a=add]").onclick = commitQ; q("[data-a=cancel]").onclick = closePq;
  const del = q("[data-a=del]"); if (del) del.onclick = () => { state[K.stores.items] = getStore(state, kind).filter((o) => o.id !== edit.id); closePq(); api.commit(); };
  pq.onkeydown = (e) => { if (e.key === "Enter" && !e.target.closest("button, select, summary")) { e.preventDefault(); commitQ(); } };
  pq.hidden = false;
  const cr = document.getElementById("clock") ? document.getElementById("clock").getBoundingClientRect() : null;
  placeBesidePoint(pq, typeof x === "number" ? x : cr ? cr.right - 40 : innerWidth / 2, typeof y === "number" ? y : cr ? cr.top + cr.height / 2 : innerHeight / 2);
  const nm = form.querySelector("[data-f=name]"); if (nm) nm.focus();
}

/** the settings form of an unscheduled card of `kind` (floating or docked): the same shared item form, without a time. A weekly pool's virtual card edits the pool itself. */
export function cardForm(kind, k, api) {
  const K = KINDS[kind], pq = k.pool ? getStore(state, kind, "pools").find((x) => x.id === k.pool) : null;
  const model = new Proxy(k, {
    get: (t, key) => (key === "time" ? "" : key === "durationMinutes" ? (pq ? pq.minutes : t.len) : key === "alarm" ? false : t[key]),
    set: (t, key, v) => { if (key === "durationMinutes") { if (v >= 5 && v <= 1440) { if (pq) pq.minutes = v; else t.len = v; } } else if (key !== "time") t[key] = v; return true; },
  });
  const pool = pq ? { times: String(pq.times), minutes: String(pq.minutes), note: "" } : null;
  return itemForm(kind, model, {
    unscheduled: true, habit: !!pq, pool,
    onPool: (key) => {
      const v = Math.round(Number(pool[key]));
      if (key === "times") { if (v >= 1 && v <= 7) pq.times = v; else pool.times = String(pq.times); }
      else if (key === "minutes") { if (v >= 5 && v <= K.limits.poolMinutes) pq.minutes = v; else pool.minutes = String(pq.minutes); }
      api.touch();
    },
    onChange: (f) => { if (f === "name") { eventSettingsTitle.textContent = `${k.name || cap(K.noun)} settings`; api.save(); } else api.touch(); },
  });
}
