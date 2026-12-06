import { uid } from "../core/constants.js";
import { mkEl } from "../core/utils.js";
import { toast } from "../components/toast.js";
import { onPinch } from "../ui/pinch.js";
import { addCard } from "./cards-model.js";
import { renderCards } from "./cards-view.js";
import { save as saveState } from "../sync/persistence.js";
import { merge3, same } from "../domain/merge.js";
import { post } from "../sync/tab-channel.js";
import { liveBase, liveSeen } from "../sync/agreed-copies.js";
import { state } from "../store/data.js";
import { cloud } from "../sync/cloud.js";

/* Notebook: one endless blank page per page-tab, with OneNote's pen tools only: pen, highlighter, eraser, lasso select + move, hand.
   Stored on this device (IndexedDB) AND synced as the cloud kind "notes" (merged stroke by stroke, so two devices never overwrite each other).
   Layout of the synced copy: { notebooks:[{id,name,color}], sections:[{id,nb,name,color}], templates, pageList: [{id,sec,title,t}], pages: { id: {id,sec,title,paper,strokes:[{id,k,c,w,pts}]} } } */
const SCALES = [0.3, 0.5, 0.7, 0.9, 1, 1.25, 1.5, 2, 3];
const SEC_COLORS = ["#7b9cff", "#5fcf9f", "#ffd166", "#ff8a7e", "#c58bff", "#4dd0e1"];
const INKS = { dark: ["#f4f6fb", "#ff6b5e", "#ffd166", "#7b9cff", "#5fcf9f", "#c58bff"], light: ["#14171c", "#d6362a", "#b07a00", "#2455d6", "#1b8a5a", "#7a3bc7"] };
const HLS = ["#ffd166", "#5fcf9f", "#7b9cff", "#ff8a7e", "#c58bff"];
const PALETTE = ["#7b9cff", "#5fcf9f", "#ffd166", "#ff8a7e", "#c58bff", "#4dd0e1", "#ff6b9d", "#ff9f43", "#a3e635", "#2dd4bf", "#60a5fa", "#a78bfa", "#f472b6", "#94a3b8"];
const INK_NAME = "✎ Note";

/* ---- storage ---- */
let mem = {}, dbp = null;
const idb = () => dbp || (dbp = new Promise((res, rej) => { if (!window.indexedDB) return rej(new Error("no idb")); const r = indexedDB.open("clockNotes", 1); r.onupgradeneeded = () => r.result.createObjectStore("kv"); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }));
const kvGet = (k) => idb().then((db) => new Promise((res, rej) => { const q = db.transaction("kv").objectStore("kv").get(k); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); })).catch(() => mem[k]);
const kvSet = (k, v) => idb().then((db) => new Promise((res, rej) => { const t = db.transaction("kv", "readwrite"); t.objectStore("kv").put(v, k); t.oncomplete = res; t.onerror = () => rej(t.error); })).catch(() => { mem[k] = v; });
const kvDel = (k) => idb().then((db) => new Promise((res) => { const t = db.transaction("kv", "readwrite"); t.objectStore("kv").delete(k); t.oncomplete = res; t.onerror = res; })).catch(() => { delete mem[k]; });

/* ---- state ---- */
let meta = { notebooks: [], sections: [], pages: [], templates: [], nb: "", sec: "", page: "" }, cache = {}, page = null, loaded = false, ready = null, uiBuilt = false;
let menuParent = null, win, stage, hlCv, inkCv, selCv, menuEl, zlabel, gridEl, chipsEl, searchEl, selBarEl, dotEl, nameEl, catEl, slotsEl, drawT = 0, filt = "inbox", query = "", pens = [], penI = 0;
let secsEl, bgCv, pgListEl, allSec = false, sortBy = (() => { try { return localStorage.getItem("nb.sort") || "mod"; } catch { return "mod"; } })();
let tool = "pen", color = INKS.dark[0], width = 3, si = 4, scale = 1, dpr = 1, vx = -60, vy = -60, W = 0, H = 0;
let penSeen = (() => { try { return localStorage.getItem("nb.penSeen") === "1"; } catch { return false; } })(), lastPen = 0, fingerDraws = false, cur = null, pan = null, spaceDown = false, ops = [], redo = [], sel = [], saveT = 0, syncT = 0, rafT = 0;
const pointers = new Map();   // pointers currently down on the canvas: id -> type
const persistMeta = (quiet) => { kvSet("meta", meta); if (!quiet) notesChanged(); };

/* ---- cloud sync ---- */
const prefs = () => (pens.length === 4 ? { pens, sort: sortBy } : undefined);   // pen presets and page sort order follow you to every device
const blob = () => ({ v: 1, prefs: prefs(), notebooks: meta.notebooks, sections: meta.sections, templates: meta.templates, pageList: meta.pages, pages: cache });
export const notesJson = () => JSON.stringify(blob());
export const notesReady = () => ready || (ready = loadNotes());
function notesChanged(now) { if (!loaded) return; clearTimeout(syncT); syncT = setTimeout(pushNotes, now ? 0 : 1500); }
export function pushNotes() { if (!loaded) return; clearTimeout(syncT); const json = notesJson(); if (json === liveSeen.notes) return; liveBase.notes = json; liveSeen.notes = json; post({ k: "notes", json }); }
/** merge what another device / tab sent into ours (3-way, stroke by stroke), store it and redraw. Resolves true when we hold something the sender lacks. */
export async function applyNotes(json) {
  await notesReady();
  for (let i = 0; i < 40 && (cur || pan); i++) await new Promise((r) => setTimeout(r, 250));   // never swap pages under a pen that is writing
  const theirs = JSON.parse(json), mine = JSON.parse(notesJson());
  const merged = merge3(liveBase.notes ? JSON.parse(liveBase.notes) : {}, mine, theirs);
  adopt(merged);
  liveBase.notes = notesJson();
  return !same(merged, theirs);
}
function adoptPrefs(p) {
  if (!p || typeof p !== "object") return;
  if (Array.isArray(p.pens) && p.pens.length === 4 && !same(p.pens, pens)) { pens = p.pens; try { localStorage.setItem("nb.pens", JSON.stringify(pens)); } catch {} if (uiBuilt) { if (tool === "pen" || tool === "hl") applyPen(pens[penI] || pens[0]); else syncTools(); } }
  if (["mod", "created", "title"].includes(p.sort) && p.sort !== sortBy) { sortBy = p.sort; try { localStorage.setItem("nb.sort", sortBy); } catch {} }
}
function keepHistory() {   // a sync can replace the page's stroke objects: point undo/redo at the new ones (matched by id) instead of dropping them
  const byId = new Map(page.strokes.map((s) => [s.id, s])), now = (s) => byId.get(s.id) || s;
  ops.concat(redo).forEach((o) => { if (o.a) o.a = now(o.a); if (o.m) o.m.list = o.m.list.map(now); if (o.d) o.d = o.d.map(([i, s]) => [i, now(s)]); });
}
function adopt(m) {
  adoptPrefs(m.prefs);
  meta.notebooks = Array.isArray(m.notebooks) ? m.notebooks : []; meta.sections = Array.isArray(m.sections) ? m.sections : []; meta.templates = Array.isArray(m.templates) ? m.templates : []; meta.pages = Array.isArray(m.pageList) ? m.pageList : [];
  const next = m.pages && typeof m.pages === "object" ? m.pages : {};
  Object.keys(cache).forEach((id) => { if (!next[id]) { delete cache[id]; kvDel("p:" + id); } });
  meta.pages = meta.pages.filter((p) => next[p.id]);
  Object.keys(next).forEach((id) => { norm(next[id]); if (!same(cache[id], next[id])) { cache[id] = next[id]; kvSet("p:" + id, next[id]); } else next[id] = cache[id]; });
  ensureSections(); persistMeta(true);
  if (!uiBuilt) return;
  renderGrid(); syncBar(); renderSecs();
  if (page && cache[page.id]) { page = cache[page.id]; keepHistory(); sel = []; redrawAll(); }
  else if (!win.hidden) { page = null; startFresh(); }
  if (draftHook) draftHook();
}
const DEF_NB = "nb-main";
const QUICK = "sec-quick", MAIN_NAME = "My Notebook";   // My Notebook and its Quick notes section are fixed: always there, first, and cannot be renamed / deleted / moved
const secsOf = (nb) => meta.sections.filter((s) => (s.nb || DEF_NB) === nb).sort((a, b) => (b.id === QUICK) - (a.id === QUICK));
const nbOf = (id) => meta.notebooks.find((n) => n.id === id);
function ensureSections() {
  let main = nbOf(DEF_NB);
  if (!main) { main = { id: DEF_NB, name: MAIN_NAME, color: SEC_COLORS[0] }; meta.notebooks.unshift(main); }
  main.name = MAIN_NAME;   // cannot be renamed (a rename from an older device is reverted)
  if (meta.notebooks[0] !== main) { meta.notebooks = [main, ...meta.notebooks.filter((n) => n !== main)]; }
  meta.sections.forEach((s) => { if (!s.nb || !nbOf(s.nb)) s.nb = DEF_NB; if (s.id !== QUICK && s.nb !== DEF_NB && s.name === "Quick notes" && s.id.startsWith("sec-")) s.name = "General"; });   // "Quick notes" belongs to My Notebook only
  let q = meta.sections.find((s) => s.id === QUICK);
  if (!q) { q = { id: QUICK, nb: DEF_NB, name: "Quick notes", color: SEC_COLORS[0] }; meta.sections.push(q); }
  q.nb = DEF_NB; q.name = "Quick notes";   // cannot be moved to another notebook or deleted
  meta.notebooks.forEach((n) => { if (!secsOf(n.id).length) meta.sections.push({ id: "sec-" + n.id, nb: n.id, name: "General", color: SEC_COLORS[0] }); });
  const cs = meta.sections.find((s) => s.id === meta.sec);
  if (!nbOf(meta.nb)) meta.nb = cs ? cs.nb : DEF_NB;
  if (!cs || cs.nb !== meta.nb) meta.sec = secsOf(meta.nb)[0].id;
}
function norm(p) {   // every stroke needs an id so devices can merge them; old strokes get one made from their content (same on every device)
  p.strokes = Array.isArray(p.strokes) ? p.strokes : []; p.tags = Array.isArray(p.tags) ? p.tags : [];
  p.strokes.forEach((s, i) => { if (!s.id) s.id = "s" + i + "_" + Math.round(s.pts[0][0] * 10) + "_" + Math.round(s.pts[0][1] * 10) + "_" + s.pts.length; });
  return p;
}
async function loadNotes() {
  const m = await kvGet("meta"); if (m && m.sections) meta = { notebooks: [], templates: [], pages: [], nb: "", sec: "", page: "", ...m }; if (!Array.isArray(meta.notebooks)) meta.notebooks = [];
  ensureSections();
  for (const p of meta.pages) { const d = await kvGet("p:" + p.id); if (d) cache[p.id] = norm(d); }
  meta.pages = meta.pages.filter((p) => cache[p.id]);
  loaded = true;
}

