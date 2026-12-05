import { mkEl } from "../core/utils.js";
import { drawStroke, drawSegment, ensureDraft, getDraft, draftSaved, onDraftChange } from "./notebook.js";
import { uid } from "../core/constants.js";

/* Draft: write straight onto the clock wallpaper. A transparent full-screen ink layer sits over the clock (button next to ⌘K, or press D).
   While Draft is on, the pen captures the screen and a small OneNote-style bar appears; turn it off and the ink stays on the wallpaper, untouched.
   The ink lives in a pinned notebook page called "✎ Draft", so it still syncs like any note. */
const COLORS = ["#f4f6fb", "#ff6b5e", "#ffd166", "#7b9cff", "#5fcf9f", "#c58bff"];
const penSvg = (c) => `<svg viewBox="0 0 24 34" width="18" height="28"><path d="M6 4a3 3 0 013-3h6a3 3 0 013 3v13H6z" fill="#e8e8e8" opacity=".14" stroke="#d0d0d0" stroke-width="1.3"/><path d="M6 17h12l-4.2 11.5a2 2 0 01-3.6 0z" fill="#2a2a2a" stroke="#d0d0d0" stroke-width="1.3"/><rect x="5" y="30.4" width="14" height="2.6" rx="1.3" fill="${c}"/><path d="M10.2 25.5h3.6l-1 2.9a.9.9 0 01-1.6 0z" fill="${c}"/></svg>`;

