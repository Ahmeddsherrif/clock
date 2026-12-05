/**
 * The Apps Script server (server/) running in memory: the real .gs files, with Drive, cache, lock, properties
 * and the web response replaced by small fakes. Used by the server tests and the browser tests.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const SERVER = resolve(fileURLToPath(new URL("../../server", import.meta.url)));
export const KEY = "test-access-key-123456";

const gsFiles = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? gsFiles(join(dir, e.name)) : e.name.endsWith(".gs") ? [join(dir, e.name)] : []));

export function fakeServer({ key = KEY } = {}) {
  const props = new Map(key ? [["ACCESS_KEY", key]] : []), cache = new Map(), files = new Map();
  const file = (id) => ({ getId: () => id, isTrashed: () => false, setContent: (v) => files.set(id, v), getBlob: () => ({ getDataAsString: () => files.get(id) }) });
  const context = vm.createContext({
    console,
    PropertiesService: { getScriptProperties: () => ({ getProperties: () => Object.fromEntries(props), getProperty: (k) => props.get(k) ?? null, setProperty: (k, v) => props.set(k, v) }) },
    CacheService: { getScriptCache: () => ({ get: (k) => cache.get(k) ?? null, getAll: (ks) => Object.fromEntries(ks.filter((k) => cache.has(k)).map((k) => [k, cache.get(k)])), putAll: (o) => Object.entries(o).forEach(([k, v]) => cache.set(k, v)) }) },
    DriveApp: { createFile: (name, content) => { const id = `f${files.size}`; files.set(id, content); return file(id); }, getFileById: file },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    MimeType: { PLAIN_TEXT: "text/plain" },
    ContentService: { MimeType: { JSON: "json" }, createTextOutput: (text) => ({ text, setMimeType() { return this; } }) },
  });
  for (const f of gsFiles(SERVER)) vm.runInContext(readFileSync(f, "utf8"), context, { filename: f });

  /** A request as the web app receives it: `url` carries the query (?path=...), `body` is the raw POST body. */
  const call = (verb, url, body) => {
    const parameter = Object.fromEntries(new URL(url || "http://x/exec").searchParams);
    const e = { parameter, postData: body === undefined ? undefined : { contents: body } };
    return (verb === "GET" ? context.doGet(e) : context.doPost(e)).text;
  };
  return {
    offline: false,
    props, files, context,
    get: (url) => JSON.parse(call("GET", url)),
    /** POST with a JSON body, the way the page does it: path in the query, key and _method in the body. */
    request: (method, path, body = {}, { withKey = true } = {}) =>
      JSON.parse(call("POST", `http://x/exec?path=${path}`, JSON.stringify({ ...body, ...(withKey ? { key } : {}), _method: method }))),
    handle: (body, url) => call("POST", url, body),
    stored(kind) { const id = props.get(`file_${kind}`); return id ? JSON.parse(files.get(id)) : null; },
  };
}