/* ---- drawing ---- */
const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
const lw = (s, p) => s.w * (0.45 + p * 1.15);
function seg(ctx, s, i, last) {
  const P = s.pts; ctx.save(); ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.strokeStyle = s.c; ctx.fillStyle = s.c;
  if (P.length === 1) { ctx.beginPath(); ctx.arc(P[0][0], P[0][1], (s.k === "hl" ? s.w * 2 + 3 : lw(s, P[0][2]) / 2), 0, 6.3); ctx.fill(); ctx.restore(); return; }
  const m0 = i === 1 ? P[0] : mid(P[i - 2], P[i - 1]), m1 = last ? P[i] : mid(P[i - 1], P[i]);
  ctx.lineWidth = s.k === "hl" ? s.w * 4 + 6 : lw(s, P[i][2]); ctx.beginPath(); ctx.moveTo(m0[0], m0[1]); ctx.quadraticCurveTo(P[i - 1][0], P[i - 1][1], m1[0], m1[1]); ctx.stroke(); ctx.restore();
}
export const drawSegment = seg;
const stroke = (ctx, s) => { if (s.pts.length === 1) seg(ctx, s, 0); for (let i = 1; i < s.pts.length; i++) seg(ctx, s, i, i === s.pts.length - 1); };
const boxes = new WeakMap();
function bbox(s) {
  let b = boxes.get(s); if (b) return b;
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; s.pts.forEach((p) => { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; });
  const pad = (s.k === "hl" ? s.w * 2 + 3 : s.w * 1.4) + 3; b = [x0 - pad, y0 - pad, x1 + pad, y1 + pad]; boxes.set(s, b); return b;
}
function sizeStage() {
  if (!stage) return;
  W = stage.clientWidth; H = stage.clientHeight; dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 2));
  [bgCv, hlCv, inkCv, selCv].forEach((c) => { c.style.width = W + "px"; c.style.height = H + "px"; c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); });
  redrawAll();
}
function view(c) { c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, c.canvas.width, c.canvas.height); c.setTransform(scale * dpr, 0, 0, scale * dpr, -vx * scale * dpr, -vy * scale * dpr); }
function drawBg() {   // page background: blank / ruled / grid / dots (like OneNote's rule lines)
  const c = bgCv.getContext("2d"); view(c); const k = page && page.bg; if (!k) return;
  const step = 32, x0 = vx, y0 = vy, x1 = vx + W / scale, y1 = vy + H / scale, sx = Math.floor(x0 / step) * step, sy = Math.floor(y0 / step) * step;
  c.strokeStyle = c.fillStyle = page.paper === "light" ? "rgba(30,70,160,.18)" : "rgba(255,255,255,.10)"; c.lineWidth = 1 / scale; c.beginPath();
  if (k === "ruled" || k === "grid") for (let y = sy; y <= y1; y += step) { c.moveTo(x0, y); c.lineTo(x1, y); }
  if (k === "grid") for (let x = sx; x <= x1; x += step) { c.moveTo(x, y0); c.lineTo(x, y1); }
  c.stroke();
  if (k === "dots") { const d = 2.2 / scale; for (let y = sy; y <= y1; y += step) for (let x = sx; x <= x1; x += step) c.fillRect(x - d / 2, y - d / 2, d, d); }
}
function redrawAll() {
  if (!page || !W) return;
  drawBg();
  const hc = hlCv.getContext("2d"), ic = inkCv.getContext("2d"); view(hc); view(ic);
  const x0 = vx, y0 = vy, x1 = vx + W / scale, y1 = vy + H / scale, seen = (s) => { const b = bbox(s); return b[2] >= x0 && b[0] <= x1 && b[3] >= y0 && b[1] <= y1; };
  (page.base || []).forEach((s) => { if (!seen(s)) return; ic.save(); if (s.k === "hl") ic.globalAlpha = .4; stroke(ic, s); ic.restore(); });
  page.strokes.forEach((s) => { if (seen(s)) stroke(s.k === "hl" ? hc : ic, s); });
  drawSel();
}
const redrawSoon = () => { if (!rafT) rafT = requestAnimationFrame(() => { rafT = 0; redrawAll(); }); };
function selBox() { if (!sel.length) return null; const b = [1e9, 1e9, -1e9, -1e9]; sel.forEach((s) => { const q = bbox(s); b[0] = Math.min(b[0], q[0]); b[1] = Math.min(b[1], q[1]); b[2] = Math.max(b[2], q[2]); b[3] = Math.max(b[3], q[3]); }); return b; }
function drawSel() {
  const c = selCv.getContext("2d"); view(c); c.lineWidth = 1.5 / scale; c.setLineDash([6 / scale, 4 / scale]); c.strokeStyle = "#9b6bff";
  if (cur && cur.lasso) { c.beginPath(); cur.pts.forEach((p, i) => (i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1]))); c.stroke(); }
  if (cur && cur.space) { c.beginPath(); c.moveTo(vx, cur.last[1]); c.lineTo(vx + W / scale, cur.last[1]); c.stroke(); }
  const b = selBox(); if (b) { c.fillStyle = "rgba(155,107,255,.09)"; c.fillRect(b[0], b[1], b[2] - b[0], b[3] - b[1]); c.strokeRect(b[0], b[1], b[2] - b[0], b[3] - b[1]); }
  c.setLineDash([]); c.font = `600 ${12 / scale}px system-ui, sans-serif`; c.textBaseline = "middle";
  ((page && page.tags) || []).forEach((t) => { const w = c.measureText(t.t).width + 12 / scale, h = 18 / scale; c.fillStyle = "rgba(155,107,255,.92)"; c.fillRect(t.x, t.y - h - 4 / scale, w, h); c.fillStyle = "#fff"; c.fillText(t.t, t.x + 6 / scale, t.y - h / 2 - 4 / scale); });
  if (selBarEl) selBarEl.hidden = !sel.length;
}
const inside = (poly, x, y) => { let r = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a[1] > y) !== (b[1] > y) && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) r = !r; } return r; };

