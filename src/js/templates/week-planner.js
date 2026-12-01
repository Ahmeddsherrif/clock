import { eventsChanged } from "../store/events.js";
import { dateFromKey, dayKey } from "../domain/time.js";
import { weekStartKey, WEEK_START } from "../domain/templates.js";
import { uid } from "../core/constants.js";
import { mkEl } from "../core/utils.js";
import { save } from "../sync/persistence.js";
import { tplForDate } from "../schedule/day-view.js";
import { buildFace } from "../dial/build-face.js";
import { buildAgenda } from "../sidebar/agenda-list.js";
import { renderLabelList } from "../windows/events-list.js";
import { toast } from "../components/toast.js";
import { fillSelect, wkDefault, wkListEl, WEEK_ORDER, DAY_SHORT, wkNewName, plannerEl, wkName, tplName, ensureDay } from "./day-instances.js";
import { renderTemplates, wkDeleting, setWkDeleting, plannerOpen } from "./manager-views.js";
import { pickToday } from "./actions.js";
import { state } from "../store/data.js";

/* week plans: which template each weekday of a week uses */
export function renderWeekPlans() {
  const tplOpts = [["", "No template"], ...state.templates.map((t) => [t.id, t.name])];
  fillSelect(wkDefault, [["", "None"], ...state.weekPlans.map((w) => [w.id, w.name])], state.plan.defaultWeek);
  if (wkListEl.querySelector("input:focus,select:focus")) return;
  wkListEl.textContent = "";
  state.weekPlans.forEach((w) => {
    const box = mkEl("div", "tplRow wkRow");
    const name = mkEl("input", "txt"); name.type = "text"; name.value = w.name; name.maxLength = 40; name.setAttribute("aria-label", "Week plan name");
    name.addEventListener("change", () => { w.name = name.value.trim() || "Week"; save(); renderTemplates(); });
    box.appendChild(name);
    const grid = mkEl("div", "wkGrid");
    WEEK_ORDER.forEach((wd) => {
      const lab = mkEl("label", "wkDay"); lab.appendChild(mkEl("span", "", DAY_SHORT[wd]));
      const sel = mkEl("select"); sel.setAttribute("aria-label", `${w.name}: ${DAY_SHORT[wd]}`);
      fillSelect(sel, tplOpts, w.days[wd]);
      sel.addEventListener("change", () => { w.days[wd] = sel.value; planChanged(); });
      lab.appendChild(sel); grid.appendChild(lab);
    });
    box.appendChild(grid);
    const btn = (label, fn, cls) => { const b = mkEl("button", "btn" + (cls ? " " + cls : ""), label); b.type = "button"; b.addEventListener("click", fn); return b; };
    const acts = mkEl("div", "tplActs");
    acts.append(btn("Copy", () => copyWeekPlan(w.id)),
      btn(wkDeleting === w.id ? "Sure?" : "Delete", () => {
        if (wkDeleting !== w.id) { setWkDeleting(w.id); renderTemplates(); setTimeout(() => { if (wkDeleting === w.id) { setWkDeleting(""); renderTemplates(); } }, 3000); }
        else deleteWeekPlan(w.id);
      }, wkDeleting === w.id ? "danger" : ""));
    box.appendChild(acts);
    wkListEl.appendChild(box);
  });
  if (!state.weekPlans.length) wkListEl.appendChild(mkEl("p", "twEmpty", "No week plans yet. Name one below and press Create."));
}
export function newWeekPlan() {
  if (state.weekPlans.length >= 12) return toast("12 week plans is the max");
  const w = { id: uid(), name: wkNewName.value.trim().slice(0, 40) || `Week ${state.weekPlans.length + 1}`, days: ["", "", "", "", "", "", ""] };
  state.weekPlans.push(w);
  if (!state.plan.defaultWeek) state.plan.defaultWeek = w.id;
  wkNewName.value = "";
  planChanged();
}
function copyWeekPlan(id) {
  const src = state.weekPlans.find((w) => w.id === id);
  if (!src || state.weekPlans.length >= 12) return src ? toast("12 week plans is the max") : null;
  state.weekPlans.push({ id: uid(), name: `${src.name} copy`.slice(0, 40), days: src.days.slice() });
  planChanged();
}
function deleteWeekPlan(id) {
  setWkDeleting("");
  state.weekPlans = state.weekPlans.filter((w) => w.id !== id);
  if (state.plan.defaultWeek === id) state.plan.defaultWeek = "";
  for (const k of Object.keys(state.plan.weeks)) if (state.plan.weeks[k] === id) delete state.plan.weeks[k];
  planChanged();
}

