/* The prefix used last: every "add" box starts with it, so a run of related items keeps its prefix (only clearing the box drops it). */
import { splitPrefix, joinPrefix, cleanPrefix } from "./format.js";
import { enterJumps } from "./fields.js";

const KEY = "clock.lastPrefix";
const read = () => { try { return localStorage.getItem(KEY) || ""; } catch { return ""; } };
export const lastPre = { v: read() };
export function setLastPre(v) { lastPre.v = cleanPrefix(v); try { localStorage.setItem(KEY, lastPre.v); } catch {} }

/** fills the prefix box with the one used last (and, with the name box, lets Enter jump to it) */
export function startPrefix(pre, nm) { pre.value = lastPre.v; enterJumps(pre, nm); }
export const rememberPrefix = (pre) => setLastPre(pre.value);

/** the starting name of an add form that keeps its name in a model: just the last prefix */
export const startName = () => joinPrefix(lastPre.v, "");
/** a name for a new event: as given, or the last prefix + the default text when it has no prefix of its own */
export const stickyName = (name) => (splitPrefix(name).pre ? name : joinPrefix(lastPre.v, name));
/** settles the final name of an add form (no name -> "[prefix] Event") and remembers its prefix */
export function commitName(name, fallback = "Event") {
  const t = String(name || "").trim(), sp = splitPrefix(t);
  setLastPre(sp.pre);
  return sp.rest ? t : joinPrefix(sp.pre, fallback);
}
