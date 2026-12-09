/* One declaration per stored field, instead of a hand-written line in sanitize.js per field.
     const CARD = { name: F.text("Place", 60), urg: F.flag(), len: F.int(5, 1440, 120), cat: F.ref((v, ctx) => ctx.cats.has(v)) };
     const clean = cleanFields(CARD, rawObject, ctx);
   A field that is missing or the wrong type becomes its default, a number is clamped, a ref that points at nothing becomes "".
   Fields that are not declared are dropped, so a file cannot smuggle in anything the app does not know. */
import { bool, num, str, isRec } from "./schema.js";

const r4 = (v) => Math.round(v * 10000) / 10000;
export const F = {
  /** text, at most `max` characters; an empty text becomes `def` when `required` */
  text: (def = "", max = 40, required = false) => ({ read: (v) => { const s = str(v, def, max); return required && !s ? def : s; } }),
  flag: (def = false) => ({ read: (v) => bool(v, def) }),
  int: (min, max, def) => ({ read: (v) => Math.round(num(v, min, max, def)) }),
  /** "#rrggbb" */
  color: (def) => ({ read: (v) => (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? v : def) }),
  /** a position on the window as fractions { x, y }, or null */
  pos: () => ({ read: (v) => (isRec(v) && typeof v.x === "number" && typeof v.y === "number" ? { x: r4(num(v.x, 0, 1, 0.5)), y: r4(num(v.y, 0, 1, 0.5)) } : null) }),
  /** a value that must pass `ok(value, ctx, rawObject)`, else `def` (an id that points at something, a date that is a date) */
  check: (ok, def = "") => ({ read: (v, ctx, raw) => (typeof v === "string" && ok(v, ctx, raw) ? v : def) }),
};
/** a field that is left out of the saved object when it is empty (a session's pool id, say) */
F.opt = (field) => ({ read: field.read, optional: true });
export function cleanFields(spec, raw, ctx = {}) {
  const out = {};
  for (const key of Object.keys(spec)) { const v = spec[key].read(raw[key], ctx, raw); if (!(spec[key].optional && !v)) out[key] = v; }
  return out;
}