export function init() {
  const layer = mkEl("div", "draftLayer"); layer.setAttribute("aria-label", "Draft ink over the clock");
  layer.innerHTML = `<canvas class="dlHl"></canvas><canvas class="dlInk"></canvas>`;
  const bar = mkEl("div", "draftBar"); bar.hidden = true; bar.setAttribute("aria-label", "Draft tools");
  bar.innerHTML = `<button type="button" class="dbI" data-a="undo" title="Undo (Ctrl+Z)" aria-label="Undo"><svg viewBox="0 0 24 24"><path d="M9 7L4.5 11.5 9 16M5 11.5h8.5a5 5 0 010 10H11"/></svg></button><span class="dbSep"></span><button type="button" class="dbI" data-t="eraser" aria-pressed="false" title="Eraser" aria-label="Eraser"><svg viewBox="0 0 24 24"><path d="M4 16l9-10a2 2 0 013 0l4 4a2 2 0 010 3l-6 6H8zM9 20h11M7.5 11.5l6 6"/></svg></button><span class="dbPens"></span><span class="dbSizes"></span><span class="dbSep"></span><button type="button" class="dbT" data-a="clear" title="Erase all ink on the wallpaper">Clear</button><button type="button" class="dbT" data-a="close" aria-label="Done">Done</button>`;
  document.body.append(layer, bar);
  const sizesBox = bar.querySelector(".dbSizes"), hl = layer.querySelector(".dlHl"), ink = layer.querySelector(".dlInk"), pensBox = bar.querySelector(".dbPens");
  let tool = "pen", color = COLORS[0], width = 3.5, cur = null, ops = [], redo = [], penSeen = false, dpr = 1, editing = false;
  const strokes = () => { const p = getDraft(); return p ? p.strokes : []; };
  const ctxOf = (c) => c.getContext("2d", { desynchronized: true });
  function fit() {
    const w = innerWidth, h = innerHeight; dpr = Math.max(1, Math.min(devicePixelRatio || 1, 2));
    [hl, ink].forEach((c) => { c.style.width = w + "px"; c.style.height = h + "px"; c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); ctxOf(c).setTransform(dpr, 0, 0, dpr, 0, 0); });
    redraw();
  }
  function redraw() { [hl, ink].forEach((c) => { const x = ctxOf(c); x.save(); x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, c.width, c.height); x.restore(); }); strokes().forEach((s) => drawStroke(s.k === "hl" ? ctxOf(hl) : ctxOf(ink), s)); }
  addEventListener("resize", fit);
  COLORS.forEach((c) => { const b = mkEl("button", "dbPen"); b.type = "button"; b.innerHTML = penSvg(c); b.dataset.c = c; b.setAttribute("aria-label", "Pen " + c); b.addEventListener("click", () => { color = c; if (tool === "eraser" || tool === "hl") tool = "pen"; sync(); }); pensBox.append(b); });
  const SIZES = [1, 2, 3.5, 5.5, 8];
  SIZES.forEach((v, i) => { const b = mkEl("button", "dbSize"); b.type = "button"; b.dataset.w = v; b.setAttribute("aria-label", "Pen size " + (i + 1)); const dot = mkEl("i"); dot.style.width = dot.style.height = 3 + i * 3.2 + "px"; b.append(dot); b.addEventListener("click", () => { width = v; if (tool === "eraser") tool = "pen"; sync(); }); sizesBox.append(b); });
  function sync() {
    sizesBox.querySelectorAll(".dbSize").forEach((b) => b.setAttribute("aria-pressed", String(+b.dataset.w === width)));
    pensBox.querySelectorAll(".dbPen").forEach((b) => b.setAttribute("aria-pressed", String(tool === "pen" && b.dataset.c === color)));
    bar.querySelectorAll("[data-t]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.t === tool)));
    layer.dataset.tool = tool;
  }
  const pt = (e) => [Math.round(e.clientX * 10) / 10, Math.round(e.clientY * 10) / 10, e.pointerType === "pen" ? Math.round((e.pressure || 0.5) * 100) / 100 : 0.5];
  function erase(p) {
    const r = 10 + width * 2, gone = [], list = strokes();
    list.forEach((s, i) => { if (s.pts.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < r)) gone.push([i, s]); });
    if (!gone.length) return; gone.forEach(([, s]) => list.splice(list.indexOf(s), 1)); cur.del = (cur.del || []).concat(gone); redraw();
  }
  ink.addEventListener("pointerdown", async (e) => {
    if (!editing) return;
    if (e.pointerType === "pen") penSeen = true;
    if (e.pointerType === "touch" && penSeen) return;   // palm rejection
    if (e.pointerType === "mouse" && e.button !== 0) return;
    await ensureDraft(); e.preventDefault(); ink.setPointerCapture(e.pointerId);
    const p = pt(e), er = tool === "eraser" || (e.pointerType === "pen" && (e.buttons & 32) !== 0);
    if (er) { cur = { id: e.pointerId, erase: true }; erase(p); return; }
    cur = { id: e.pointerId, s: { id: uid() + uid(), k: "pen", c: color, w: width, pts: [p] } };
    drawStroke(ctxOf(cur.s.k === "hl" ? hl : ink), cur.s);
  });
  ink.addEventListener("pointermove", (e) => {
    if (!cur || e.pointerId !== cur.id) return;
    (e.getCoalescedEvents ? e.getCoalescedEvents() : [e]).forEach((ev) => {
      const p = pt(ev); if (cur.erase) return erase(p);
      const s = cur.s, l = s.pts[s.pts.length - 1]; if (Math.hypot(p[0] - l[0], p[1] - l[1]) < 0.5) return;
      p[2] = Math.round((l[2] * 0.55 + p[2] * 0.45) * 100) / 100; s.pts.push(p); drawSegment(ctxOf(s.k === "hl" ? hl : ink), s, s.pts.length - 1, false);
    });
  });
  const end = (e) => {
    if (!cur || e.pointerId !== cur.id) return; const c = cur; cur = null;
    if (c.erase) { if (c.del) { ops.push({ d: c.del }); redo = []; draftSaved(); } }
    else { const s = c.s; if (s.pts.length > 1) drawSegment(ctxOf(s.k === "hl" ? hl : ink), s, s.pts.length - 1, true); strokes().push(s); ops.push({ a: s }); redo = []; draftSaved(); }
  };
  ink.addEventListener("pointerup", end); ink.addEventListener("pointercancel", end); ink.addEventListener("contextmenu", (e) => e.preventDefault());
  function undo() {
    const o = ops.pop(); if (!o) return; const list = strokes();
    if (o.a) { const i = list.indexOf(o.a); if (i >= 0) list.splice(i, 1); } else [...o.d].sort((a, b) => a[0] - b[0]).forEach(([i, s]) => list.splice(Math.min(i, list.length), 0, s));
    redraw(); draftSaved();
  }
  const open = async (on) => {
    if (on === undefined) on = !editing; if (on && !canDraft()) return; editing = on; bar.hidden = !on; layer.classList.toggle("editing", on); if (btn) btn.setAttribute("aria-pressed", String(on));
    if (on) { await ensureDraft(); fit(); sync(); }
  };
  bar.addEventListener("click", (e) => {
    const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.t) { tool = b.dataset.t; sync(); return; }
    const a = b.dataset.a;
    if (a === "close") open(false);
    else if (a === "undo") undo();
    else if (a === "clear") { const l = strokes(); if (l.length) { ops.push({ d: l.map((s, i) => [i, s]) }); l.length = 0; redraw(); draftSaved(); } }
  });
  bar.addEventListener("keydown", (e) => e.stopPropagation());
  document.addEventListener("keydown", (e) => { if (editing && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !e.target.closest("input, textarea")) { e.preventDefault(); undo(); } else if (editing && e.key === "Escape") open(false); });
  onDraftChange(() => { if (!cur) redraw(); });   // another device or tab changed the draft
  ensureDraft().then(fit);   // show the ink on the wallpaper right away
  let btn = null; const grp = document.getElementById("dialBtn")?.parentElement;
  if (grp) { btn = mkEl("button", "eye railDraft"); btn.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20l1-4L17 4l3 3L8 19z"/><path d="M14 7l3 3"/></svg>'; btn.type = "button"; btn.setAttribute("aria-label", "Draft: write on the clock"); btn.title = "Draft: write on the clock wallpaper (D) - Today only"; btn.setAttribute("aria-pressed", "false"); btn.addEventListener("click", () => open()); grp.append(btn); }
  // drafting is for the Today clock only: not while designing, planning, or inside Notes / Inbox / Calendar
  const canDraft = () => !document.body.classList.contains("tplEdit") && !["#nbWin", "#calWin", "#panel", "#lwin", "#twin", "#wwin", "#pwin"].some((q) => { const e = document.querySelector(q); return e && !e.hidden; });
  const guard = () => { if (!canDraft() && editing) open(false); if (btn) btn.disabled = !canDraft(); };
  new MutationObserver(guard).observe(document.body, { attributes: true, attributeFilter: ["class"], subtree: false });
  ["#nbWin", "#calWin", "#panel", "#lwin", "#twin", "#wwin", "#pwin"].forEach((q) => { const e = document.querySelector(q); if (e) new MutationObserver(guard).observe(e, { attributes: true, attributeFilter: ["hidden"] }); });
  guard();
  document.addEventListener("keydown", (e) => { if (e.key.toLowerCase() !== "d" || !canDraft() || e.ctrlKey || e.metaKey || e.altKey || e.target.closest("input, textarea, select, [contenteditable]")) return; e.preventDefault(); open(); });
  sync(); fit();
}
