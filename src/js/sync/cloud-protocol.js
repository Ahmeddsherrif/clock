/**
 * Cloud sync: the fixed numbers and the small pure helpers (no state, no network). cloud.js holds the connection.
 */
export const CLOUD_KEY = "analogClock.cloud.v3";        // { linked, fp }  fp = one-way fingerprint of db+key (not usable to reach the data)
export const CLOUD_BASE = "analogClock.cloudBase.v3.";
export const KINDS = ["config", "running", "done", "notes"];
export const SEND_GAP_MS = { config: 350, running: 100, done: 100, notes: 1500 };   // minimum time between two sends of one kind
export const CHECK_MS = 15000, WATCHDOG_MS = 20000, SILENT_MS = 75000;              // the database sends a keep-alive about every 30 s
export const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
export async function sha256Hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
export const validNode = (n) => isObj(n) && typeof n.j === "string" && typeof n.t === "number";

/* Deploy safety. Every node written to the database carries `v`, the saved-data version of the code that wrote it.
   Bump SCHEMA_VERSION only when the MEANING of saved data changes (a field is renamed, split, or re-interpreted).
   Merely adding a field or a setting needs no bump: graftUnknown() below keeps fields this copy of the code does not know. */
export const SCHEMA_VERSION = 3;
export const schemaOf = (n) => (isObj(n) && typeof n.v === "number" ? n.v : 0);
const isKeyed = (x) => isObj(x) && typeof x.id === "string";
const SUBOBJECTS = ["display", "chime"];
/** An older copy of the page must never wipe what a newer copy added. `rawJson` is the document as the database holds it,
 *  `mine` is what this device is about to send. Fields that this code's sanitize() drops (top-level keys, keys inside display / chime,
 *  extra fields of items with an id) are carried over from the database copy. Nothing this device deleted comes back. */
export function graftUnknown(rawJson, mine, sanitize) {
  let raw; try { raw = JSON.parse(rawJson); } catch { return mine; }
  if (!isObj(raw) || !isObj(mine)) return mine;
  return graftDeep(raw, sanitize(raw), mine);
}
/** carries over, at ANY depth, what the database copy (`raw`) has and this code's sanitize() (`clean`) drops, unless this device (`mine`) already has it.
 *  Objects are walked key by key; lists of items with an id are walked item by item. Nothing this device deleted comes back (an item missing from `mine` stays missing). */
function graftDeep(raw, clean, mine) {
  if (isObj(raw) && isObj(clean) && isObj(mine)) {
    const out = { ...mine };
    for (const key of Object.keys(raw)) {
      if (!(key in clean)) { if (!(key in out)) out[key] = raw[key]; continue; }
      if (key in out) out[key] = graftDeep(raw[key], clean[key], out[key]);
    }
    return out;
  }
  if (Array.isArray(raw) && Array.isArray(clean) && Array.isArray(mine)) {
    const rawBy = new Map(raw.filter(isKeyed).map((x) => [x.id, x]));
    const cleanBy = new Map(clean.filter(isKeyed).map((x) => [x.id, x]));
    return mine.map((item) => {
      const r = isKeyed(item) && rawBy.get(item.id), c = isKeyed(item) && cleanBy.get(item.id);
      return r && c ? graftDeep(r, c, item) : item;
    });
  }
  return mine;
}
/** true when `mine` holds far fewer items than the database copy (the signature of a start-up that lost its data) */
export function lostMostItems(rawJson, mine) {
  try {
    const count = (o) => Object.values(o).reduce((n, v) => n + (Array.isArray(v) ? v.length : 0), 0);
    const before = count(JSON.parse(rawJson)), after = count(mine);
    return before >= 5 && after < before * 0.4;
  } catch { return false; }
}
export const BOOT_GUARD_MS = 90000;   // right after the page opens, a send that would erase most of the data is held back
