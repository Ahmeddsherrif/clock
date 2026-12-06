import { dayKey, toMin } from "../domain/time.js";
import { tplColorOf } from "../domain/templates.js";
import { $ } from "../core/constants.js";
import { mkEl } from "../core/utils.js";
import { save } from "../sync/persistence.js";
import { tplForDate, editingTpl } from "../schedule/day-view.js";
import { setText } from "../sidebar/readout-and-panel.js";
import { twin, wwin } from "../windows/window-state.js";
import { confirmDialog } from "../components/confirm-dialog.js";
import { pushUndo } from "../components/undo-bar.js";
import { instantiateDay, todaySnap, restoreSnap, ensureDay, redrawToday, DAY_SHORT, dayIsCustom, dayMisaligned, tplToday, tplName, fillSelect, tplQuick, tplQuickRow, wkName, tplListEl, tplBar, tplBarPick } from "./day-instances.js";
import { renderWeekPlans, renderPlanner } from "./week-planner.js";
import { startEditTpl, copyTpl, deleteTpl } from "./actions.js";
import { syncScrubUI } from "./time-travel.js";
import { state } from "../store/data.js";
import { subscribe } from "../store/bus.js";
import { eventsChanged } from "../store/events.js";

export let tplDeleting = "", wkDeleting = "";
export let plannerOpen;
export function dayStatus() {
  const key = dayKey(new Date()), rec = state.plan.days[key], want = tplForDate(new Date());
  const modified = dayMisaligned(key, new Date()), drift = !!rec && rec.tpl !== want;
  return { key, rec, want, modified, drift, used: rec ? rec.tpl : want };
}
export function renderTemplates() {
  if (!tplToday) return;
  const mode = editingTpl ? "design" : "normal";
  document.querySelectorAll("#modeDock .modeBtn").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.mode === mode)));
  document.body.dataset.mode = mode;
  const list = state.templates.map((t) => [t.id, t.name]);
  const key = dayKey(new Date()), picked = state.plan.dates[key] || "";
  const auto = tplForDate(new Date(), true);
  const cs = dayStatus(), tag = cs.modified ? "*" : "";
  const shown = picked || auto || "none";   // no "Automatic" entry: an unpicked day simply shows the template it uses (or Blank)
  const todayOpts = [["none", `Blank${shown === "none" ? tag : ""}`], ...state.templates.map((t) => [t.id, t.name + (shown === t.id ? tag : "")])];
  for (const s of [tplToday, tplQuick]) { s.classList.toggle("custom", cs.modified); s.classList.toggle("picked", !cs.modified && shown !== "none"); }   // same rule as the calendar header: yellow once the day is custom
  fillSelect(tplToday, todayOpts, shown);
  fillSelect(tplQuick, todayOpts, shown);
  tplQuickRow.hidden = !state.templates.length;
  tplQuickRow.toggleAttribute("inert", !!editingTpl); tplQuickRow.classList.toggle("locked", !!editingTpl);   // template mode: the day picker is shown but dimmed and locked
  const st = dayStatus();
  const used = st.used ? `Today is based on "${tplName(st.used) || "a deleted template"}"` : "Today uses no template";
  $("#tplTodayHint").textContent = used + (st.modified ? " · edited today" : "");
  const qh = $("#tplQuickHint");
  qh.textContent = st.modified ? "Edited today. The template itself is unchanged." : st.drift ? `Plan says "${tplName(st.want) || "no template"}"; today keeps its edits.` : "";
  qh.hidden = !qh.textContent;
  const needsReset = st.modified || st.drift;
  $("#tplReset").hidden = false; $("#tplReset").disabled = false; $("#tplReset").classList.toggle("same", !needsReset);   // dimmed when the day matches its template, still clickable
   $("#tplResetBtn").disabled = !needsReset;
  $("#tplQuickEdit").hidden = !st.used || !state.templates.some((t) => t.id === st.used);
  $("#tplUpdateBtn").disabled = !st.used || !state.templates.some((t) => t.id === st.used);
  $("#tplUpdateBtn").textContent = st.used && tplName(st.used) ? `Update "${tplName(st.used)}" from today` : "Update template from today";
  // launcher subtitles and window summaries
  const nT = state.templates.length, nW = state.weekPlans.length;
  const tplSub = nT ? `${nT} template${nT === 1 ? "" : "s"}${st.used && tplName(st.used) ? ` · today: ${tplName(st.used)}` : ""}` : "Design your typical days";
  setText($("#setTplSub"), tplSub); setText($("#twSummary"), tplSub);
  const weekSub = nW ? `${nW} week plan${nW === 1 ? "" : "s"}${state.plan.defaultWeek ? ` · default: ${wkName(state.plan.defaultWeek)}` : ""}` : "Choose which template each day uses";
  setText($("#setWeekSub"), weekSub); setText($("#wwSummary"), weekSub);
  // the list of templates (only drawn while its window is open)
  if (!twin.hidden && !tplListEl.querySelector("input:focus")) {
    tplListEl.textContent = "";
    state.templates.forEach((t) => {
      const n = state.labels.filter((l) => l.tpl === t.id).length;
      const usedBy = [];
      state.weekPlans.forEach((w) => { if (w.days.includes(t.id)) usedBy.push(w.name); });
      const row = mkEl("div", "tplRow" + (editingTpl === t.id ? " editing" : ""));
      const name = mkEl("input", "txt"); name.type = "text"; name.value = t.name; name.maxLength = 40; name.setAttribute("aria-label", "Template name");
      name.addEventListener("change", () => { t.name = name.value.trim() || "Template"; save(); renderTemplates(); });
      const sw = mkEl("input", "tplSwatch"); sw.type = "color"; sw.value = tplColorOf(state.templates, t.id); sw.title = "Template colour"; sw.setAttribute("aria-label", "Template colour");
      sw.addEventListener("input", () => { t.color = sw.value; });
      sw.addEventListener("change", () => { t.color = sw.value; save(); renderTemplates(); });
      const info = mkEl("small", "", `${n} event${n === 1 ? "" : "s"}${usedBy.length ? " · in " + usedBy.join(", ") : " · not in a week plan yet"}`);
      const prev = mkEl("div", "tplPrev"); prev.setAttribute("aria-hidden", "true");   // the day at a glance, midnight to midnight
      state.labels.filter((l) => l.tpl === t.id && !l.allDay).forEach((l) => {
        const a = toMin(l.time), len = Math.max(l.alarm ? 8 : l.durationMinutes, 8), seg = mkEl("i");
        seg.style.left = `${(a / 1440) * 100}%`; seg.style.width = `${(Math.min(len, 1440 - a) / 1440) * 100}%`; seg.style.background = l.color;
        prev.appendChild(seg);
        if (a + len > 1440) {   // past midnight: the rest continues from the start of the strip
          const more = mkEl("i");
          more.style.left = "0%"; more.style.width = `${(Math.min(a + len - 1440, 1440) / 1440) * 100}%`; more.style.background = l.color;
          prev.appendChild(more);
        }
      });
      const btn = (label, fn, cls) => { const b = mkEl("button", "btn" + (cls ? " " + cls : ""), label); b.type = "button"; b.addEventListener("click", fn); return b; };
      const acts = mkEl("div", "tplActs");
      acts.append(
        btn("Design", () => startEditTpl(t.id), "pri grow"),
        btn("Copy", () => copyTpl(t.id)),
        btn(tplDeleting === t.id ? "Sure?" : "Delete", () => {
          if (tplDeleting !== t.id) { tplDeleting = t.id; renderTemplates(); setTimeout(() => { if (tplDeleting === t.id) { tplDeleting = ""; renderTemplates(); } }, 3000); }
          else deleteTpl(t.id);
        }, tplDeleting === t.id ? "danger" : ""));
      const rep = mkEl("div", "tplRepeat"); rep.setAttribute("role", "group"); rep.setAttribute("aria-label", "Repeat on");
      rep.append(mkEl("small", "", "Repeat"));
      [1, 2, 3, 4, 5, 6, 0].forEach((dw) => {
        const on = (t.repeatDays || []).includes(dw), b = mkEl("button", "tplDow" + (on ? " on" : ""), DAY_SHORT[dw]); b.type = "button"; b.setAttribute("aria-pressed", String(on));
        b.addEventListener("click", () => {
          const set = new Set(t.repeatDays || []); if (set.has(dw)) set.delete(dw); else set.add(dw);
          t.repeatDays = [...set].sort();
          save(); ensureDay(); redrawToday(); renderTemplates();
        });
        rep.append(b);
      });
      row.append(name, sw, prev, info, rep, acts);
      tplListEl.appendChild(row);
    });
    if (!state.templates.length) tplListEl.appendChild(mkEl("p", "twEmpty", "No templates yet. Name one below and press Create & design."));
  }
  if (!wwin.hidden) renderWeekdayPlanner();
  tplBar.hidden = !editingTpl;
  document.body.classList.toggle("tplEdit", !!editingTpl);
  syncScrubUI();
  if (editingTpl) fillSelect(tplBarPick, list, editingTpl);
}
export function setTplDeleting(value) { return (tplDeleting = value); }
export function setWkDeleting(value) { return (wkDeleting = value); }

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  plannerOpen = new Set();
  subscribe("events", () => renderTemplates());   // adding or editing an event can turn today custom
}

