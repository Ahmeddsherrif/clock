import { state, setState } from "../store/data.js";
import { sanitize } from "../state/sanitize.js";
import { setEditingTpl } from "./design-state.js";
import { ensureDay } from "./day-instances.js";
import { uid } from "../core/constants.js";
import { confirmDialog } from "../components/confirm-dialog.js";
import { toast } from "../components/toast.js";
import { save } from "../sync/persistence.js";
import { settingsChanged } from "../store/settings.js";
import { buildFace } from "../dial/build-face.js";
import { buildAgenda } from "../sidebar/agenda-list.js";
import { renderLabelList } from "../windows/events-list.js";
import { eventsChanged } from "../store/events.js";

/* Export all / Import all / Clear all of the Design window's data (days, their events and places, which weekday uses which day
   [template.repeatDays: 0 = Sunday .. 6 = Saturday], week plans, planned dates, weekly pools, habits) as JSON, from the three-dots menu
   beside the Days | Week tabs. A file carries { app, kind: "design", scope: "all", templates, labels, places, weekPlans, plan, ... }. */
const clone = (v) => JSON.parse(JSON.stringify(v));
/* Save a JSON file: the browser's "Save as" window lets you pick the folder and name (File System Access API: Chrome, Edge, Opera);
   browsers without it fall back to a normal download. */
