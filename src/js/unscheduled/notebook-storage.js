/** Notebook: the key-value store (IndexedDB, with a plain in-memory fallback when it is not available). */
let mem = {}, dbp = null;   // mem: where values go when IndexedDB is not available
const idb = () => dbp || (dbp = new Promise((res, rej) => { if (!window.indexedDB) return rej(new Error("no idb")); const r = indexedDB.open("clockNotes", 1); r.onupgradeneeded = () => r.result.createObjectStore("kv"); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }));
export const kvGet = (k) => idb().then((db) => new Promise((res, rej) => { const q = db.transaction("kv").objectStore("kv").get(k); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); })).catch(() => mem[k]);
export const kvSet = (k, v) => idb().then((db) => new Promise((res, rej) => { const t = db.transaction("kv", "readwrite"); t.objectStore("kv").put(v, k); t.oncomplete = res; t.onerror = () => rej(t.error); })).catch(() => { mem[k] = v; });
export const kvDel = (k) => idb().then((db) => new Promise((res) => { const t = db.transaction("kv", "readwrite"); t.objectStore("kv").delete(k); t.oncomplete = res; t.onerror = res; })).catch(() => { delete mem[k]; });
