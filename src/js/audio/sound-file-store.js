import { ensureCtx, setFileBuffer } from "./chime-player.js";

// sound file storage (IndexedDB keeps the audio itself; JSON keeps just the name)
let dbPromise = null;
const idb = () => dbPromise || (dbPromise = new Promise((res, rej) => {
  const r = indexedDB.open("analogClock", 1);
  r.onupgradeneeded = () => r.result.createObjectStore("files");
  r.onsuccess = () => {
    r.result.onversionchange = () => { r.result.close(); dbPromise = null; };
    r.result.onclose = () => { dbPromise = null; };
    res(r.result);
  };
  r.onerror = () => { dbPromise = null; rej(r.error); };
}));
export const idbOp = async (mode, fn) => {
  const db = await idb();
  return new Promise((res, rej) => {
    const tx = db.transaction("files", mode);
    const req = fn(tx.objectStore("files"));
    tx.oncomplete = () => res(req && req.result);
    tx.onerror = () => rej(tx.error);
  });
};
export const decode = (blob) => blob.arrayBuffer().then((ab) => {
  const c = ensureCtx();
  return new Promise((res, rej) => c.decodeAudioData(ab, res, rej));
});

export async function loadStoredFile() {
  try {
    const blob = await idbOp("readonly", (s) => s.get("chime"));
    if (!blob) { setFileBuffer(null); return; }
    // an offline context needs no user gesture and doesn't count against the browser's limit on audio contexts
    const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    setFileBuffer(await new OAC(1, 1, 44100).decodeAudioData(await blob.arrayBuffer()));
  } catch {}
}