const download = async (name, obj) => {
  const json = JSON.stringify(obj, null, 2);
  if (window.showSaveFilePicker) {
    try {
      const h = await window.showSaveFilePicker({ suggestedName: name, types: [{ description: "JSON file", accept: { "application/json": [".json"] } }] });
      const w = await h.createWritable(); await w.write(json); await w.close();
      return toast(`Saved ${h.name}`);
    } catch (e) { if (e && e.name === "AbortError") return; /* closed the window: nothing to do; any other error falls through to a plain download */ }
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([json], { type: "application/json" }));
  a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
const pack = () => ({ app: "Analog Clock", kind: "design", format: 2, scope: "all", exportedAt: new Date().toISOString(),
  categories: clone(state.categories || []),
  templates: clone(state.templates), labels: clone(state.labels.filter((l) => l.tpl)), places: clone((state.places || []).filter((p) => p.tpl)),
  weekPlans: clone(state.weekPlans), plan: clone(state.plan),
  quotas: clone(state.quotas || []), placePools: clone(state.placePools || []), habits: clone(state.habits || []) });
const exportAll = () => download("analog-clock-all-days.json", pack());

/* JSON Schema (draft-07) of a days / week file. The same schema is checked on import and can be exported from the menu. */
const STR = { type: "string" }, NUM = { type: "number" };
const withId = (props, req = []) => ({ type: "object", required: ["id", ...req], properties: { id: STR, ...props } });
export const DESIGN_SCHEMA = {
  $schema: "http://json-schema.org/draft-07/schema#", $id: "analog-clock-design.schema.json", title: "Analog Clock days / week file", type: "object",
  required: ["app", "kind", "templates"],
  properties: {
    app: { type: "string", enum: ["Analog Clock"] }, kind: { type: "string", enum: ["design"] }, format: NUM,
    scope: { type: "string", enum: ["all", "day", "week"] }, exportedAt: STR,
    categories: { type: "array", items: withId({ name: STR, color: STR }, ["name"]) },
    templates: { type: "array", items: withId({ name: STR, repeatDays: { type: "array", items: NUM } }, ["name"]) },
    labels: { type: "array", items: withId({ name: STR, tpl: STR, time: STR, allDay: { type: "boolean" }, alarm: { type: "boolean" }, durationMinutes: NUM, color: STR, cat: STR, quota: STR, habit: STR }, ["tpl"]) },
    weekPlans: { type: "array", items: withId({ name: STR, days: { type: "array", items: STR } }, ["days"]) },
    plan: { type: ["object", "null"], properties: { defaultWeek: STR, weeks: { type: "object" }, weekdays: { type: "array", items: STR }, dates: { type: "object" } } },
    places: { type: "array", items: withId({ name: STR, tpl: STR, icon: STR, color: STR, cat: STR, start: NUM, end: NUM }, ["name", "tpl", "start", "end"]) },
    quotas: { type: "array", items: withId({ name: STR, cat: STR, times: NUM, minutes: NUM }, ["name"]) },
    placePools: { type: "array", items: withId({ name: STR, color: STR, cat: STR, times: NUM, minutes: NUM }, ["name"]) },
    habits: { type: "array", items: withId({ name: STR, cat: STR, icon: STR, times: NUM, per: { type: "string", enum: ["day", "week"] }, minutes: NUM }, ["name"]) },
  },
};
/** small draft-07 subset: type, enum, required, properties, items. Returns a list of "path: problem" strings (empty = valid). */
export function validateDesign(v, sc = DESIGN_SCHEMA, path = "$", out = []) {
  const kind = (x) => (x === null ? "null" : Array.isArray(x) ? "array" : typeof x);
  const types = [].concat(sc.type || []);
  if (types.length && !types.includes(kind(v))) { out.push(`${path}: expected ${types.join(" or ")}, got ${kind(v)}`); return out; }
  if (sc.enum && !sc.enum.includes(v)) out.push(`${path}: must be one of ${sc.enum.join(", ")}`);
  if (kind(v) === "object") {
    (sc.required || []).forEach((k) => { if (!(k in v)) out.push(`${path}.${k}: missing`); });
    Object.entries(sc.properties || {}).forEach(([k, sub]) => { if (k in v) validateDesign(v[k], sub, `${path}.${k}`, out); });
  } else if (kind(v) === "array" && sc.items) v.forEach((x, i) => { if (out.length < 12) validateDesign(x, sc.items, `${path}[${i}]`, out); });
  return out;
}
/** empty everything the Design window holds: days (with their events and places), which weekday uses which day, week plans, planned dates, weekly pools, habits.
    Events and places that were built from a day or a habit go with them; everything else you made stays. */
function wipe(next) {
  next.templates = []; next.weekPlans = [];
  next.plan = { fallback: "", weekdays: ["", "", "", "", "", "", ""], dates: {}, defaultWeek: "", weeks: {}, days: {} };
  next.labels = (next.labels || []).filter((l) => !l.tpl && !l.from && !l.habit && !l.quota);
  next.places = (next.places || []).filter((p) => !p.tpl && !p.from && !p.quota);
  next.cards = (next.cards || []).filter((k) => !k.tpl && !k.habit && !k.quota && !k.poolFrom);
  next.placeCards = (next.placeCards || []).filter((k) => !k.tpl && !k.quota && !k.poolFrom);
  next.quotas = []; next.placePools = []; next.habits = [];
}
function apply(next) {
  setEditingTpl("");
  setState(sanitize(next)); save(); settingsChanged(); ensureDay(); buildFace(); renderLabelList(); buildAgenda(); eventsChanged();
}
async function clearAll() {
  const ok = await confirmDialog({ title: "Clear all?", body: "This deletes all days and their events and places, the weekday assignments, week plans, weekly pools and habits, so every weekday is blank. Export first if you want a backup.", ok: "Clear all", cancel: "Cancel", danger: true });
  if (!ok) return false;
  const next = clone(state); wipe(next); apply(next);
  toast("Cleared: every weekday is blank");
  return true;
}
/** replace the Design data with a file made by Export all */
async function importFile(file) {
  try {
    const raw = JSON.parse(await file.text());
    const bad = validateDesign(raw);
    if (bad.length) { console.warn("Design import rejected:", bad); return toast(`Invalid file: ${bad[0]}${bad.length > 1 ? ` (+${bad.length - 1} more, see console)` : ""}`); }
    if (raw.scope && raw.scope !== "all") return toast("Import all needs a file made with Export all");
    const n = (a) => (Array.isArray(a) ? a.length : 0), plural = (k, w) => `${k} ${w}${k === 1 ? "" : "s"}`;
    const parts = [plural(n(raw.templates), "day"), n(raw.labels) ? plural(n(raw.labels), "event") : "", n(raw.places) ? plural(n(raw.places), "place") : "", n(raw.weekPlans) ? plural(n(raw.weekPlans), "week plan") : "", n(raw.quotas) + n(raw.placePools) ? plural(n(raw.quotas) + n(raw.placePools), "weekly pool") : "", n(raw.habits) ? plural(n(raw.habits), "habit") : ""].filter(Boolean);
    const ok = await confirmDialog({ title: "Import all?", body: `This file contains ${parts.join(", ")}. They REPLACE all your current days, events, places, weekday assignments, week plans, pools and habits.`, ok: "Import all", cancel: "Cancel", danger: true });
    if (!ok) return;
    const next = clone(state); wipe(next);
    next.categories = next.categories || [];
    (raw.categories || []).forEach((c) => { if (!next.categories.some((x) => x.id === c.id)) next.categories.push(c); });
    next.quotas = clone(raw.quotas || []); next.placePools = clone(raw.placePools || []); next.habits = clone(raw.habits || []);
    next.templates = clone(raw.templates);
    const ids = new Set(next.templates.map((t) => t.id));
    next.labels.push(...clone(raw.labels || []).filter((l) => ids.has(l.tpl)));
    next.places = next.places || [];
    next.places.push(...clone(raw.places || []).filter((p) => ids.has(p.tpl)).map((p) => ({ icon: "", color: "#6b7280", enabled: true, ...p, date: "" })));   // a place belongs to one day
    next.weekPlans = clone(raw.weekPlans || []);
    if (raw.plan && typeof raw.plan === "object") next.plan = { ...next.plan, ...clone(raw.plan) };
    apply(next);
    toast(`Imported ${raw.templates.length} day${raw.templates.length === 1 ? "" : "s"}, ${n(raw.labels)} events, ${n(raw.places)} places`);
  } catch { toast("That isn't a valid JSON file"); }
}

/** the ⋮ button + its menu (Export all, Import all, Clear all); `onDone` repaints the Design side after an import or a clear */
export function designMenuBtn(onDone) {
  const wrap = document.createElement("div"); wrap.className = "dsMore";
  const btn = document.createElement("button"); btn.type = "button"; btn.className = "dsMoreBtn";
  btn.setAttribute("aria-label", "Export / import / clear"); btn.setAttribute("aria-haspopup", "menu"); btn.title = "Export all / Import all / Clear all";
  btn.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="12" cy="19" r="1.9"/></svg>';
  const menu = document.createElement("div"); menu.className = "dsMoreMenu"; menu.setAttribute("role", "menu"); menu.hidden = true;
  const file = document.createElement("input"); file.type = "file"; file.accept = "application/json,.json"; file.hidden = true;
  file.addEventListener("change", async () => { const f = file.files[0]; file.value = ""; if (f) { await importFile(f); onDone && onDone(); } });
  const close = () => { menu.hidden = true; btn.setAttribute("aria-expanded", "false"); document.removeEventListener("pointerdown", away, true); };
  const away = (e) => { if (!wrap.contains(e.target)) close(); };
  const ICON = {
    exp: '<path d="M12 20V9M7 14l5-5 5 5M5 4h14"/>',
    imp: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
    clear: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/>',
  };
  const fill = () => {
    menu.textContent = "";
    [
      ["exp", "Export all", "Days, events, places, weekday assignments, week plans, pools & habits to a JSON file", exportAll],
      ["imp", "Import all…", "Replace everything with a JSON file made by Export all", () => file.click()],
      ["clear", "Clear all", "Delete all days, places and plans: every weekday becomes blank", async () => { if (await clearAll()) onDone && onDone(); }],
    ].forEach(([ic, label, desc, fn]) => {
      const it = document.createElement("button"); it.type = "button"; it.setAttribute("role", "menuitem");
      it.innerHTML = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[ic]}</svg><span><b></b><small></small></span>`;
      it.querySelector("b").textContent = label; it.querySelector("small").textContent = desc;
      it.addEventListener("click", () => { close(); fn(); }); menu.append(it);
    });
  };
  btn.addEventListener("click", () => { if (menu.hidden) { fill(); btn.setAttribute("aria-expanded", "true"); menu.hidden = false; document.addEventListener("pointerdown", away, true); } else close(); });
  wrap.append(btn, menu, file);
  return wrap;
}
