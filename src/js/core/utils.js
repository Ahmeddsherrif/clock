import { SVGNS } from "./constants.js";

export const getP = (o, p) => p.split(".").reduce((a, k) => (a == null ? a : a[k]), o);
export const setP = (o, p, v) => {
  const ks = p.split(".");
  const last = ks.pop();
  ks.reduce((a, k) => a[k], o)[last] = v;
};
export const svgEl = (tag, attrs = {}) => {
  const e = document.createElementNS(SVGNS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  return e;
};
export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
// do two {l, t, w, h} boxes touch (with a 4 px margin)?
const overlap = (p, q) => p.l < q.l + q.w + 4 && q.l < p.l + p.w + 4 && p.t < q.t + q.h + 4 && q.t < p.t + p.h + 4;
/** an element with text (never HTML) */
export const mkText = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
export const mkEl = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html) e.innerHTML = html; return e; };
