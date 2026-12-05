import { dayKey, toMin } from "../domain/time.js";
import { $ } from "../core/constants.js";
import { mkEl } from "../core/utils.js";
import { save } from "../sync/persistence.js";
import { tplForDate, editingTpl } from "../schedule/day-view.js";
import { setText } from "../sidebar/readout-and-panel.js";
import { twin, wwin } from "../windows/window-state.js";
import { dayModified, tplToday, tplName, fillSelect, tplQuick, tplQuickRow, wkName, tplListEl, tplBar, tplBarPick } from "./day-instances.js";
import { renderWeekPlans, renderPlanner } from "./week-planner.js";
import { startEditTpl, copyTpl, deleteTpl } from "./actions.js";
import { syncScrubUI } from "./time-travel.js";
import { state } from "../store/data.js";

export let tplDeleting = "", wkDeleting = "";
export let plannerOpen;
export function dayStatus() {
  const key = dayKey(new Date()), rec = state.plan.days[key], want = tplForDate(new Date());
  const modified = dayModified(key), drift = !!rec && rec.tpl !== want;
  return { key, rec, want, modified, drift, used: rec ? rec.tpl : want };
}
export function renderTemplates() {
  if (!tplToday) return;
  const list = state.templates.map((t) => [t.id, t.name]);
  const key = dayKey(new Date()), picked = state.plan.dates[key] || "";
  const auto = tplForDate(new Date(), true);
  const todayOpts = [["", `Automatic${auto ? ` (${tplName(auto)})` : ""}`], ["none", "No template"], ...list];
  fillSelect(tplToday, todayOpts, picked);
  fillSelect(tplQuick, todayOpts, picked);
  tplQuickRow.hidden = !state.templates.length || !!editingTpl;
  const st = dayStatus();
  const used = st.used ? `Today is based on "${tplName(st.used) || "a deleted template"}"` : "Today uses no template";
  $("#tplTodayHint").textContent = used + (st.modified ? " · edited today" : "");
  const qh = $("#tplQuickHint");
  qh.textContent = st.modified ? "Edited today. The template itself is unchanged." : st.drift ? `Plan says "${tplName(st.want) || "no template"}"; today keeps its edits.` : "";
  qh.hidden = !qh.textContent;
  const needsReset = st.modified || st.drift;
  $("#tplReset").hidden = !needsReset; $("#tplResetBtn").disabled = !needsReset;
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
      row.append(name, prev, info, acts);
      tplListEl.appendChild(row);
    });
    if (!state.templates.length) tplListEl.appendChild(mkEl("p", "twEmpty", "No templates yet. Name one below and press Create & design."));
  }
  if (!wwin.hidden) { renderWeekPlans(); renderPlanner(); }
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
}
