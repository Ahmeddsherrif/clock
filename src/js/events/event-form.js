import { paintName, splitPrefix, joinPrefix, pfxRowHTML } from "../core/prefix.js";
import { fmt12 } from "../domain/time.js";
import { MAX_NAME, $, $$, UNCATEGORIZED_COLOR, uid, isCore, LOCK_ICON, EYE_OFF_ICON, EYE_ICON, GEAR_ICON } from "../core/constants.js";
import { mkEl } from "../core/utils.js";
import { soundOpts, pickSound } from "../state/schema.js";
import { eventColor } from "../state/load-and-backups.js";
import { catHidden } from "../schedule/day-view.js";
import { initT12 } from "../components/time-picker.js";
import { mountCatPicker } from "./category-picker.js";
import { playChime } from "../audio/chime-player.js";
import { lwCollapsed, lwEdit } from "../windows/window-state.js";
import { toast } from "../components/toast.js";
import { state } from "../store/data.js";
import { editingTpl } from "../schedule/day-view.js";
import { dayKey } from "../domain/time.js";
import { placeChoices } from "../places/places.js";

/* The one event form: the add pop-up and the event settings are both built from it, so they cannot drift apart.
   `model` is the event itself (settings) or a draft (add); onChange(field) runs after the model has been updated. */
