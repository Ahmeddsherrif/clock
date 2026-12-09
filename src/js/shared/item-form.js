/**
 * THE settings form of every kind: one builder, laid out in the same sections for events, places and any later kind, and showing
 * ONLY the settings of the features that kind has (KINDS[kind].features). Nothing in here names a kind.
 *
 *   Name
 *   Schedule   time, minutes, length presets                      (always; dimmed for an unscheduled card)
 *   Organise   category (has "category"), priority (has "priority"), colour (has "ownColor")
 *   Repeat     weekly pool (has "pools" and a `pool` is passed); its rules (has "poolRules")
 *   Alerts     countdown arc, chime, sound                         (has "alerts")
 *   Display    show on the clock (has "showSwitch"), duplicate (has "duplicate" and `onDuplicate` is passed)
 *
 * `model` is the item (or a draft). It must read / write: name, time ("HH:MM"), durationMinutes, cat, urg, imp, color, enabled
 * (and alarm, reminder, windowMin, chime, sound for kinds with those features). A kind whose item is stored differently passes a
 * Proxy that maps the fields (places: start / end -> time / durationMinutes) and may refuse a change (the form repaints from the model).
 *
 * options: isNew, unscheduled (no time yet), habit (a pool with no time of its own: only name + organise + repeat show),
 *          onChange(field), pool + onPool(key) (weekly pool object), placeChoices() (for the "only in place" rule), onDuplicate()
 */
import { $, $$ } from "../core/constants.js";
import { mkEl } from "../core/utils.js";
import { initT12 } from "../components/time-picker.js";
import { pfxRowHTML, splitPrefix, joinPrefix } from "../core/prefix.js";
import { mountCatPicker } from "../events/category-picker.js";
import { soundOpts, pickSound } from "../state/schema.js";
import { playChime } from "../audio/chime-player.js";
import { state } from "../store/data.js";
import { KINDS, has } from "./item-kinds.js";
import { PRIORITY_ROW_HTML, mountPriority, mountSwatches, switchEl } from "./item-form-parts.js";

const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const sec = (id, title, html, cls = "") => `<section class="evSec ${cls}" data-sec="${id}"><h4 class="evSecT">${title}</h4>${html}</section>`;

