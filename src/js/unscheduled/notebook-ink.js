/** Notebook: how one stroke is drawn, and its geometry (bounding box, point-in-polygon). Pure: no page state. */
export const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
export const lw = (s, p) => s.w * (0.45 + p * 1.15);
export function seg(ctx, s, i, last) {
  const P = s.pts; ctx.save(); ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.strokeStyle = s.c; ctx.fillStyle = s.c;
  if (P.length === 1) { ctx.beginPath(); ctx.arc(P[0][0], P[0][1], (s.k === "hl" ? s.w * 2 + 3 : lw(s, P[0][2]) / 2), 0, 6.3); ctx.fill(); ctx.restore(); return; }
  const m0 = i === 1 ? P[0] : mid(P[i - 2], P[i - 1]), m1 = last ? P[i] : mid(P[i - 1], P[i]);
  ctx.lineWidth = s.k === "hl" ? s.w * 4 + 6 : lw(s, P[i][2]); ctx.beginPath(); ctx.moveTo(m0[0], m0[1]); ctx.quadraticCurveTo(P[i - 1][0], P[i - 1][1], m1[0], m1[1]); ctx.stroke(); ctx.restore();
}
export const stroke = (ctx, s) => { if (s.pts.length === 1) seg(ctx, s, 0); for (let i = 1; i < s.pts.length; i++) seg(ctx, s, i, i === s.pts.length - 1); };
const boxes = new WeakMap();
export function bbox(s) {
  let b = boxes.get(s); if (b) return b;
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; s.pts.forEach((p) => { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; });
  const pad = (s.k === "hl" ? s.w * 2 + 3 : s.w * 1.4) + 3; b = [x0 - pad, y0 - pad, x1 + pad, y1 + pad]; boxes.set(s, b); return b;
}
export const inside = (poly, x, y) => { let r = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a[1] > y) !== (b[1] > y) && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) r = !r; } return r; };
