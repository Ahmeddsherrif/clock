/* Hover (or keyboard focus) on any button shows a small info card: its name, what it does and its shortcut.
   It replaces the browser's plain title tooltip: the title text is moved to data-tip so nothing shows twice. */
const RICH = {
  gear: ["Settings", "Clock face, events, sounds, places and your data."],
  dialBtn: ["24-hour view", "Show the whole day in one turn of the dial instead of two."],
  eye: ["Show / hide events", "Hide the event arcs to see just the clock.", "E"],
  tplModeBtn: ["Mode", "Normal is today's clock, Design builds reusable templates, Plan sets up a future date."],
  placeBtn: ["Places", "Where you are during the day, shown as soft bands on the dial."],
  stopwatchToggle: ["Stopwatch", "Start, pause and reset a stopwatch."],
  addTimerBtn: ["Add a timer", "Make a custom countdown and keep it in the dock."],
  controlsToggle: ["Clock controls", "Fold these buttons away, or bring them back."],
  syncNowBtn: ["Sync now", "Save and fetch your clock to and from the cloud."],
};
export function init() {
  if (!window.matchMedia("(hover: hover)").matches) return;
  const tip = document.createElement("div");
  tip.className = "tip"; tip.hidden = true; tip.setAttribute("role", "tooltip");
  tip.innerHTML = '<b></b><span></span><kbd hidden></kbd>';
  document.body.append(tip);
  let timer = 0, cur = null;
  const adopt = (el) => {
    const t = el.getAttribute("title");
    if (!t) return;
    el.dataset.tip = t; el.removeAttribute("title");
    if (!el.getAttribute("aria-label") && !(el.textContent || "").trim()) el.setAttribute("aria-label", t);
  };
  function info(el) {
    if (el.id === "tplModeBtn") { const m = el.dataset.mode || "normal"; return [`Mode: ${m[0].toUpperCase() + m.slice(1)}`, "Switch between Normal (today), Design (templates) and Plan (a chosen date).", ""]; }
    if (RICH[el.id]) return [RICH[el.id][0], RICH[el.id][1], RICH[el.id][2] || ""];
    let t = el.dataset.tip || "", key = "";
    if (el.classList.contains("mark")) { const at = t.lastIndexOf(". Drag to place"); if (at > 0) return [t.slice(0, at), t.slice(at + 2), ""]; }   // an event pill: name and time on top, help under it
    const m = t.match(/\s*\(([^)]{1,12})\)\s*$/); if (m) { key = m[1]; t = t.slice(0, m.index); }
    const i = t.indexOf(": ");
    return i > 0 && i < 40 ? [t.slice(0, i), t.slice(i + 2), key] : [t, "", key];
  }
  function hide() { clearTimeout(timer); timer = 0; tip.hidden = true; tip.classList.remove("in"); cur = null; }
  function show(el) {
    if (!el.isConnected || el.disabled && false) return;
    const [h, d, k] = info(el); if (!h) return;
    tip.querySelector("b").textContent = h;
    const sp = tip.querySelector("span"); sp.textContent = d; sp.hidden = !d;
    const kb = tip.querySelector("kbd"); kb.textContent = k; kb.hidden = !k;
    tip.style.visibility = "hidden"; tip.hidden = false;
    const r = el.getBoundingClientRect(), w = tip.offsetWidth, ht = tip.offsetHeight, gap = 12;
    const side = r.left > innerWidth * 0.55 ? "left" : "below";
    tip.dataset.side = side;
    let x = side === "left" ? r.left - w - gap : r.left + r.width / 2 - w / 2, y = side === "left" ? r.top + r.height / 2 - ht / 2 : r.bottom + gap;
    if (side === "below" && y + ht > innerHeight - 8) { y = r.top - ht - gap; tip.dataset.side = "above"; }
    tip.style.left = Math.max(8, Math.min(innerWidth - w - 8, x)) + "px"; tip.style.top = Math.max(8, Math.min(innerHeight - ht - 8, y)) + "px";
    tip.style.visibility = ""; tip.classList.add("in"); cur = el;
  }
  const find = (n) => (n && n.closest ? n.closest("[title],[data-tip]") : null);
  document.addEventListener("mouseover", (e) => {
    const el = find(e.target);
    if (el === cur || (el && el === find(e.relatedTarget))) return;
    hide();
    if (!el) return;
    adopt(el);
    timer = setTimeout(() => show(el), 420);
  });
  document.addEventListener("mouseout", (e) => { if (!find(e.relatedTarget)) hide(); });
  document.addEventListener("pointerdown", hide, true);
  document.addEventListener("scroll", hide, true);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") hide(); });
  document.addEventListener("focusin", (e) => { const el = find(e.target); if (el && el.matches(":focus-visible")) { adopt(el); hide(); show(el); } });
  document.addEventListener("focusout", hide);
}