/* ---- pointer input ---- */
let rc = null;
/* palm rejection: while the pen is down, hovering, or was just lifted (and for a big flat contact), touches are ignored: no drawing, no scrolling, no pinch */
const penNow = () => [...pointers.values()].includes("pen") || performance.now() - lastPen < 700;
const isPalm = (e) => e.pointerType === "touch" && ((e.width > 40 && e.height > 40) || (e.radiusX || 0) > 28);
const penTick = (e) => { if (e.pointerType === "pen") lastPen = performance.now(); };
const logical = (e) => { const r = rc || (rc = inkCv.getBoundingClientRect()); return [Math.round(((e.clientX - r.left) / scale + vx) * 10) / 10, Math.round(((e.clientY - r.top) / scale + vy) * 10) / 10, e.pointerType === "pen" ? Math.round((e.pressure || 0.5) * 100) / 100 : 0.5]; };
function eraseAt(x, y) {
  const r = (12 + width * 2) / scale, gone = [];
  page.strokes.forEach((s, i) => { const b = bbox(s); if (x < b[0] - r || x > b[2] + r || y < b[1] - r || y > b[3] + r) return; if (s.pts.some((p) => Math.hypot(p[0] - x, p[1] - y) < r)) gone.push([i, s]); });
  if (!gone.length) return;
  gone.forEach(([, s]) => { page.strokes.splice(page.strokes.indexOf(s), 1); sel = sel.filter((q) => q !== s); });
  cur.del = (cur.del || []).concat(gone); redrawAll();
}
const shift = (list, dx, dy) => list.forEach((s) => { s.pts.forEach((p) => { p[0] = Math.round((p[0] + dx) * 10) / 10; p[1] = Math.round((p[1] + dy) * 10) / 10; }); boxes.delete(s); });
function down(e) {
  rc = null;
  if (e.pointerType === "touch" && (penNow() || isPalm(e))) { e.preventDefault(); return; }   // a palm or resting finger next to the pen
  if (e.isPrimary) pointers.forEach((type, id) => { if (type === e.pointerType) pointers.delete(id); });   // a new primary pointer means older ones of its type are gone, even if their "up" never arrived
  if (cur && (cur.id === e.pointerId || !pointers.has(cur.id))) up({ pointerId: cur.id });
  if (pan && (pan.id === e.pointerId || !pointers.has(pan.id))) up({ pointerId: pan.id });
  penTick(e);
  if (e.pointerType === "pen") {   // the pen wins over a resting palm or finger
    penSeen = true; try { localStorage.setItem("nb.penSeen", "1"); } catch {}
    if (cur && pointers.get(cur.id) === "touch") { cur = null; setDrawing(false); redrawAll(); }
    if (pan && pointers.get(pan.id) === "touch") { pan = null; stage.classList.remove("panning"); }
  }
  pointers.set(e.pointerId, e.pointerType);
  const busy = [...pointers].some(([id, type]) => id !== e.pointerId && (e.pointerType === "touch" || type !== "touch"));
  if (!page) return;
  const touchPans = e.pointerType === "touch" && (penSeen || !fingerDraws);
  if ((e.pointerType === "mouse" && e.button === 1) || (e.pointerType === "mouse" && e.button !== 0) || spaceDown || tool === "hand" || touchPans) {
    if (e.button === 2) return;
    if (busy && touchPans) return;
    e.preventDefault(); pan = { id: e.pointerId, x: e.clientX, y: e.clientY }; inkCv.setPointerCapture(e.pointerId); stage.classList.add("panning"); return;
  }
  if (busy) return;
  e.preventDefault(); inkCv.setPointerCapture(e.pointerId); setDrawing(true);
  const p = logical(e);
  if (tool === "space") {   // Insert space: drag up or down to push everything below this line (like OneNote)
    cur = { id: e.pointerId, space: true, last: p, dy: 0, list: page.strokes.filter((s) => { const b = bbox(s); return (b[1] + b[3]) / 2 > p[1]; }) }; redrawAll(); return;
  }
  if (tool === "select") {
    const b = selBox();
    if (b && p[0] >= b[0] && p[0] <= b[2] && p[1] >= b[1] && p[1] <= b[3]) cur = { id: e.pointerId, move: true, last: p, dx: 0, dy: 0 };
    else { sel = []; cur = { id: e.pointerId, lasso: true, pts: [p] }; redrawAll(); }
    return;
  }
  const eraser = tool === "eraser" || (e.pointerType === "pen" && (e.buttons & 32) !== 0);
  if (eraser) { cur = { id: e.pointerId, erase: true }; eraseAt(p[0], p[1]); return; }
  const hl = tool === "hl";
  cur = { id: e.pointerId, s: { id: uid() + uid(), k: hl ? "hl" : "pen", c: color, w: width, pts: [p] } };
  seg((hl ? hlCv : inkCv).getContext("2d"), cur.s, 0);
}
function move(e) {
  penTick(e);
  if (pan && pointers.get(pan.id) === "touch" && (penNow() || isPalm(e))) { pan = null; stage.classList.remove("panning"); return; }
  if (e.pointerType === "touch" && (!cur || e.pointerId !== cur.id) && !(pan && e.pointerId === pan.id)) return;
  if (pan && e.pointerId === pan.id) { vx -= (e.clientX - pan.x) / scale; vy -= (e.clientY - pan.y) / scale; pan.x = e.clientX; pan.y = e.clientY; redrawSoon(); return; }
  if (!cur || e.pointerId !== cur.id) return;
  const list = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
  (list.length ? list : [e]).forEach((ev) => {
    const p = logical(ev);
    if (cur.erase) return eraseAt(p[0], p[1]);
    if (cur.lasso) { cur.pts.push(p); return drawSel(); }
    if (cur.space) { const dy = p[1] - cur.last[1]; shift(cur.list, 0, dy); cur.dy += dy; cur.last = p; return redrawSoon(); }
    if (cur.move) { const dx = p[0] - cur.last[0], dy = p[1] - cur.last[1]; shift(sel, dx, dy); cur.dx += dx; cur.dy += dy; cur.last = p; return redrawSoon(); }
    const s = cur.s, l = s.pts[s.pts.length - 1]; if (Math.hypot(p[0] - l[0], p[1] - l[1]) < 0.5 / scale) return; p[2] = Math.round((l[2] * 0.55 + p[2] * 0.45) * 100) / 100; s.pts.push(p); seg((s.k === "hl" ? hlCv : inkCv).getContext("2d"), s, s.pts.length - 1, false);
  });
}
function up(e) {
  if (pointers.get(e.pointerId) === "pen") lastPen = performance.now();
  pointers.delete(e.pointerId);
  if (pan && e.pointerId === pan.id) { pan = null; stage.classList.remove("panning"); return; }
  if (!cur || e.pointerId !== cur.id) return;
  const c = cur; cur = null; setDrawing(false);
  if (c.erase) { if (c.del) { ops.push({ d: c.del }); redo = []; touch(); } }
  else if (c.lasso) {
    if (c.pts.length > 3) sel = page.strokes.filter((s) => { const n = s.pts.filter((p) => inside(c.pts, p[0], p[1])).length; return n && n >= s.pts.length * 0.5; });
    redrawAll();
  } else if (c.space) { if (c.dy) { ops.push({ m: { list: c.list.slice(), dx: 0, dy: c.dy } }); redo = []; touch(); } redrawAll(); } else if (c.move) { if (c.dx || c.dy) { ops.push({ m: { list: sel.slice(), dx: c.dx, dy: c.dy } }); redo = []; touch(); } }
  else { const s = c.s; if (s.pts.length > 1) seg((s.k === "hl" ? hlCv : inkCv).getContext("2d"), s, s.pts.length - 1, true); page.strokes.push(s); ops.push({ a: s }); redo = []; touch(); }
}
function delSel() { if (!sel.length || !page) return; const gone = sel.map((s) => [page.strokes.indexOf(s), s]).filter((x) => x[0] >= 0); gone.sort((a, b) => a[0] - b[0]).slice().reverse().forEach(([i]) => page.strokes.splice(i, 1)); ops.push({ d: gone }); redo = []; sel = []; redrawAll(); touch(); }
function undo() {
  const o = ops.pop(); if (!o || !page) return;
  if (o.a) { const i = page.strokes.indexOf(o.a); if (i >= 0) page.strokes.splice(i, 1); sel = sel.filter((s) => s !== o.a); }
  else if (o.m) shift(o.m.list, -o.m.dx, -o.m.dy);
  else [...o.d].sort((a, b) => a[0] - b[0]).forEach(([i, s]) => page.strokes.splice(Math.min(i, page.strokes.length), 0, s));
  redo.push(o); redrawAll(); saveAndSyncNow();
}
function redoOp() {
  const o = redo.pop(); if (!o || !page) return;
  if (o.a) page.strokes.push(o.a); else if (o.m) shift(o.m.list, o.m.dx, o.m.dy); else o.d.forEach(([, s]) => { const i = page.strokes.indexOf(s); if (i >= 0) page.strokes.splice(i, 1); });
  ops.push(o); redrawAll(); saveAndSyncNow();
}
function saveAndSyncNow() { flush(); notesChanged(true); }   // undo / redo: store and send to the other devices straight away
function touch() {   // save this page (and tell the other devices) shortly after the last change
  clearTimeout(saveT); saveT = setTimeout(flush, 1200);
}
function flush() {
  clearTimeout(saveT); saveT = 0; if (!page) return;
  const s = meta.pages.find((p) => p.id === page.id); if (s) { s.t = Date.now(); s.title = page.title || ""; }
  cache[page.id] = page; kvSet("p:" + page.id, page); persistMeta(); if (win.classList.contains("gridOpen")) renderGrid(); syncBar();
}

/* ---- view ---- */
function setScale(j, cx, cy) {
  j = Math.max(0, Math.min(SCALES.length - 1, j)); if (j === si) return;
  const r = inkCv.getBoundingClientRect(), px = cx == null ? W / 2 : cx - r.left, py = cy == null ? H / 2 : cy - r.top, wx = px / scale + vx, wy = py / scale + vy;
  si = j; scale = SCALES[j]; vx = wx - px / scale; vy = wy - py / scale; zlabel.textContent = Math.round(scale * 100) + "%"; redrawAll();
}
function resetView() {
  si = 4; scale = 1; zlabel.textContent = "100%";
  if (page && page.strokes.length) { vx = Math.min(...page.strokes.map((s) => bbox(s)[0])) - 60; vy = Math.min(...page.strokes.map((s) => bbox(s)[1])) - 60; } else { vx = -60; vy = -60; }
  redrawAll();
}

/* ---- page list (right side, like OneNote): the pages of this section ---- */
function renderPageList() {
  if (!pgListEl) return; pgListEl.textContent = "";
  const cmp = { mod: (a, b) => modT(b) - modT(a), created: (a, b) => (b.c || b.t || 0) - (a.c || a.t || 0), title: (a, b) => (a.title || "~").localeCompare(b.title || "~") || modT(b) - modT(a) }[sortBy] || ((a, b) => modT(b) - modT(a));
  Object.values(cache).filter((p) => p.id !== "pg-draft" && !p.arch && (p.sec === meta.sec || !meta.sections.some((x) => x.id === p.sec))).sort(cmp).forEach((p) => {
    const row = mkEl("div", "nbPgItem" + (page && page.id === p.id ? " on" : "")); row.tabIndex = 0;
    const t = mkEl("span", "nbPgT", pageTitle(p)); const x = mkEl("button", "nbPgX", "✕"); x.type = "button"; x.title = "Delete page"; x.setAttribute("aria-label", "Delete page");
    x.addEventListener("click", (e) => { e.stopPropagation(); delPage(p.id); });
    row.addEventListener("click", () => { openPage(p.id); showGrid(false); });
    row.addEventListener("keydown", (e) => { if (e.key === "Enter") { openPage(p.id); showGrid(false); } });
    row.addEventListener("contextmenu", (e) => { e.preventDefault(); if (!page || page.id !== p.id) openPage(p.id); openMenu(row); });
    row.addEventListener("dblclick", () => { const n = prompt("Page name", p.title || ""); if (n !== null) { p.title = n.trim().slice(0, 80); const m = meta.pages.find((q) => q.id === p.id); if (m) m.title = p.title; if (page && page.id === p.id) flush(); else saveOther(p); } });
    const mo = mkEl("button", "nbPgM", "⋮"); mo.type = "button"; mo.title = "Page options"; mo.setAttribute("aria-label", "Page options"); mo.addEventListener("click", (e) => { e.stopPropagation(); if (!page || page.id !== p.id) openPage(p.id); openMenu(row); });
    const cat = p.cat ? catOf(p.cat) : null;   // tagged pages show their category colour
    if (cat) { const d = mkEl("i", "nbPgDot"); d.style.setProperty("--c", cat.color); d.title = "Category: " + cat.name; d.setAttribute("aria-label", "Category: " + cat.name); row.append(t, d, mo, x); } else row.append(t, mo, x);
    pgListEl.append(row);
  });
}

