import { $, $$ } from "../core/constants.js";

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  /* Settings search: type to filter every row, group and section; matching sections open, the rest step aside. */
  (function settingsSearch() {
    const box = $("#setSearch"), clear = $("#setSearchClear"), main = $("#setMain"), empty = $("#setEmpty");
    if (!box || !main) return;
    const secs = () => $$("details.sec", main);
    const text = (el) => ((el.textContent || "") + " " + (el.getAttribute("aria-label") || "") + " " + (el.getAttribute("title") || "")).toLowerCase();
    let openBefore = null;
    function run() {
      const q = box.value.trim().toLowerCase();
      clear.hidden = !q;
      main.classList.toggle("searching", !!q);
      $$(".setHide", main).forEach((x) => x.classList.remove("setHide"));
      if (!q) {   // back to normal: restore the accordion
        secs().forEach((d) => d.setAttribute("name", "sec"));
        if (openBefore !== null) { secs().forEach((d) => { d.open = d.id === openBefore; }); openBefore = null; }
        empty.hidden = true; main.hidden = false;
        return;
      }
      if (openBefore === null) openBefore = (secs().find((d) => d.open) || {}).id || "";
      const words = q.split(/\s+/);
      const hit = (el) => words.every((w) => text(el).includes(w));
      let any = false;
      $$(".pLabel, .launch, #setMain > .row.top, #setMain > .sizeRow", main).forEach((x) => x.classList.add("setHide"));
      $$(".secList", main).forEach((list) => {
        let listHit = false;
        secs().filter((d) => d.parentElement === list).forEach((d) => {
          d.removeAttribute("name");   // several sections may be open at once while searching
          const head = $("summary", d), headHit = hit(head);
          const items = $$(".card > .row, .card > .btn, .card > .note, .card > .seg, .card > details, .card > .addTimer, .card > #timerList, .card > #signInBox, .lv, .body > .note, .body > .btn", d);
          let rows = 0;
          items.forEach((it) => { const m = headHit || hit(it); it.classList.toggle("setHide", !m); if (m) rows++; });
          $$(".card", d).forEach((c) => { c.classList.toggle("setHide", !$$(":scope > :not(.setHide)", c).length); });
          $$(".grp", d).forEach((g) => { const nx = g.nextElementSibling; g.classList.toggle("setHide", !nx || nx.classList.contains("setHide")); });
          const show = headHit || rows > 0;
          d.classList.toggle("setHide", !show);
          d.open = show;
          if (show) { listHit = true; any = true; }
        });
        list.classList.toggle("setHide", !listHit);
      });
      empty.hidden = any;
    }
    box.addEventListener("input", run);
    box.addEventListener("keydown", (e) => { if (e.key === "Escape" && box.value) { e.stopPropagation(); box.value = ""; run(); } });
    clear.addEventListener("click", () => { box.value = ""; run(); box.focus(); });
  })();
}