/* planner: the coming weeks, each with a week plan and an optional pick for single days */
export function renderPlanner() {
  if (plannerEl.querySelector("select:focus")) return;
  plannerEl.textContent = "";
  if (!state.templates.length) { plannerEl.appendChild(mkEl("p", "twEmpty", "Create a template first (Settings > Templates), then plan your weeks here.")); return; }
  const today = new Date(), first = dateFromKey(weekStartKey(today));
  const fmtD = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
  for (let i = 0; i < 6; i++) {
    const start = new Date(first.getFullYear(), first.getMonth(), first.getDate() + 7 * i), wkey = dayKey(start);
    const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
    const assigned = state.plan.weeks[wkey] || "";
    const eff = assigned === "none" ? "" : assigned || state.plan.defaultWeek;
    const det = mkEl("details", "plWeek"); det.open = plannerOpen.has(wkey);
    det.addEventListener("toggle", () => { if (det.open) plannerOpen.add(wkey); else plannerOpen.delete(wkey); });
    const title = i === 0 ? "This week" : i === 1 ? "Next week" : `Week of ${fmtD.format(start)}`;
    const sum = mkEl("summary"); sum.append(mkEl("b", "", title), mkEl("small", "", ` ${fmtD.format(start)} – ${fmtD.format(end)} · ${eff ? wkName(eff) : "no plan"}`));
    det.appendChild(sum);
    const body = mkEl("div", "plBody");
    const wsel = mkEl("select"); wsel.setAttribute("aria-label", `Week plan for ${title}`);
    fillSelect(wsel, [["", `Default (${wkName(state.plan.defaultWeek) || "none"})`], ["none", "None this week"], ...state.weekPlans.map((w) => [w.id, w.name])], assigned);
    wsel.addEventListener("change", () => { if (wsel.value) state.plan.weeks[wkey] = wsel.value; else delete state.plan.weeks[wkey]; plannerOpen.add(wkey); planChanged(); });
    const wrow = mkEl("label", "wkDay"); wrow.append(mkEl("span", "", "Plan"), wsel); body.appendChild(wrow);
    WEEK_ORDER.forEach((wd) => {
      const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + ((wd - WEEK_START + 7) % 7)), k = dayKey(d);
      const lab = mkEl("label", "wkDay"); lab.appendChild(mkEl("span", "", `${DAY_SHORT[wd]} ${d.getDate()}`));
      const sel = mkEl("select"); sel.setAttribute("aria-label", `Template for ${DAY_SHORT[wd]} ${fmtD.format(d)}`);
      const a = tplForDate(d, true);
      fillSelect(sel, [["", `Follow plan${a ? ` (${tplName(a)})` : ""}`], ["none", "No template"], ...state.templates.map((t) => [t.id, t.name])], state.plan.dates[k] || "");
      sel.disabled = k < dayKey(today);
      sel.addEventListener("change", () => { if (k === dayKey(new Date())) { pickToday(sel.value); return; } if (sel.value) state.plan.dates[k] = sel.value; else delete state.plan.dates[k]; plannerOpen.add(wkey); planChanged(); });
      lab.appendChild(sel); body.appendChild(lab);
    });
    det.appendChild(body);
    plannerEl.appendChild(det);
  }
}

export function planChanged() { ensureDay(); eventsChanged(); renderTemplates(); }