const LENGTHS = [["Alarm", 0], ["15m", 15], ["30m", 30], ["1h", 60], ["2h", 120]];
export function eventForm(model, { isNew = false, unscheduled = false, onChange = () => {}, pool = null, onPool = () => {} } = {}) {
  const d = mkEl("div", "evForm", `
    <label class="evField"><span>Name</span>${pfxRowHTML({ max: MAX_NAME, placeholder: "Event name", aria: "Event name", preAttrs: 'data-f="pre"', nmAttrs: 'data-f="name"' })}</label>
    <div class="evGrid">
      <label class="evField eventTime"><span>Time</span><div class="t12" data-f="time" aria-label="Event time"></div></label>
      <label class="evField eventDuration"><span>Minutes</span><input type="number" min="1" max="10080" data-f="durationMinutes" aria-label="Event duration in minutes" /></label>
    </div>
    <div class="evPresets" role="group" aria-label="Length"></div>
    <div class="qCats" data-catpicker role="group" aria-label="Category"></div>
    <div class="evPri" role="group" aria-label="Priority"><span>Priority</span><button type="button" class="evPriBtn u" data-pri="urg" aria-pressed="false" title="Has a deadline soon">Urgent</button><button type="button" class="evPriBtn i" data-pri="imp" aria-pressed="false" title="Matters for your goals">Important</button></div>
    ${pool && editingTpl ? `<div class="evPool" role="group" aria-label="Weekly pool">
      <div class="evPoolHead"><span>Weekly pool</span><small data-pnote></small></div>
      <div class="evPoolGrid">
        <label class="evField"><span>Sessions per week</span><input type="number" min="1" max="7" step="1" inputmode="numeric" placeholder="Off" data-p="times" aria-label="Sessions per week" /></label>
        <label class="evField"><span>Minutes per session</span><input type="number" min="5" max="720" step="5" inputmode="numeric" data-p="minutes" aria-label="Minutes per session" /></label>
      </div>
      <details class="evPoolOpt"><summary>Rules (optional)</summary>
        <label class="evField evChk"><input type="checkbox" data-p="noSplit" aria-label="Keep in one piece" /><span>Keep in one piece (no splitting)</span></label>
        <label class="evField"><span>Only in place</span><select data-p="place" aria-label="Only in place"></select></label>
        <div class="evPoolGrid"><label class="evField"><span>Only from</span><input type="time" data-p="from" aria-label="Only from" /></label><label class="evField"><span>Until</span><input type="time" data-p="to" aria-label="Until" /></label></div>
      </details>
    </div>` : ""}
    <details class="evMore"${isNew ? "" : " open"}>
      <summary>More options</summary>
      <div class="evNotify">
        <label class="row"><span>Countdown arc</span><input type="checkbox" class="sw" data-f="reminder" /></label>
        <label class="row" data-win><span>Minutes before</span><input type="number" min="5" max="719" step="5" data-f="windowMin" /></label>
        <label class="row"><span>Chime at event time</span><input type="checkbox" class="sw" data-f="chime" /></label>
        <label class="row" data-snd><span>Sound</span><select data-f="sound">${soundOpts(true)}</select></label>
      </div>
    </details>`);
  if (model.id) d.dataset.id = model.id;
  const q = (f) => $(`[data-f=${f}]`, d);
  initT12(q("time"));
  ["name", "time", "durationMinutes", "reminder", "windowMin", "chime", "sound"].forEach((f) => {
    const el = q(f);
    if (el.type === "checkbox") el.checked = !!model[f]; else el.value = model[f];
  });
  { const sp = splitPrefix(model.name); q("pre").value = sp.pre; q("name").value = sp.rest; }   // the name box holds the text after [prefix]
  const presets = $(".evPresets", d);
  LENGTHS.forEach(([text, v]) => {
    const b = mkEl("button", "qc"); b.type = "button"; b.textContent = text; b.dataset.v = String(v);
    if (!v) b.title = "A single moment, no length";
    presets.appendChild(b);
  });
  const view = () => {   // what depends on the model: which length is lit, and which fields apply
    { const du = $(".eventDuration", d); du.hidden = false; du.style.opacity = model.alarm ? ".4" : ""; du.style.pointerEvents = model.alarm ? "none" : ""; const di = q("durationMinutes"); if (di) di.disabled = !!model.alarm; du.title = model.alarm ? "An alarm is a single moment: pick a length to give it one" : ""; }   // dimmed, not hidden, for an alarm
    $$(".qc", presets).forEach((b) => b.setAttribute("aria-pressed", String(model.alarm ? b.dataset.v === "0" : Number(b.dataset.v) === model.durationMinutes)));
    $("[data-win]", d).style.display = model.reminder ? "" : "none";
    $("[data-snd]", d).style.display = model.chime ? "" : "none";
  };
  view();
  // an unscheduled event has no time: whatever depends on one stays in sight, dimmed and out of reach
  if (unscheduled) [".evGrid", ".evPresets", ".evNotify"].forEach((s) => { const el = $(s, d); el.inert = true; el.classList.add("evOff"); });
  if (unscheduled && pool && editingTpl && String(model.id || "").startsWith("quota_")) {   // a weekly habit has no time of its own: hide what does not apply, weekly fields first
    [".evGrid", ".evPresets", ".evNotify"].forEach((s) => { const el = $(s, d); if (el) el.hidden = true; });
    const pe = $(".evPool", d), nameField = $("[data-f=name]", d) && $("[data-f=name]", d).closest(".evField, label");
    if (pe && nameField) nameField.after(pe);
  }
  if (pool && editingTpl) {   // a pool is "N sessions a week, M minutes each"; it waits in Unscheduled for every template until all N are placed
    const pn = $("[data-p=times]", d), pm = $("[data-p=minutes]", d), note = $("[data-pnote]", d);
    pn.value = pool.times; pm.value = pool.minutes;
    { const o = $("[data-p=noSplit]", d), pl = $("[data-p=place]", d), fr = $("[data-p=from]", d), to = $("[data-p=to]", d);
      o.checked = !!pool.noSplit; fr.value = pool.from || ""; to.value = pool.to || "";
      pl.append(new Option("Anywhere", "")); placeChoices().forEach((c) => pl.append(new Option(c.name, c.name))); if (pool.place && ![...pl.options].some((x) => x.value === pool.place)) pl.append(new Option(pool.place, pool.place)); pl.value = pool.place || ""; }
    note.textContent = pool.note || "Set the sessions to make a pool";
    d.addEventListener("change", (e) => { const p = e.target.dataset && e.target.dataset.p; if (!p) return; pool[p] = e.target.type === "checkbox" ? e.target.checked : e.target.value.trim(); onPool(p); });
  }
  const priBtns = $$(".evPriBtn", d), paintPri = () => priBtns.forEach((b) => b.setAttribute("aria-pressed", String(!!model[b.dataset.pri])));
  paintPri();
  $(".evPri", d).addEventListener("click", (e) => { const b = e.target.closest(".evPriBtn"); if (!b) return; model[b.dataset.pri] = !model[b.dataset.pri]; paintPri(); onChange("pri"); });
  presets.addEventListener("click", (e) => {
    const b = e.target.closest(".qc");
    if (!b) return;
    const v = Number(b.dataset.v);
    if (v === 0) model.alarm = true; else { model.alarm = false; model.durationMinutes = v; q("durationMinutes").value = String(v); }
    view(); onChange("length");
  });
  d.addEventListener("input", (e) => {
    const el = e.target, f = el.dataset.f;
    if (!f) return;
    if (el.type === "checkbox") model[f] = el.checked;
    else if (f === "name" || f === "pre") { const v = q("name").value.trim(); if (!v && !isNew) return; model.name = joinPrefix(q("pre").value, v).slice(0, MAX_NAME); onChange("name"); return; }   // settings never save an empty name   // settings never save an empty name
    else if (f === "windowMin") { const n = Number(el.value); if (!(n >= 5)) return; model[f] = Math.min(719, Math.round(n)); }
    else if (f === "time") { if (!el.value) return; model.time = el.value; }
    else if (f === "durationMinutes") {
      const n = Number(el.value);
      if (!(n >= 1)) return;
      model.durationMinutes = Math.min(10080, Math.round(n));
      el.value = String(model.durationMinutes);
    }
    else model[f] = el.value;
    view();
    if (f === "sound") playChime({ sound: pickSound(model.sound, state.labelSound), silentFlash: true });
    onChange(f);
  });
  d.addEventListener("change", (e) => {   // an emptied name goes back to the saved one
    if (e.target.dataset.f === "name" && !isNew) e.target.value = splitPrefix(model.name).rest;
  });
  const placeOff = () => (unscheduled ? !!model.placeOff : !!model.alarm);   // an alarm is a moment, and a place is at least 5 minutes
  mountCatPicker($("[data-catpicker]", d), {
    get: () => model.cat,
    set: (id) => { model.cat = id; onChange("cat"); },
    done: () => { if (isNew) q("name").focus(); },
  });
  return d;
}