/* the planner: one template per weekday (stored as each template's repeat days) */
function renderWeekdayPlanner() {
  const box = $("#wwDays"); if (!box || box.querySelector("select:focus")) return;
  box.textContent = "";
  const opts = [["", "Blank"], ...state.templates.map((t) => [t.id, t.name])];
  [1, 2, 3, 4, 5, 6, 0].forEach((dw) => {
    const cur = state.templates.find((t) => (t.repeatDays || []).includes(dw)), row = mkEl("label", "wwDay" + (cur ? " on" : "") + (dw === 0 || dw === 6 ? " wk" : "") + (dw === new Date().getDay() ? " today" : ""));
    const sel = mkEl("select"); sel.setAttribute("aria-label", "Template for " + DAY_SHORT[dw]);
    opts.forEach(([v, n]) => sel.append(new Option(n, v))); sel.value = cur ? cur.id : "";
    sel.addEventListener("change", async () => {
      // today follows this weekday: if today has custom changes, say so before they are replaced
      const todayKey = dayKey(new Date()), hitsToday = dw === new Date().getDay() && dayIsCustom(todayKey);
      let replaceToday = false;
      if (hitsToday) {
        replaceToday = await confirmDialog({
          title: "Replace today's custom changes?",
          body: "Today has custom changes. Applying this weekday template replaces today's edited events with the template's. Choose Keep to change the weekday only and leave today as it is.",
          ok: "Replace today", cancel: "Keep today",
        });
      }
      const snap = replaceToday ? todaySnap() : null;
      state.templates.forEach((t) => { t.repeatDays = (t.repeatDays || []).filter((x) => x !== dw); });
      const t = state.templates.find((x) => x.id === sel.value); if (t) t.repeatDays = [...t.repeatDays, dw].sort();
      if (replaceToday) { delete state.plan.dates[todayKey]; instantiateDay(todayKey, tplForDate(new Date())); pushUndo("Today replaced by its weekday template", () => { restoreSnap(snap); save(); }); }
      save(); ensureDay(); eventsChanged(); redrawToday(); renderTemplates();   // eventsChanged: the calendar's day dropdowns follow
    });
    const nm = mkEl("span", "wwName"); if (cur) nm.style.setProperty("--tc", tplColorOf(state.templates, cur.id)); nm.append(mkEl("i", "", DAY_SHORT[dw].slice(0, 2)), mkEl("b", "", ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][dw]), mkEl("small", "", dw === new Date().getDay() ? "Today" : cur ? "Repeats weekly" : "No template"));
    row.append(nm, sel); box.append(row);
  });
}
