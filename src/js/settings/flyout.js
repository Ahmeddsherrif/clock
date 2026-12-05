import { $ } from "../core/constants.js";

/* Desktop: pressing a settings section opens its settings in a second pane beside the list (instead of unfolding
   the list downwards). The section's own body is moved into the pane and back again, so every control keeps working. */
export function init() {
  const panel = $("#panel"), main = $("#setMain"), box = $("#setSearch");
  if (!panel || !main) return;
  const mq = window.matchMedia("(min-width: 1200px) and (min-aspect-ratio: 1001/1000)");
  const pane = document.createElement("div");
  pane.className = "setFly"; pane.hidden = true;
  pane.innerHTML = '<div class="sfHead"><i class="ico"></i><span><b></b><small></small></span></div><div class="secList"><details class="sec" open><summary></summary></details></div>';
  panel.append(pane);
  const holder = pane.querySelector("details.sec");
  let cur = null;
  function restore(keepPane) {
    if (cur) { cur.d.append(cur.body); cur.d.classList.remove("inFly"); cur = null; }
    if (keepPane === true) return;   // switching sections: the pane stays up, only its content changes (no flicker)
    pane.hidden = true; panel.classList.remove("hasFly");
  }
  const windows = () => document.querySelectorAll(".lwin");
  function show(d) {
    restore(true);
    if (!mq.matches || main.classList.contains("searching")) { restore(); return; }
    const body = d.querySelector(":scope > .body"), sum = d.querySelector(":scope > summary");
    if (!body || !sum) return;
    cur = { d, body }; d.classList.add("inFly");
    const ico = sum.querySelector(".ico"), title = sum.querySelector("b"), sub = sum.querySelector("small");
    const pi = pane.querySelector(".ico"); pi.className = ico ? ico.className : "ico"; pi.innerHTML = ico ? ico.innerHTML : "";
    pane.querySelector("b").textContent = title ? title.textContent : ""; pane.querySelector("small").textContent = sub ? sub.textContent : "";
    pane.style.setProperty("--sec-c", getComputedStyle(d).getPropertyValue("--sec-c") || "");
    windows().forEach((w) => { w.hidden = true; });   // one pane beside the list at a time
    const was = pane.hidden;
    holder.append(body); pane.hidden = false; panel.classList.add("hasFly");
    if (was) { pane.classList.remove("in"); void pane.offsetWidth; pane.classList.add("in"); }
  }
  panel.addEventListener("toggle", (e) => {
    const d = e.target;
    if (!d.matches || !d.matches("details.sec") || d.parentElement.classList.contains("secList") === false || pane.contains(d)) return;
    if (d.open) show(d); else if (cur && cur.d === d) restore();
  }, true);
  /* the launchers (Events, Places, Templates, Week) open their window beside the list too: the settings stay open */
  const keepFor = (t) => !!(mq.matches && t.closest && t.closest(".launchBtn:not(#openUnsched), .lwin, #eventSettings, .quick"));
  const hold = (e) => { if (keepFor(e.target)) { panel.dataset.keep = "1"; setTimeout(() => { delete panel.dataset.keep; }, 0); } };
  document.addEventListener("pointerdown", hold, true);
  document.addEventListener("click", (e) => {
    hold(e);
    if (mq.matches && e.target.closest && e.target.closest(".launchBtn:not(#openUnsched)")) { const o = main.querySelector("details.sec[open]"); if (o) o.open = false; restore(); }
  }, true);
  if (box) box.addEventListener("input", restore, true);   // searching works on the list: bring the section back first
  new MutationObserver(() => {
    if (panel.hidden) restore();
    else { const o = main.querySelector("details.sec[open]"); if (o && !cur) show(o); }
  }).observe(panel, { attributes: true, attributeFilter: ["hidden"] });
  mq.addEventListener("change", () => { restore(); if (!panel.hidden) { const o = main.querySelector("details.sec[open]"); if (o) show(o); } });
}