export function itemForm(kind, model, o = {}) {
  const K = KINDS[kind], Noun = cap(K.noun), { isNew = false, unscheduled = false, habit = false, pool = null, onPool = () => {} } = o;
  const onChange = o.onChange || (() => {});
  const poolOn = has(kind, "pools") && !!pool, alerts = has(kind, "alerts"), alarm = has(kind, "alarm");
  const maxLen = K.limits.length || 1440;

  const parts = [`<label class="evField"><span>Name</span>${pfxRowHTML({ max: K.limits.name, placeholder: `${Noun} name`, aria: `${Noun} name`, preAttrs: 'data-f="pre"', nmAttrs: 'data-f="name"' })}</label>`];
  parts.push(sec("when", "Schedule", `<div class="evGrid">
      <label class="evField eventTime"><span>Time</span><div class="t12" data-f="time" aria-label="${Noun} time"></div></label>
      <label class="evField eventDuration"><span>Minutes</span><input type="number" min="${alarm ? 1 : 5}" max="${maxLen}" step="${alarm ? 1 : 5}" data-f="durationMinutes" aria-label="${Noun} duration in minutes" /></label>
    </div><div class="evPresets" role="group" aria-label="Length"></div>`));
  const organise = [];
  if (has(kind, "category")) organise.push('<div class="qCats" data-catpicker role="group" aria-label="Category"></div>');
  if (has(kind, "priority")) organise.push(PRIORITY_ROW_HTML);
  if (has(kind, "ownColor")) organise.push('<div class="plSw" role="radiogroup" aria-label="Colour"></div>');
  if (organise.length) parts.push(sec("organise", "Organise", organise.join("")));
  if (poolOn) parts.push(sec("repeat", "Repeat", `<div class="evPool" role="group" aria-label="Weekly pool">
      <div class="evPoolHead"><span>Weekly pool</span><small data-pnote></small></div>
      <div class="evPoolGrid">
        <label class="evField"><span>Sessions per week</span><input type="number" min="1" max="7" step="1" inputmode="numeric" placeholder="Off" data-p="times" aria-label="Sessions per week" /></label>
        <label class="evField"><span>Minutes per session</span><input type="number" min="5" max="${K.limits.poolMinutes}" step="5" inputmode="numeric" data-p="minutes" aria-label="Minutes per session" /></label>
      </div>
      ${has(kind, "poolRules") ? `<details class="evPoolOpt"><summary>Rules (optional)</summary>
        <label class="evField evChk"><input type="checkbox" data-p="noSplit" aria-label="Keep in one piece" /><span>Keep in one piece (no splitting)</span></label>
        <label class="evField"><span>Only in place</span><select data-p="place" aria-label="Only in place"></select></label>
        <div class="evPoolGrid"><label class="evField"><span>Only from</span><input type="time" data-p="from" aria-label="Only from" /></label><label class="evField"><span>Until</span><input type="time" data-p="to" aria-label="Until" /></label></div>
      </details>` : ""}
    </div>`));
  if (alerts) parts.push(sec("alerts", "Alerts", `<details class="evMore"${isNew ? "" : " open"}><summary>Reminder and chime</summary><div class="evNotify">
        <label class="row"><span>Countdown arc</span><input type="checkbox" class="sw" data-f="reminder" /></label>
        <label class="row" data-win><span>Minutes before</span><input type="number" min="5" max="719" step="5" data-f="windowMin" /></label>
        <label class="row"><span>Chime at ${K.noun} time</span><input type="checkbox" class="sw" data-f="chime" /></label>
        <label class="row" data-snd><span>Sound</span><select data-f="sound">${soundOpts(true)}</select></label>
      </div></details>`));
  const display = [];
  if (has(kind, "showSwitch") && !unscheduled && !isNew) display.push(`<label class="row inCard plShowRow"><span><b>Show on the clock</b><small>Switch off to hide this ${K.noun} everywhere</small></span><span class="plSwHost"></span></label>`);
  if (has(kind, "duplicate") && o.onDuplicate && !unscheduled && !isNew) display.push('<div class="evFormFoot"><button type="button" class="btn" data-a="dup">Duplicate</button></div>');
  if (display.length) parts.push(sec("display", "Display", display.join("")));

  const d = mkEl("div", "evForm", parts.join(""));
  if (model.id) d.dataset.id = model.id;
  const q = (f) => $(`[data-f=${f}]`, d), has$ = (s) => $(s, d);
  initT12(q("time"));
  { const sp = splitPrefix(model.name); q("pre").value = sp.pre; q("name").value = sp.rest; }   // the name box holds the text after [prefix]

  /* length presets: an "Alarm" (a single moment) first for kinds that have alarms */
  const presets = $(".evPresets", d);
  [...(alarm ? [["Alarm", 0]] : []), ...(K.ui.presets ? K.ui.presets.form : [])].forEach(([text, v]) => {
    const b = mkEl("button", "qc"); b.type = "button"; b.textContent = text; b.dataset.v = String(v);
    if (!v) b.title = "A single moment, no length";
    presets.appendChild(b);
  });

  /* paint(): the form shows what the model says now (a kind may have refused a change), without touching the field being typed in */
  const put = (el, v) => { if (el && document.activeElement !== el) { if (el.type === "checkbox") el.checked = !!v; else el.value = v == null ? "" : v; } };
  const paintColor = has(kind, "ownColor") ? mountSwatches($(".plSw", d), model.color, (c) => { model.color = c; onChange("color"); paint(); }) : null;
  const paintPri = has(kind, "priority") ? mountPriority(d, model, () => { onChange("pri"); paint(); }) : null;
  function paint() {
    put(q("time"), model.time); put(q("durationMinutes"), model.durationMinutes);
    if (alerts) { ["reminder", "windowMin", "chime", "sound"].forEach((f) => put(q(f), model[f])); }
    const al = alarm && !!model.alarm, du = $(".eventDuration", d), di = q("durationMinutes");
    du.style.opacity = al ? ".4" : ""; du.style.pointerEvents = al ? "none" : ""; di.disabled = al;
    du.title = al ? "An alarm is a single moment: pick a length to give it one" : "";   // dimmed, not hidden, for an alarm
    $$(".qc", presets).forEach((b) => b.setAttribute("aria-pressed", String(al ? b.dataset.v === "0" : Number(b.dataset.v) === Number(model.durationMinutes))));
    if (alerts) { $("[data-win]", d).style.display = model.reminder ? "" : "none"; $("[data-snd]", d).style.display = model.chime ? "" : "none"; }
    if (paintColor) paintColor(model.color);
    if (paintPri) paintPri();
  }
  paint();

  /* an unscheduled card has no time: whatever depends on one stays in sight, dimmed and out of reach */
  const off = (el) => { if (el) { el.inert = true; el.classList.add("evOff"); } };
  if (unscheduled) { off(has$(".eventTime")); off(presets); off(has$(".evNotify")); if (!has(kind, "cardLength")) off(has$(".eventDuration")); }
  if (habit) {   // a weekly habit has no time of its own: only what applies stays, the weekly fields first
    [".evGrid", ".evPresets", ".evNotify"].forEach((s) => { const el = has$(s); if (el) el.hidden = true; });
    const w = has$('[data-sec="when"]'); if (w) w.hidden = true;
    const a = has$('[data-sec="alerts"]'); if (a) a.hidden = true;
    const r = has$('[data-sec="repeat"]'), nm = q("name").closest(".evField, label"); if (r && nm) nm.after(r);
  }

  if (poolOn) {   // "N sessions a week, M minutes each"; it waits in Unscheduled until all N are placed
    const pn = $("[data-p=times]", d), pm = $("[data-p=minutes]", d);
    pn.value = pool.times; pm.value = pool.minutes;
    $("[data-pnote]", d).textContent = pool.note || "Set the sessions to make a pool";
    if (has(kind, "poolRules")) {
      const nsp = $("[data-p=noSplit]", d), pl = $("[data-p=place]", d), fr = $("[data-p=from]", d), to = $("[data-p=to]", d);
      nsp.checked = !!pool.noSplit; fr.value = pool.from || ""; to.value = pool.to || "";
      pl.append(new Option("Anywhere", "")); (o.placeChoices ? o.placeChoices() : []).forEach((c) => pl.append(new Option(c.name, c.name)));
      if (pool.place && ![...pl.options].some((x) => x.value === pool.place)) pl.append(new Option(pool.place, pool.place));
      pl.value = pool.place || "";
    }
    d.addEventListener("change", (e) => { const p = e.target.dataset && e.target.dataset.p; if (!p) return; pool[p] = e.target.type === "checkbox" ? e.target.checked : e.target.value.trim(); onPool(p); });
  }

  /* one handler for every field: write it to the model, tell the kind, repaint */
  const set = (f, v) => { model[f] = v; onChange(f); paint(); };
  presets.addEventListener("click", (e) => {
    const b = e.target.closest(".qc"); if (!b) return;
    const v = Number(b.dataset.v);
    if (v === 0) { model.alarm = true; onChange("length"); paint(); }
    else { if (alarm) model.alarm = false; set("durationMinutes", v); }
  });
  d.addEventListener("input", (e) => {
    const el = e.target, f = el.dataset.f; if (!f) return;
    if (f === "name" || f === "pre") { const v = q("name").value.trim(); if (!v && !isNew) return; model.name = joinPrefix(q("pre").value, v).slice(0, K.limits.name); onChange("name"); return; }   // settings never save an empty name
    if (el.type === "checkbox") return set(f, el.checked);
    if (f === "windowMin") { const n = Number(el.value); if (n >= 5) set(f, Math.min(719, Math.round(n))); return; }
    if (f === "time") { if (el.value && el.value !== model.time) set("time", el.value); return; }
    if (f === "sound") { set(f, el.value); playChime({ sound: pickSound(model.sound, state.labelSound), silentFlash: true }); return; }
    if (f === "durationMinutes") { const n = Math.round(Number(el.value)); if (n >= 1 && n <= maxLen && n !== Number(model.durationMinutes)) set(f, n); return; }
    set(f, el.value);
  });
  d.addEventListener("change", (e) => {   // an emptied name goes back to the saved one; a refused length goes back too
    if (e.target.dataset.f === "name" && !isNew) e.target.value = splitPrefix(model.name).rest;
    if (e.target.dataset.f === "time" && e.target.value !== model.time) set("time", e.target.value);
    if (e.target.dataset.f === "durationMinutes") { e.target.blur?.(); paint(); }
  });

  if (has(kind, "category")) mountCatPicker($("[data-catpicker]", d), { get: () => model.cat || "", set: (id) => { model.cat = id; onChange("cat"); paint(); }, done: () => { if (isNew) q("name").focus(); } });
  if ($(".plSwHost", d)) $(".plSwHost", d).append(switchEl(model.enabled !== false, `Show ${model.name}`, (v) => { model.enabled = v; onChange("enabled"); }));
  const dup = $("[data-a=dup]", d); if (dup) dup.onclick = () => o.onDuplicate();
  return d;
}