export function groupEl(g) {
  const id = g.isUncategorized ? "" : g.c ? g.c.id : "";
  const closed = lwCollapsed.has(id);
  const sec = mkEl("section", "lg0");
  sec.style.setProperty("--c", g.isUncategorized ? state.uncategorizedColor : g.c ? g.c.color : UNCATEGORIZED_COLOR);
  const head = mkEl("div", "lgh");
  head.dataset.cat = id;
  const items = mkEl("div", "lgItems");
  items.id = `label-items-${uid()}`;
  if (lwEdit && g.isUncategorized) {
    head.innerHTML = '<span class="uncategorizedEditorName">No category color</span><input type="color" data-cf="uncategorizedColor" aria-label="No category color" />';
    $("[data-cf=uncategorizedColor]", head).value = state.uncategorizedColor;
  } else if (lwEdit && g.c && !g.isSequence) {
    const locked = isCore(g.c.id);
    head.innerHTML = '<input type="color" data-cf="color" aria-label="Category color" /><input class="txt" data-cf="name" maxlength="14" aria-label="Category name" />' +
      (locked ? `<span class="coreLock" role="img" title="Default category: you can change its color, but not its name, and it can't be deleted" aria-label="${g.c.name} is a default category and can't be deleted">${LOCK_ICON}</span>`
              : '<button type="button" class="icon" data-cdel aria-label="Delete category">✕</button>');
    $("[data-cf=color]", head).value = g.c.color;
    $("[data-cf=name]", head).value = g.c.name;
    if (locked) { $("[data-cf=name]", head).readOnly = true; head.classList.add("core"); $("[data-cf=color]", head).setAttribute("aria-label", `${g.c.name} color`); }
    else $("[data-cdel]", head).setAttribute("aria-label", `Delete ${g.c.name} category`);
  } else {
    const toggle = mkEl("button", "lgh-toggle");
    toggle.type = "button";
    toggle.dataset.cat = id;
    toggle.setAttribute("aria-expanded", String(!closed));
    toggle.setAttribute("aria-controls", items.id);
    toggle.classList.toggle("closed", closed);
    toggle.innerHTML = '<i class="dot"></i><span class="n"></span><span class="cnt"></span><span class="chev" aria-hidden="true">›</span>';
    $(".n", toggle).textContent = g.isSequence ? "All events" : g.c ? g.c.name : "No category";
    $(".cnt", toggle).textContent = `${g.items.length}`;
    const off = !g.isSequence && catHidden(id);
    sec.classList.toggle("catOff", off);
    let vis = null;
    if (!g.isSequence) {
      vis = mkEl("button", "icon lgh-vis", off ? EYE_OFF_ICON : EYE_ICON);
      vis.type = "button";
      vis.dataset.cvis = id;
      vis.setAttribute("aria-pressed", String(!off));
      const nm = g.c ? g.c.name : "No category";
      vis.setAttribute("aria-label", `${off ? "Show" : "Hide"} ${nm} on the clock`);
      vis.title = off ? `${nm} is hidden. Click to show it on the clock.` : `Hide ${nm} from the clock`;
    }
    const add = mkEl("button", "icon lgh-add", "+");
    add.type = "button";
    add.dataset.gadd = "";
    add.dataset.cat = g.isSequence ? "" : id;
    add.setAttribute("aria-label", `Add event to ${g.isSequence ? "All events" : g.c ? g.c.name : "No category"}`);
    head.append(...[toggle, vis, add].filter(Boolean));
  }
  sec.appendChild(head);
  items.hidden = lwEdit || closed;
  if (!lwEdit && !closed) {
    if (!g.items.length) items.appendChild(mkEl("p", "lgEmpty", "No events here yet. Use + to add one."));
    g.items.forEach((l) => {
    const row = mkEl("div", "lrow", `<i></i><span class="rowLabel"><span class="category"></span><button type="button" class="eventName"></button></span><span class="t"></span><span class="eventRowActions"><button type="button" class="eventAction" data-event-settings>${GEAR_ICON}</button><button type="button" class="eventAction unschedEventAction" data-event-unsched>−</button><button type="button" class="eventAction deleteEventAction" data-event-delete>×</button></span>`);
      row.dataset.id = l.id;
      const labelCategory = state.categories.find((category) => category.id === l.cat);
      $(".category", row).textContent = g.isSequence
        ? `${labelCategory ? labelCategory.name : "No category"}`
        : "";
      row.style.setProperty("--c", eventColor(l));
      paintName($(".eventName", row), l.name || "Event");
      $(".eventName", row).setAttribute("aria-label", `${l.name || "event"}, press Enter to rename`); $(".eventName", row).title = "Double-click to rename, or press Enter";
      $("[data-event-settings]", row).setAttribute("aria-label", `Edit settings for ${l.name || "event"}`);
      $("[data-event-delete]", row).setAttribute("aria-label", `Delete ${l.name || "event"}`);
      { const u = $("[data-event-unsched]", row); u.setAttribute("aria-label", `Unschedule ${l.name || "event"}`); u.title = "Unschedule: it floats on the screen until you set a time"; }
      $(".t", row).textContent = l.allDay ? "All day" : fmt12(l.time);
      items.appendChild(row);
    });
  }
  sec.appendChild(items);
  return sec;
}
