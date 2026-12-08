/* Prefix format: how an event name is written and read. "[Vodafone] test" by default; Settings > Prefix style can change the text
   around the word "prefix" (e.g. "prefix -", "prefix/"). Everything that needs to read or write a prefixed name goes through here. */
import { state } from "../../store/data.js";

export const PREFIX_WORD = "prefix";
export const MAX_PREFIX = 60;
const LEGACY_RE = /^\[([^\]]+)\]\s*/;   // names saved in the old [bracket] style still read as a prefix
const escRe = (t) => t.replace(/[.*+?^${}()|[\]\\/-]/g, "\\$&");

/** a prefix as typed, made safe to store (no brackets, trimmed) */
export const cleanPrefix = (t) => String(t || "").replace(/[\[\]]/g, "").trim();

/** the text around the variable, from the synced settings: { before: "[", after: "]" } by default */
export function prefixParts(d = state && state.display) {
  const before = d && typeof d.prefixBefore === "string" ? d.prefixBefore : "[";
  const after = d && typeof d.prefixAfter === "string" ? d.prefixAfter : "]";
  return before === "" && after === "" ? { before: "[", after: "]" } : { before, after };   // the prefix needs something around it to be told from the name
}

const reCache = new Map();
function partsRe({ before, after }) {
  const key = before + "\u0000" + after;
  if (!reCache.has(key)) reCache.set(key, new RegExp("^" + escRe(before.trimStart()) + `(.{1,${MAX_PREFIX}}?)` + escRe(after.trimEnd()) + "\\s*"));
  return reCache.get(key);
}

/** { pre: "Vodafone", rest: "test", tag: "[Vodafone]" } (pre and tag are "" when there is no prefix) */
export function splitPrefix(name, parts = prefixParts()) {
  const s = name || "";
  let m = partsRe(parts).exec(s);
  if (!m || !m[1].trim()) m = LEGACY_RE.exec(s);
  return m && m[1].trim() ? { pre: m[1].trim(), rest: s.slice(m[0].length), tag: m[0].trim() } : { pre: "", rest: s, tag: "" };
}
/** "[Vodafone] test" (just the name when the prefix is empty) */
export function joinPrefix(pre, rest, parts = prefixParts()) {
  const t = cleanPrefix(pre);
  return t ? `${parts.before}${t}${parts.after} ${rest}` : rest;
}
/** Settings changed the style: rewrite every saved name from the old style to the new one (events and unscheduled cards). True if any changed. */
export function restylePrefixes(oldParts, newParts = prefixParts()) {
  if (oldParts.before === newParts.before && oldParts.after === newParts.after) return false;
  let changed = false;
  [...(state.labels || []), ...(state.cards || [])].forEach((x) => {
    const sp = splitPrefix(x.name, oldParts);
    if (!sp.pre) return;
    const name = joinPrefix(sp.pre, sp.rest, newParts).slice(0, 120);
    if (name !== x.name) { x.name = name; changed = true; }
  });
  (state.templates || []).forEach((t) => {
    const sp = splitPrefix(t.name, oldParts);
    if (!sp.pre) return;
    const name = joinPrefix(sp.pre, sp.rest, newParts).slice(0, 100);
    if (name !== t.name) { t.name = name; changed = true; }
  });
  return changed;
}