const bookIco = () => { const i = mkEl("i", "nbBook"); i.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><rect x="5" y="2" width="15" height="20" rx="2.5" fill="currentColor"/><path d="M8.5 2v20" stroke="#000" stroke-opacity=".35" stroke-width="1.5"/><path d="M3 6.5h4M3 12h4M3 17.5h4" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/><rect x="11" y="6" width="6" height="3" rx="1" fill="#fff" fill-opacity=".85"/></svg>'; return i; };

/* ---- sections (like OneNote section tabs): every page lives in one ---- */
function renderSecs() {
  renderPageList();
  if (!secsEl) return; secsEl.textContent = "";
  const nbo = nbOf(meta.nb), nbb = mkEl("button", "nbNbBtn", (nbo ? nbo.name : "Notebook") + " ▾"); nbb.type = "button"; nbb.prepend(bookIco()); nbb.title = "Notebooks"; nbb.style.setProperty("--c", nbo ? nbo.color : SEC_COLORS[0]);
  nbb.addEventListener("click", () => openMenu(nbb, "nb"));
  const dots = (kind, label) => { const b = mkEl("button", "nbMore", "⋮"); b.type = "button"; b.title = label; b.setAttribute("aria-label", label); b.addEventListener("click", () => openMenu(b, kind)); return b; };
  secsEl.append(dots("global", "Note options"), nbb);
  secsOf(meta.nb).forEach((s) => {
    const b = mkEl("button", "nbSecTab" + (s.id === meta.sec ? " on" : ""), s.name); b.type = "button"; b.style.setProperty("--c", s.color); b.title = s.id === meta.sec ? "Section options" : s.name;
    b.addEventListener("click", () => { if (secDragged) return; if (s.id === meta.sec) openMenu(b, "sec"); else gotoSec(s.id); });
    b.addEventListener("pointerdown", (e) => dragSec(e, b, s));
    b.addEventListener("keydown", (e) => { if (e.altKey && (e.key === "ArrowLeft" || e.key === "ArrowRight")) { e.preventDefault(); moveSecBy(s.id, e.key === "ArrowLeft" ? -1 : 1); } });
    secsEl.append(b);
  });
  const add = mkEl("button", "nbSecAdd", "+"); add.type = "button"; add.title = "New section"; add.setAttribute("aria-label", "New section"); add.addEventListener("click", addSec); secsEl.append(add);
}
function gotoNb(id) { if (!nbOf(id)) return; if (page && saveT) flush(); meta.nb = id; meta.sec = secsOf(id)[0].id; gotoSec(meta.sec); }
function addNb() {
  const n = prompt("Notebook name", ""); if (!n || !n.trim()) return;
  const nb = { id: uid(), name: n.trim().slice(0, 40), color: SEC_COLORS[meta.notebooks.length % SEC_COLORS.length] };
  meta.notebooks.push(nb); ensureSections(); persistMeta(); gotoNb(nb.id);
}
function renameNb() { const n = nbOf(meta.nb); if (!n || n.id === DEF_NB) return toast("My Notebook cannot be renamed"); const v = prompt("Notebook name", n.name); if (v && v.trim()) { n.name = v.trim().slice(0, 40); persistMeta(); renderSecs(); } }
function recolorNb(c) { const n = nbOf(meta.nb); if (!n || !c) return; n.color = c; persistMeta(); renderSecs(); }
function delNb() {
  if (meta.nb === DEF_NB) return toast("My Notebook cannot be deleted");
  if (meta.notebooks.length < 2) return toast("Keep at least one notebook");
  const n = nbOf(meta.nb), secs = secsOf(meta.nb), ids = new Set(secs.map((x) => x.id)), pgs = Object.values(cache).filter((p) => ids.has(p.sec) && p.id !== "pg-draft");
  if (!n || !confirm(`Delete notebook "${n.name}" with its ${secs.length} section(s) and ${pgs.length} page(s)? This cannot be undone.`)) return;
  if (page && saveT) flush();
  pgs.forEach((p) => { delete cache[p.id]; kvDel("p:" + p.id); }); meta.pages = meta.pages.filter((x) => cache[x.id]);
  meta.sections = meta.sections.filter((x) => !ids.has(x.id)); meta.notebooks = meta.notebooks.filter((x) => x.id !== n.id);
  page = null; meta.nb = ""; meta.sec = ""; ensureSections(); persistMeta(); gotoNb(meta.notebooks[0].id);
}
function moveSec(secId, nbId) { const s = secOf(secId); if (!s || secId === QUICK || !nbOf(nbId) || s.nb === nbId) return; s.nb = nbId; if (meta.sec === secId) meta.nb = nbId; ensureSections(); persistMeta(); renderSecs(); toast("Section moved"); }
function movePage(pid, secId) {
  const p = cache[pid], s = secOf(secId); if (!p || !s) return;
  if (page && saveT) flush(); p.sec = secId; const m = meta.pages.find((x) => x.id === pid); if (m) m.sec = secId;
  saveOther(p); if (page && page.id === pid) { meta.sec = secId; meta.nb = s.nb; persistMeta(true); renderSecs(); } toast("Page moved to " + s.name);
}
function dupPage(pid) {
  const o = cache[pid]; if (!o) return; if (page && saveT) flush();
  const p = JSON.parse(JSON.stringify(o)); p.id = uid(); p.title = ("Copy of " + pageTitle(o)).slice(0, 80); p.t = p.c = Date.now(); p.pin = false; p.strokes.forEach((q) => { q.id = uid() + uid(); });
  cache[p.id] = p; meta.pages.push({ id: p.id, sec: p.sec, title: p.title, t: p.t }); kvSet("p:" + p.id, p); persistMeta(); openPage(p.id); toast("Page duplicated");
}
let secDragged = false;
function reorderSec(id, to) {   // put section `id` at position `to` among the sections of its notebook
  const s = secOf(id); if (!s || id === QUICK) return; const list = secsOf(s.nb), from = list.indexOf(s); to = Math.max(list[0].id === QUICK ? 1 : 0, Math.min(list.length - 1, to)); if (from === to) return;
  list.splice(from, 1); list.splice(to, 0, s); meta.sections = [...meta.sections.filter((x) => x.nb !== s.nb), ...list]; persistMeta(); renderSecs();
}
function moveSecBy(id, d) { const s = secOf(id); if (!s || id === QUICK) return; reorderSec(id, secsOf(s.nb).indexOf(s) + d); const t = [...secsEl.querySelectorAll(".nbSecTab")][secsOf(s.nb).indexOf(s)]; if (t) t.focus(); }
function dragSec(e, tab, s) {   // drag a section tab sideways to reorder (mouse, pen or finger); the others slide out of the way
  if (e.button !== 0 || s.id === QUICK) return;   // Quick notes stays put
  const tabs = [...secsEl.querySelectorAll(".nbSecTab")], i0 = tabs.indexOf(tab), rects = tabs.map((t) => t.getBoundingClientRect()), w = rects[i0].width + 4, x0 = e.clientX, id = e.pointerId, c0 = rects[i0].left + rects[i0].width / 2;
  let on = false, to = i0; const minTo = secsOf(meta.nb)[0].id === QUICK ? 1 : 0;
  const mv = (ev) => {
    if (ev.pointerId !== id) return; const dx = ev.clientX - x0;
    if (!on) { if (Math.abs(dx) < 6) return; on = true; try { tab.setPointerCapture(id); } catch {} tab.classList.add("dragging"); secsEl.classList.add("sorting"); }
    tab.style.transform = `translateX(${dx}px)`; const c = c0 + dx; to = i0;
    rects.forEach((r, i) => { const mid = r.left + r.width / 2; if (i > i0 && c > mid) to = Math.max(to, i); if (i < i0 && c < mid) to = Math.min(to, i); }); to = Math.max(to, minTo);
    tabs.forEach((t, i) => { if (i === i0) return; t.style.transform = to > i0 && i > i0 && i <= to ? `translateX(${-w}px)` : to < i0 && i < i0 && i >= to ? `translateX(${w}px)` : ""; });
  };
  const end = (ev) => {
    if (ev.pointerId !== id) return; removeEventListener("pointermove", mv); removeEventListener("pointerup", end); removeEventListener("pointercancel", end);
    if (!on) return; secDragged = true; setTimeout(() => { secDragged = false; }, 0);
    tabs.forEach((t) => { t.style.transform = ""; t.classList.remove("dragging"); }); secsEl.classList.remove("sorting"); reorderSec(s.id, to);
  };
  addEventListener("pointermove", mv); addEventListener("pointerup", end); addEventListener("pointercancel", end);
}
function gotoSec(id) {
  if (!meta.sections.some((s) => s.id === id)) return; if (page && saveT) flush();
  meta.sec = id; meta.nb = secOf(id).nb; persistMeta(true); renderSecs();
  const last = Object.values(cache).filter((p) => p.id !== "pg-draft" && !p.arch && p.sec === id).sort((a, b) => modT(b) - modT(a))[0];
  last ? openPage(last.id) : newPage(); showGrid(false);
}
function addSec() {
  const n = prompt("Section name", ""); if (!n || !n.trim()) return;
  const s = { id: uid(), nb: meta.nb, name: n.trim().slice(0, 30), color: SEC_COLORS[meta.sections.length % SEC_COLORS.length] };
  meta.sections.push(s); persistMeta(); gotoSec(s.id);
}
function secOf(id) { return meta.sections.find((s) => s.id === id); }
function renameSec() { const s = secOf(meta.sec); if (!s || s.id === QUICK) return; const n = prompt("Section name", s.name); if (n && n.trim()) { s.name = n.trim().slice(0, 30); persistMeta(); renderSecs(); } }
function recolorSec(c) { const s = secOf(meta.sec); if (!s || !c) return; s.color = c; persistMeta(); renderSecs(); renderGrid(); }
function delSec() {
  if (meta.sec === QUICK) return toast("Quick notes cannot be deleted");
  if (secsOf(meta.nb).length < 2) return toast("Keep at least one section in a notebook");
  const s = secOf(meta.sec), to = secsOf(meta.nb).find((x) => x.id !== meta.sec); if (!s || !confirm(`Delete section "${s.name}"? Its pages move to "${to.name}".`)) return;
  if (page && saveT) flush();
  Object.values(cache).forEach((p) => { if (p.sec === s.id) { p.sec = to.id; const m = meta.pages.find((x) => x.id === p.id); if (m) m.sec = to.id; kvSet("p:" + p.id, p); } });
  meta.sections = meta.sections.filter((x) => x.id !== s.id); persistMeta(); gotoSec(to.id);
}

/* ---- templates: Blank / Ruled / Grid / Dots, plus pages you save as a template ---- */
const allTpls = () => BUILTIN_TPL.map((t) => ({ ...t, group: "Built-in", builtin: true, strokes: [] })).concat(meta.templates);
const tplById = (id) => (id ? allTpls().find((t) => t.id === id) || null : null);
const sectionTpl = (secId) => { const sc = secOf(secId); return sc && sc.tpl ? tplById(sc.tpl) : null; };
function applyTpl(t) {   // lay a template onto the open page: its background, and a copy of its ink (undoable)
  if (!page || !t) return; if (t.bg !== undefined) page.bg = t.bg || page.bg || "";
  if (t.cat && catOf(t.cat)) page.cat = t.cat;
  (t.strokes || []).forEach((q) => { const c = { ...JSON.parse(JSON.stringify(q)), id: uid() + uid() }; page.strokes.push(c); ops.push({ a: c }); }); redo = [];
  redrawAll(); touch(); toast("Template applied: " + t.name);
}
let tplDlg = null;
function closeTpls() { if (tplDlg) { tplDlg.remove(); tplDlg = null; } }
function openTpls() {
  closeMenu(); closeTpls(); tplDlg = mkEl("div", "nbTplDlg"); win.append(tplDlg);
  tplDlg.addEventListener("pointerdown", (e) => { if (e.target === tplDlg) closeTpls(); });
  const render = () => {
    tplDlg.textContent = ""; const box = mkEl("div", "nbTplBox"); tplDlg.append(box);
    const sc = secOf(meta.sec), nbn = nbOf(meta.nb), def = sc && sc.tpl ? tplById(sc.tpl) : null;
    const top = mkEl("div", "nbTplTop"); top.append(mkEl("b", "", "Templates")); const x = mkEl("button", "nbBtn", "✕"); x.type = "button"; x.setAttribute("aria-label", "Close"); x.addEventListener("click", closeTpls); top.append(x); box.append(top);
    box.append(mkEl("p", "nbTplSub", `Shared by every notebook. New pages in “${sc ? sc.name : ""}” (${nbn ? nbn.name : ""}) start from: ${def ? def.name : "Blank (no default)"}.`));
    const bar = mkEl("div", "nbTplBar"), mk = (txt, fn, cls) => { const b = mkEl("button", "nbTplBtn" + (cls ? " " + cls : ""), txt); b.type = "button"; b.addEventListener("click", fn); bar.append(b); };
    mk("＋ Save this page as template", () => { saveTpl(); render(); }); if (def) mk("Clear section default", () => { sc.tpl = ""; persistMeta(); render(); });
    box.append(bar);
    const groups = new Map(); allTpls().forEach((t) => { const g = t.group || "My templates"; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(t); });
    [...groups.keys()].sort((a, b) => (a === "Built-in") - (b === "Built-in") || a.localeCompare(b)).forEach((g) => {
      const sec = mkEl("section", "nbTplGrp"); sec.append(mkEl("h4", "", g)); const grid = mkEl("div", "nbTplGrid"); sec.append(grid);
      groups.get(g).forEach((t) => {
        const isDef = !!sc && sc.tpl === t.id, card = mkEl("div", "nbTplCard" + (isDef ? " def" : ""));
        const use = () => { closeTpls(); newPage(null, t); };
        const prev = mkEl("button", "nbTplPrev"); prev.type = "button"; prev.title = "New page from this template"; prev.setAttribute("aria-label", "New page from " + t.name); prev.addEventListener("click", use);
        const cv = document.createElement("canvas"); cv.width = 240; cv.height = 160; drawThumb(cv, { ...t, strokes: t.strokes || [] });
        prev.append(cv, mkEl("span", "nbTplUse", "＋ New page")); if (isDef) prev.append(mkEl("small", "", "★ Default"));
        const foot = mkEl("div", "nbTplFoot"), more = mkEl("button", "nbTplMore", "⋮"); more.type = "button"; more.title = "Template options"; more.setAttribute("aria-label", "Options for " + t.name); more.setAttribute("aria-haspopup", "dialog");
        foot.append(mkEl("b", "", t.name)); { const tc = t.cat ? catOf(t.cat) : null; if (tc) { const d = mkEl("i", "nbPgDot"); d.style.setProperty("--c", tc.color); d.title = "Category: " + tc.name; foot.append(d); } } foot.append(more); card.append(prev, foot);
        const pop = mkEl("div", "nbTplPop"), list = mkEl("div", "nbTplList"); pop.append(list); list.setAttribute("role", "dialog"); list.setAttribute("aria-label", t.name); list.append(mkEl("b", "", t.name));
        pop.classList.add("fly");
        const closePop = () => { pop.remove(); document.removeEventListener("pointerdown", offPop, true); };
        const offPop = (e) => { if (!list.contains(e.target) && e.target !== more) closePop(); };
        more.addEventListener("click", () => {   // a small flyout beside the three-dot, not a centred dialog
          if (pop.isConnected) { closePop(); return; }
          tplDlg.querySelectorAll(".nbTplPop").forEach((q) => q.remove());
          tplDlg.append(pop);
          const d = tplDlg.getBoundingClientRect(), r = more.getBoundingClientRect(), w = list.offsetWidth || 190;
          let left = r.right - d.left + 6; if (left + w > d.width - 8) left = r.left - d.left - w - 6;
          list.style.left = Math.max(8, left) + "px";
          list.style.top = Math.max(8, Math.min(d.height - list.offsetHeight - 8, r.top - d.top - 6)) + "px";
          document.addEventListener("pointerdown", offPop, true);
        });
        const ab = (txt, fn, cls) => { const q = mkEl("button", "nbTplOpt" + (cls ? " " + cls : ""), txt); q.type = "button"; q.addEventListener("click", () => { closePop(); fn(); }); list.append(q); };
        if (page) ab("Apply to this page", () => { applyTpl(t); closeTpls(); });
        ab(isDef ? "Remove as section default" : "Set as section default", () => { if (!sc) return; sc.tpl = isDef ? "" : t.id; persistMeta(); render(); });
        if (!t.builtin) {
          ab("Rename", () => { const n = prompt("Template name", t.name); if (n && n.trim()) { t.name = n.trim().slice(0, 40); persistMeta(); render(); } });
          ab("Change group", () => { const n = prompt("Group (e.g. Meetings, Study, Planning). Empty = My templates", t.group || ""); if (n !== null) { t.group = n.trim().slice(0, 30); persistMeta(); render(); } });
          ab("Duplicate", () => { meta.templates.push({ ...JSON.parse(JSON.stringify(t)), id: uid(), name: (t.name + " copy").slice(0, 40) }); persistMeta(); render(); });
          ab("Delete", () => { if (!confirm(`Delete template "${t.name}"?`)) return; meta.templates = meta.templates.filter((q) => q.id !== t.id); meta.sections.forEach((q) => { if (q.tpl === t.id) q.tpl = ""; }); persistMeta(); render(); }, "danger");
        }
        ab("Cancel", () => {}, "cancel");
        grid.append(card);
      });
      box.append(sec);
    });
  };
  render();
}
function saveTpl() {
  if (!page) return; const n = prompt("Template name", page.title || ""); if (!n || !n.trim()) return;
  meta.templates.push({ id: uid(), name: n.trim().slice(0, 40), group: "", bg: page.bg || "", paper: page.paper, cat: page.cat || "", strokes: JSON.parse(JSON.stringify(page.strokes)), c: Date.now() }); persistMeta(); toast("Template saved: " + n.trim());
}

/* ---- pages: inbox, today, pinned, archive, categories, find ---- */
const devPaper = () => { try { return localStorage.getItem("nb.paper") || (matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark"); } catch { return "dark"; } };
const setDevPaper = (v) => { try { localStorage.setItem("nb.paper", v); } catch {} };
const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return +d; };
const catOf = (id) => (state.categories || []).find((c) => c.id === id);
const modT = (p) => { const m = meta.pages.find((x) => x.id === p.id); return (m && m.t) || p.t || 0; };
const pad2 = (n) => String(n).padStart(2, "0");
const dateName = (t) => { const d = new Date(t || Date.now()); return `${pad2(d.getMonth() + 1)}/${pad2(d.getDate())}/${d.getFullYear()}`; };   // default page name: today's date, e.g. 01/30/2020
const pageTitle = (p) => p.title || dateName(p.c || p.t);
function visiblePages() {
  const q = query.trim().toLowerCase(), t0 = startOfToday();
  return Object.values(cache).filter((p) => {
    if (filt === "arch" ? !p.arch : p.arch) return false;
    if (filt === "today" && !((p.c || 0) >= t0 || modT(p) >= t0)) return false;
    if (filt === "pin" && !p.pin) return false;
    if (filt.startsWith("cat:") && p.cat !== filt.slice(4)) return false;
    if (!allSec && !q && p.id !== "pg-draft" && p.sec !== meta.sec && meta.sections.some((x) => x.id === p.sec)) return false;
    if (q) { const c = catOf(p.cat); return (pageTitle(p) + " " + (c ? c.name : "") + " " + (p.tags || []).map((t) => t.t).join(" ")).toLowerCase().includes(q); }
    return true;
  }).sort((a, b) => (b.pin ? 1 : 0) - (a.pin ? 1 : 0) || modT(b) - modT(a));
}
function drawThumb(cv, p) {
  const w = cv.width, h = cv.height, c = cv.getContext("2d"); c.fillStyle = p.paper === "light" ? "#fbfbf7" : "#14171c"; c.fillRect(0, 0, w, h);
  if (p.bg) { c.strokeStyle = c.fillStyle = p.paper === "light" ? "rgba(30,70,160,.25)" : "rgba(255,255,255,.16)"; c.lineWidth = 1; c.beginPath(); const st = Math.max(10, h / 9);
    if (p.bg === "ruled" || p.bg === "grid") for (let y = st; y < h; y += st) { c.moveTo(0, y); c.lineTo(w, y); }
    if (p.bg === "grid") for (let x = st; x < w; x += st) { c.moveTo(x, 0); c.lineTo(x, h); }
    c.stroke(); if (p.bg === "dots") for (let y = st; y < h; y += st) for (let x = st; x < w; x += st) c.fillRect(x - 1, y - 1, 2, 2); }
  if (!(p.strokes || []).length) return;
  const b = [1e9, 1e9, -1e9, -1e9]; p.strokes.forEach((s) => { const q = bbox(s); b[0] = Math.min(b[0], q[0]); b[1] = Math.min(b[1], q[1]); b[2] = Math.max(b[2], q[2]); b[3] = Math.max(b[3], q[3]); });
  const bw = Math.max(1, b[2] - b[0]), bh = Math.max(1, b[3] - b[1]), k = Math.min((w - 24) / bw, (h - 24) / bh, 1.2);
  c.save(); c.translate((w - bw * k) / 2 - b[0] * k, (h - bh * k) / 2 - b[1] * k); c.scale(k, k);
  p.strokes.forEach((s) => { c.save(); if (s.k === "hl") c.globalAlpha = 0.4; stroke(c, s); c.restore(); }); c.restore();
}
function showGrid() { closeMenu(); }
function renderGrid() {
  if (!gridEl) return;
  const chips = [["allsec", "All sections"], ["inbox", "Inbox"], ["today", "Today"], ["pin", "★ Pinned"], ["arch", "Archive"], ...(state.categories || []).map((c) => ["cat:" + c.id, c.name, c.color])];
  if (!chips.some((c) => c[0] === filt)) filt = "inbox";
  chipsEl.textContent = "";
  chips.forEach(([k, n, col]) => { const b = mkEl("button", "nbChip", n); b.type = "button"; b.setAttribute("aria-pressed", String(k === "allsec" ? allSec : k === filt)); if (col) b.style.setProperty("--c", col); b.addEventListener("click", () => { if (k === "allsec") allSec = !allSec; else filt = k; renderGrid(); }); chipsEl.append(b); });
  gridEl.textContent = "";
  const list = visiblePages(), q = query.trim().toLowerCase();
  if (!list.length) gridEl.append(mkEl("p", "nbEmpty", q ? "Nothing matches that." : filt === "inbox" ? "Your inbox is empty. Close this and write." : "Nothing here yet."));
  list.slice(0, 80).forEach((p) => {
    const card = mkEl("div", "nbCard"), cv = document.createElement("canvas"); cv.width = 360; cv.height = 240; drawThumb(cv, p);
    const foot = mkEl("div", "nbCardF"), c = catOf(p.cat), hit = q ? (p.tags || []).find((t) => t.t.toLowerCase().includes(q)) : null;
    const t = mkEl("b", "", pageTitle(p)), sm = mkEl("small", "", new Date(modT(p)).toLocaleDateString(undefined, { month: "short", day: "numeric" }) + (hit ? ` · “${hit.t}”` : ""));
    if (c) { const dot = mkEl("i", "nbDotC"); dot.style.background = c.color; dot.title = c.name; foot.append(dot); }
    foot.append(t, sm);
    const act = mkEl("div", "nbCardA");
    const ab = (txt, title, fn) => { const b = mkEl("button", "nbCardB", txt); b.type = "button"; b.title = title; b.setAttribute("aria-label", title); b.addEventListener("click", (e) => { e.stopPropagation(); fn(); }); act.append(b); };
    ab(p.pin ? "★" : "☆", p.pin ? "Unpin" : "Pin", () => { p.pin = !p.pin; saveOther(p); });
    ab(p.arch ? "↩" : "▣", p.arch ? "Restore" : "Archive", () => { p.arch = !p.arch; saveOther(p); });
    ab("✕", "Delete page", () => delPage(p.id));
    card.append(cv, foot, act);
    card.addEventListener("click", () => { openPage(p.id); showGrid(false); if (hit) jump(hit); });
    gridEl.append(card);
  });
}
function saveOther(p) { const m = meta.pages.find((x) => x.id === p.id); if (m) m.t = Date.now(); kvSet("p:" + p.id, p); persistMeta(); if (page && page.id === p.id) syncBar(); renderGrid(); }
function jump(t) { si = 4; scale = 1; zlabel.textContent = "100%"; vx = t.x - W / 2 + 120; vy = t.y - H / 2; redrawAll(); }
function openPage(id) {
  const p = cache[id]; if (!p) return;
  if (page && saveT) flush();
  if (page && page.id === p.id) { page = p; keepHistory(); } else { page = p; ops = []; redo = []; } sel = []; meta.page = id; if (p.sec && secOf(p.sec)) { meta.sec = p.sec; meta.nb = secOf(p.sec).nb; } persistMeta(true); renderSecs();
  pickPaper(); resetView(); syncBar();
}
const BUILTIN_TPL = [{ id: "b-blank", name: "Blank", bg: "" }, { id: "b-ruled", name: "Ruled lines", bg: "ruled" }, { id: "b-grid", name: "Grid", bg: "grid" }, { id: "b-dots", name: "Dot grid", bg: "dots" }];
function newPage(forceId, tpl) {
  if (forceId && cache[forceId]) return openPage(forceId);
  if (!tpl && !forceId) tpl = sectionTpl(meta.sec);   // a section can have a default template: every new page there starts from it
  const p = { id: forceId || uid(), sec: meta.sec, title: "", paper: (tpl && tpl.paper) || devPaper(), bg: (tpl && tpl.bg) || "", strokes: tpl && tpl.strokes ? JSON.parse(JSON.stringify(tpl.strokes)).map((q) => ({ ...q, id: uid() + uid() })) : [], tags: [], t: Date.now(), c: Date.now() };
  if (tpl && tpl.cat && catOf(tpl.cat)) p.cat = tpl.cat;   // a template carries its category tag
  cache[p.id] = p; meta.pages.push({ id: p.id, sec: p.sec, title: "", t: p.t }); kvSet("p:" + p.id, p); persistMeta(); openPage(p.id);
}
function startFresh() {   // opening the notebook = a blank canvas, ready to write
  if (page && !page.strokes.length && !page.arch) return;
  const blank = Object.values(cache).filter((p) => p.id !== "pg-draft" && !p.strokes.length && !p.arch && (p.sec === meta.sec || !meta.sections.some((x) => x.id === p.sec))).sort((a, b) => modT(b) - modT(a))[0];
  blank ? openPage(blank.id) : newPage();
}
function delPage(id) {
  if (!confirm("Delete this page?")) return;
  meta.pages = meta.pages.filter((x) => x.id !== id); delete cache[id]; kvDel("p:" + id); persistMeta();
  if (page && page.id === id) { page = null; startFresh(); }
  renderGrid(); syncBar();
}
function syncBar() {
  renderPageList();
  if (!catEl) return;
  const c = page && catOf(page.cat); catEl.textContent = c ? c.name : "＋ Category"; catEl.style.setProperty("--c", c ? c.color : "transparent"); catEl.classList.toggle("has", !!c);
}
function pickPaper() { const set = page.paper === "light" ? INKS.light : INKS.dark; win.classList.toggle("paperLight", page.paper === "light"); applyPen(pens[penI] || pens[0], true); syncTools(); }
const fitInk = (c) => { const L = page && page.paper === "light"; if (L && INKS.dark.includes(c)) return INKS.light[INKS.dark.indexOf(c)]; if (!L && INKS.light.includes(c)) return INKS.dark[INKS.light.indexOf(c)]; return c; };
function loadPens() {
  try { const v = JSON.parse(localStorage.getItem("nb.pens")); if (Array.isArray(v) && v.length === 4) return v.map((q) => (q.k === "hl" ? { k: "pen", c: INKS.dark[2], w: 3 } : q)); } catch {}
  return [{ k: "pen", c: INKS.dark[0], w: 3 }, { k: "pen", c: INKS.dark[3], w: 2 }, { k: "pen", c: INKS.dark[1], w: 5.5 }, { k: "pen", c: INKS.dark[2], w: 8 }];
}
const savePens = () => { try { localStorage.setItem("nb.pens", JSON.stringify(pens)); } catch {} notesChanged(); };
function applyPen(p, quiet) { tool = p.k; color = p.k === "hl" ? p.c : fitInk(p.c); width = p.w; if (!quiet) syncTools(); else buildSizes(); }
function buildSlots() {
  if (!slotsEl) return; slotsEl.textContent = "";
  pens.forEach((p, i) => {
    const b = mkEl("button", "nbSlot"); b.type = "button"; b.title = "Pen " + (i + 1); b.setAttribute("aria-label", b.title); b.setAttribute("aria-pressed", String((tool === "pen" || tool === "hl") && i === penI));
    const d = mkEl("i"); d.style.background = p.k === "hl" ? p.c + "99" : fitInk(p.c); d.style.height = (p.k === "hl" ? 10 + p.w : 3 + p.w * 1.6) + "px"; d.className = p.k === "hl" ? "hl" : ""; b.append(d);
    b.addEventListener("click", () => { penI = i; applyPen(pens[i]); });
    slotsEl.append(b);
  });
}
function buildColors() {
  const box = win.querySelector(".nbColors"); box.textContent = "";
  const set = tool === "hl" ? HLS : (page && page.paper === "light" ? INKS.light : INKS.dark);
  if (!set.includes(color)) color = set[0];
  set.forEach((c) => { const b = mkEl("button", "nbC"); b.type = "button"; b.style.background = c; b.setAttribute("aria-label", "Colour"); b.setAttribute("aria-pressed", String(c === color)); b.addEventListener("click", () => { color = c; if (tool !== "pen" && tool !== "hl") tool = pens[penI].k; storePen(); syncTools(); }); box.append(b); });
}
const SIZES = [1, 2, 3.5, 5.5, 8], SIZE_NAMES = ["Extra fine", "Fine", "Medium", "Thick", "Extra thick"];
const sizeIdx = () => SIZES.reduce((best, v, i) => (Math.abs(v - width) < Math.abs(SIZES[best] - width) ? i : best), 0);
function buildSizes() {
  const box = win.querySelector(".nbSizes"); if (!box) return; box.textContent = ""; const cur = sizeIdx();
  SIZES.forEach((v, i) => {
    const b = mkEl("button", "nbSize"); b.type = "button"; b.title = SIZE_NAMES[i]; b.setAttribute("aria-label", SIZE_NAMES[i]); b.setAttribute("aria-pressed", String(i === cur));
    const d = mkEl("i"); d.style.width = d.style.height = 3 + i * 3.2 + "px"; b.append(d);
    b.addEventListener("click", () => { width = v; if (tool !== "pen") { tool = "pen"; syncTools(); } storePen(); buildSizes(); }); box.append(b);
  });
}
function storePen() { if (tool === "pen" || tool === "hl") { pens[penI] = { k: tool, c: color, w: width }; savePens(); } }
function syncTools() {
  win.querySelectorAll("[data-tool]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.tool === tool)));
  buildColors(); buildSlots(); buildSizes(); stage.dataset.tool = tool; if (tool !== "select" && sel.length) { sel = []; redrawAll(); }
}
function setDrawing(on) { clearTimeout(drawT); if (on) win.classList.add("drawing"); else drawT = setTimeout(() => win.classList.remove("drawing"), 700); }
function labelSel() {
  const b = selBox(); if (!b || !page) return;
  const t = prompt("Label for this selection (makes it searchable)", ""); if (!t || !t.trim()) return;
  page.tags.push({ id: uid(), t: t.trim().slice(0, 40), x: Math.round(b[0]), y: Math.round(b[1]) }); redrawAll(); touch(); toast("Label added: find it from Pages");
}
function updateDot() {
  if (!dotEl || win.hidden) return;
  const c = cloud, st = !c || !c.on ? "local" : c.fails ? "off" : (c.busy || c.q.size || syncT || saveT) ? "busy" : "ok";
  dotEl.dataset.s = st; dotEl.title = { local: "Saved on this device", off: "Offline: will sync when the cloud is back", busy: "Syncing…", ok: "Saved and synced" }[st];
}
function setCat(id) { if (!page) return; page.cat = id; flush(); renderPageList(); toast(id ? `Page tagged: ${catOf(id).name}` : "Category removed"); }
function openMenu(anchor, kind) {
  // notebook options and its colour picker open as a small flyout beside the three-dot button, the notebook list stays open next to it
  const fly = kind === "nbopt" || kind === "colnb"; let par = null;
  if (fly) { par = menuParent || (menuEl && !menuEl.classList.contains("nbFlyM") ? menuEl : null); if (menuEl && menuEl !== par) menuEl.remove(); menuEl = null; }
  if (!par) closeMenu();
  menuParent = par; document.removeEventListener("pointerdown", outside, true);
  menuEl = mkEl("div", "nbMenu" + (fly ? " nbFlyM" : "")); win.append(menuEl);
  const head = (t) => menuEl.append(mkEl("div", "nbMh", t));
  const item = (label, fn, dot, sub) => { const b = mkEl("button", "nbMi"); b.type = "button"; if (dot) { const d = mkEl("i", "nbDotC"); d.style.background = dot; b.append(d); } b.append(document.createTextNode(label)); b.addEventListener("click", () => { if (sub) { menuEl.remove(); menuEl = null; } else closeMenu(); fn(); }); menuEl.append(b); };
  if (kind === "cat") { head("Tag this page"); item("No category", () => setCat("")); (state.categories || []).forEach((c) => item(c.name, () => setCat(c.id), c.color)); }
  else if (kind === "sort") { head("Sort pages by"); [["mod", "Last edited"], ["created", "Date created"], ["title", "Title"]].forEach(([k, n]) => item((sortBy === k ? "✓ " : "") + n, () => { sortBy = k; try { localStorage.setItem("nb.sort", k); } catch {} notesChanged(); renderPageList(); })); }
  else if (kind === "sec") { const s = secOf(meta.sec); head("Section: " + (s ? s.name : "")); item("Default template…", openTpls); if (meta.sec !== QUICK) item("Rename section", renameSec); if (meta.sec !== QUICK) { item("Move left", () => moveSecBy(meta.sec, -1)); item("Move right", () => moveSecBy(meta.sec, 1)); } item("Change colour…", () => openMenu(anchor, "colsec")); if (meta.sec !== QUICK) { item("Move to notebook…", () => openMenu(anchor, "secmove")); item("Delete section", delSec); } }
  else if (kind === "colsec" || kind === "colnb") {
    const isNb = kind === "colnb", cur = (isNb ? nbOf(meta.nb) : secOf(meta.sec)) || {}, set = (c) => { closeMenu(); isNb ? recolorNb(c) : recolorSec(c); };
    head((isNb ? "Notebook" : "Section") + " colour"); const sw = mkEl("div", "nbSwatches"); menuEl.append(sw);
    PALETTE.forEach((c) => { const b = mkEl("button", "nbSw"); b.type = "button"; b.style.background = c; b.setAttribute("aria-label", c); b.setAttribute("aria-pressed", String(c === cur.color)); b.addEventListener("click", () => set(c)); sw.append(b); });
    const row = mkEl("label", "nbMi nbCustom", "Custom colour…"), inp = document.createElement("input"); inp.type = "color"; inp.value = /^#[0-9a-f]{6}$/i.test(cur.color || "") ? cur.color : "#7b9cff"; inp.addEventListener("change", () => set(inp.value)); row.append(inp); menuEl.append(row);
  }
  else if (kind === "secmove") { head("Move section to"); meta.notebooks.filter((n) => n.id !== meta.nb).forEach((n) => item(n.name, () => moveSec(meta.sec, n.id), n.color)); }
  else if (kind === "nb") {
    head("Notebooks");
    meta.notebooks.forEach((n) => {
      const on = n.id === meta.nb, count = Object.values(cache).filter((q) => q.id !== "pg-draft" && !q.arch && (secOf(q.sec) || {}).nb === n.id).length;
      const row = mkEl("div", "nbNbRow" + (on ? " on" : "")); row.style.setProperty("--c", n.color);
      const pick = mkEl("button", "nbMi nbNbPick"); pick.type = "button"; if (on) pick.setAttribute("aria-current", "true");
      const txt = mkEl("span", "nbNbTxt"); txt.append(mkEl("b", "", n.name), mkEl("small", "", count + (count === 1 ? " page" : " pages")));
      pick.append(bookIco(), txt); pick.addEventListener("click", () => { closeMenu(); gotoNb(n.id); }); row.append(pick);
      if (on) { const more = mkEl("button", "nbMi nbMiMore", "⋮"); more.type = "button"; more.title = "This notebook options"; more.setAttribute("aria-label", "This notebook options"); more.addEventListener("click", () => openMenu(more, "nbopt")); row.append(more); }
      menuEl.append(row);
    });
    item("＋  New notebook…", addNb); menuEl.lastChild.classList.add("nbNbNew");
  }
  else if (kind === "nbopt") { const n = nbOf(meta.nb); head("Notebook: " + (n ? n.name : "")); item("New section…", addSec); if (meta.nb !== DEF_NB) item("Rename notebook", renameNb); item("Change colour…", () => openMenu(anchor, "colnb"), null, true); if (meta.nb !== DEF_NB) { head("Remove"); item("Delete notebook", delNb); } }
  else if (kind === "global") {
    head("Create"); item("New blank canvas", () => { newPage(null, BUILTIN_TPL[0]); showGrid(false); }); item("New page from template…", () => openMenu(anchor, "tpl")); item("Templates…", openTpls); item("New notebook…", addNb);
    head("Writing and view"); item(fingerDraws ? "Finger: scrolls instead" : "Finger: draws", () => { fingerDraws = !fingerDraws; toast(fingerDraws ? "Finger draws" : "Finger scrolls, pen draws"); }); if (page) item("Back to my writing (reset view)", resetView);
    head("Backup"); item("Export notes", exportAll); item("Import notes…", importAll);
  }
  else if (kind === "pgmove") { head("Move page to"); meta.notebooks.forEach((n) => secsOf(n.id).forEach((x) => { if (page && x.id !== page.sec) item(n.name + " › " + x.name, () => movePage(page.id, x.id), x.color); })); }
  else if (kind === "tpl") { head("New page from template"); BUILTIN_TPL.concat(meta.templates).forEach((t) => item(t.name, () => { newPage(null, t); showGrid(false); })); if (meta.templates.length) { head("Your templates"); item("Delete a template…", () => openMenu(anchor, "tpldel")); } }
  else if (kind === "tpldel") { head("Delete which template?"); meta.templates.forEach((t) => item("✕ " + t.name, () => { meta.templates = meta.templates.filter((x) => x.id !== t.id); persistMeta(); toast("Template deleted"); })); }
  else if (kind === "bg") { head("Page background"); BUILTIN_TPL.forEach((t) => item(t.name, () => { if (!page) return; page.bg = t.bg; redrawAll(); touch(); })); }
  else if (page) {
    head("Page");
    item("Rename page", () => { const n = prompt("Page name", page.title || ""); if (n !== null) { page.title = n.trim().slice(0, 80); flush(); } });
    item("Duplicate page", () => dupPage(page.id));
    item(page.pin ? "Unpin page" : "Pin page", () => { page.pin = !page.pin; flush(); toast(page.pin ? "Pinned" : "Unpinned"); });
    head("Organize");
    item("Move page to…", () => openMenu(anchor, "pgmove"));
    item("Category…", () => openMenu(anchor, "cat"));
    head("Appearance");
    item("Page background…", () => openMenu(anchor, "bg"));
    item(page.paper === "light" ? "Paper: switch to dark" : "Paper: switch to light", () => { page.paper = page.paper === "light" ? "dark" : "light"; setDevPaper(page.paper); pickPaper(); syncTools(); redrawAll(); touch(); });
    item("Save page as template…", saveTpl);
    head("Remove");
    item("Archive page", () => { page.arch = true; flush(); startFresh(); toast("Archived (Pages → Archive)"); });
    if (page.tags.length) item("Remove labels on this page", () => { page.tags = []; redrawAll(); touch(); });
    item("Erase everything on this page", () => { if (confirm("Erase everything on this page?")) { ops.push({ d: page.strokes.map((s, i) => [i, s]) }); page.strokes = []; sel = []; redo = []; redrawAll(); touch(); } });
  }
  if (fly) placeFly(anchor); else placeMenu(anchor);
  setTimeout(() => document.addEventListener("pointerdown", outside, true), 0);
}
function placeMenu(anchor) {   // fixed to the viewport: always fully on screen, above the toolbar, scrolls inside when tall
  if (!anchor.isConnected && pgListEl) anchor = pgListEl.querySelector(".nbPgItem.on .nbPgM") || anchor;   // openPage() rebuilds the page list, detaching the clicked row
  const r = anchor.getBoundingClientRect(), vw = window.innerWidth, vh = window.innerHeight, w = Math.min(250, vw - 16), below = vh - r.bottom - 12, above = r.top - 12, down = below >= 260 || below >= above, room = Math.max(140, down ? below : above);
  Object.assign(menuEl.style, { position: "fixed", width: w + "px", left: Math.max(8, Math.min(vw - w - 8, r.left)) + "px", maxHeight: room + "px", top: down ? r.bottom + 4 + "px" : "auto", bottom: down ? "auto" : vh - r.top + 4 + "px" });
}
function placeFly(anchor) {   // a small side window just right of the notebook list (left of it when there is no room), level with the three-dot
  const vw = window.innerWidth, vh = window.innerHeight, w = Math.min(210, vw - 16), a = anchor.getBoundingClientRect(), pr = (menuParent || anchor).getBoundingClientRect();
  let left = pr.right + 6; if (left + w > vw - 8) left = pr.left - w - 6; if (left < 8) left = Math.max(8, Math.min(vw - w - 8, a.left));
  Object.assign(menuEl.style, { position: "fixed", width: w + "px", left: left + "px", top: "0px", bottom: "auto", maxHeight: Math.max(140, vh - 16) + "px" });
  menuEl.style.top = Math.max(8, Math.min(vh - menuEl.offsetHeight - 8, a.top - 8)) + "px";
}
function outside(e) { if (menuEl && !menuEl.contains(e.target) && !(menuParent && menuParent.contains(e.target))) closeMenu(); }
function closeMenu() { if (menuParent) { menuParent.remove(); menuParent = null; } if (menuEl) { win.querySelectorAll(".nbShade").forEach((q) => q.remove()); menuEl.remove(); menuEl = null; document.removeEventListener("pointerdown", outside, true); } }
function exportAll() {
  const blobF = new Blob([JSON.stringify({ v: 1, meta: { notebooks: meta.notebooks, sections: meta.sections, pages: meta.pages, templates: meta.templates }, pages: cache })], { type: "application/json" }), a = document.createElement("a");
  a.href = URL.createObjectURL(blobF); a.download = `notebook-${new Date().toISOString().slice(0, 10)}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
function importAll() {
  const f = document.createElement("input"); f.type = "file"; f.accept = "application/json,.json";
  f.onchange = async () => {
    try {
      const d = JSON.parse(await f.files[0].text()); if (!d || !d.meta || !d.pages) throw new Error("bad file");
      for (const n of d.meta.notebooks || []) if (!meta.notebooks.some((x) => x.id === n.id)) meta.notebooks.push(n);
      for (const s of d.meta.sections) if (!meta.sections.some((x) => x.id === s.id)) meta.sections.push(s);
      ensureSections();
      for (const p of d.meta.pages) if (d.pages[p.id] && !meta.pages.some((x) => x.id === p.id)) { meta.pages.push(p); cache[p.id] = norm(d.pages[p.id]); await kvSet("p:" + p.id, cache[p.id]); }
      persistMeta(); renderGrid(); toast("Notebook imported (added to what you have)");
    } catch { toast("That file is not a notebook backup"); }
  };
  f.click();
}

/* ---- the Draft pad on the clock page (draft-pad.js): its ink lives in a pinned notebook page, so it syncs like any note ---- */
let draftHook = null, nextPage = "";
export const drawStroke = stroke;
export const onDraftChange = (fn) => { draftHook = fn; };
export const setNextPage = (id) => { nextPage = id; };
export const getDraft = () => cache["pg-draft"] || null;
export async function ensureDraft() {
  await notesReady();
  if (!cache["pg-draft"]) {
    const p = { id: "pg-draft", sec: meta.sec, title: "✎ Draft", paper: "dark", strokes: [], tags: [], t: Date.now(), c: Date.now(), pin: true };
    cache[p.id] = p; meta.pages.push({ id: p.id, sec: p.sec, title: p.title, t: p.t }); kvSet("p:" + p.id, p); persistMeta();
  }
  return cache["pg-draft"];
}
let dsT = 0;
export const draftSaved = () => { clearTimeout(dsT); dsT = setTimeout(draftSavedNow, 800); };
function draftSavedNow() {
  clearTimeout(dsT); dsT = 0; const p = cache["pg-draft"]; if (!p) return;
  const m = meta.pages.find((x) => x.id === p.id); if (m) m.t = Date.now();
  kvSet("p:" + p.id, p); persistMeta(); if (uiBuilt && win.classList.contains("gridOpen")) renderGrid();
}
export function draftToPage() {   // keep what is in the draft as its own notebook page (Inbox) and empty the draft
  const d = cache["pg-draft"]; if (!d || !d.strokes.length) return false;
  const p = { id: uid(), sec: meta.sec, title: "", paper: d.paper, strokes: d.strokes, tags: [], t: Date.now(), c: Date.now() };
  d.strokes = []; cache[p.id] = p; meta.pages.push({ id: p.id, sec: p.sec, title: "", t: p.t }); kvSet("p:" + p.id, p); draftSaved(); persistMeta(); return true;
}

/* ---- window ---- */
export async function openNotebook() {
  const was = win.hidden; win.hidden = false; document.body.classList.add("nbOpen");
  await notesReady();
  requestAnimationFrame(() => { sizeStage(); showGrid(false); if (nextPage && cache[nextPage]) { openPage(nextPage); nextPage = ""; } else if (!page) { const last = cache[meta.page]; last && !last.arch ? openPage(last.id) : startFresh(); } else redrawAll(); renderSecs(); });
}
function setFocus(on) {   // full screen: just the page and a floating pen bar (like OneNote on iPad)
  win.classList.toggle("focus", on); document.body.classList.toggle("nbFocus", on); closeMenu();
  try { if (on && !document.fullscreenElement && document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => {}); else if (!on && document.fullscreenElement) document.exitFullscreen().catch(() => {}); } catch {}
  rc = null; requestAnimationFrame(sizeStage);
}
export function closeNotebook() { if (!win) return; closeTpls(); if (win.classList.contains("focus")) setFocus(false); if (saveT) flush(); win.hidden = true; document.body.classList.remove("nbOpen"); closeMenu(); }
export function newNotebookPage() { openNotebook().then(() => requestAnimationFrame(() => { showGrid(false); startFresh(); })); }

const IC = {
  select: '<svg viewBox="0 0 24 24"><path d="M5 9c0-3 3-5 7-5s7 2 7 5-3 5-7 5c-1 0-2 0-3-.3" stroke-dasharray="3 2.5"/><path d="M9 13.7c-.4 1.8-1.5 3.3-3.5 4.3M9 13.7l1 3"/></svg>',
  space: '<svg viewBox="0 0 24 24"><path d="M4 12h16M12 3v6M9.5 5.5L12 3l2.5 2.5M12 21v-6M9.5 18.5L12 21l2.5-2.5"/></svg>',
  pen: '<svg viewBox="0 0 24 24"><path d="M4 20l1-4L16.5 4.5a2.1 2.1 0 013 3L8 19z"/><path d="M14.5 6.5l3 3"/></svg>',
  hand: '<svg viewBox="0 0 24 24"><path d="M8 12V6a1.5 1.5 0 013 0v5V4.5a1.5 1.5 0 013 0V11V6a1.5 1.5 0 013 0v8c0 4-2.5 7-6 7-3 0-4.5-2-6-5l-1.5-3a1.5 1.5 0 012.5-1.5L8 14"/></svg>',
  eraser: '<svg viewBox="0 0 24 24"><path d="M4 16l9-10a2 2 0 013 0l4 4a2 2 0 010 3l-6 6H8zM9 20h11M7.5 11.5l6 6"/></svg>',
};

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  pens = loadPens(); win = mkEl("section", "nbWin"); win.id = "nbWin"; win.hidden = true; win.setAttribute("aria-label", "Notebook");
  const tb = (t, label) => `<button type="button" class="nbBtn nbTool" data-tool="${t}" aria-pressed="false" title="${label}">${IC[t]}</button>`;
  win.innerHTML = `<div class="nbBar"><div class="nbGrp">${tb("pen", "Pen")}${tb("select", "Lasso")}${tb("hand", "Hand")}${tb("space", "Insert space")}${tb("eraser", "Eraser")}</div><div class="nbGrp"><span class="nbColors"></span></div><div class="nbGrp"><span class="nbSizes" role="group" aria-label="Pen size"></span></div><span class="nbSpace"></span><div class="nbRight"><button type="button" class="nbBtn" data-a="focus" title="Full screen (F)" aria-label="Full screen">⤢</button><button type="button" class="nbBtn nbClose" data-a="close" aria-label="Close notebook">✕</button></div><button type="button" class="nbBtn nbFocusX" data-a="focus" aria-label="Exit full screen" title="Exit full screen (Esc)">✕</button></div>
<div class="nbSecs" aria-label="Sections"></div>
<div class="nbBody"><div class="nbMain"><div class="nbStage" data-tool="pen"><canvas class="nbBg"></canvas><canvas class="nbHl"></canvas><canvas class="nbInk" aria-label="Endless page"></canvas><canvas class="nbSel"></canvas>
<div class="nbSelBar" hidden><button type="button" class="nbBtn" data-a="del">Delete</button><button type="button" class="nbBtn" data-a="label">Label…</button></div>
<div class="nbPill"><button type="button" class="nbBtn" data-a="undo" aria-label="Undo" title="Undo (Ctrl+Z)">↶</button><button type="button" class="nbBtn" data-a="redo" aria-label="Redo" title="Redo (Ctrl+Y)">↷</button><span class="nbSep"></span><button type="button" class="nbBtn" data-a="zout" aria-label="Zoom out">−</button><span class="nbZ">100%</span><button type="button" class="nbBtn" data-a="zin" aria-label="Zoom in">+</button></div></div></div>
<aside class="nbPages" aria-label="Pages"><div class="nbPagesTop"><button type="button" class="nbAddPg" data-a="new">✎ Add Page</button><button type="button" class="nbSortBtn" data-a="tpls" aria-label="Templates" title="Templates">▦</button><button type="button" class="nbSortBtn" data-a="sort" aria-label="Sort pages" title="Sort pages">⇅</button></div><div class="nbPgList"></div></aside></div>`;
  document.body.append(win);
  stage = win.querySelector(".nbStage"); bgCv = win.querySelector(".nbBg"); secsEl = win.querySelector(".nbSecs"); pgListEl = win.querySelector(".nbPgList"); hlCv = win.querySelector(".nbHl"); inkCv = win.querySelector(".nbInk"); selCv = win.querySelector(".nbSel"); zlabel = win.querySelector(".nbZ");
  gridEl = win.querySelector(".nbGrid"); chipsEl = win.querySelector(".nbChips"); searchEl = win.querySelector(".nbSearch"); selBarEl = win.querySelector(".nbSelBar"); dotEl = win.querySelector(".nbSync"); catEl = win.querySelector(".nbCat"); slotsEl = win.querySelector(".nbSlots");
  hlCv.getContext("2d", { desynchronized: true }); inkCv.getContext("2d", { desynchronized: true });
  uiBuilt = true; scale = SCALES[si]; tool = pens[0].k; color = pens[0].c; width = pens[0].w;
  inkCv.addEventListener("pointerdown", down); inkCv.addEventListener("pointermove", move); inkCv.addEventListener("pointerup", up); inkCv.addEventListener("pointercancel", up); inkCv.addEventListener("lostpointercapture", up); addEventListener("pointerup", up); addEventListener("pointercancel", up); inkCv.addEventListener("contextmenu", (e) => e.preventDefault());
  onPinch(stage, (d, y) => setScale(si + d, null, y), penNow);
  ["pointerover", "pointerenter"].forEach((t) => inkCv.addEventListener(t, penTick));
  stage.addEventListener("wheel", (e) => {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) setScale(si + (e.deltaY < 0 ? 1 : -1), e.clientX, e.clientY);
    else { vx += (e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) / scale; vy += (e.shiftKey && !e.deltaX ? 0 : e.deltaY) / scale; redrawSoon(); }
  }, { passive: false });
 
  win.addEventListener("click", (e) => {
    const t = e.target.closest("[data-tool]"); if (t) { tool = t.dataset.tool; syncTools(); return; }
    const b = e.target.closest("[data-a]"); if (!b) return; const a = b.dataset.a;
    if (a === "close") closeNotebook(); else if (a === "focus") setFocus(!win.classList.contains("focus")); else if (a === "undo") undo(); else if (a === "redo") redoOp(); else if (a === "del") delSel();
    else if (a === "zin") setScale(si + 1); else if (a === "zout") setScale(si - 1);
    else if (a === "pages") showGrid(!win.classList.contains("gridOpen"), true); else if (a === "gridclose") showGrid(false);
    else if (a === "tpls") openTpls(); else if (a === "sort") openMenu(b, "sort"); else if (a === "togglelist") { win.classList.toggle("noList"); try { localStorage.setItem("nb.list", win.classList.contains("noList") ? "0" : "1"); } catch {} requestAnimationFrame(sizeStage); }
    else if (a === "new") { newPage(); showGrid(false); } else if (a === "menu") openMenu(b); else if (a === "cat") openMenu(b, "cat");
    else if (a === "rename" && page) { const n = prompt("Page name", page.title || ""); if (n !== null) { page.title = n.trim().slice(0, 80); flush(); } }
    else if (a === "label") labelSel();
  });
  document.addEventListener("keydown", (e) => {
    if (win.hidden) return;
    if (e.target.closest("input, textarea")) return;
    if (e.key.toLowerCase() === "f" && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); setFocus(!win.classList.contains("focus")); return; }
    if (e.code === "Space") { spaceDown = true; stage.classList.add("spacePan"); e.preventDefault(); return; }
    const letter = /^[a-z]$/i.test(e.key) ? e.key.toLowerCase() : e.code.replace("Key", "").toLowerCase();   // non-Latin layouts (e.g. Arabic) fall back to the physical key
    if ((e.ctrlKey || e.metaKey) && letter === "z") { e.preventDefault(); e.shiftKey ? redoOp() : undo(); }
    else if ((e.ctrlKey || e.metaKey) && letter === "y") { e.preventDefault(); redoOp(); }
    else if (e.key === "Delete" || e.key === "Backspace") { if (sel.length) { e.preventDefault(); delSel(); } }
    else if (e.key === "Escape") { if (tplDlg) closeTpls(); else if (win.classList.contains("focus")) setFocus(false); else if (win.classList.contains("gridOpen")) showGrid(false); else if (sel.length) { sel = []; redrawAll(); } else closeNotebook(); }
  });
  document.addEventListener("keyup", (e) => { if (e.code === "Space") { spaceDown = false; stage.classList.remove("spacePan"); } });
  document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement && win.classList.contains("focus")) setFocus(false); });
  addEventListener("pagehide", () => { if (saveT) flush(); if (dsT) draftSavedNow(); pushNotes(); });
  document.addEventListener("visibilitychange", () => { if (document.hidden) { if (saveT) flush(); if (dsT) draftSavedNow(); pushNotes(); } });
  addEventListener("resize", () => { rc = null; if (!win.hidden) requestAnimationFrame(sizeStage); });
  new ResizeObserver(() => { if (win.hidden || (stage.clientWidth === W && stage.clientHeight === H)) return; rc = null; sizeStage(); }).observe(stage);
  setInterval(updateDot, 1500);
  syncTools(); renderSecs();
  notesReady().then(renderSecs);   // load now, so the notes sync even when the notebook has not been opened on this device
}
