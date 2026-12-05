import { $ } from "../core/constants.js";
import { pickSound } from "../state/schema.js";
import { clockEl } from "../dial/face.js";
import { toast } from "../components/toast.js";
import { state } from "../store/data.js";

/* ------------------------------------------------------------------ *
 *  audio
 * ------------------------------------------------------------------ */
export let ctx = null;
export let fileBuffer = null;
export let current = null;
export let testBtn;

export function ensureCtx() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  if (ctx.state === "suspended") ctx.resume();
  return ctx;
}

export function stopChime() {
  if (current) current.stop();
  current = null;
  testBtn.textContent = "Test sound";
}

function tone(c, out, t, len, freq, type, amp) {
  if (len <= 0.02) return [];
  const o = c.createOscillator(), g = c.createGain();
  o.type = type; o.frequency.value = freq;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(amp, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(g); g.connect(out);
  o.start(t); o.stop(t + len + 0.05);
  return [o];
}

function synth(c, out, t0, D, kind) {
  const nodes = [];
  if (kind === "bell") {
    [[1, 0.5], [2.76, 0.25], [5.4, 0.12], [8.93, 0.06]].forEach(([r, a], i) =>
      nodes.push(...tone(c, out, t0, D / (1 + i * 0.6), 660 * r, "sine", a)));
  } else if (kind === "soft") {
    [523.25, 659.25, 783.99].forEach((f, i) => {
      const off = i * 0.4;
      nodes.push(...tone(c, out, t0 + off, Math.min(D - off, 3), f, "sine", 0.35));
      nodes.push(...tone(c, out, t0 + off, Math.min(D - off, 2), f * 2, "triangle", 0.08));
    });
  } else if (kind === "chirp") {
    for (let t = 0; t < D; t += 1.2) {
      nodes.push(...tone(c, out, t0 + t, Math.min(0.12, D - t), 1000, "sine", 0.35));
      nodes.push(...tone(c, out, t0 + t + 0.14, Math.min(0.2, D - t - 0.14), 1400, "sine", 0.35));
    }
  } else if (kind === "low") {
    [[1, 0.6], [2.01, 0.25], [3.2, 0.12]].forEach(([r, a], i) =>
      nodes.push(...tone(c, out, t0, D / (1 + i * 0.5), 196 * r, "sine", a)));
  } else {
    for (let t = 0; t < D; t += 0.6) nodes.push(...tone(c, out, t0 + t, Math.min(0.2, D - t), 880, "sine", 0.4));
  }
  return nodes;
}

let blockedNoted = false;
function flashClock() {
  clockEl.classList.remove("pulse");
  void clockEl.offsetWidth;
  clockEl.classList.add("pulse");
  setTimeout(() => clockEl.classList.remove("pulse"), 1700);
}
/* Browsers keep audio switched off until the page has had a click or key press (or the site is allowed to
   autoplay). We never wait for one: if audio is running, play now; if not, ask it to start and play only if it
   does within a few seconds. A chime that is hours old must not sound when someone finally touches the page. */
export function playChime(opts = {}) {
  const c = ensureCtx();
  if (!c) return;
  if (c.state === "running") return startChime(c, opts);
  const due = Date.now();
  c.resume().then(() => { if (c.state === "running" && Date.now() - due < 4000) startChime(c, opts); }).catch(() => {});
  setTimeout(() => {
    if (c.state === "running" || Date.now() - due > 4000) return;
    if (state.chime.flash && !opts.silentFlash) flashClock();   // no sound allowed yet: at least show it
    if (!blockedNoted) { blockedNoted = true; toast("The browser is blocking sound. Allow sound for this site to hear chimes."); }
  }, 600);
}

function startChime(c, opts) {
  stopChime();
  const cfg = state.chime;
  const kind = pickSound(opts.sound, cfg.sound);
  const D = cfg.durationSec;
  const vol = Math.max(cfg.volume, 0.0001);
  const t0 = c.currentTime + 0.03;

  const out = c.createGain();
  out.connect(c.destination);
  const fade = cfg.fadeIn ? Math.min(1.2, D / 2) : 0.02;
  out.gain.setValueAtTime(0.0001, t0);
  out.gain.linearRampToValueAtTime(vol, t0 + fade);
  out.gain.setValueAtTime(vol, t0 + Math.max(fade, D - 0.4));
  out.gain.linearRampToValueAtTime(0, t0 + D);

  let nodes;
  if (kind === "file" && fileBuffer) {
    const s = c.createBufferSource();
    s.buffer = fileBuffer;
    s.connect(out);
    s.start(t0);
    s.stop(t0 + D);
    nodes = [s];
  } else {
    nodes = synth(c, out, t0, D, kind === "file" ? "bell" : kind);
  }

  const handle = {
    stop() {
      try {
        out.gain.cancelScheduledValues(c.currentTime);
        out.gain.setValueAtTime(out.gain.value, c.currentTime);
        out.gain.linearRampToValueAtTime(0, c.currentTime + 0.06);
        nodes.forEach((n) => { try { n.stop(c.currentTime + 0.08); } catch {} });
      } catch {}
    },
  };
  current = handle;
  testBtn.textContent = "Stop";
  setTimeout(() => { if (current === handle) { current = null; testBtn.textContent = "Test sound"; } }, D * 1000 + 150);

  if (cfg.flash && !opts.silentFlash) flashClock();
}
export function setFileBuffer(value) { return (fileBuffer = value); }

/** Start-up work of this module. main.js calls it once, in load order. */
export function init() {
  testBtn = $("#testBtn");
}
